"use client";

/**
 * The pictures a story scene and a tutor's turn share: a formula becoming the next, boxes and arrows
 * revealed in order, a small table of real values, a sentence held large. `step` is how far along the
 * reveal is: a story moves it with its sentences, a turn with the learner's own key or click.
 */
import katex from "katex";
import { useMemo } from "react";

import { Maths } from "@/components/b/Maths";
import { diagramLevels, stepOf, type Visual } from "@/lib/storytypes";

const tex = (s: string, display = true) => ({ __html: katex.renderToString(s, { throwOnError: false, displayMode: display }) });

export function Equation({ v, step }: { v: Extract<Visual, { kind: "equation" }>; step: number }) {
  const k = stepOf(step, v.steps.length);
  return (
    <div className="fb-st-eq">
      {v.steps.slice(0, k + 1).map((s, i) => (
        <div key={i} className={`fb-st-eq-step${i === k ? " now" : ""}`}>
          <div dangerouslySetInnerHTML={tex(s.tex)} />
          {s.note && (
            <p className="fb-st-note">
              <Maths text={s.note} />
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

/** Boxes in columns by how far along the arrows they are, revealed in the order named. */
export function Diagram({ v, step, sentences }: { v: Extract<Visual, { kind: "diagram" }>; step: number; sentences: number }) {
  const { level, back } = useMemo(() => diagramLevels(v), [v]);
  const shown = Math.max(1, Math.ceil(((Math.max(0, step) + 1) / Math.max(1, sentences)) * v.nodes.length));
  const visible = new Set(v.nodes.slice(0, shown).map((n) => n.id));
  const cols = new Map<number, string[]>();
  for (const n of v.nodes) cols.set(level.get(n.id) ?? 0, [...(cols.get(level.get(n.id) ?? 0) ?? []), n.id]);
  const down = v.direction === "down";
  // Arrows that carry words get room for them between the boxes they join.
  const labelled = v.edges.some((e) => e.label);
  // A label is as wide as the gap it sits in, wrapping onto a second line, so no box covers it.
  const W = 170, H = 54, GX = labelled ? 140 : 70, GY = labelled ? 44 : 26, LW = labelled ? GX - 8 : 0;
  const pos = new Map<string, { x: number; y: number }>();
  for (const [c, ids] of cols) ids.forEach((id, r) => pos.set(id, down ? { x: r * (W + GX), y: c * (H + GY + 30) } : { x: c * (W + GX), y: r * (H + GY) }));
  const maxX = Math.max(...[...pos.values()].map((p) => p.x)) + W;
  const maxY = Math.max(...[...pos.values()].map((p) => p.y)) + H;
  // Room for the arcs of arrows that go back: above the row, or left of the column.
  const loop = back.size ? 80 : 0;
  const top = (labelled ? -40 : -10) - (down ? 0 : loop);
  const left = -10 - (down ? loop : 0);
  return (
    <svg
      className="fb-st-diagram"
      viewBox={`${left} ${top} ${maxX + 10 - left} ${maxY + 10 - top}`}
      role="img"
      aria-label={v.nodes.map((n) => n.label.replace(/\$/g, "")).join(", ")}
    >
      <defs>
        <marker id="fb-st-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0,0 L10,5 L0,10 z" className="fb-st-arrowhead" />
        </marker>
      </defs>
      {v.edges.map((e, i) => {
        const a = pos.get(e.from), b = pos.get(e.to);
        if (!a || !b || !visible.has(e.from) || !visible.has(e.to)) return null;
        if (back.has(i)) {
          // Back to an earlier box: an arc over the row (or beside the column), closing the loop.
          const x1 = down ? a.x : a.x + W / 2, y1 = down ? a.y + H / 2 : a.y;
          const x2 = down ? b.x : b.x + W / 2, y2 = down ? b.y + H / 2 : b.y;
          const lift = 70;
          return (
            <g key={i} className="fb-st-edge back">
              <path
                d={down ? `M${x1},${y1} C${x1 - lift},${y1} ${x2 - lift},${y2} ${x2},${y2}` : `M${x1},${y1} C${x1},${y1 - lift} ${x2},${y2 - lift} ${x2},${y2}`}
                markerEnd="url(#fb-st-head)"
              />
              {e.label && (
                <foreignObject x={down ? Math.min(x1, x2) - lift - LW / 2 : (x1 + x2) / 2 - LW / 2} y={down ? (y1 + y2) / 2 - 15 : Math.min(y1, y2) - lift + 4} width={LW} height={32}>
                  <div className="fb-st-edge-label">
                    <Maths text={e.label} />
                  </div>
                </foreignObject>
              )}
            </g>
          );
        }
        const x1 = down ? a.x + W / 2 : a.x + W, y1 = down ? a.y + H : a.y + H / 2;
        const x2 = down ? b.x + W / 2 : b.x, y2 = down ? b.y : b.y + H / 2;
        return (
          <g key={i} className="fb-st-edge">
            <path
              d={`M${x1},${y1} C${down ? x1 : (x1 + x2) / 2},${down ? (y1 + y2) / 2 : y1} ${down ? x2 : (x1 + x2) / 2},${down ? (y1 + y2) / 2 : y2} ${x2},${y2}`}
              markerEnd="url(#fb-st-head)"
            />
            {e.label && (
              <foreignObject x={(x1 + x2) / 2 - LW / 2} y={down ? (y1 + y2) / 2 - 15 : Math.min(y1, y2) - 36} width={LW} height={32}>
                <div className="fb-st-edge-label">
                  <Maths text={e.label} />
                </div>
              </foreignObject>
            )}
          </g>
        );
      })}
      {v.nodes.map((n) => {
        const p = pos.get(n.id)!;
        return (
          <g key={n.id} className={`fb-st-node${visible.has(n.id) ? " on" : ""}`} transform={`translate(${p.x},${p.y})`}>
            <rect width={W} height={H} />
            <foreignObject width={W} height={H}>
              <div className="fb-st-node-label">
                <Maths text={n.label} />
              </div>
            </foreignObject>
          </g>
        );
      })}
    </svg>
  );
}

export function Statement({ v }: { v: Extract<Visual, { kind: "statement" }> }) {
  return (
    <p className="fb-st-statement">
      <Maths text={v.text} />
    </p>
  );
}

/** A small table of real values; `shown` rows of it, all when left out. */
export function Numbers({ v, shown }: { v: Extract<Visual, { kind: "numbers" }>; shown?: number }) {
  const rows = shown === undefined ? v.rows : v.rows.slice(0, Math.max(1, shown));
  return (
    <table className="fb-st-numbers">
      {v.illustration && <caption>worked by hand to illustrate: not checked by Lean</caption>}
      <thead>
        <tr>
          {v.columns.map((c, i) => (
            <th key={i}>
              <Maths text={c} />
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (
              <td key={j}>
                <Maths text={c} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
