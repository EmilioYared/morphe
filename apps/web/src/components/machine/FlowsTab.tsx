"use client";

/**
 * Flows: the pipeline as blocks (services/ingest/pipeline/blocks.py and flow.py), drawn. Each block
 * shows the implementation the picked flow fills it with; an arrow is a connector, solid when the
 * block cannot run without it, dashed when it only uses it. Picking a block lists what can fill it.
 * A change is a draft until it is saved, and saving makes a new version: a flow is never written
 * over. A saved flow can be benchmarked against the flow in use on a frozen set, and put in use by
 * the learner's press, as accepting a change is.
 */
import { useCallback, useEffect, useMemo, useState } from "react";

import type { FlowBlock, FlowSettings, FlowsView } from "@/app/api/flows/route";
import { elkLayout, routePath, type ElkPlaced } from "@/lib/elklayout";
import { MODELS } from "@/lib/models";

const KIND_LABEL: Record<string, string> = { code: "code", workflow: "local workflow", model: "a model asked", agent: "agent" };
const W = 190;
const H = 64;
const SOURCE = "@partition";

type Run = { id: string; state: string; line: string } | null;

function same(a: FlowSettings | undefined, b: FlowSettings | undefined): boolean {
  return JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});
}

export function FlowsTab() {
  const [view, setView] = useState<FlowsView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flowId, setFlowId] = useState<string | null>(null);
  const [draft, setDraft] = useState<FlowSettings | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [placed, setPlaced] = useState<ElkPlaced | null>(null);
  const [about, setAbout] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<Run>(null);
  const [benchSet, setBenchSet] = useState("");
  const [benchBlocks, setBenchBlocks] = useState<string[]>(["segment", "tutor"]);

  const load = useCallback(async () => {
    try {
      const d = (await fetch("/api/flows", { cache: "no-store" }).then((r) => r.json())) as FlowsView & { error?: string };
      if (d.error) return setError(d.error);
      setView(d);
      setFlowId((f) => f ?? d.active);
      setBenchSet((s) => s || d.bench.sets[0]?.name || "");
    } catch (e) {
      setError(String(e));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const flow = view?.flows.find((f) => f.id === flowId) ?? null;
  const settings = draft ?? flow?.blocks ?? {};
  const changed = draft !== null && !same(draft, flow?.blocks);

  // The drawing: a box a block, and the partition they start from; an arrow a connector.
  const { nodes, edges } = useMemo(() => {
    if (!view) return { nodes: [], edges: [] as { id: string; from: string; to: string; conn: string; needs: boolean }[] };
    const givers = new Map<string, string>();
    for (const b of view.blocks) for (const c of b.gives) givers.set(c, b.name);
    const es: { id: string; from: string; to: string; conn: string; needs: boolean }[] = [];
    for (const b of view.blocks) {
      for (const [list, needs] of [[b.takes, true], [b.uses, false]] as const) {
        for (const c of list) {
          const from = c === "partition" ? SOURCE : givers.get(c);
          if (from && from !== b.name) es.push({ id: `${from}>${b.name}:${c}`, from, to: b.name, conn: c, needs });
        }
      }
    }
    return { nodes: [SOURCE, ...view.blocks.map((b) => b.name)], edges: es };
  }, [view]);

  useEffect(() => {
    if (!nodes.length) return;
    let dead = false;
    void elkLayout(
      nodes.map((id) => ({ id, width: id === SOURCE ? 130 : W, height: id === SOURCE ? 44 : H })),
      edges.map((e) => ({ id: e.id, from: e.from, to: e.to, label: { width: e.conn.length * 7 + 8, height: 14 } })),
      { "elk.direction": "DOWN", "elk.layered.spacing.nodeNodeBetweenLayers": "56", "elk.spacing.nodeNode": "40" },
    ).then((p) => {
      if (!dead) setPlaced(p);
    });
    return () => {
      dead = true;
    };
  }, [nodes, edges]);

  // A benchmark in progress: its last line, until it ends.
  useEffect(() => {
    if (!run || run.state !== "running") return;
    const t = window.setInterval(async () => {
      try {
        const b = (await fetch(`/api/jobs/${run.id}`).then((r) => r.json())) as { job: { state: string }; log: string };
        const lines = b.log.trim().split("\n").filter(Boolean);
        setRun({ id: run.id, state: b.job.state, line: lines[lines.length - 1] ?? "" });
        if (b.job.state !== "running") void load();
      } catch {
        /* The next tick tries again. */
      }
    }, 4000);
    return () => window.clearInterval(t);
  }, [run, load]);

  const choose = (block: string, patch: Partial<FlowSettings[string]>) => {
    const base = draft ?? flow?.blocks ?? {};
    const next = { ...base, [block]: { ...base[block], ...patch } };
    // A setting another implementation used does not carry over to a new one.
    if (patch.impl && patch.impl !== base[block]?.impl) next[block] = { impl: patch.impl, ...(base[block]?.model ? { model: base[block].model } : {}) };
    setDraft(next);
  };

  const post = async (body: object) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/flows", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const d = (await r.json()) as { error?: string; saved?: string; job?: { id: string; state: string } };
      if (!r.ok || d.error) {
        setError(d.error ?? "refused");
        return null;
      }
      return d;
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!flow || !draft) return;
    const d = await post({ action: "save", from: flow.id, about, name: name.trim() || undefined, blocks: draft });
    if (d?.saved) {
      setDraft(null);
      setAbout("");
      setName("");
      await load();
      setFlowId(d.saved);
    }
  };

  const block = view?.blocks.find((b) => b.name === picked) ?? null;

  if (error && !view) return <div className="mc-flows"><p className="mc-flows-err">{error}</p></div>;
  if (!view) return <div className="mc-flows"><p className="mc-flows-lede">Reading the blocks…</p></div>;

  return (
    <div className="mc-flows">
      <p className="mc-flows-lede">
        <b>Flows.</b> The pipeline as blocks: what each takes and gives, and what fills it. A flow names an implementation for every
        block; the one in use is what a run takes by default. Change a block and save: that is a new version, never an edit.
        Benchmark it against the flow in use, then put it in use yourself.
      </p>

      <div className="mc-flows-bar" role="tablist" aria-label="Flows">
        {view.flows.map((f) => (
          <button key={f.id} type="button" role="tab" aria-selected={f.id === flowId}
                  className={`mc-flows-flow${f.id === flowId ? " on" : ""}${f.ok ? "" : " bad"}`}
                  onClick={() => {
                    setFlowId(f.id);
                    setDraft(null);
                  }} title={f.problem ?? f.about}>
            {f.id}
            {f.id === view.active && <i>in use</i>}
          </button>
        ))}
      </div>
      {flow && <p className="mc-flows-about">{flow.about}</p>}

      <p className="mc-flows-key">
        {Object.entries(KIND_LABEL).map(([k, l]) => (
          <span key={k}><i className={`k-${k}`} /> {l}</span>
        ))}
        <span><b className="solid" /> needs</span>
        <span><b className="dash" /> uses when there</span>
      </p>

      {placed && (
        <div className="mc-flows-canvas">
          <svg width={placed.width} height={placed.height} role="img" aria-label="The blocks of the flow and their connectors">
            {edges.map((e) => {
              const r = placed.edges.get(e.id);
              if (!r) return null;
              return (
                <g key={e.id} className={`mc-flows-edge${e.needs ? "" : " uses"}`}>
                  <path d={routePath(r.points)} markerEnd="url(#mcf-arrow)" />
                  {r.label && <text x={r.label.x} y={r.label.y + 4} textAnchor="middle">{e.conn}</text>}
                </g>
              );
            })}
            <defs>
              <marker id="mcf-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                <path d="M0,0 L8,4 L0,8 z" />
              </marker>
            </defs>
            {nodes.map((id) => {
              const p = placed.nodes.get(id);
              if (!p) return null;
              if (id === SOURCE) {
                return (
                  <g key={id} transform={`translate(${p.x},${p.y})`} className="mc-flows-src">
                    <rect width={130} height={44} />
                    <text x={10} y={19}>a source&apos;s</text>
                    <text x={10} y={35}>partition</text>
                  </g>
                );
              }
              const b = view.blocks.find((x) => x.name === id) as FlowBlock;
              const s = settings[id];
              const im = b.impls.find((i) => i.id === s?.impl);
              const draftDiff = changed && !same({ x: draft?.[id] } as FlowSettings, { x: flow?.blocks[id] } as FlowSettings);
              return (
                <g key={id} transform={`translate(${p.x},${p.y})`} role="button" tabIndex={0}
                   className={`mc-flows-block k-${im?.kind ?? "none"}${picked === id ? " on" : ""}${draftDiff ? " draft" : ""}${im && !im.runnable ? " off" : ""}`}
                   onClick={() => setPicked(picked === id ? null : id)} onKeyDown={(e) => e.key === "Enter" && setPicked(picked === id ? null : id)}>
                  <rect width={W} height={H} />
                  <rect className="kind" width={6} height={H} />
                  <text x={16} y={22} className="n">{b.name}</text>
                  <text x={16} y={40} className="i">{s?.impl ?? "nothing"}</text>
                  <text x={16} y={55} className="m">{[s?.model ?? (im?.kind === "code" ? "" : "default model"), s?.workflow, b.cache ? "cached" : ""].filter(Boolean).join(" · ")}</text>
                </g>
              );
            })}
          </svg>
        </div>
      )}

      {block && (
        <section className="mc-flows-pick">
          <h3>{block.name}</h3>
          <p>{block.about}. Needs {block.takes.join(", ") || "nothing"}{block.uses.length ? `, uses ${block.uses.join(", ")} when there` : ""}; gives {block.gives.join(", ")}. Runs <code>{block.script}</code>{block.cache ? ", its output remembered" : ""}.</p>
          <ul className="mc-flows-impls">
            {block.impls.map((i) => (
              <li key={i.id}>
                <label className={i.runnable ? "" : "off"}>
                  <input type="radio" name={`impl-${block.name}`} checked={settings[block.name]?.impl === i.id}
                         onChange={() => choose(block.name, { impl: i.id })} />
                  <span className={`kind k-${i.kind}`}>{KIND_LABEL[i.kind] ?? i.kind}</span> <b>{i.id}</b> {i.about}
                  {i.measured_by && <em> measured by the Sandbox&apos;s {i.measured_by} task</em>}
                  {!i.runnable && <em> not runnable yet: {i.not_runnable}</em>}
                </label>
              </li>
            ))}
          </ul>
          {block.impls.find((i) => i.id === settings[block.name]?.impl)?.kind !== "code" && (
            <label className="mc-flows-field">
              Model
              <select value={settings[block.name]?.model ?? ""} onChange={(e) => choose(block.name, { model: e.target.value || undefined })}>
                <option value="">the stage&apos;s default (Models.md)</option>
                {MODELS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </label>
          )}
        </section>
      )}

      {changed && flow && (
        <section className="mc-flows-save">
          <h3>A draft from {flow.id}</h3>
          <p>Saving makes a new version; {flow.id} stays as it is.</p>
          <label className="mc-flows-field">What changed<input value={about} onChange={(e) => setAbout(e.target.value)} placeholder="the agent cuts the segments" /></label>
          <label className="mc-flows-field">Name (optional)<input value={name} onChange={(e) => setName(e.target.value)} placeholder={flow.id.split("@")[0]} /></label>
          <div className="mc-flows-acts">
            <button type="button" className="mc-btn" disabled={busy} onClick={() => void save()}>Save as a new version</button>
            <button type="button" className="mc-btn" disabled={busy} onClick={() => setDraft(null)}>Discard the draft</button>
          </div>
        </section>
      )}

      {!changed && flow && flow.id !== view.active && (
        <section className="mc-flows-save">
          <h3>{flow.id} against {view.active}</h3>
          {view.bench.sets.length ? (
            <>
              <p>
                Both flows run on a frozen set, each in a copy of its own, so your sources are not touched. The tutor&apos;s openings
                are judged by Sonnet, about ten cents each: a set of {view.bench.sets.find((s) => s.name === benchSet)?.units.length ?? 0} units costs about $
                {((view.bench.sets.find((s) => s.name === benchSet)?.units.length ?? 0) * 0.2).toFixed(2)} if the tutor runs.
              </p>
              <label className="mc-flows-field">Set
                <select value={benchSet} onChange={(e) => setBenchSet(e.target.value)}>
                  {view.bench.sets.map((s) => <option key={s.name} value={s.name}>{s.name}: {s.source}, {s.units.join(", ")}</option>)}
                </select>
              </label>
              <p className="mc-flows-field">Blocks
                {view.blocks.filter((b) => ["segment", "ideas", "tutor"].includes(b.name)).map((b) => (
                  <label key={b.name}>
                    <input type="checkbox" checked={benchBlocks.includes(b.name)}
                           onChange={(e) => setBenchBlocks(e.target.checked ? view.blocks.map((x) => x.name).filter((x) => x === b.name || benchBlocks.includes(x)) : benchBlocks.filter((x) => x !== b.name))} /> {b.name}
                  </label>
                ))}
              </p>
            </>
          ) : (
            <p>No frozen set yet: <code>flowbench.py freeze &lt;set&gt; &lt;source&gt; &lt;unit&gt;...</code></p>
          )}
          <div className="mc-flows-acts">
            <button type="button" className="mc-btn" disabled={busy || !benchSet || !benchBlocks.length || run?.state === "running"}
                    onClick={async () => {
                      const d = await post({ action: "bench", set: benchSet, flows: [view.active, flow.id], blocks: benchBlocks });
                      if (d?.job) setRun({ id: d.job.id, state: d.job.state, line: "started" });
                    }}>
              Benchmark against {view.active}
            </button>
            <button type="button" className="mc-btn" disabled={busy}
                    onClick={async () => {
                      if (await post({ action: "activate", flow: flow.id })) await load();
                    }}>
              Put {flow.id} in use
            </button>
          </div>
          {run && <p className="mc-flows-run">{run.state === "running" ? "Benchmarking: " : `Benchmark ${run.state}: `}{run.line}</p>}
        </section>
      )}

      {error && <p className="mc-flows-err">{error}</p>}

      {view.bench.runs.length > 0 && (
        <section className="mc-flows-runs">
          <h3>Benchmarks</h3>
          <table>
            <thead>
              <tr><th>When</th><th>Set</th><th>Flows</th><th>Opening (mean)</th><th>Cost</th><th>First difference, unit by unit</th></tr>
            </thead>
            <tbody>
              {view.bench.runs.map((r) => (
                <tr key={r.id}>
                  <td>{r.started.replace("T", " ").slice(0, 16)}</td>
                  <td>{r.set}</td>
                  <td>{r.flows.join(" vs ")}</td>
                  <td>{r.flows.map((f) => `${r.summary[f]?.opening ?? "-"}`).join(" vs ")}</td>
                  <td>{r.flows.map((f) => `$${(r.summary[f]?.cost_usd ?? 0).toFixed(2)}`).join(" + ")}</td>
                  <td>{r.units.map((u) => `${u.unit}: ${u.first_difference ?? "none"}`).join("; ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
