"use client";

/**
 * The circuit: what a file depends on and what depends on it, drawn as a board (`lib/circuit.ts`).
 * The picked file is in the middle; to its left what it uses (its imports, the scripts it runs, the
 * prompts it reads), to its right what uses it, followed column by column until every chain reaches
 * a page on screen. Wires carry the colour of what passes along them: yellow an import, blue a web
 * file running a pipeline script, green a module reading a prompt. A file re-centres the board; the
 * middle one opens in the editor.
 */
import { useEffect, useMemo, useState } from "react";

import { around, onScreen, type CEdge, type Circuit as Graph } from "@/lib/circuit-shape";

import { SHOW_CIRCUIT } from "@/components/machine/events";

const COLW = 220;
const GAP = 84;
const BOXH = 42;
const VGAP = 10;
const TOP = 26;

let cache: Promise<Graph> | null = null;
function load(): Promise<Graph> {
  cache ??= fetch("/api/machine/circuit", { cache: "no-store" })
    .then((r) => r.json())
    .then((d: Graph & { error?: string }) => {
      if (d.error) throw new Error(d.error);
      return d;
    });
  cache.catch(() => (cache = null));
  return cache;
}

const short = (p: string) =>
  p.replace(/^apps\/web\/src\//, "").replace(/^services\/ingest\/pipeline\//, "pipeline/").replace(/^packages\/tutor\/config\/harness\//, "harness/");
const WIRE: Record<CEdge["kind"], string> = { import: "imp", runs: "run", reads: "rd" };

export function Circuit({ focus, onFocus, onOpen }: { focus: string | null; onFocus: (p: string) => void; onOpen: (p: string) => void }) {
  const [g, setG] = useState<Graph | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [hot, setHot] = useState<string | null>(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    load()
      .then(setG)
      .catch((e) => setErr(String(e)));
  }, []);

  const kinds = useMemo(() => new Map(g?.files.map((f) => [f.path, f.kind]) ?? []), [g]);
  const here = focus && kinds.has(focus) ? focus : null;
  const n = useMemo(() => (g && here ? around(g, here) : null), [g, here]);

  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!g || t.length < 2) return [];
    return g.files.filter((f) => f.path.toLowerCase().includes(t)).slice(0, 12);
  }, [g, q]);

  // Columns left to right: farthest dependency ... the focus ... farthest dependent.
  const cols = n ? [...[...n.uses].reverse(), [n.focus], ...n.usedBy] : [];
  const more = n ? [...[...n.moreUses].reverse(), 0, ...n.moreUsedBy] : [];
  const tallest = Math.max(1, ...cols.map((c, i) => c.length + (more[i] ? 1 : 0)));
  const H = TOP + tallest * (BOXH + VGAP) + 20;
  const W = Math.max(1, cols.length) * (COLW + GAP);
  const at = new Map<string, { x: number; y: number; col: number }>();
  cols.forEach((c, ci) => {
    const h = (c.length + (more[ci] ? 1 : 0)) * (BOXH + VGAP);
    const y0 = TOP + (tallest * (BOXH + VGAP) - h) / 2;
    c.forEach((p, i) => at.set(p, { x: ci * (COLW + GAP) + 10, y: y0 + i * (BOXH + VGAP), col: ci }));
  });
  const focusCol = n ? n.uses.length : 0;

  return (
    <div className="mc-circ">
      <div className="mc-circ-head">
        <div className="mc-find">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a file to centre on…" aria-label="Find a file" />
          {matches.length > 0 && (
            <ul>
              {matches.map((f) => (
                <li key={f.path}>
                  <button
                    type="button"
                    onClick={() => {
                      onFocus(f.path);
                      setQ("");
                    }}
                  >
                    <i className={f.kind === "prompt" ? "pp" : "pc"} />
                    {short(f.path)}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <span className="legend">
          <span><i className="imp" />imports</span>
          <span><i className="run" />runs a script</span>
          <span><i className="rd" />reads a prompt</span>
          <span><i className="scr" />on screen</span>
        </span>
        {g && (
          <span className="count">
            {g.summary.files} files · {g.summary.edges} links
          </span>
        )}
      </div>

      {err && <p className="mc-note">Could not build the circuit: {err}</p>}
      {!g && !err && <p className="mc-note">tracing the circuit (it reads every file once, about five seconds)…</p>}
      {g && !here && <p className="mc-note">Pick a file to centre on: find one above, open one from the explorer, or use Inspect.</p>}

      {n && (
        <>
          <p className="mc-circ-lede">
            <span>← what it uses</span>
            <b>{short(n.focus)}</b>
            <button type="button" className="mc-btn" onClick={() => onOpen(n.focus)}>
              Open in the editor
            </button>
            <span>what uses it, up to the screen →</span>
          </p>
          <div className="mc-circ-board">
            <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`The circuit around ${n.focus}`}>
              {cols.map((_, ci) => (
                <text key={`h${ci}`} className="colh" x={ci * (COLW + GAP) + 10} y={14}>
                  {ci < focusCol ? (focusCol - ci === 1 ? "it uses" : "which use") : ci === focusCol ? "the file" : ci - focusCol === 1 ? "used by" : "then by"}
                </text>
              ))}
              {n.edges.map((e, i) => {
                // A dependency sits left of what depends on it: the wire runs from `to` to `from`.
                const a = at.get(e.to);
                const b = at.get(e.from);
                if (!a || !b || a.col >= b.col) return null;
                const x1 = a.x + COLW, y1 = a.y + BOXH / 2, x2 = b.x, y2 = b.y + BOXH / 2;
                const mx = (x1 + x2) / 2;
                const lit = hot === e.from || hot === e.to;
                return (
                  <path key={i} className={`w ${WIRE[e.kind]}${lit ? " lit" : ""}${hot && !lit ? " dim" : ""}`} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`}>
                    <title>
                      {short(e.from)} {e.kind === "import" ? "imports" : e.kind === "runs" ? "runs" : "reads"} {short(e.to)}
                      {e.names.length ? `: ${e.names.slice(0, 8).join(", ")}` : ""}
                    </title>
                  </path>
                );
              })}
              {[...at.entries()].map(([p, { x, y }]) => {
                const kind = kinds.get(p);
                const isFocus = p === n.focus;
                const parts = short(p).split("/");
                return (
                  <g
                    key={p}
                    className={`b${isFocus ? " focus" : ""}${onScreen(p) ? " screen" : ""}${hot === p ? " hot" : ""}`}
                    transform={`translate(${x},${y})`}
                    onMouseEnter={() => setHot(p)}
                    onMouseLeave={() => setHot(null)}
                    onClick={() => (isFocus ? onOpen(p) : onFocus(p))}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(ev) => ev.key === "Enter" && (isFocus ? onOpen(p) : onFocus(p))}
                  >
                    <title>{p}</title>
                    <rect width={COLW} height={BOXH} rx={3} />
                    <rect className={kind === "prompt" ? "bar pp" : "bar pc"} width={5} height={BOXH} rx={2} />
                    <text className="nm" x={14} y={18}>
                      {parts[parts.length - 1].slice(0, 28)}
                    </text>
                    <text className="dr" x={14} y={33}>
                      {(onScreen(p) ? "on screen · " : "") + parts.slice(0, -1).join("/").slice(-30)}
                    </text>
                  </g>
                );
              })}
              {cols.map((c, ci) =>
                more[ci] ? (
                  <text key={`m${ci}`} className="more" x={ci * (COLW + GAP) + 14} y={(at.get(c[c.length - 1])?.y ?? 0) + BOXH + VGAP + 16}>
                    and {more[ci]} more
                  </text>
                ) : null,
              )}
            </svg>
          </div>
        </>
      )}
    </div>
  );
}
