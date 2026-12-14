/**
 * A lesson's figure: inline SVG, drawn from a checked spec.
 *
 * The one thing prose cannot do is let the learner turn something and watch
 * what happens. That is what this is for, and it is why the figures here are
 * live SVG rather than rendered video — a film of a sigmoid steepening is a
 * film, and a slider that steepens it is the lesson.
 *
 * Nothing in a spec is executed. Expressions go through the parser in
 * `expr.ts`, which accepts arithmetic and refuses everything else, and the
 * whole spec is validated before a pixel is drawn. A figure that does not
 * check reports the reason in place rather than rendering half of itself.
 */

import { useMemo, useState } from "react";

import { Diagram, Equation, Numbers, Statement } from "@/components/b/StoryVisuals";
import { Derivation, Distribution, Formula, Formulas, Sentence } from "@/components/viz/Explorable";
import { GeoGebraFigure, MermaidFigure, TikzFigure } from "@/components/viz/Tools";
import type { Visual } from "@/lib/storytypes";
import {
  check,
  sample,
  SpecError,
  type DiagramSpec,
  type EquationSpec,
  type GridSpec,
  type NetSpec,
  type NumbersSpec,
  type PlaneSpec,
  type PlotSpec,
} from "@/lib/viz/spec";

/** Enough tones to tell four curves apart, and no more.
 *
 *  A fifth curve on one axis is a figure that should have been two. */
const TONES = ["#6ea8ff", "#f08a7a", "#7bd88f", "#d9a441"];

/** `whole`: a table is shown with every row at once rather than stepped a row at a time, for a
 *  reader who is reading rather than watching it build (a sitting's turns). */
export function Viz({ code, whole = false }: { code: string; whole?: boolean }) {
  const parsed = useMemo(() => {
    try {
      return { ok: true as const, ...check(code) };
    } catch (e) {
      return {
        ok: false as const,
        why: e instanceof SpecError ? e.message : String(e),
      };
    }
  }, [code]);

  if (!parsed.ok) {
    return (
      <div className="viz viz-bad">
        <b>This figure did not render.</b> {parsed.why}
      </div>
    );
  }

  const { spec, fns } = parsed;
  if (spec.kind === "plot") return <Plot spec={spec} fns={fns} />;
  if (spec.kind === "grid") return <Grid spec={spec} />;
  if (spec.kind === "net") return <Net spec={spec} />;
  if (spec.kind === "plane") return <Plane spec={spec} fns={fns} />;
  if (spec.kind === "formula") return <Formula spec={spec} fns={fns} Plane={Plane as never} />;
  if (spec.kind === "sentence") return <Sentence spec={spec} fns={fns} />;
  if (spec.kind === "distribution") return <Distribution spec={spec} />;
  if (spec.kind === "derivation") return <Derivation spec={spec} />;
  if (spec.kind === "formulas") return <Formulas spec={spec} fns={fns} />;
  if (spec.kind === "geogebra") return <GeoGebraFigure spec={spec} />;
  if (spec.kind === "mermaid") return <MermaidFigure spec={spec} />;
  if (spec.kind === "tikz") return <TikzFigure spec={spec} />;
  if (spec.kind === "statement") {
    return (
      <figure className="viz viz-statement">
        <Statement v={{ kind: "statement", text: spec.text }} />
        {spec.caption && <figcaption className="viz-caption">{spec.caption}</figcaption>}
      </figure>
    );
  }
  if (whole && spec.kind === "numbers") {
    return (
      <figure className="viz viz-stepped viz-whole">
        {spec.title && <figcaption className="viz-title">{spec.title}</figcaption>}
        <div className="viz-stepped-body">
          <Numbers v={spec as unknown as Extract<Visual, { kind: "numbers" }>} />
        </div>
        {spec.caption && <figcaption className="viz-caption">{spec.caption}</figcaption>}
      </figure>
    );
  }
  return <Stepped spec={spec} />;
}

/* --- a picture the learner steps through: a formula, boxes and arrows, a table ------------ */

function Stepped({ spec }: { spec: EquationSpec | DiagramSpec | NumbersSpec }) {
  const total = spec.kind === "equation" ? spec.steps.length : spec.kind === "diagram" ? spec.nodes.length : spec.rows.length;
  const [step, setStep] = useState(0);
  const go = (d: number) => setStep((k) => Math.max(0, Math.min(total - 1, k + d)));
  const v = spec as unknown as Visual;
  return (
    <figure
      className="viz viz-stepped"
      tabIndex={0}
      aria-label={`${spec.title ?? spec.kind}: step ${step + 1} of ${total}. Arrow keys step through it.`}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === " ") {
          e.preventDefault();
          go(1);
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          go(-1);
        }
      }}
    >
      {spec.title && <figcaption className="viz-title">{spec.title}</figcaption>}
      <div className="viz-stepped-body">
        {spec.kind === "equation" && <Equation v={v as Extract<Visual, { kind: "equation" }>} step={step} />}
        {spec.kind === "diagram" && <Diagram v={v as Extract<Visual, { kind: "diagram" }>} step={step} sentences={total} />}
        {spec.kind === "numbers" && <Numbers v={v as Extract<Visual, { kind: "numbers" }>} shown={step + 1} />}
      </div>
      {total > 1 && (
        <div className="viz-steps">
          <button type="button" onClick={() => go(-1)} disabled={step === 0} aria-label="Previous step">
            ‹
          </button>
          <span className="viz-steps-at">
            {step + 1} / {total}
          </span>
          <button type="button" onClick={() => go(1)} disabled={step === total - 1} aria-label="Next step">
            ›
          </button>
        </div>
      )}
      {spec.caption && <figcaption className="viz-caption">{spec.caption}</figcaption>}
    </figure>
  );
}

/* --- the plane a matrix transforms ----------------------------------------------------------- */

const PS = 360;

/** Real eigenpairs of [[a, b], [c, d]]: each eigenvalue with a direction that stays on its line. */
function eigen(a: number, b: number, c: number, d: number): { value: number; dir: [number, number] }[] {
  const tr = a + d;
  const det = a * d - b * c;
  const disc = tr * tr - 4 * det;
  if (disc < -1e-9) return [];
  const root = Math.sqrt(Math.max(0, disc));
  const values = root < 1e-9 ? [tr / 2] : [(tr + root) / 2, (tr - root) / 2];
  const out: { value: number; dir: [number, number] }[] = [];
  for (const l of values) {
    let dir: [number, number];
    if (Math.abs(b) > 1e-9) dir = [b, l - a];
    else if (Math.abs(c) > 1e-9) dir = [l - d, c];
    else {
      // Diagonal: the axes themselves, each with its own value.
      if (Math.abs(l - a) < 1e-9) out.push({ value: l, dir: [1, 0] });
      if (Math.abs(l - d) < 1e-9) out.push({ value: l, dir: [0, 1] });
      continue;
    }
    out.push({ value: l, dir });
  }
  return out;
}

/** The plane a matrix transforms. With `values` it is driven from outside (a formula's numbers): no
 *  sliders of its own, and `before`, while a number is dragged, draws where the basis and the square
 *  were, faint. */
function Plane({ spec, fns, values, before }: {
  spec: PlaneSpec;
  fns: ((v: Record<string, number>) => number)[];
  values?: Record<string, number>;
  before?: Record<string, number>;
}) {
  const params = values ? [] : spec.params ?? [];
  const [own, setVals] = useState<Record<string, number>>(() => Object.fromEntries(params.map((p) => [p.name, p.value])));
  const vals = values ?? own;
  const show = { grid: true, basis: true, square: false, eigen: false, original: true, ...(spec.show ?? {}) };
  const E = spec.extent ?? 4;
  const [a, b, c, d] = fns.slice(0, 4).map((f) => f(vals));
  const vectors = (spec.vectors ?? []).map((v, i) => ({ ...v, x: fns[4 + 2 * i](vals), y: fns[5 + 2 * i](vals) }));
  const k = PS / 2 / E;
  const X = (x: number) => PS / 2 + x * k;
  const Y = (y: number) => PS / 2 - y * k;
  const T = (x: number, y: number): [number, number] => [a * x + b * y, c * x + d * y];
  const line = (p: [number, number], q: [number, number]) => `M${X(p[0]).toFixed(1)} ${Y(p[1]).toFixed(1)}L${X(q[0]).toFixed(1)} ${Y(q[1]).toFixed(1)}`;
  const ints = Array.from({ length: 2 * E + 1 }, (_, i) => i - E);
  // Lines of the grid run far past the view, so a shear or a stretch still fills it.
  const far = E * 6;
  const det = a * d - b * c;
  const was = before ? fns.slice(0, 4).map((f) => f(before)) : null;
  const pairs = show.eigen ? eigen(a, b, c, d) : [];
  const arrow = (x: number, y: number, cls: string, label?: string, key?: string) => (
    <g key={key} className={cls}>
      <line x1={X(0)} y1={Y(0)} x2={X(x)} y2={Y(y)} markerEnd="url(#viz-plane-head)" />
      {label && (
        <text x={X(x) + 6} y={Y(y) - 6} className="viz-plane-label">
          {label}
        </text>
      )}
    </g>
  );
  return (
    <figure className="viz viz-plane">
      {spec.title && <figcaption className="viz-title">{spec.title}</figcaption>}
      <svg viewBox={`0 0 ${PS} ${PS}`} className="viz-svg" role="img">
        <title>{spec.title ?? "the plane, transformed"}</title>
        <defs>
          <marker id="viz-plane-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="context-stroke" />
          </marker>
          <clipPath id="viz-plane-clip">
            <rect width={PS} height={PS} />
          </clipPath>
        </defs>
        <g clipPath="url(#viz-plane-clip)">
          {show.original &&
            ints.map((i) => (
              <g key={`o${i}`} className="viz-plane-before">
                <path d={line([i, -E], [i, E])} />
                <path d={line([-E, i], [E, i])} />
              </g>
            ))}
          {show.grid &&
            ints.map((i) => (
              <g key={`g${i}`} className={`viz-plane-grid${i === 0 ? " axis" : ""}`}>
                <path d={line(T(i, -far), T(i, far))} />
                <path d={line(T(-far, i), T(far, i))} />
              </g>
            ))}
          {was && show.square && (
            <path
              className="viz-plane-was"
              d={`M${X(0)} ${Y(0)}L${X(was[0])} ${Y(was[2])}L${X(was[0] + was[1])} ${Y(was[2] + was[3])}L${X(was[1])} ${Y(was[3])}Z`}
            />
          )}
          {was && show.basis && (
            <g className="viz-plane-was">
              <line x1={X(0)} y1={Y(0)} x2={X(was[0])} y2={Y(was[2])} />
              <line x1={X(0)} y1={Y(0)} x2={X(was[1])} y2={Y(was[3])} />
            </g>
          )}
          {show.square && (
            <path
              className="viz-plane-square"
              d={`M${X(0)} ${Y(0)}L${X(a)} ${Y(c)}L${X(a + b)} ${Y(c + d)}L${X(b)} ${Y(d)}Z`}
            />
          )}
          {pairs.map((e, i) => {
            const n = Math.hypot(e.dir[0], e.dir[1]) || 1;
            const u: [number, number] = [(e.dir[0] / n) * far, (e.dir[1] / n) * far];
            return (
              <g key={`e${i}`} className="viz-plane-eigen">
                <path d={line([-u[0], -u[1]], u)} />
                <text x={X((e.dir[0] / n) * E * 0.8) + 4} y={Y((e.dir[1] / n) * E * 0.8) - 4} className="viz-plane-label">
                  λ = {fmt(e.value)}
                </text>
              </g>
            );
          })}
          {show.basis && arrow(a, c, "viz-plane-i", "î", "i")}
          {show.basis && arrow(b, d, "viz-plane-j", "ĵ", "j")}
          {vectors.map((v, i) => {
            const [tx, ty] = v.before ? [v.x, v.y] : T(v.x, v.y);
            return (
              <g key={`v${i}`}>
                {!v.before && <g className="viz-plane-ghost">{arrow(v.x, v.y, "viz-plane-v")}</g>}
                {arrow(tx, ty, "viz-plane-v", v.label)}
              </g>
            );
          })}
        </g>
      </svg>
      <div className="viz-plane-read">
        <span>
          matrix [[{fmt(a)}, {fmt(b)}], [{fmt(c)}, {fmt(d)}]]
        </span>
        {show.square && <span>area scales by det = {fmt(det)}</span>}
        {show.eigen && !pairs.length && <span>no real eigenvectors: every line turns</span>}
      </div>
      {params.length > 0 && (
        <div className="viz-knobs">
          {params.map((p) => (
            <label key={p.name} className="viz-knob">
              <span className="viz-knob-name">{p.label ?? p.name}</span>
              <input
                type="range"
                min={p.from}
                max={p.to}
                step={p.step ?? (p.to - p.from) / 100}
                value={vals[p.name]}
                onChange={(e) => setVals((v) => ({ ...v, [p.name]: Number(e.target.value) }))}
              />
              <output className="viz-knob-val">{fmt(vals[p.name])}</output>
            </label>
          ))}
        </div>
      )}
      {spec.caption && <figcaption className="viz-caption">{spec.caption}</figcaption>}
    </figure>
  );
}

/* --- a plot, with knobs ------------------------------------------------ */

const W = 520;
const H = 300;
const PAD = { l: 44, r: 14, t: 16, b: 34 };

function Plot({
  spec,
  fns,
}: {
  spec: PlotSpec;
  fns: ((v: Record<string, number>) => number)[];
}) {
  const params = spec.params ?? [];
  const [vals, setVals] = useState<Record<string, number>>(() =>
    Object.fromEntries(params.map((p) => [p.name, p.value])),
  );

  const N = 240;
  const series = useMemo(
    () => fns.map((f) => sample(f, spec.x[0], spec.x[1], N, vals)),
    [fns, spec.x, vals],
  );

  // The y range is measured from what the curves do, unless the figure
  // states one. Measured beats stated by default: a sigmoid asked to show
  // [-1, 1] wastes half the plot, and a loss curve's useful range is rarely
  // the one somebody guesses while writing the lesson.
  const [y0, y1] = useMemo(() => {
    if (spec.y) return spec.y;
    let lo = Infinity;
    let hi = -Infinity;
    for (const s of series) {
      for (const v of s) {
        if (v === null) continue;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [-1, 1];
    if (hi - lo < 1e-9) return [lo - 1, hi + 1];
    const pad = (hi - lo) * 0.08;
    return [lo - pad, hi + pad];
  }, [series, spec.y]);

  const px = (x: number) =>
    PAD.l + ((x - spec.x[0]) / (spec.x[1] - spec.x[0])) * (W - PAD.l - PAD.r);
  const py = (y: number) => H - PAD.b - ((y - y0) / (y1 - y0)) * (H - PAD.t - PAD.b);

  const path = (pts: (number | null)[]) => {
    let d = "";
    let pen = false;
    for (let i = 0; i < pts.length; i++) {
      const v = pts[i];
      if (v === null) {
        pen = false;
        continue;
      }
      const x = px(spec.x[0] + ((spec.x[1] - spec.x[0]) * i) / (N - 1));
      const yy = py(v);
      // A value far outside the frame is clipped by the viewBox, but a
      // vertical asymptote would still draw a spike to the edge. Lifting
      // the pen past a few frames' worth keeps it a gap.
      if (!Number.isFinite(yy) || yy < -H * 2 || yy > H * 3) {
        pen = false;
        continue;
      }
      d += `${pen ? "L" : "M"}${x.toFixed(1)} ${yy.toFixed(1)}`;
      pen = true;
    }
    return d;
  };

  const zeroY = y0 <= 0 && y1 >= 0 ? py(0) : null;
  const zeroX = spec.x[0] <= 0 && spec.x[1] >= 0 ? px(0) : null;

  return (
    <figure className="viz">
      {spec.title && <figcaption className="viz-title">{spec.title}</figcaption>}
      <svg viewBox={`0 0 ${W} ${H}`} className="viz-svg" role="img">
        <title>{spec.title ?? "figure"}</title>
        {/* The frame, and the axes only where zero is actually in view. */}
        <rect x={PAD.l} y={PAD.t} width={W - PAD.l - PAD.r} height={H - PAD.t - PAD.b}
              className="viz-frame" />
        {zeroY !== null && (
          <line x1={PAD.l} y1={zeroY} x2={W - PAD.r} y2={zeroY} className="viz-axis" />
        )}
        {zeroX !== null && (
          <line x1={zeroX} y1={PAD.t} x2={zeroX} y2={H - PAD.b} className="viz-axis" />
        )}

        {series.map((pts, i) => (
          <path
            key={i}
            d={path(pts)}
            fill="none"
            stroke={TONES[(spec.curves[i].tone ?? i) % TONES.length]}
            strokeWidth={1.8}
            strokeDasharray={spec.curves[i].dashed ? "4 3" : undefined}
          />
        ))}

        {/* Corner ticks only. A full grid competes with the curves, and the
            numbers that matter are the ends of each axis. */}
        <text x={PAD.l} y={H - PAD.b + 14} className="viz-tick">{fmt(spec.x[0])}</text>
        <text x={W - PAD.r} y={H - PAD.b + 14} className="viz-tick viz-end">{fmt(spec.x[1])}</text>
        <text x={PAD.l - 6} y={H - PAD.b} className="viz-tick viz-end">{fmt(y0)}</text>
        <text x={PAD.l - 6} y={PAD.t + 9} className="viz-tick viz-end">{fmt(y1)}</text>
        {spec.xlabel && (
          <text x={(PAD.l + W - PAD.r) / 2} y={H - 4} className="viz-axis-label">{spec.xlabel}</text>
        )}
      </svg>

      {spec.curves.some((c) => c.label) && (
        <div className="viz-key">
          {spec.curves.map((c, i) =>
            c.label ? (
              <span key={i} className="viz-key-item">
                <i style={{ background: TONES[(c.tone ?? i) % TONES.length] }} />
                {c.label}
              </span>
            ) : null,
          )}
        </div>
      )}

      {params.length > 0 && (
        <div className="viz-knobs">
          {params.map((p) => (
            <label key={p.name} className="viz-knob">
              <span className="viz-knob-name">{p.label ?? p.name}</span>
              <input
                type="range"
                min={p.from}
                max={p.to}
                step={p.step ?? (p.to - p.from) / 100}
                value={vals[p.name]}
                onChange={(e) =>
                  setVals((v) => ({ ...v, [p.name]: Number(e.target.value) }))
                }
              />
              <output className="viz-knob-val">{fmt(vals[p.name])}</output>
            </label>
          ))}
        </div>
      )}
      {spec.caption && <figcaption className="viz-caption">{spec.caption}</figcaption>}
    </figure>
  );
}

/* --- a grid, with a window you can step --------------------------------- */

function Grid({ spec }: { spec: GridSpec }) {
  const rows = spec.cells.length;
  const cols = spec.cells[0].length;
  const win = spec.window;
  const stops = win ? (cols - win.w + 1) * (rows - win.h + 1) : 0;
  const [at, setAt] = useState(0);

  const wx = win ? at % (cols - win.w + 1) : 0;
  const wy = win ? Math.floor(at / (cols - win.w + 1)) : 0;

  let lo = Infinity;
  let hi = -Infinity;
  for (const r of spec.cells) for (const c of r) {
    if (c < lo) lo = c;
    if (c > hi) hi = c;
  }
  const shade = (v: number) => {
    const t = hi - lo < 1e-9 ? 0.5 : (v - lo) / (hi - lo);
    return `rgba(110,168,255,${(0.08 + t * 0.62).toFixed(3)})`;
  };

  // What the window computes, when there is a kernel to compute it with.
  const dot = useMemo(() => {
    if (!win || !spec.kernel) return null;
    let s = 0;
    for (let y = 0; y < win.h; y++) {
      for (let x = 0; x < win.w; x++) s += spec.cells[wy + y][wx + x] * spec.kernel[y][x];
    }
    return s;
  }, [win, spec.kernel, spec.cells, wx, wy]);

  const C = 34;

  return (
    <figure className="viz">
      {spec.title && <figcaption className="viz-title">{spec.title}</figcaption>}
      <div className="viz-grids">
        <svg viewBox={`0 0 ${cols * C + 2} ${rows * C + 2}`} className="viz-svg viz-grid" role="img">
          <title>{spec.title ?? "grid"}</title>
          {spec.cells.map((row, y) =>
            row.map((v, x) => (
              <g key={`${x},${y}`}>
                <rect x={x * C + 1} y={y * C + 1} width={C} height={C} fill={shade(v)}
                      className="viz-cell" />
                <text x={x * C + 1 + C / 2} y={y * C + 1 + C / 2 + 4} className="viz-cell-text">
                  {fmt(v)}
                </text>
              </g>
            )),
          )}
          {win && (
            <rect x={wx * C + 1} y={wy * C + 1} width={win.w * C} height={win.h * C}
                  className="viz-window" />
          )}
        </svg>

        {spec.kernel && (
          <svg viewBox={`0 0 ${spec.kernel[0].length * C + 2} ${spec.kernel.length * C + 2}`}
               className="viz-svg viz-grid viz-kernel" role="img">
            <title>kernel</title>
            {spec.kernel.map((row, y) =>
              row.map((v, x) => (
                <g key={`${x},${y}`}>
                  <rect x={x * C + 1} y={y * C + 1} width={C} height={C} className="viz-cell" />
                  <text x={x * C + 1 + C / 2} y={y * C + 1 + C / 2 + 4} className="viz-cell-text">
                    {fmt(v)}
                  </text>
                </g>
              )),
            )}
          </svg>
        )}
      </div>

      {win && stops > 1 && (
        <div className="viz-knobs">
          <label className="viz-knob">
            <span className="viz-knob-name">position</span>
            <input type="range" min={0} max={stops - 1} step={1} value={at}
                   onChange={(e) => setAt(Number(e.target.value))} />
            <output className="viz-knob-val">
              {wx + 1},{wy + 1}
              {dot !== null && <> · sum {fmt(dot)}</>}
            </output>
          </label>
        </div>
      )}
      {spec.caption && <figcaption className="viz-caption">{spec.caption}</figcaption>}
    </figure>
  );
}

/* --- a net, with the signal stepped through ----------------------------- */

function Net({ spec }: { spec: NetSpec }) {
  const [step, setStep] = useState(0);
  const L = spec.layers.length;
  const gapX = 120;
  const r = 9;
  const tall = Math.max(...spec.layers.map((l) => l.n));
  const height = Math.max(120, tall * 34 + 40);
  const width = (L - 1) * gapX + 80;

  const at = (li: number, i: number): [number, number] => {
    const n = spec.layers[li].n;
    const x = 40 + li * gapX;
    const y = height / 2 + (i - (n - 1) / 2) * 34;
    return [x, y];
  };

  // Which layer the signal has reached. Backward counts from the far end,
  // because that is the direction the gradient travels.
  const front = spec.flow === "backward" ? L - 1 - step : step;

  return (
    <figure className="viz">
      {spec.title && <figcaption className="viz-title">{spec.title}</figcaption>}
      <svg viewBox={`0 0 ${width} ${height}`} className="viz-svg" role="img">
        <title>{spec.title ?? "network"}</title>
        {spec.layers.slice(0, -1).map((l, li) =>
          Array.from({ length: l.n }).map((_, i) =>
            Array.from({ length: spec.layers[li + 1].n }).map((__, j) => {
              const [x1, y1] = at(li, i);
              const [x2, y2] = at(li + 1, j);
              const lit = spec.flow
                ? spec.flow === "backward"
                  ? li >= front
                  : li < front
                : false;
              return (
                <line key={`${li}-${i}-${j}`} x1={x1} y1={y1} x2={x2} y2={y2}
                      className={`viz-edge${lit ? " on" : ""}`} />
              );
            }),
          ),
        )}
        {spec.layers.map((l, li) => (
          <g key={li}>
            {Array.from({ length: l.n }).map((_, i) => {
              const [x, y] = at(li, i);
              const lit = spec.flow
                ? spec.flow === "backward"
                  ? li >= front
                  : li <= front
                : false;
              return <circle key={i} cx={x} cy={y} r={r} className={`viz-node${lit ? " on" : ""}`} />;
            })}
            {l.label && (
              <text x={at(li, 0)[0]} y={height - 8} className="viz-axis-label">{l.label}</text>
            )}
          </g>
        ))}
      </svg>

      {spec.flow && (
        <div className="viz-knobs">
          <label className="viz-knob">
            <span className="viz-knob-name">{spec.flow}</span>
            <input type="range" min={0} max={L - 1} step={1} value={step}
                   onChange={(e) => setStep(Number(e.target.value))} />
            <output className="viz-knob-val">
              layer {spec.flow === "backward" ? L - step : step + 1} of {L}
            </output>
          </label>
        </div>
      )}
      {spec.caption && <figcaption className="viz-caption">{spec.caption}</figcaption>}
    </figure>
  );
}

/** Short, and never in exponential notation for the ranges a lesson uses. */
function fmt(v: number): string {
  if (!Number.isFinite(v)) return "—";
  if (Number.isInteger(v)) return String(v);
  const a = Math.abs(v);
  if (a >= 100) return v.toFixed(0);
  if (a >= 10) return v.toFixed(1);
  if (a >= 1) return v.toFixed(2);
  return v.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
}
