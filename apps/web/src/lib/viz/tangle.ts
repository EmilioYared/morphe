/**
 * Draggable numbers, shared by every figure that has them (a formula, a sentence, a network of
 * formulas): what a parameter is, how a drag becomes a value, how a value is shown.
 *
 * After wigglystuff's TangleLatex and Tangle (MIT, Copyright (c) 2022 Vincent D. Warmerdam,
 * https://github.com/koaning/wigglystuff), themselves after Bret Victor's Tangle: a number in the
 * text is the control. Pure: no DOM, so it is tested.
 */

export interface TangleParam {
  value: number;
  min: number;
  max: number;
  step: number;
  /** Decimals shown. */
  digits: number;
  /** "symbol" shows `symbol` until the number is dragged or edited. */
  display: "number" | "symbol";
  symbol: string;
  label: string;
  /** Drag distance for one step, in pixels. */
  pixelsPerStep: number;
  /** Index into the figure's palette. */
  tone: number;
}

export const TANGLE_RE = /\\tangle\{([A-Za-z][A-Za-z0-9_]*)\}/g;
export const NOTE_RE = /\\note\{([A-Za-z][A-Za-z0-9_]*)\}/g;
export const USE_RE = /\\use\{([A-Za-z][A-Za-z0-9_]*)\}/g;
export const NAME = /^[A-Za-z][A-Za-z0-9_]*$/;

export const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Round to the step's own precision, so 0.1 + 0.2 shows as 0.3. */
export function roundForStep(value: number, step: number): number {
  const precision = Math.max(0, (String(step).split(".")[1] || "").length);
  return Number(value.toFixed(precision + 2));
}

/** A typed value, placed on the step grid and inside the range. */
export function snap(value: number, p: Pick<TangleParam, "min" | "max" | "step">): number {
  const snapped = p.min + Math.round((value - p.min) / p.step) * p.step;
  return roundForStep(clamp(snapped, p.min, p.max), p.step);
}

/** The value a drag of `dx` pixels gives, from `start`. Shift is ten times coarser, Alt ten times finer. */
export function dragged(start: number, dx: number, p: Pick<TangleParam, "min" | "max" | "step" | "pixelsPerStep">, mult = 1): number {
  const steps = Math.trunc(dx / p.pixelsPerStep);
  return roundForStep(clamp(start + steps * p.step * mult, p.min, p.max), p.step * mult);
}

/** A value as shown: fixed decimals, and never "-0.0". */
export function formatValue(value: number, digits: number): string {
  const safe = Math.abs(value) < 10 ** -(digits + 1) ? 0 : value;
  return safe.toFixed(digits);
}

/** A parameter as written in a spec, checked and given its defaults. Throws a sentence. */
export function readParam(name: string, raw: unknown, index: number): TangleParam {
  if (!NAME.test(name)) throw new Error(`a parameter needs a name like k or alpha, not ${JSON.stringify(name)}`);
  const r = (raw ?? {}) as Record<string, unknown>;
  const value = r.value, min = r.min ?? r.from ?? -100, max = r.max ?? r.to ?? 100, step = r.step ?? 1;
  if (!finite(value)) throw new Error(`parameter ${name} needs a starting value`);
  if (!finite(min) || !finite(max) || min >= max) throw new Error(`parameter ${name} needs min < max, both numbers`);
  if (!finite(step) || step <= 0) throw new Error(`parameter ${name} needs a positive step`);
  if (value < min || value > max) throw new Error(`parameter ${name} starts outside its range`);
  const digits = r.digits === undefined ? Math.max(0, (String(step).split(".")[1] || "").length) : r.digits;
  if (!Number.isInteger(digits) || (digits as number) < 0 || (digits as number) > 8) throw new Error(`parameter ${name} digits must be 0 to 8`);
  const display = r.display === "symbol" ? "symbol" : "number";
  return {
    value,
    min,
    max,
    step,
    digits: digits as number,
    display,
    symbol: typeof r.symbol === "string" && r.symbol ? r.symbol : name,
    label: typeof r.label === "string" && r.label ? r.label : name,
    pixelsPerStep: finite(r.pixelsPerStep) && r.pixelsPerStep > 0 ? r.pixelsPerStep : 7,
    tone: finite(r.tone) ? r.tone : index,
  };
}

/** Every name a marker uses, in order of first appearance. */
export function markers(tex: string, re: RegExp): string[] {
  const out: string[] = [];
  for (const m of tex.matchAll(new RegExp(re.source, "g"))) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

/** A note as written: text, or text with a side. Its text may hold inline $math$ and **bold**. */
export interface TangleNote {
  text: string;
  side: "auto" | "top" | "bottom";
  /** The parameter it explains, when it wraps exactly one: `\note{w}{\tangle{sigma}}`. */
  param: string | null;
}

export function readNotes(tex: string, raw: unknown, params: string[]): Record<string, TangleNote> {
  const given = (raw ?? {}) as Record<string, unknown>;
  if (typeof given !== "object" || Array.isArray(given)) throw new Error("notes must map a name to its text");
  const used = markers(tex, NOTE_RE);
  const out: Record<string, TangleNote> = {};
  for (const name of used) {
    const r = given[name];
    const text = typeof r === "string" ? r : (r as { text?: unknown } | undefined)?.text;
    if (typeof text !== "string" || !text.trim()) throw new Error(`\\note{${name}} has no text in "notes"`);
    const side = (r as { side?: string } | undefined)?.side;
    const wrapped = new RegExp(String.raw`\\note\{${name}\}\{\s*\\tangle\{([A-Za-z][A-Za-z0-9_]*)\}\s*\}`).exec(tex);
    out[name] = {
      text,
      side: side === "top" || side === "bottom" ? side : "auto",
      param: wrapped && params.includes(wrapped[1]) ? wrapped[1] : null,
    };
  }
  for (const name of Object.keys(given)) {
    if (!used.includes(name)) throw new Error(`note "${name}" is not marked with \\note{${name}}{...} in the formula`);
  }
  return out;
}

/** A sentence's text cut into words and the names in braces: `{n}` a draggable number, a choice or an output. */
export type SentencePiece = { kind: "text"; text: string } | { kind: "slot"; name: string };

export function sentencePieces(text: string): SentencePiece[] {
  const out: SentencePiece[] = [];
  let at = 0;
  for (const m of text.matchAll(/\{([A-Za-z][A-Za-z0-9_]*)\}/g)) {
    if (m.index! > at) out.push({ kind: "text", text: text.slice(at, m.index) });
    out.push({ kind: "slot", name: m[1] });
    at = m.index! + m[0].length;
  }
  if (at < text.length) out.push({ kind: "text", text: text.slice(at) });
  return out;
}

/** Spread labels along a row: each centred on its term if it can be, never overlapping, inside [min, max]. */
export function packRow<T extends { cx: number; w: number; x?: number }>(items: T[], min: number, max: number, gap = 16): T[] {
  for (const it of items) it.x = it.cx - it.w / 2;
  for (let i = 0; i < items.length; i++) {
    const floor = i === 0 ? min : items[i - 1].x! + items[i - 1].w + gap;
    items[i].x = Math.max(items[i].x!, floor);
  }
  for (let i = items.length - 1; i >= 0; i--) {
    const ceiling = i === items.length - 1 ? max : items[i + 1].x! - gap;
    items[i].x = Math.max(min, Math.min(items[i].x!, ceiling - items[i].w));
  }
  return items;
}

/** Layers of a network of formulas: each one row below the deepest formula it uses; `row` pushes one down.
 *  Throws on a cycle, naming it. */
export function layers(names: string[], uses: Record<string, string[]>, rows: Record<string, number> = {}): string[][] {
  const depth: Record<string, number> = {};
  const visiting = new Set<string>();
  const visit = (n: string, path: string[]): number => {
    if (n in depth) return depth[n];
    if (visiting.has(n)) throw new Error(`the formulas use each other in a circle: ${[...path, n].join(" → ")}`);
    visiting.add(n);
    const below = Math.max(-1, ...(uses[n] ?? []).map((u) => visit(u, [...path, n])));
    visiting.delete(n);
    depth[n] = Math.max(below + 1, rows[n] ?? 0);
    return depth[n];
  };
  for (const n of names) visit(n, []);
  const out: string[][] = [];
  for (const n of names) (out[depth[n]] ??= []).push(n);
  // Order each row by where its producers sit above it, so arrows cross less.
  for (let r = 1; r < out.length; r++) {
    if (!out[r]) continue;
    const pos = (n: string) => {
      const ps = (uses[n] ?? []).map((u) => (out[depth[u]] ?? []).indexOf(u) / Math.max(1, (out[depth[u]] ?? []).length));
      return ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : 0.5;
    };
    out[r].sort((a, b) => pos(a) - pos(b));
  }
  return out.map((r) => r ?? []);
}
