"use client";

/**
 * The machine's home tab: the lineage of every part it can change (`lib/lineage.ts`, served by
 * `/api/machine/lineage`). The agent's own harness is the first line, a version for each commit to
 * its files; then each task's workflow, a version for each one git saw registered, placed by the
 * score it earned on one comparison set. The white line is what was kept, up to the version in use;
 * dashed branches were tried and not kept; red rings are candidates a change probed; a red dashed bud
 * is a change still in flight. A version opens a card with where it came from and every run that
 * measured it; a run opens in the Sandbox tab.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { LNode, LTask } from "@/lib/lineage";

import { OPEN_RUN } from "@/components/machine/events";

interface Reply {
  tasks: LTask[];
  change: { id: string; state: string; prompt: string; preview: boolean } | null;
  error?: string;
}

/** The width a line is drawn at when its pane cannot be measured yet. */
const W0 = 860;
const X0 = 84;
const TOP = 34;

const day = (iso: string) => iso.slice(5, 10);

/** What a node is called on its line: a version's name, a candidate's letter, a bud's change. */
function nameOf(n: LNode): string {
  if (n.kind === "version") return n.version;
  const who = n.change?.candidate ? n.change.candidate.toUpperCase() : "change";
  return n.kind === "bud" ? `${who} …` : `cand ${who}`;
}

function Line({ t, pick, picked, W: room = W0 }: { t: LTask; pick: (n: LNode) => void; picked: string | null; W?: number }) {
  // The pane's width, or more when the line has many versions: drawn at 1:1, never scaled, and the
  // section scrolls sideways when it is wider than the pane.
  const W = Math.max(room, X0 + 70 + Math.max(0, t.nodes.length - 1) * 58);
  const scored = t.nodes.filter((n) => n.score !== null).map((n) => n.score!);
  // A line with no scores is drawn flat: its versions are dated, not measured.
  const H = scored.length ? 190 : 0;
  const lo = scored.length ? Math.max(0, Math.floor((Math.min(...scored) - 0.05) * 10) / 10) : 0;
  const hi = scored.length ? Math.min(1, Math.ceil((Math.max(...scored) + 0.02) * 10) / 10) : 1;
  const dx = Math.min(110, (W - X0 - 70) / Math.max(1, t.nodes.length - 1));
  const base = TOP + H + (H ? 22 : 0);
  const y = (s: number | null) => (s === null || !H ? base : TOP + (1 - (s - lo) / Math.max(0.01, hi - lo)) * H);
  const pos = new Map(t.nodes.map((n, i) => [n.version, { x: X0 + i * dx, y: y(n.score) }]));
  const ticks: number[] = [];
  if (H) for (let v = lo; v <= hi + 1e-9; v += hi - lo > 0.3 ? 0.1 : 0.05) ticks.push(Math.round(v * 100) / 100);

  return (
    <svg viewBox={`0 0 ${W} ${base + 44}`} width={W} height={base + 44} className="mc-lin-svg" role="img" aria-label={`${t.label}: versions${H ? " and their scores" : ""}`}>
      {ticks.map((v) => (
        <g key={v} className="ax">
          <line x1={X0 - 20} x2={W - 10} y1={y(v)} y2={y(v)} />
          <text x={X0 - 26} y={y(v) + 4} textAnchor="end">
            {v.toFixed(2)}
          </text>
        </g>
      ))}
      {t.nodes.some((n) => n.score === null) && (
        <text className="base" x={X0 - 26} y={base + 4} textAnchor="end">
          {t.kind === "harness" ? "commits" : H ? "not run" : "never run"}
        </text>
      )}
      {t.nodes.map((n) => {
        if (!n.parent || !pos.has(n.parent)) return null;
        const a = pos.get(n.parent)!;
        const b = pos.get(n.version)!;
        const mx = (a.x + b.x) / 2;
        const cls = ["e", n.kept ? "kept" : "", n.kind !== "version" ? n.kind : ""].join(" ");
        return <path key={`e-${n.version}`} className={cls} d={`M${a.x},${a.y} C${mx},${a.y} ${mx},${b.y} ${b.x},${b.y}`} />;
      })}
      {t.nodes.map((n) => {
        const p = pos.get(n.version)!;
        const cls = ["n", n.kind, n.kept ? "kept" : "", n.inUse ? "use" : "", n.score === null ? "none" : "", picked === n.version ? "on" : ""].join(" ");
        const score = n.score ?? n.offSet?.score ?? null;
        return (
          <g key={n.version} className={cls} transform={`translate(${p.x},${p.y})`} onClick={() => pick(n)} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && pick(n)}>
            {n.kind === "bud" ? <path d="M0,-9 C8,-9 9,-2 9,2 C9,8 4,10 0,10 C-4,10 -9,8 -9,2 C-9,-2 -8,-9 0,-9 Z" /> : <circle r={n.inUse ? 9 : 7} />}
            <text y={-14} textAnchor="middle">
              {nameOf(n)}
              {n.inUse ? " · in use" : ""}
            </text>
            {score !== null && (
              <text className="s" y={22} textAnchor="middle">
                {score.toFixed(3)}
                {n.offSet ? "*" : ""}
              </text>
            )}
            {n.born && (
              <text className="d" y={score !== null ? 35 : 22} textAnchor="middle">
                {day(n.born.date)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function Card({ t, n }: { t: LTask; n: LNode }) {
  const tag = n.inUse ? (
    <span className="use">in use</span>
  ) : n.kind === "bud" ? (
    <span className="bud">in flight</span>
  ) : n.kind === "candidate" ? (
    <span className="cand">candidate, not in use</span>
  ) : n.kept ? (
    <span>kept</span>
  ) : (
    <span>not kept</span>
  );
  return (
    <>
      <h4>
        {t.kind === "harness" ? "harness" : t.task} {nameOf(n)}
        {tag}
      </h4>
      {n.parent && <p className="from">grew from {n.parent}</p>}
      {n.born && (
        <p className="mc-lin-born">
          {t.kind === "harness" ? "committed" : "registered"} {n.born.date.slice(0, 16).replace("T", " ")} in <b>{n.born.hash}</b>
          <br />
          {n.born.subject}
        </p>
      )}
      {!n.born && n.kind === "version" && <p className="mc-lin-born">Not in git yet: registered in the working copy only.</p>}
      {n.change && (
        <p className="mc-lin-born">
          change <b>{n.change.id}</b>
          {n.change.candidate ? `, candidate ${n.change.candidate.toUpperCase()}` : ""}
          {n.change.state ? ` · ${n.change.state}` : ""}
        </p>
      )}
      {(t.kind !== "harness" || n.kind === "bud") && <p>{n.kind === "bud" ? `Asked: ${n.about}` : n.about}</p>}
      {n.offSet && (
        <p className="mc-lin-born">
          Scored {n.offSet.score === null ? "–" : n.offSet.score.toFixed(3)} on {n.offSet.set}, not this line&apos;s set ({t.set}), so it is not placed by its score.
        </p>
      )}
      {n.components && (
        <>
          <h5>What it changed</h5>
          <ul className="mc-lin-files">
            {n.components.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <h5>{n.under?.length ? `Changes made under it (${n.under.length})` : "No change was made under it"}</h5>
          <ul className="mc-lin-files">
            {n.under?.map((c) => (
              <li key={c.id} title={c.prompt}>
                <b>{c.id}</b> {c.state} · {c.prompt.slice(0, 70)}
                {c.prompt.length > 70 ? "…" : ""}
              </li>
            ))}
          </ul>
        </>
      )}
      {t.kind === "workflow" && (
        <>
          <h5>{n.runs.length ? `Runs (${n.runs.length})` : n.kind === "bud" ? "Not probed yet" : "Never run"}</h5>
          <ul>
            {n.runs.map((r) => {
              const s = r.summary?.[t.metric.key];
              return (
                <li key={r.id}>
                  <button type="button" onClick={() => window.dispatchEvent(new CustomEvent(OPEN_RUN, { detail: r.id }))} title="Open this run in the Sandbox">
                    <b>{typeof s === "number" ? s.toFixed(3) : "–"}</b>
                    <span>
                      {r.set} · {r.model} · ${(r.summary?.cost_usd ?? 0).toFixed(2)} · {r.started.slice(0, 10)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </>
  );
}

export function Lineage() {
  const [reply, setReply] = useState<Reply | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ task: string; version: string } | null>(null);
  // Each line is drawn at its pane's own width, so a narrow pane (both side panels open) keeps the
  // labels at their size instead of shrinking the whole drawing.
  const box = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(W0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(240, Math.round(el.clientWidth) - 40)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [reply]);

  const load = useCallback(() => {
    // Development: `?lineage-change=<id>&lineage-touch=a,b` previews a past change's buds.
    const q = new URLSearchParams(window.location.search);
    const fwd = new URLSearchParams();
    for (const [from, to] of [
      ["lineage-change", "change"],
      ["lineage-touch", "touch"],
    ] as const) {
      const v = q.get(from);
      if (v) fwd.set(to, v);
    }
    const qs = fwd.toString();
    return fetch(`/api/machine/lineage${qs ? `?${qs}` : ""}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d: Reply) => {
        if (d.error) setErr(d.error);
        else {
          setErr(null);
          setReply(d);
        }
      })
      .catch((e) => setErr(String(e)));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  // While a change is in flight its buds can open, probe and turn into candidates: look again now and then.
  const live = !!reply?.change && !reply.change.preview;
  useEffect(() => {
    if (!live) return;
    const t = window.setInterval(() => void load(), 15_000);
    return () => window.clearInterval(t);
  }, [live, load]);

  const tasks = useMemo(() => reply?.tasks ?? [], [reply]);
  const drawn = (t: LTask) => t.kind === "harness" || !!t.set || t.nodes.length > 1;
  const lines = tasks.filter(drawn);
  const quiet = tasks.filter((t) => !drawn(t));
  const budLines = tasks.filter((t) => t.nodes.some((n) => n.kind === "bud" || (n.kind === "candidate" && n.change?.state)));
  const pickedTask = picked ? tasks.find((t) => t.task === picked.task) : undefined;
  const pickedNode = picked ? pickedTask?.nodes.find((n) => n.version === picked.version) : undefined;

  return (
    <div className="mc-lin">
      <div className="mc-lin-main" ref={box}>
        <p className="mc-lin-lede">
          <b>Lineage:</b> how each part the machine can change has grown. Every version from git, kept or not, placed by the score it earned in the Sandbox.
          <span className="mc-lin-key">
            <i className="k" /> kept, up to what is in use <i className="t" /> tried, not kept <i className="u" /> in use <i className="c" /> a candidate probed <i className="b" /> a change in flight
          </span>
        </p>
        {err && <p className="mc-note">Could not read the lineage: {err}</p>}
        {!reply && !err && <p className="mc-note">reading git and the Sandbox…</p>}
        {reply?.change && (
          <p className="mc-lin-flight">
            <b>{reply.change.preview ? "Preview of a past change" : "A change in flight"}</b> {reply.change.id} · {reply.change.state}:{" "}
            {budLines.length ? `it grows on ${budLines.map((t) => t.label).join(", ")}.` : "its files touch no line here (no workflow, prompt or harness file)."}
          </p>
        )}
        {lines.map((t) => (
          <section key={t.task} className={t.kind === "harness" ? "mc-lin-harness" : undefined}>
            <h3>
              {t.label}{" "}
              <span>
                {t.kind === "harness"
                  ? "each commit to .agent/ (prompt, guardrails, tool guidance, skills, library) is a version; the newest is in use"
                  : t.set
                    ? `${t.metric.label} on ${t.set}, latest run of each version; dated by the commit that registered it`
                    : "no version run in the Sandbox yet; dated by the commit that registered it"}
              </span>
            </h3>
            <Line W={width} t={t} picked={picked?.task === t.task ? picked.version : null} pick={(node) => setPicked({ task: t.task, version: node.version })} />
          </section>
        ))}
        {quiet.length > 0 && (
          <p className="mc-note">
            One version each, never run in the Sandbox:{" "}
            {quiet.map((t) => `${t.label} (${t.nodes.map((n) => `${n.version}${n.born ? `, ${n.born.date.slice(0, 10)}` : ""}`).join("; ")})`).join("; ")}.
          </p>
        )}
      </div>
      <aside className="mc-lin-card">
        {pickedTask && pickedNode ? <Card t={pickedTask} n={pickedNode} /> : <p className="mc-note">Pick a version to see where it came from and the runs that measured it.</p>}
      </aside>
    </div>
  );
}
