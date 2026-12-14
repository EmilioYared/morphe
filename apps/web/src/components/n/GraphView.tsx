"use client";

/**
 * The knowledge graph, drawn: what was taught at the bottom, the ideas that join two or more
 * taught nodes above, the structures they are instances of on top, with what lies outside (Mathlib,
 * a structure a correspondence found) beside them. A link is drawn as sure as it is: solid proved,
 * dashed checked, dotted proposed. ELK places the bands and routes the links; the page draws them.
 */
import { useCallback, useEffect, useMemo, useState } from "react";

import type { Pending } from "@/app/api/graph/review/route";
import { Maths } from "@/components/c/Taught";
import { elkLayout, routePath, type ElkPlaced } from "@/lib/elklayout";

interface TNode {
  id: string;
  title: string;
  source: string;
  unit: string;
  unit_title?: string;
  sitting: number;
  statement: string;
  taught: string;
  concept?: string;
  kept?: string | null;
  check?: { checker: string | null; status: string | null } | null;
  sureness?: string;
}
interface Idea { id: string; title: string; members: string[]; sources: string[] }
interface Structure { id: string; name: string; says: string; ideas: string[] }
interface Edge { kind: string; from: string; to: string; status: string }
interface Composition { id: string; composite: string; parts: string[]; how: string; strength: string; status: string }
interface Correspondence { id: string; from: string; to: string; to_kept: boolean; kind: string; title: string; status: string }
interface Outside { id: string; name: string; from: string }
interface Graph {
  nodes: TNode[];
  ideas?: Idea[];
  structures?: Structure[];
  edges: Edge[];
  compositions?: Composition[];
  correspondences?: Correspondence[];
  outside?: Outside[];
}

type Box = { id: string; band: "taught" | "idea" | "structure" | "outside"; lines: string[]; sub: string; w: number; h: number };
type Line = { id: string; from: string; to: string; kind: string; status: string; says: string };

const KIND_WORDS: Record<string, string> = {
  instance_of: "an instance of",
  abstracts_to: "is an instance of the structure",
  needs: "needs",
  same_idea: "the same idea",
  case_of: "a case of",
  part_of: "a part of",
  corresponds: "corresponds to",
};

/** A title in lines of about `n` characters, at most two, the second cut short with an ellipsis. */
function wrap(text: string, n: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > n && cur) {
      lines.push(cur);
      cur = w;
    } else cur = (cur + " " + w).trim();
  }
  if (cur) lines.push(cur);
  if (lines.length > 2) return [lines[0], lines[1].slice(0, n - 1) + "…"];
  return lines;
}

function drawn(g: Graph, source: string): { boxes: Box[]; lines: Line[] } {
  const nodes = g.nodes.filter((n) => !source || n.source === source);
  const ids = new Set(nodes.map((n) => n.id));
  const boxes: Box[] = nodes.map((n) => ({ id: n.id, band: "taught", lines: wrap(n.title, 26), sub: `${n.source} · ${n.unit}`, w: 210, h: 58 }));
  // An idea is drawn only when it joins two taught nodes or more: alone it would repeat its node.
  const ideas = (g.ideas ?? []).filter((i) => i.members.filter((m) => ids.has(m)).length >= 2);
  const shownIdea = new Set(ideas.map((i) => i.id));
  for (const i of ideas) boxes.push({ id: i.id, band: "idea", lines: wrap(i.title, 24), sub: `one idea, ${i.members.length} taught`, w: 190, h: 50 });
  const ideaOf = new Map<string, string[]>();
  for (const i of g.ideas ?? []) ideaOf.set(i.id, i.members.filter((m) => ids.has(m)));
  // Where an idea is not drawn, its links start at its one taught node.
  const ends = (idea: string): string[] => (shownIdea.has(idea) ? [idea] : ideaOf.get(idea) ?? []);
  const lines: Line[] = [];
  const add = (from: string, to: string, kind: string, status: string, says = "") =>
    lines.push({ id: `${kind}:${from}>${to}:${lines.length}`, from, to, kind, status, says });
  const structs = new Set<string>();
  for (const e of g.edges) {
    if (e.kind === "instance_of" && shownIdea.has(e.to) && ids.has(e.from)) add(e.from, e.to, e.kind, e.status);
    if (e.kind === "abstracts_to") for (const f of ends(e.from)) {
      structs.add(e.to);
      add(f, e.to, e.kind, e.status);
    }
    if (e.kind === "case_of") for (const a of ends(e.from)) for (const b of ends(e.to)) add(a, b, e.kind, e.status);
    if (e.kind === "needs" && ids.has(e.from) && ids.has(e.to)) add(e.from, e.to, e.kind, e.status);
  }
  for (const s of g.structures ?? []) if (structs.has(s.id)) boxes.push({ id: s.id, band: "structure", lines: [s.name], sub: s.says, w: 200, h: 62 });
  for (const c of g.compositions ?? []) for (const p of c.parts) if (ids.has(p) && ids.has(c.composite)) add(p, c.composite, "part_of", c.status, c.how);
  const outs = new Map((g.outside ?? []).map((o) => [o.id, o]));
  for (const c of g.correspondences ?? []) {
    if (!ids.has(c.from)) continue;
    if (c.to_kept && ids.has(c.to)) add(c.from, c.to, "corresponds", c.status, `${c.kind}: ${c.title}`);
    else if (!c.to_kept && outs.has(c.to)) {
      if (!boxes.some((b) => b.id === c.to)) boxes.push({ id: c.to, band: "outside", lines: wrap(outs.get(c.to)!.name, 24), sub: outs.get(c.to)!.from === "mathlib" ? "in Mathlib" : "outside what was taught", w: 200, h: 50 });
      add(c.from, c.to, "corresponds", c.status, `${c.kind}: ${c.title}`);
    }
  }
  return { boxes, lines };
}

const BAND: Record<Box["band"], string> = { taught: "0", idea: "1", structure: "2", outside: "2" };

export function GraphView() {
  const [g, setG] = useState<Graph | null>(null);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [placed, setPlaced] = useState<ElkPlaced | null>(null);
  const [building, setBuilding] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = (await fetch("/api/graph", { cache: "no-store" }).then((r) => r.json())) as { graph: Graph | null; stale: boolean; error?: string };
      if (d.error) setError(d.error);
      setG(d.graph);
      setStale(d.stale);
    } catch (e) {
      setError(String(e));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const { boxes, lines } = useMemo(() => (g ? drawn(g, source) : { boxes: [], lines: [] }), [g, source]);

  useEffect(() => {
    if (!boxes.length) {
      setPlaced(null);
      return;
    }
    let dead = false;
    void elkLayout(
      boxes.map((b) => ({ id: b.id, width: b.w, height: b.h, layoutOptions: { "elk.partitioning.partition": BAND[b.band] } })),
      lines.map((l) => ({ id: l.id, from: l.from, to: l.to })),
      { "elk.direction": "UP", "elk.partitioning.activate": "true", "elk.aspectRatio": "2.2", "elk.layered.spacing.nodeNodeBetweenLayers": "90" },
    ).then((p) => {
      if (!dead) setPlaced(p);
    });
    return () => {
      dead = true;
    };
  }, [boxes, lines]);

  const build = async () => {
    setBuilding(true);
    setError(null);
    try {
      const r = await fetch("/api/graph", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "build" }) });
      const d = (await r.json()) as { error?: string };
      if (!r.ok) setError(d.error ?? "the graph could not be built");
      await load();
    } finally {
      setBuilding(false);
    }
  };

  const sources = useMemo(() => [...new Set((g?.nodes ?? []).map((n) => n.source))].sort(), [g]);
  const box = (id: string) => boxes.find((b) => b.id === id);
  const near = picked ? new Set(lines.filter((l) => l.from === picked || l.to === picked).flatMap((l) => [l.from, l.to])) : null;

  return (
    <section className="gv" aria-label="The knowledge graph">
      <div className="gv-bar">
        <label>
          <span>Source</span>
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">every source</option>
            {sources.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <span className="gv-count">
          {g ? `${g.nodes.length} taught · ${(g.ideas ?? []).filter((i) => i.members.length > 1).length} joined ideas · ${(g.structures ?? []).length} structures · ${(g.correspondences ?? []).length} correspondences` : ""}
        </span>
        {(stale || !g) && (
          <button type="button" className="fn-btn" disabled={building} onClick={() => void build()}>
            {building ? "Building…" : g ? "Rebuild: something was kept since" : "Build the graph"}
          </button>
        )}
      </div>
      <p className="gv-key">
        <span><i className="k-proved" /> proved</span>
        <span><i className="k-checked" /> checked</span>
        <span><i className="k-proposed" /> proposed</span>
        <span className="gv-key-sep" />
        {Object.entries({ abstracts_to: "structure", instance_of: "idea", needs: "needs", same_idea: "same idea", case_of: "case of", part_of: "part of", corresponds: "corresponds" }).map(([k, w]) => (
          <span key={k}><i className={`kk-${k}`} /> {w}</span>
        ))}
      </p>
      {error && <p className="gv-err">{error}</p>}
      {!g && !error && <p className="gv-note">No graph yet: build it from what you kept.</p>}
      {g && placed && (
        <div className="gv-stage">
          <svg className="gv-svg" width={placed.width} height={placed.height} viewBox={`0 0 ${placed.width} ${placed.height}`} role="img" aria-label="Taught nodes, ideas and structures, linked">
            {lines.map((l) => {
              const r = placed.edges.get(l.id);
              if (!r) return null;
              const dim = near && !(near.has(l.from) && near.has(l.to) && (l.from === picked || l.to === picked));
              return (
                <path key={l.id} d={routePath(r.points)} className={`gv-line kk-${l.kind} s-${l.status}${dim ? " dim" : ""}`}>
                  <title>{`${box(l.from)?.lines.join(" ") ?? l.from} ${KIND_WORDS[l.kind] ?? l.kind} ${box(l.to)?.lines.join(" ") ?? l.to} (${l.status})${l.says ? `: ${l.says}` : ""}`}</title>
                </path>
              );
            })}
            {boxes.map((b) => {
              const p = placed.nodes.get(b.id);
              if (!p) return null;
              const dim = near && !near.has(b.id);
              return (
                <g key={b.id} transform={`translate(${p.x},${p.y})`} className={`gv-box b-${b.band}${picked === b.id ? " on" : ""}${dim ? " dim" : ""}`} onClick={() => setPicked(picked === b.id ? null : b.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setPicked(picked === b.id ? null : b.id)}>
                  <rect width={b.w} height={b.h} />
                  {b.lines.map((t, k) => (
                    <text key={k} x={10} y={18 + k * 16} className="t">
                      {t}
                    </text>
                  ))}
                  <text x={10} y={b.h - 9} className="s">
                    {b.sub.length > 29 ? b.sub.slice(0, 28) + "…" : b.sub}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
      {g && picked && <Picked g={g} id={picked} lines={lines} />}
      {g && <ToDecide onDecided={load} />}
    </section>
  );
}

/**
 * What waits for the learner's say: a model's decision that two taught nodes are one idea (or one a
 * case of the other), a pair close enough that no one has decided, a composition a model proposed.
 * The graph uses a model's decision marked proposed; a say makes it the learner's, checked.
 */
function ToDecide({ onDecided }: { onDecided: () => Promise<void> }) {
  const [p, setP] = useState<Pending | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const read = useCallback(async () => {
    const d = (await fetch("/api/graph/review", { cache: "no-store" }).then((r) => r.json())) as Pending & { error?: string };
    if (d.error) setError(d.error);
    else setP(d);
  }, []);
  useEffect(() => void read(), [read]);

  const say = async (key: string, body: object) => {
    setBusy(key);
    setError(null);
    try {
      const r = await fetch("/api/graph/review", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const d = (await r.json()) as { error?: string };
      if (!r.ok) setError(d.error ?? "the say was not recorded");
      await Promise.all([read(), onDecided()]);
    } finally {
      setBusy(null);
    }
  };

  if (!p) return error ? <p className="gv-err">{error}</p> : null;
  const pair = (a: Pending["undecided"][number]["a"], b: Pending["undecided"][number]["b"]) => (
    <span className="gv-pair">
      <b>{a.title}</b> <small>{a.source}</small> and <b>{b.title}</b> <small>{b.source}</small>
    </span>
  );
  const idButtons = (key: string, a: string, b: string, aTitle: string, bTitle: string) => (
    <span className="gv-say">
      <button type="button" className="fn-btn" disabled={!!busy} onClick={() => void say(key, { kind: "identity", a, b, verdict: "same" })}>One idea</button>
      <button type="button" className="fn-btn" disabled={!!busy} onClick={() => void say(key, { kind: "identity", a, b, verdict: "case_of", general: b })} title={`${aTitle} is a case of ${bTitle}`}>Case of the second</button>
      <button type="button" className="fn-btn" disabled={!!busy} onClick={() => void say(key, { kind: "identity", a, b, verdict: "case_of", general: a })} title={`${bTitle} is a case of ${aTitle}`}>Case of the first</button>
      <button type="button" className="fn-btn" disabled={!!busy} onClick={() => void say(key, { kind: "identity", a, b, verdict: "different" })}>Different</button>
    </span>
  );
  return (
    <section className="gv-decide" aria-label="To decide">
      <h3>To decide {p.count ? `(${p.count})` : ""}</h3>
      {error && <p className="gv-err">{error}</p>}
      {p.count === 0 && <p className="gv-note">Nothing waits for you: no model has proposed an idea joined or a composition you have not decided.</p>}
      <ul>
        {p.identities.map((d) => {
          const key = `i:${d.a.id}:${d.b.id}`;
          const said = d.verdict === "same" ? "one idea" : d.verdict === "different" ? "different" : `a case of ${d.general === d.a.id ? d.a.title : d.b.title}`;
          return (
            <li key={key} className={busy === key ? "busy" : ""}>
              {pair(d.a, d.b)}
              <p className="gv-why">A model ({d.by.replace(/^model:/, "")}) says {said}: {d.reason}</p>
              {idButtons(key, d.a.id, d.b.id, d.a.title, d.b.title)}
            </li>
          );
        })}
        {p.undecided.map((d) => {
          const key = `u:${d.a.id}:${d.b.id}`;
          return (
            <li key={key} className={busy === key ? "busy" : ""}>
              {pair(d.a, d.b)}
              <p className="gv-why">
                Close, and no one has decided:{d.why.signature ? " the same form" : ""}
                {d.why.signature && d.why.cosine ? "," : ""}
                {d.why.cosine ? ` meaning ${d.why.cosine}` : ""}.
              </p>
              {idButtons(key, d.a.id, d.b.id, d.a.title, d.b.title)}
            </li>
          );
        })}
        {p.compositions.map((c) => {
          const key = `c:${c.composite.id}`;
          const body = { kind: "composition", composite: c.composite.id, parts: c.parts.map((x) => x.id) };
          return (
            <li key={key} className={busy === key ? "busy" : ""}>
              <span className="gv-pair">
                <b>{c.composite.title}</b> made from {c.parts.map((x, k) => <span key={x.id}>{k ? " and " : ""}<b>{x.title}</b></span>)}
              </span>
              <p className="gv-why">A model ({c.by.replace(/^model:/, "")}) says: {c.how}</p>
              <span className="gv-say">
                <button type="button" className="fn-btn" disabled={!!busy} onClick={() => void say(key, { ...body, verdict: "keep" })}>Keep</button>
                <button type="button" className="fn-btn" disabled={!!busy} onClick={() => void say(key, { ...body, verdict: "reject" })}>Reject</button>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Picked({ g, id, lines }: { g: Graph; id: string; lines: Line[] }) {
  const t = g.nodes.find((n) => n.id === id);
  const s = (g.structures ?? []).find((x) => x.id === id);
  const i = (g.ideas ?? []).find((x) => x.id === id);
  const name = (x: string) => g.nodes.find((n) => n.id === x)?.title ?? (g.structures ?? []).find((y) => y.id === x)?.name ?? (g.ideas ?? []).find((y) => y.id === x)?.title ?? (g.outside ?? []).find((y) => y.id === x)?.name ?? x;
  const mine = lines.filter((l) => l.from === id || l.to === id);
  return (
    <aside className="gv-picked">
      {t && (
        <>
          <p className="gv-k">taught · {t.source} · {t.unit}{t.kept ? ` · kept ${t.kept}` : ""}{t.check?.status ? ` · ${t.check.checker} ${t.check.status}` : ""}</p>
          <h3>{t.title}</h3>
          <q>{t.taught}</q>
          <p className="gv-stmt">
            <Maths text={t.statement} />
          </p>
          <a href={`/books/${t.source}?ch=tutor&unit=${t.unit}`}>Open its sitting</a>
        </>
      )}
      {s && (
        <>
          <p className="gv-k">structure</p>
          <h3>{s.name}</h3>
          <p>{s.says}</p>
        </>
      )}
      {i && (
        <>
          <p className="gv-k">idea · taught {i.members.length} times, in {i.sources.join(", ")}</p>
          <h3>{i.title}</h3>
        </>
      )}
      {mine.length > 0 && (
        <ul className="gv-links">
          {mine.map((l) => (
            <li key={l.id}>
              {l.from === id ? `${KIND_WORDS[l.kind] ?? l.kind} ${name(l.to)}` : `${name(l.from)} ${KIND_WORDS[l.kind] ?? l.kind} this`} <span>({l.status})</span>
              {l.says ? <em> {l.says}</em> : null}
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
