"use client";

/**
 * Explorable figures: a formula whose numbers you drag in place and whose parts carry notes; a
 * sentence with numbers, choices and outputs in it; a distribution carried by one number; a
 * derivation stepped through; and a network of formulas wired by where each output is used.
 *
 * Built natively after wigglystuff's TangleLatex, Tangle, TangleDistribution, FormulaAnimation and
 * FormulaDAG (MIT, Copyright (c) 2022 Vincent D. Warmerdam, https://github.com/koaning/wigglystuff),
 * themselves after Bret Victor's Tangle. Their idea and their interaction (drag a number across in
 * steps, click it to type one, the shape before the drag kept dashed until it ends, notes drawn with
 * an arrow to the part they explain) in this app's own KaTeX, colours and expression language, with
 * nothing fetched at run time.
 */
import katex from "katex";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { density, FAMILIES, fillTemplate, moments, shownRange, bounds as distBounds } from "@/lib/viz/distributions";
import type { DerivationSpec, DistributionSpec, FormulaPlot, FormulaSpec, FormulasSpec, SentenceSpec } from "@/lib/viz/spec";
import { sample } from "@/lib/viz/spec";
import { clamp, dragged, formatValue, packRow, sentencePieces, snap, type TangleNote, type TangleParam } from "@/lib/viz/tangle";

type Fn = (vars: Record<string, number>) => number;
type Vals = Record<string, number>;

/** A colour a parameter or a note is drawn in, by its tone. */
export const VX_TONES = ["#6ea8ff", "#f0a35a", "#5ed5bd", "#f08bc2", "#b9a8ff", "#e3c35a", "#86d38a", "#ff8a8f"];
const tone = (i: number) => VX_TONES[((i % VX_TONES.length) + VX_TONES.length) % VX_TONES.length];

const KATEX = {
  throwOnError: true,
  trust: (ctx: { command: string }) => ctx.command === "\\htmlData",
  strict: (code: string) => (code === "htmlExtension" ? "ignore" : "warn"),
  macros: { "\\note": "\\htmlData{note=#1}{#2}" },
} as const;

const escapeHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A note's text: plain words with inline $math$ and **bold**. */
function noteHtml(text: string): string {
  return text
    .split(/\$([^$]+)\$/)
    .map((part, i) => (i % 2 ? katex.renderToString(part, { throwOnError: false }) : escapeHtml(part).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")))
    .join("");
}

/* --- dragging a number ---------------------------------------------------------------------- */

interface Drag {
  name: string;
  startX: number;
  start: number;
  moved: boolean;
  mult: number;
}

/**
 * Numbers dragged in place: across in steps, Shift ten times coarser and Alt ten times finer; a press
 * without a drag (or Enter) opens a box to type the value. `committed` holds the values from before
 * the drag until it ends, so what the figure showed before stays beside what it shows now.
 */
function useTangle(params: Record<string, TangleParam>) {
  const initial = useMemo(() => Object.fromEntries(Object.entries(params).map(([k, p]) => [k, p.value])), [params]);
  const [values, setValues] = useState<Vals>(initial);
  const [committed, setCommitted] = useState<Vals>(initial);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [editing, setEditing] = useState<{ name: string; at: DOMRect } | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const valuesRef = useRef(values);
  valuesRef.current = values;

  const set = useCallback((name: string, v: number, commit: boolean) => {
    setValues((old) => {
      const next = { ...old, [name]: v };
      if (commit) setCommitted(next);
      return next;
    });
  }, []);

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = e.clientX - d.startX;
      if (!d.moved && Math.abs(dx) < 3) return;
      if (!d.moved) {
        d.moved = true;
        setDrag({ ...d });
      }
      const mult = e.altKey ? 0.1 : e.shiftKey ? 10 : 1;
      if (mult !== d.mult) {
        // Rebase on a change of modifier so the value does not jump.
        d.startX = e.clientX;
        d.start = valuesRef.current[d.name];
        d.mult = mult;
      }
      const p = params[d.name];
      const v = dragged(d.start, e.clientX - d.startX, p, mult);
      if (v !== valuesRef.current[d.name]) set(d.name, v, false);
    };
    const up = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      dragRef.current = null;
      setDrag(null);
      if (d.moved) setCommitted({ ...valuesRef.current });
      else {
        const el = (e.target as Element | null)?.closest?.(`[data-tangle-param="${d.name}"]`) as HTMLElement | null;
        setEditing({ name: d.name, at: (el ?? document.body).getBoundingClientRect() });
      }
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
    return () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
    };
  }, [params, set]);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    const t = (e.target as Element).closest("[data-tangle-param]") as HTMLElement | null;
    if (!t || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.preventDefault();
    const name = t.dataset.tangleParam!;
    if (!(name in params)) return;
    setEditing(null);
    const d = { name, startX: e.clientX, start: valuesRef.current[name], moved: false, mult: 1 };
    dragRef.current = d;
    setDrag(d);
  }, [params]);

  const onKeyDown = useCallback((e: React.KeyboardEvent) => {
    const t = (e.target as Element).closest("[data-tangle-param]") as HTMLElement | null;
    if (!t) return;
    const name = t.dataset.tangleParam!;
    const p = params[name];
    if (!p) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setEditing({ name, at: t.getBoundingClientRect() });
    } else if (e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      const dir = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : -1;
      const mult = e.altKey ? 0.1 : e.shiftKey ? 10 : 1;
      set(name, snap(valuesRef.current[name] + dir * p.step * mult, p), true);
    }
  }, [params, set]);

  const reset = useCallback(() => {
    setValues(initial);
    setCommitted(initial);
    setEditing(null);
  }, [initial]);

  return { values, committed, drag, editing, setEditing, set, onPointerDown, onKeyDown, reset, changed: Object.keys(initial).some((k) => initial[k] !== values[k]) };
}

/** The box a typed value goes in, over the number it sets. Enter sets it, Escape leaves it. */
function Editor({ param, value, at, host, onDone }: { param: TangleParam; value: number; at: DOMRect; host: HTMLElement | null; onDone: (v: number | null) => void }) {
  const [text, setText] = useState(formatValue(value, param.digits));
  const [bad, setBad] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const base = host?.getBoundingClientRect();
  if (!base || !host) return null;
  const k = scaleOf(host, base);
  return (
    <input
      ref={ref}
      className={`vx-editor${bad ? " bad" : ""}`}
      inputMode="decimal"
      aria-label={`Set ${param.label}`}
      aria-invalid={bad}
      value={text}
      style={{ left: (at.left - base.left + at.width / 2) / k, top: (at.bottom - base.top) / k + 8, borderColor: tone(param.tone) }}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => onDone(null)}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onDone(null);
        } else if (e.key === "Enter") {
          e.preventDefault();
          const n = Number(text);
          if (!Number.isFinite(n)) setBad(true);
          else onDone(snap(n, param));
        }
      }}
    />
  );
}

/** Give each rendered number its colour, its name for a screen reader, and a place in the tab order. */
function dressParams(host: HTMLElement, params: Record<string, TangleParam>, values: Vals, active: string | null) {
  for (const [name, p] of Object.entries(params)) {
    for (const el of host.querySelectorAll<HTMLElement>(`.katex-html [data-tangle-param="${name}"]`)) {
      el.tabIndex = 0;
      el.setAttribute("role", "slider");
      el.setAttribute("aria-label", p.label);
      el.setAttribute("aria-valuenow", String(values[name]));
      el.setAttribute("aria-valuemin", String(p.min));
      el.setAttribute("aria-valuemax", String(p.max));
      el.setAttribute("aria-valuetext", formatValue(values[name], p.digits));
      el.style.setProperty("--vx-c", tone(p.tone));
      el.classList.toggle("active", active === name);
    }
  }
}

/** A number in LaTeX: its value, or its symbol while it is not being changed. */
function paramTex(name: string, p: TangleParam, value: number, shown: boolean): string {
  return String.raw`\htmlData{tangle-param=${name}}{${shown ? formatValue(value, p.digits) : p.symbol}}`;
}

/* --- notes: a label, an arrow to its part, a tint behind it ---------------------------------- */

interface NoteLayout {
  labels: { name: string; x: number; y: number; html: string; color: string }[];
  arrows: { name: string; d: string; head: string; color: string }[];
  tints: { name: string; x: number; y: number; w: number; h: number; color: string }[];
  padTop: number;
  padBottom: number;
}

const NOTE_PAD = 16, ARROW_SPACE = 30, CLEAR = 3, HEAD = 7, HALF = 4;

/** How much the page is scaled on screen: a page zoomed up (B's settings, a browser's) reports its
 *  boxes scaled, while positions are set in the element's own pixels, so measurements divide it out. */
function scaleOf(el: HTMLElement, rect = el.getBoundingClientRect()): number {
  return el.offsetWidth ? rect.width / el.offsetWidth || 1 : 1;
}

/** The screen box of a term from what is drawn in it (KaTeX's own boxes overflow their wrapper). */
function termRect(term: Element): { left: number; top: number; right: number; bottom: number } {
  const rects: DOMRect[] = [];
  const range = document.createRange();
  const walker = document.createTreeWalker(term, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.textContent?.trim()) continue;
    range.selectNodeContents(n);
    rects.push(range.getBoundingClientRect());
  }
  for (const n of term.querySelectorAll("svg, .frac-line, .rule, .hline")) rects.push(n.getBoundingClientRect());
  const drawn = rects.filter((r) => r.width > 0 && r.height > 0);
  if (!drawn.length) return term.getBoundingClientRect();
  return {
    left: Math.min(...drawn.map((r) => r.left)),
    top: Math.min(...drawn.map((r) => r.top)),
    right: Math.max(...drawn.map((r) => r.right)),
    bottom: Math.max(...drawn.map((r) => r.bottom)),
  };
}

/** Where each note's label sits, and its arrow and tint: labels above parts above the formula's
 *  middle and below the rest, one row a side, in the order of their parts so arrows never cross. */
function layoutNotes(stage: HTMLElement, formula: HTMLElement, notes: Record<string, TangleNote>, colorOf: (n: string) => string, sizes: Record<string, { w: number; h: number }>): NoteLayout {
  const base = stage.getBoundingClientRect();
  const k = scaleOf(stage, base);
  const rel = (r: { left: number; top: number; right: number; bottom: number }) => ({
    left: (r.left - base.left) / k, top: (r.top - base.top) / k, right: (r.right - base.left) / k, bottom: (r.bottom - base.top) / k,
    cx: ((r.left + r.right) / 2 - base.left) / k, cy: ((r.top + r.bottom) / 2 - base.top) / k,
  });
  const fbox = rel(formula.getBoundingClientRect());
  type Item = { name: string; side: "top" | "bottom"; cx: number; w: number; h: number; x?: number; term: Element };
  const items: Item[] = [];
  const count = { top: 0, bottom: 0 };
  const undecided: Item[] = [];
  for (const [name, note] of Object.entries(notes)) {
    const term = formula.querySelector(`.katex-html [data-note="${name}"]`);
    const size = sizes[name];
    if (!term || !size) continue;
    const box = rel(termRect(term));
    const it: Item = { name, side: "top", cx: box.cx, w: size.w, h: size.h, term };
    if (note.side === "auto") {
      const off = box.cy - fbox.cy;
      if (off < -4) it.side = "top";
      else if (off > 4) it.side = "bottom";
      else undecided.push(it);
    } else it.side = note.side;
    if (!undecided.includes(it)) count[it.side] += 1;
    items.push(it);
  }
  for (const it of undecided) {
    it.side = count.top <= count.bottom ? "top" : "bottom";
    count[it.side] += 1;
  }
  const heights = { top: 0, bottom: 0 };
  for (const side of ["top", "bottom"] as const) {
    const row = items.filter((i) => i.side === side).sort((a, b) => a.cx - b.cx);
    packRow(row, NOTE_PAD, stage.clientWidth - NOTE_PAD);
    heights[side] = row.length ? Math.max(...row.map((i) => i.h)) : 0;
  }
  const band = (side: "top" | "bottom") => (heights[side] ? ARROW_SPACE + heights[side] : 0);
  const padTop = NOTE_PAD + band("top");
  const padBottom = NOTE_PAD + band("bottom");
  // The padding about to be applied moves the formula down by the difference.
  const shift = padTop - (parseFloat(getComputedStyle(stage).paddingTop) || 0);
  const out: NoteLayout = { labels: [], arrows: [], tints: [], padTop, padBottom };
  for (const node of formula.querySelectorAll<HTMLElement>(".katex-html [data-note]")) {
    const name = node.dataset.note!;
    if (!(name in notes)) continue;
    const b = rel(termRect(node));
    out.tints.push({ name, x: b.left - 3, y: b.top - 2 + shift, w: b.right - b.left + 6, h: b.bottom - b.top + 4, color: colorOf(name) });
  }
  for (const it of items) {
    const t = rel(termRect(it.term));
    const top = it.side === "top";
    const ly = top ? fbox.top + shift - ARROW_SPACE - it.h : fbox.bottom + shift + ARROW_SPACE;
    out.labels.push({ name: it.name, x: it.x!, y: ly, html: noteHtml(notes[it.name].text), color: colorOf(it.name) });
    const fromX = Math.max(it.x! + 8, Math.min(t.cx, it.x! + it.w - 8));
    const from = { x: fromX, y: top ? ly + it.h + CLEAR : ly - CLEAR };
    const to = { x: t.cx, y: top ? t.top + shift - CLEAR : t.bottom + shift + CLEAR };
    const mid = (from.y + to.y) / 2;
    const dir = Math.sign(to.y - from.y) || 1;
    out.arrows.push({
      name: it.name,
      d: `M ${from.x} ${from.y} C ${from.x} ${mid} ${to.x} ${mid} ${to.x} ${to.y}`,
      head: `M ${to.x - HALF} ${to.y - dir * HEAD} L ${to.x} ${to.y} L ${to.x + HALF} ${to.y - dir * HEAD}`,
      color: colorOf(it.name),
    });
  }
  return out;
}

/** Measures each note's label once, off screen, so the layout knows its size before placing it. */
function useLabelSizes(notes: Record<string, TangleNote>, host: React.RefObject<HTMLElement | null>) {
  const [sizes, setSizes] = useState<Record<string, { w: number; h: number }>>({});
  useLayoutEffect(() => {
    const h = host.current;
    if (!h) return;
    const out: Record<string, { w: number; h: number }> = {};
    for (const [name, n] of Object.entries(notes)) {
      const d = document.createElement("div");
      d.className = "vx-label";
      d.style.visibility = "hidden";
      d.innerHTML = noteHtml(n.text);
      h.appendChild(d);
      out[name] = { w: d.offsetWidth, h: d.offsetHeight };
      d.remove();
    }
    setSizes(out);
  }, [notes, host]);
  return sizes;
}

/* --- a small live plot, with what it showed before the drag dashed ---------------------------- */

const PW = 520, PH = 240, PAD = { l: 40, r: 12, t: 12, b: 28 };

function CurvePlot({ plot, fns, values, before, showBefore }: { plot: FormulaPlot; fns: Fn[]; values: Vals; before: Vals; showBefore: boolean }) {
  const N = 200;
  const now = useMemo(() => fns.map((f) => sample(f, plot.x[0], plot.x[1], N, values)), [fns, plot.x, values]);
  const was = useMemo(() => (showBefore ? fns.map((f) => sample(f, plot.x[0], plot.x[1], N, before)) : []), [fns, plot.x, before, showBefore]);
  const [y0, y1] = useMemo(() => {
    if (plot.y) return plot.y;
    let lo = Infinity, hi = -Infinity;
    for (const s of [...now, ...was]) for (const v of s) if (v !== null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    if (!Number.isFinite(lo)) return [-1, 1];
    if (hi - lo < 1e-9) return [lo - 1, hi + 1];
    const pad = (hi - lo) * 0.08;
    return [lo - pad, hi + pad];
  }, [now, was, plot.y]);
  const px = (x: number) => PAD.l + ((x - plot.x[0]) / (plot.x[1] - plot.x[0])) * (PW - PAD.l - PAD.r);
  const py = (y: number) => PH - PAD.b - ((y - y0) / (y1 - y0)) * (PH - PAD.t - PAD.b);
  const path = (pts: (number | null)[]) => {
    let d = "", pen = false;
    pts.forEach((v, i) => {
      if (v === null) return void (pen = false);
      const y = py(v);
      if (!Number.isFinite(y) || y < -PH * 2 || y > PH * 3) return void (pen = false);
      d += `${pen ? "L" : "M"}${px(plot.x[0] + ((plot.x[1] - plot.x[0]) * i) / (N - 1)).toFixed(1)} ${y.toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  const zy = y0 <= 0 && y1 >= 0 ? py(0) : null;
  const zx = plot.x[0] <= 0 && plot.x[1] >= 0 ? px(0) : null;
  return (
    <svg viewBox={`0 0 ${PW} ${PH}`} className="viz-svg vx-plot" role="img" aria-label="the curves, as the numbers above set them">
      <rect x={PAD.l} y={PAD.t} width={PW - PAD.l - PAD.r} height={PH - PAD.t - PAD.b} className="viz-frame" />
      {zy !== null && <line x1={PAD.l} y1={zy} x2={PW - PAD.r} y2={zy} className="viz-axis" />}
      {zx !== null && <line x1={zx} y1={PAD.t} x2={zx} y2={PH - PAD.b} className="viz-axis" />}
      {was.map((s, i) => <path key={`w${i}`} d={path(s)} fill="none" stroke={tone(i)} strokeOpacity={0.45} strokeWidth={1.4} strokeDasharray="5 4" />)}
      {now.map((s, i) => <path key={i} d={path(s)} fill="none" stroke={tone(plot.curves[i].tone ?? i)} strokeWidth={2} strokeDasharray={plot.curves[i].dashed ? "4 3" : undefined} />)}
      <text x={PAD.l} y={PH - PAD.b + 14} className="viz-tick">{fmt(plot.x[0])}</text>
      <text x={PW - PAD.r} y={PH - PAD.b + 14} className="viz-tick viz-end">{fmt(plot.x[1])}</text>
      <text x={PAD.l - 6} y={PH - PAD.b} className="viz-tick viz-end">{fmt(y0)}</text>
      <text x={PAD.l - 6} y={PAD.t + 9} className="viz-tick viz-end">{fmt(y1)}</text>
      {plot.xlabel && <text x={(PAD.l + PW - PAD.r) / 2} y={PH - 4} className="viz-axis-label">{plot.xlabel}</text>}
    </svg>
  );
}

function fmt(v: number): string {
  if (Math.abs(v) >= 1000 || (Math.abs(v) < 0.01 && v !== 0)) return v.toExponential(1);
  return Number(v.toFixed(2)).toString();
}

/* --- the formula ---------------------------------------------------------------------------- */

export function Formula({ spec, fns, Plane }: { spec: FormulaSpec; fns: Fn[]; Plane: React.ComponentType<{ spec: never; fns: Fn[]; values: Vals; before?: Vals }> }) {
  const t = useTangle(spec.params);
  const stage = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [layout, setLayout] = useState<NoteLayout | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const sizes = useLabelSizes(spec.notes, stage);
  const active = t.drag?.moved ? t.drag.name : t.editing?.name ?? null;

  const noteColor = useCallback((name: string) => {
    const n = spec.notes[name];
    return n?.param ? tone(spec.params[n.param].tone) : tone(Object.keys(spec.params).length + Object.keys(spec.notes).indexOf(name));
  }, [spec.notes, spec.params]);

  // Render the formula: each number as its value, or its symbol while nobody is changing it.
  useLayoutEffect(() => {
    const h = host.current;
    if (!h) return;
    const shown = (name: string) => {
      const p = spec.params[name];
      if (p.display === "number" || t.editing?.name === name) return true;
      if (!t.drag) return false;
      if (!t.drag.moved) return t.drag.name === name;
      return spec.revealAll || t.drag.name === name;
    };
    try {
      const src = spec.tex.replace(/\\tangle\{([A-Za-z][A-Za-z0-9_]*)\}/g, (_, n: string) => paramTex(n, spec.params[n], t.values[n], shown(n)));
      katex.render(src, h, { ...KATEX, displayMode: true });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return;
    }
    dressParams(h, spec.params, t.values, active);
    for (const [name, n] of Object.entries(spec.notes)) {
      for (const el of h.querySelectorAll<HTMLElement>(`.katex-html [data-note="${name}"]`)) {
        el.tabIndex = 0;
        el.setAttribute("aria-label", n.text.replace(/\$|\*\*/g, ""));
      }
    }
  }, [spec, t.values, t.drag, t.editing, active]);

  // Place the notes once the formula is drawn and every time its size changes.
  useLayoutEffect(() => {
    const s = stage.current, h = host.current;
    if (!s || !h || !Object.keys(spec.notes).length || !Object.keys(sizes).length) return;
    const run = () => setLayout(layoutNotes(s, h, spec.notes, noteColor, sizes));
    run();
    // KaTeX's fonts arrive after the first render and move every glyph, so measure again when the
    // formula itself changes size, when fonts finish loading, and twice more shortly after.
    const ro = new ResizeObserver(run);
    ro.observe(s);
    ro.observe(h);
    document.fonts?.ready.then(run);
    document.fonts?.addEventListener?.("loadingdone", run);
    const timers = [setTimeout(run, 120), setTimeout(run, 600)];
    return () => {
      ro.disconnect();
      document.fonts?.removeEventListener?.("loadingdone", run);
      timers.forEach(clearTimeout);
    };
  }, [spec.notes, sizes, noteColor, t.values, t.drag?.moved]);

  // The note lit: the dragged number's, else the one hovered.
  const lit = t.drag?.moved ? Object.entries(spec.notes).find(([, n]) => n.param === t.drag!.name)?.[0] ?? null : hover;
  const curves = spec.plot ? fns.slice(0, spec.plot.curves.length) : [];
  const planeFns = spec.plane ? fns.slice(curves.length) : [];

  return (
    <figure className="viz vx-formula">
      {spec.title && <figcaption className="viz-title">{spec.title}</figcaption>}
      <div
        ref={stage}
        className={`vx-stage${lit ? " has-lit" : ""}${t.drag?.moved ? " dragging" : ""}`}
        style={layout ? { paddingTop: layout.padTop, paddingBottom: layout.padBottom } : undefined}
        onPointerDown={t.onPointerDown}
        onKeyDown={t.onKeyDown}
        onPointerOver={(e) => {
          const el = (e.target as Element).closest("[data-note], [data-annotation], [data-tangle-param]") as HTMLElement | null;
          const name = el?.dataset.note ?? el?.dataset.annotation ?? (el?.dataset.tangleParam ? Object.entries(spec.notes).find(([, n]) => n.param === el.dataset.tangleParam)?.[0] : undefined);
          setHover(name ?? null);
        }}
        onPointerLeave={() => setHover(null)}
      >
        {layout && (
          <svg className="vx-tints" aria-hidden="true">
            {layout.tints.map((r, i) => (
              <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} rx={4} fill={r.color} className={lit === r.name ? "lit" : ""} />
            ))}
          </svg>
        )}
        <div ref={host} className="vx-tex" />
        {layout && (
          <svg className="vx-arrows" aria-hidden="true">
            {layout.arrows.map((a) => (
              <g key={a.name} stroke={a.color} className={lit === a.name ? "lit" : ""} data-annotation={a.name}>
                <path d={a.d} fill="none" />
                <path d={a.head} fill="none" />
              </g>
            ))}
          </svg>
        )}
        {layout?.labels.map((l) => (
          <div key={l.name} className={`vx-label${lit === l.name ? " lit" : ""}`} data-annotation={l.name} style={{ left: l.x, top: l.y, borderColor: l.color }} dangerouslySetInnerHTML={{ __html: l.html }} />
        ))}
        {t.editing && (
          <Editor
            key={t.editing.name}
            param={spec.params[t.editing.name]}
            value={t.values[t.editing.name]}
            at={t.editing.at}
            host={stage.current}
            onDone={(v) => {
              if (v !== null) t.set(t.editing!.name, v, true);
              t.setEditing(null);
            }}
          />
        )}
      </div>
      {error && <p className="viz-bad">This formula did not render: {error}</p>}
      {spec.plot && <CurvePlot plot={spec.plot} fns={curves} values={t.values} before={t.committed} showBefore={Boolean(t.drag?.moved)} />}
      {spec.plane && <Plane spec={{ kind: "plane", ...spec.plane } as never} fns={planeFns} values={t.values} before={t.drag?.moved ? t.committed : undefined} />}
      <div className="vx-foot">
        <span className="vx-hint">drag a coloured number across, or click it to type; Shift for big steps, Alt for small</span>
        <button type="button" className="vx-reset" onClick={t.reset} disabled={!t.changed}>
          reset
        </button>
      </div>
      {spec.caption && <figcaption className="viz-caption">{spec.caption}</figcaption>}
    </figure>
  );
}

/* --- a sentence with numbers in it ------------------------------------------------------------ */

export function Sentence({ spec, fns }: { spec: SentenceSpec; fns: Fn[] }) {
  const t = useTangle(spec.params);
  const host = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<Record<string, number>>(() => Object.fromEntries(Object.keys(spec.choices).map((k) => [k, 0])));
  const outNames = Object.keys(spec.outputs);
  const scope = (vals: Vals): Vals => {
    const v: Vals = { ...vals, ...picked };
    outNames.forEach((n, i) => (v[n] = fns[i](v)));
    return v;
  };
  const now = scope(t.values);
  const was = scope(t.committed);
  const pieces = sentencePieces(spec.text);
  return (
    <figure className="viz vx-sentence">
      <div ref={host} className="vx-words" onPointerDown={t.onPointerDown} onKeyDown={t.onKeyDown}>
        {pieces.map((p, i) => {
          if (p.kind === "text") return <span key={i}>{p.text}</span>;
          const name = p.name;
          if (name in spec.params) {
            const prm = spec.params[name];
            return (
              <span
                key={i}
                className={`vx-num${t.drag?.name === name && t.drag.moved ? " active" : ""}`}
                data-tangle-param={name}
                tabIndex={0}
                role="slider"
                aria-label={prm.label}
                aria-valuenow={t.values[name]}
                aria-valuemin={prm.min}
                aria-valuemax={prm.max}
                style={{ "--vx-c": tone(prm.tone) } as React.CSSProperties}
              >
                {formatValue(t.values[name], prm.digits)}
              </span>
            );
          }
          if (name in spec.choices) {
            const opts = spec.choices[name];
            return (
              <button key={i} type="button" className="vx-choice" title="click for the next option" onClick={() => setPicked((c) => ({ ...c, [name]: (c[name] + 1) % opts.length }))}>
                {opts[picked[name]]}
              </button>
            );
          }
          const o = spec.outputs[name];
          return (
            <output key={i} className="vx-out">
              {o.prefix}
              {formatValue(now[name], o.digits)}
              {o.suffix}
            </output>
          );
        })}
      </div>
      {t.editing && (
        <Editor
          key={t.editing.name}
          param={spec.params[t.editing.name]}
          value={t.values[t.editing.name]}
          at={t.editing.at}
          host={host.current}
          onDone={(v) => {
            if (v !== null) t.set(t.editing!.name, v, true);
            t.setEditing(null);
          }}
        />
      )}
      {spec.plot && <CurvePlot plot={spec.plot} fns={fns.slice(outNames.length)} values={now} before={was} showBefore={Boolean(t.drag?.moved)} />}
      {spec.caption && <figcaption className="viz-caption">{spec.caption}</figcaption>}
    </figure>
  );
}

/* --- a distribution carried by one number ------------------------------------------------------ */

export function Distribution({ spec }: { spec: DistributionSpec }) {
  const names = Object.keys(spec.params);
  const [params, setParams] = useState<Vals>(spec.params);
  const [before, setBefore] = useState<Vals>(spec.params);
  const [dragging, setDragging] = useState(false);
  const ref = useRef<{ x: number; y: number; start: Vals } | null>(null);
  const discrete = Boolean(FAMILIES[spec.family].discrete);

  const keep = useCallback((name: string, v: number): number => {
    const [lo, hi] = distBounds(spec.family, name, spec.steps[name]);
    let out = v;
    if (lo !== null) out = Math.max(lo, out);
    if (hi !== null) out = Math.min(hi, out);
    if (FAMILIES[spec.family].integer?.includes(name)) out = Math.round(out);
    return Number(out.toFixed(6));
  }, [spec.family, spec.steps]);

  const apply = useCallback((start: Vals, dx: number, dy: number): Vals => {
    const next = { ...start };
    const [a, b] = names;
    next[a] = keep(a, start[a] + Math.trunc(dx / 2) * spec.steps[a]);
    if (b) next[b] = keep(b, start[b] + Math.trunc(-dy / 2) * spec.steps[b]);
    if (spec.family === "randint" && next.high <= next.low) next.high = next.low + 1;
    return next;
  }, [names, keep, spec.steps, spec.family]);

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const r = ref.current;
      if (!r) return;
      setDragging(true);
      setParams(apply(r.start, e.clientX - r.x, e.clientY - r.y));
    };
    const up = () => {
      if (!ref.current) return;
      ref.current = null;
      setDragging(false);
      setParams((p) => {
        setBefore(p);
        return p;
      });
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    return () => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
    };
  }, [apply]);

  const label = fillTemplate(spec.template, spec.family, params, spec.digits);
  const number = (
    <span
      className="vx-num vx-dist"
      tabIndex={0}
      role="slider"
      aria-label={`${spec.family}: ${names.join(" and ")}. Drag across for ${names[0]}${names[1] ? `, up and down for ${names[1]}` : ""}; or use the arrow keys.`}
      aria-valuetext={label}
      style={{ "--vx-c": tone(0), cursor: names[1] ? "move" : "ew-resize" } as React.CSSProperties}
      onPointerDown={(e) => {
        e.preventDefault();
        ref.current = { x: e.clientX, y: e.clientY, start: params };
      }}
      onKeyDown={(e) => {
        const [a, b] = names;
        const step = (n: string, d: number) => ({ ...params, [n]: keep(n, params[n] + d * spec.steps[n]) });
        let next: Vals | null = null;
        if (e.key === "ArrowRight") next = step(a, 1);
        else if (e.key === "ArrowLeft") next = step(a, -1);
        else if (e.key === "ArrowUp" && b) next = step(b, 1);
        else if (e.key === "ArrowDown" && b) next = step(b, -1);
        if (next) {
          e.preventDefault();
          setParams(next);
          setBefore(next);
        }
      }}
    >
      {label}
    </span>
  );
  const [mean, sd] = moments(spec.family, params);
  return (
    <figure className="viz vx-distribution">
      {spec.title && <figcaption className="viz-title">{spec.title}</figcaption>}
      <p className="vx-words">
        {spec.text ? spec.text.split("{dist}").flatMap((part, i) => (i ? [<span key={i}>{number}</span>, <span key={`t${i}`}>{part}</span>] : [<span key={i}>{part}</span>])) : number}
      </p>
      <DistChart family={spec.family} params={params} before={dragging ? before : null} discrete={discrete} />
      <p className="vx-read">
        {spec.family}({names.map((n) => `${n} = ${FAMILIES[spec.family].integer?.includes(n) ? params[n] : formatValue(params[n], 3)}`).join(", ")}) · mean {formatValue(mean, 3)} · sd {formatValue(sd, 3)}
      </p>
      {spec.caption && <figcaption className="viz-caption">{spec.caption}</figcaption>}
    </figure>
  );
}

function DistChart({ family, params, before, discrete }: { family: string; params: Vals; before: Vals | null; discrete: boolean }) {
  const W = 520, H = 200, P = { l: 12, r: 12, t: 10, b: 24 };
  const [lo, hi] = useMemo(() => {
    const a = shownRange(family, params);
    if (!before) return a;
    const b = shownRange(family, before);
    return [Math.min(a[0], b[0]), Math.max(a[1], b[1])] as [number, number];
  }, [family, params, before]);
  const xs = useMemo(() => (discrete ? Array.from({ length: Math.min(200, hi - lo + 1) }, (_, i) => lo + i) : Array.from({ length: 200 }, (_, i) => lo + ((hi - lo) * i) / 199)), [lo, hi, discrete]);
  const now = xs.map((x) => density(family, params, x));
  const was = before ? xs.map((x) => density(family, before, x)) : [];
  const top = Math.max(1e-9, ...[...now, ...was].filter(Number.isFinite));
  const X = (x: number) => P.l + ((x - lo) / (hi - lo || 1)) * (W - P.l - P.r);
  const Y = (y: number) => H - P.b - (Math.min(y, top) / top) * (H - P.t - P.b);
  const line = (ys: number[]) => ys.map((y, i) => `${i ? "L" : "M"}${X(xs[i]).toFixed(1)} ${Y(y).toFixed(1)}`).join("");
  const bw = discrete ? Math.max(1, ((W - P.l - P.r) / xs.length) * 0.7) : 0;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="viz-svg vx-plot" role="img" aria-label={`the ${discrete ? "probability of each value" : "density"}`}>
      <line x1={P.l} y1={H - P.b} x2={W - P.r} y2={H - P.b} className="viz-axis" />
      {discrete ? (
        <>
          {was.map((y, i) => <rect key={`w${i}`} x={X(xs[i]) - bw / 2} y={Y(y)} width={bw} height={H - P.b - Y(y)} fill="none" stroke={tone(0)} strokeOpacity={0.45} strokeDasharray="3 3" />)}
          {now.map((y, i) => <rect key={i} x={X(xs[i]) - bw / 2} y={Y(y)} width={bw} height={H - P.b - Y(y)} fill={tone(0)} fillOpacity={0.75} />)}
        </>
      ) : (
        <>
          {before && <path d={line(was)} fill="none" stroke={tone(0)} strokeOpacity={0.45} strokeWidth={1.4} strokeDasharray="5 4" />}
          <path d={`${line(now)}L${X(hi)} ${H - P.b}L${X(lo)} ${H - P.b}Z`} fill={tone(0)} fillOpacity={0.18} />
          <path d={line(now)} fill="none" stroke={tone(0)} strokeWidth={2} />
        </>
      )}
      <text x={P.l} y={H - 6} className="viz-tick">{fmt(lo)}</text>
      <text x={W - P.r} y={H - 6} className="viz-tick viz-end">{fmt(hi)}</text>
    </svg>
  );
}

/* --- a derivation stepped through --------------------------------------------------------------- */

export function Derivation({ spec }: { spec: DerivationSpec }) {
  const total = spec.steps.length + (spec.spotlight ? 1 : 0);
  const [step, setStep] = useState(0);
  const go = (n: number) => setStep(clamp(n, 0, total - 1));
  const spot = spec.spotlight && step >= spec.steps.length;
  const focus = Math.min(step, spec.steps.length - 1);
  const html = useMemo(() => spec.steps.map((s) => katex.renderToString(s.tex, { throwOnError: false, displayMode: true })), [spec.steps]);
  return (
    <figure
      className="viz vx-derivation"
      tabIndex={0}
      aria-label={`${spec.title ?? "a derivation"}: step ${step + 1} of ${total}. Arrow keys step through it.`}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === " ") {
          e.preventDefault();
          go(step + 1);
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          go(step - 1);
        }
      }}
    >
      {spec.title && <figcaption className="viz-title">{spec.title}</figcaption>}
      <div className="vx-deriv-stage">
        {spec.steps.map((s, i) => {
          const rel = i - focus;
          const current = rel === 0;
          const previous = rel === -1 && !spot;
          const framed = spot && i === spec.steps.length - 1;
          return (
            <div
              key={i}
              className="vx-deriv-slot"
              aria-hidden={!current}
              style={{ transform: `translate(-50%, calc(-50% + ${rel * 96}px)) scale(${current ? (framed ? 1.12 : 1) : 0.9})`, opacity: current ? 1 : previous ? 0.35 : 0 }}
            >
              <div className={`vx-deriv-tex${framed ? " framed" : ""}`} dangerouslySetInnerHTML={{ __html: html[i] }} />
              {s.note && <p className="vx-deriv-note" style={{ opacity: current && !spot ? 1 : 0 }} dangerouslySetInnerHTML={{ __html: noteHtml(s.note) }} />}
            </div>
          );
        })}
      </div>
      <div className="viz-steps">
        <button type="button" onClick={() => go(step - 1)} disabled={step === 0} aria-label="Previous step">‹</button>
        <span className="viz-steps-at">{step + 1} / {total}</span>
        <button type="button" onClick={() => go(step + 1)} disabled={step === total - 1} aria-label="Next step">›</button>
      </div>
      {spec.caption && <figcaption className="viz-caption">{spec.caption}</figcaption>}
    </figure>
  );
}

/* --- a network of formulas ------------------------------------------------------------------------ */

export function Formulas({ spec, fns }: { spec: FormulasSpec; fns: Fn[] }) {
  const t = useTangle(spec.params);
  const stage = useRef<HTMLDivElement>(null);
  const boxes = useRef<Record<string, HTMLDivElement | null>>({});
  const [arrows, setArrows] = useState<{ from: string; d: string; head: string }[]>([]);
  const [hover, setHover] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Producers get colours: "this came from formula X".
  const producers = useMemo(() => [...new Set(spec.formulas.flatMap((f) => f.uses))], [spec.formulas]);
  const colorOf = (name: string) => (producers.includes(name) ? tone(producers.indexOf(name) + 2) : "var(--text-2)");
  const byName = useMemo(() => Object.fromEntries(spec.formulas.map((f) => [f.name, f])), [spec.formulas]);

  // Values, in the order the layers give: each formula with `f` from the numbers and the formulas above it.
  const compute = useCallback((vals: Vals): Record<string, number | null> => {
    const out: Record<string, number | null> = {};
    const scope: Vals = { ...vals };
    const fnOf = new Map<string, Fn>();
    let k = 0;
    for (const f of spec.formulas) if (f.f) fnOf.set(f.name, fns[k++]);
    for (const row of spec.layers) {
      for (const name of row) {
        const fn = fnOf.get(name);
        if (!fn) {
          out[name] = null;
          continue;
        }
        const v = fn(scope);
        out[name] = Number.isFinite(v) ? v : null;
        if (out[name] !== null) scope[name] = out[name]!;
      }
    }
    return out;
  }, [spec.formulas, spec.layers, fns]);
  const outputs = compute(t.values);
  const live = Boolean(t.drag?.moved || t.editing);

  // Each formula drawn: its numbers draggable, each \use{x} as x's symbol (or its value while changing).
  useLayoutEffect(() => {
    const errs: Record<string, string> = {};
    for (const f of spec.formulas) {
      const el = boxes.current[f.name]?.querySelector<HTMLElement>(".vx-dag-tex");
      if (!el) continue;
      const src = f.tex
        .replace(/\\use\{([A-Za-z][A-Za-z0-9_]*)\}/g, (_, u: string) => {
          const v = outputs[u];
          const shown = live && v !== null ? formatValue(v, byName[u].digits) : byName[u].symbol;
          return String.raw`\htmlData{use=${u}}{${shown}}`;
        })
        .replace(/\\tangle\{([A-Za-z][A-Za-z0-9_]*)\}/g, (_, n: string) => paramTex(n, spec.params[n], t.values[n], spec.params[n].display === "number" || t.drag?.name === n || t.editing?.name === n));
      try {
        katex.render(src, el, { ...KATEX, displayMode: true });
      } catch (e) {
        errs[f.name] = e instanceof Error ? e.message : String(e);
        continue;
      }
      dressParams(el, spec.params, t.values, t.drag?.moved ? t.drag.name : null);
      for (const u of el.querySelectorAll<HTMLElement>("[data-use]")) u.style.setProperty("--vx-c", colorOf(u.dataset.use!));
    }
    setErrors(errs);
    measure();
  }, [spec, t.values, t.drag, t.editing, live]); // eslint-disable-line react-hooks/exhaustive-deps

  // KaTeX's fonts move every glyph when they arrive: measure the arrows again then, and on resize.
  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(s);
    document.fonts?.ready.then(() => measure());
    const timers = [setTimeout(measure, 120), setTimeout(measure, 600)];
    return () => {
      ro.disconnect();
      timers.forEach(clearTimeout);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Arrows: from the bottom of each producer to the top of each place it is used. */
  function measure() {
    const s = stage.current;
    if (!s) return;
    const base = s.getBoundingClientRect();
    const k = scaleOf(s, base);
    const next: { from: string; d: string; head: string }[] = [];
    for (const f of spec.formulas) {
      const box = boxes.current[f.name];
      if (!box) continue;
      for (const use of box.querySelectorAll<HTMLElement>("[data-use]")) {
        const from = boxes.current[use.dataset.use!];
        if (!from) continue;
        const a = from.getBoundingClientRect();
        const b = termRect(use);
        const x1 = (a.left + a.width / 2 - base.left) / k, y1 = (a.bottom - base.top) / k + 2;
        const x2 = ((b.left + b.right) / 2 - base.left) / k, y2 = (b.top - base.top) / k - 3;
        const my = (y1 + y2) / 2;
        next.push({ from: use.dataset.use!, d: `M ${x1} ${y1} C ${x1} ${my} ${x2} ${my} ${x2} ${y2}`, head: `M ${x2 - 4} ${y2 - 7} L ${x2} ${y2} L ${x2 + 4} ${y2 - 7}` });
      }
    }
    setArrows(next);
  }

  // What a hovered formula touches: what it uses, and what uses it.
  const related = useMemo(() => {
    if (!hover) return null;
    const up = new Set<string>([hover]);
    const walkUp = (n: string) => byName[n]?.uses.forEach((u) => (up.has(u) ? null : (up.add(u), walkUp(u))));
    walkUp(hover);
    const down = new Set<string>([hover]);
    const walkDown = (n: string) => spec.formulas.filter((f) => f.uses.includes(n)).forEach((f) => (down.has(f.name) ? null : (down.add(f.name), walkDown(f.name))));
    walkDown(hover);
    return new Set([...up, ...down]);
  }, [hover, byName, spec.formulas]);

  return (
    <figure className="viz vx-dag">
      {spec.title && <figcaption className="viz-title">{spec.title}</figcaption>}
      <div ref={stage} className="vx-dag-stage" onPointerDown={t.onPointerDown} onKeyDown={t.onKeyDown}>
        <svg className="vx-dag-arrows" aria-hidden="true">
          {arrows.map((a, i) => (
            <g key={i} stroke={colorOf(a.from)} className={related && !related.has(a.from) ? "faded" : ""}>
              <path d={a.d} fill="none" />
              <path d={a.head} fill="none" />
            </g>
          ))}
        </svg>
        {spec.layers.map((row, r) => (
          <div key={r} className="vx-dag-row">
            {row.map((name) => {
              const f = byName[name];
              return (
                <div
                  key={name}
                  ref={(el) => {
                    boxes.current[name] = el;
                  }}
                  className={`vx-dag-box${related && !related.has(name) ? " faded" : ""}`}
                  style={{ borderColor: producers.includes(name) ? colorOf(name) : undefined }}
                  onPointerEnter={() => setHover(name)}
                  onPointerLeave={() => setHover(null)}
                >
                  <div className="vx-dag-tex" />
                  {errors[name] && <p className="viz-bad">{errors[name]}</p>}
                  <div className="vx-dag-label">
                    {f.label}
                    {outputs[name] !== null && <b> = {formatValue(outputs[name]!, f.digits)}</b>}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
        {t.editing && (
          <Editor
            key={t.editing.name}
            param={spec.params[t.editing.name]}
            value={t.values[t.editing.name]}
            at={t.editing.at}
            host={stage.current}
            onDone={(v) => {
              if (v !== null) t.set(t.editing!.name, v, true);
              t.setEditing(null);
            }}
          />
        )}
      </div>
      {Object.values(spec.notes).length > 0 && (
        <ul className="vx-dag-notes">
          {Object.entries(spec.notes).map(([name, n]) => (
            <li key={name} dangerouslySetInnerHTML={{ __html: `<b>${escapeHtml(name)}</b>: ${noteHtml(n.text)}` }} />
          ))}
        </ul>
      )}
      <div className="vx-foot">
        <span className="vx-hint">drag a number; values flow down the arrows. Hover a formula to see what it depends on and what depends on it.</span>
        <button type="button" className="vx-reset" onClick={t.reset} disabled={!t.changed}>
          reset
        </button>
      </div>
      {spec.caption && <figcaption className="viz-caption">{spec.caption}</figcaption>}
    </figure>
  );
}
