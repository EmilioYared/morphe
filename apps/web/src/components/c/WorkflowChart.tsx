"use client";

/**
 * A workflow's steps as a 1-bit flowchart, with a run's traffic written on them.
 *
 * Model steps, where the local model is asked, are double-bordered; code steps single; the end is
 * filled. Under each step: how many pieces passed through it and, for a model step, how many
 * calls and how long each took; for a code step, how many answers it refused. The chart is what
 * the workflow declares (`workflows/<task>.py`); the numbers are what its trace recorded.
 */
import type { Flow, FlowNode, RunItem } from "@/lib/sandboxtypes";

// A cell and the box in it: a box holds a label of three lines and its numbers of three in the
// stationery's faces.
const CW = 202;
const CH = 146;
const BW = 164;
const BH = 106;

function matches(step: string, node: FlowNode): boolean {
  return (node.match ?? []).some((m) => (m.endsWith(" *") ? step.startsWith(m.slice(0, -1)) : step === m));
}

interface Traffic {
  pieces: number;
  calls: number;
  ms: number;
  refused: number;
}

function traffic(flow: Flow, items: RunItem[]): Record<string, Traffic> {
  const out: Record<string, Traffic> = {};
  for (const n of flow.nodes) {
    const t: Traffic = { pieces: 0, calls: 0, ms: 0, refused: 0 };
    for (const item of items) {
      const steps = (item.trace?.steps ?? []).filter((s) => matches(s.step, n));
      if (n.kind === "end") {
        if (item.score?.usable) t.pieces += 1;
        continue;
      }
      if (steps.length) t.pieces += 1;
      for (const s of steps) {
        if (s.kind === "model") {
          t.calls += 1;
          t.ms += s.ms ?? 0;
        } else if (!s.ok) t.refused += 1;
      }
    }
    out[n.id] = t;
  }
  return out;
}

const box = (n: FlowNode) => ({ x: n.at[0] * CW + (CW - BW) / 2, y: n.at[1] * CH + 14 });

/** An edge as an orthogonal path: straight when the boxes share a row or column, else out of
 *  the side and into the top or bottom. Returns the path and where its label sits. */
function route(a: FlowNode, b: FlowNode): { d: string; lx: number; ly: number } {
  const A = box(a);
  const B = box(b);
  if (a.at[1] === b.at[1]) {
    const y = A.y + BH / 2;
    const [x1, x2] = b.at[0] > a.at[0] ? [A.x + BW, B.x] : [A.x, B.x + BW];
    // The label above the boxes' tops, where a long one crosses no box's words.
    return { d: `M${x1},${y} H${x2}`, lx: (x1 + x2) / 2, ly: A.y - 4 };
  }
  if (a.at[0] === b.at[0]) {
    const x = A.x + BW / 2;
    const [y1, y2] = b.at[1] > a.at[1] ? [A.y + BH, B.y] : [A.y, B.y + BH];
    return { d: `M${x},${y1} V${y2}`, lx: x + 6, ly: (y1 + y2) / 2 + 4 };
  }
  const y1 = A.y + BH / 2;
  const x1 = b.at[0] > a.at[0] ? A.x + BW : A.x;
  const x2 = B.x + BW / 2;
  const y2 = b.at[1] > a.at[1] ? B.y : B.y + BH;
  return { d: `M${x1},${y1} H${x2} V${y2}`, lx: (x1 + x2) / 2, ly: y1 - 6 };
}

/**
 * With no run (`items` null) the chart is the plan: each step says what it is, who does it,
 * and nothing is dimmed as unreached.
 */
export function WorkflowChart({ name, flow, items }: { name: string; flow: Flow; items: RunItem[] | null }) {
  const plan = items === null;
  const cols = Math.max(...flow.nodes.map((n) => n.at[0])) + 1;
  const rows = Math.max(...flow.nodes.map((n) => n.at[1])) + 1;
  const w = cols * CW;
  const h = rows * CH + 8;
  const by = Object.fromEntries(flow.nodes.map((n) => [n.id, n]));
  const t = traffic(flow, items ?? []);
  const total = items?.length ?? 0;
  return (
    <figure className="wf" aria-label={`The steps of ${name}`}>
      <figcaption className="wf-cap">{name}</figcaption>
      <div className="wf-scroll">
        <div className="wf-chart" style={{ width: w, height: h }}>
          <svg className="wf-lines" width={w} height={h} aria-hidden="true">
            <defs>
              <marker id="wf-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto">
                <path d="M0,0 L8,4 L0,8 z" className="wf-head" />
              </marker>
            </defs>
            {flow.edges.map(([from, to, label], i) => {
              if (!by[from] || !by[to]) return null;
              const r = route(by[from], by[to]);
              return (
                <g key={i}>
                  <path d={r.d} className="wf-edge" markerEnd="url(#wf-arrow)" />
                  {label && (
                    <text x={r.lx} y={r.ly} className="wf-elabel" textAnchor="middle">
                      {label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          {flow.nodes.map((n) => {
            const s = t[n.id];
            const { x, y } = box(n);
            const idle = !plan && n.kind !== "end" && s.pieces === 0;
            return (
              <div key={n.id} className={`wf-node wf-${n.kind}${idle ? " wf-idle" : ""}`}
                style={{ left: x, top: y, width: BW, height: BH }}>
                <span className="wf-label">{n.label}</span>
                <span className="wf-stat">
                  {plan
                    ? n.kind === "model"
                      ? "the local model is asked"
                      : n.kind === "end"
                        ? "the answer is kept"
                        : "code: no model"
                    : n.kind === "end"
                    ? `${s.pieces} of ${total} pieces`
                    : idle
                      ? "not reached"
                      : [
                          `${s.pieces} of ${total} pieces`,
                          n.kind === "model" && s.calls
                            ? `${s.calls > s.pieces ? `${s.calls} calls, ` : ""}${(s.ms / s.calls / 1000).toFixed(1)}s a call`
                            : null,
                          s.refused ? `${s.refused} refused` : null,
                        ]
                          .filter(Boolean)
                          .join(", ")}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </figure>
  );
}
