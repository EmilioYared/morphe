/**
 * What a ```viz fence holds, and what it has to satisfy to be drawn.
 *
 * The tutor writes these. So the rule here is the same one the markdown
 * renderer already follows — nothing generated is trusted — and everything
 * is checked before a pixel is drawn: every expression parses, every name a
 * curve uses is either `x` or a declared parameter, every range is finite
 * and ordered, every grid is rectangular.
 *
 * A spec that fails any of these is reported with the reason rather than
 * drawn partially. A figure that silently loses a curve is worse than one
 * that says it is wrong, because the learner reads the half that rendered
 * as the whole lesson.
 */

import { compile, names, parse, ExprError } from "./expr.ts";
import { FAMILIES, bounds as distBounds } from "./distributions.ts";
import { tikzRefusal } from "./tikzrules.ts";
import { markers, NAME, readNotes, readParam, layers, sentencePieces, TANGLE_RE, USE_RE, type TangleNote, type TangleParam } from "./tangle.ts";

export interface Param {
  name: string;
  from: number;
  to: number;
  value: number;
  label?: string;
  /** Slider granularity. Defaults to a hundredth of the range. */
  step?: number;
}

export interface Curve {
  /** An expression in `x` and the declared parameters. */
  f: string;
  label?: string;
  /** Index into the figure's palette. Defaults to the curve's position. */
  tone?: number;
  dashed?: boolean;
}

export interface PlotSpec {
  kind: "plot";
  title?: string;
  caption?: string;
  x: [number, number];
  /** Left out, the y range is taken from what the curves actually do. */
  y?: [number, number];
  curves: Curve[];
  params?: Param[];
  /** Axis labels. */
  xlabel?: string;
  ylabel?: string;
}

export interface GridSpec {
  kind: "grid";
  title?: string;
  caption?: string;
  /** Row-major. Every row must be the same length. */
  cells: number[][];
  /** A window the learner can step across the grid -- a kernel, a receptive
   *  field, an attention span. */
  window?: { w: number; h: number };
  /** Drawn beside the grid, and multiplied into the window when both are
   *  present, so the figure can show what a convolution computes. */
  kernel?: number[][];
  labels?: { rows?: string; cols?: string };
}

export interface NetSpec {
  kind: "net";
  title?: string;
  caption?: string;
  layers: { n: number; label?: string }[];
  /** Step the signal through the layers, forward or backward. */
  flow?: "forward" | "backward";
}

/** A formula becoming the next, one step at a time, each with a few words. */
export interface EquationSpec {
  kind: "equation";
  title?: string;
  caption?: string;
  steps: { tex: string; note?: string }[];
}

/** Boxes and arrows, revealed in the order the boxes are listed. */
export interface DiagramSpec {
  kind: "diagram";
  title?: string;
  caption?: string;
  nodes: { id: string; label: string; group?: string }[];
  edges: { from: string; to: string; label?: string }[];
  direction?: "right" | "down";
}

/** A small table of real values, revealed a row at a time. */
export interface NumbersSpec {
  kind: "numbers";
  title?: string;
  caption?: string;
  columns: string[];
  rows: string[][];
}

/** One sentence held large: the crux, said once. */
export interface StatementSpec {
  kind: "statement";
  text: string;
  caption?: string;
}

/** The plane a 2x2 matrix transforms: the grid carried along, the basis vectors where they land, the
 *  unit square's area (the determinant) and the lines that stay put (eigenvectors). The matrix's
 *  entries and the vectors' coordinates are expressions in the declared parameters, so the learner
 *  can drag a matrix and watch the plane move. */
export interface PlaneSpec {
  kind: "plane";
  title?: string;
  caption?: string;
  matrix: [[string | number, string | number], [string | number, string | number]];
  params?: Param[];
  vectors?: { x: string | number; y: string | number; label?: string; before?: boolean }[];
  show?: { grid?: boolean; basis?: boolean; square?: boolean; eigen?: boolean; original?: boolean };
  /** Half the width of the view, in units. Defaults to 4. */
  extent?: number;
}

/** What a formula's numbers drive beside it: a plot of curves, or the plane a matrix transforms. */
export interface FormulaPlot {
  x: [number, number];
  y?: [number, number];
  curves: Curve[];
  xlabel?: string;
  ylabel?: string;
}

/** A formula whose numbers are dragged in place (`\tangle{a}`) and whose parts carry notes
 *  (`\note{name}{tex}`), after wigglystuff's TangleLatex. The numbers can drive a plot or a plane
 *  beside it, and what it showed before the drag stays, dashed, until the drag ends. */
export interface FormulaSpec {
  kind: "formula";
  title?: string;
  caption?: string;
  tex: string;
  params: Record<string, TangleParam>;
  notes: Record<string, TangleNote>;
  /** While one number is dragged, show every symbolic number as its value. */
  revealAll?: boolean;
  plot?: FormulaPlot;
  plane?: Omit<PlaneSpec, "kind" | "params" | "title" | "caption">;
}

/** A sentence with numbers in it to drag, choices to cycle and outputs that follow: Bret Victor's
 *  Tangle. `{name}` in the text is a parameter, a choice or an output. */
export interface SentenceSpec {
  kind: "sentence";
  text: string;
  caption?: string;
  params: Record<string, TangleParam>;
  choices: Record<string, string[]>;
  outputs: Record<string, { f: string; digits: number; prefix: string; suffix: string }>;
  plot?: FormulaPlot;
}

/** A distribution carried by one inline number, after wigglystuff's TangleDistribution: drag across
 *  for its first parameter, up and down for its second, and its chart follows. */
export interface DistributionSpec {
  kind: "distribution";
  title?: string;
  caption?: string;
  family: string;
  params: Record<string, number>;
  steps: Record<string, number>;
  /** The inline text: `{mean}`, `{sd}` and the family's parameters. */
  template: string;
  /** A sentence around it, with `{dist}` where the number goes. */
  text?: string;
  digits: number;
}

/** A derivation stepped through: the current line centred, the one before it dimmed above, a
 *  caption under, and the result framed at the end. After wigglystuff's FormulaAnimation. */
export interface DerivationSpec {
  kind: "derivation";
  title?: string;
  caption?: string;
  steps: { tex: string; note?: string }[];
  spotlight: boolean;
}

/** Formulas wired by where each output is used (`\use{name}`), laid out top to bottom, after
 *  wigglystuff's FormulaDAG. A formula with `f` computes its value from the numbers and the formulas
 *  it uses, live as a number is dragged. */
export interface FormulasSpec {
  kind: "formulas";
  title?: string;
  caption?: string;
  formulas: { name: string; tex: string; symbol: string; label: string; f?: string; digits: number; uses: string[] }[];
  params: Record<string, TangleParam>;
  notes: Record<string, TangleNote>;
  layers: string[][];
}

/** A GeoGebra construction: the commands a model writes in GeoGebra's own language, run in the
 *  app's local copy of GeoGebra (public/vendor/geogebra, nothing fetched): points you drag, sliders,
 *  vectors, functions, 3D. Commands that would run a script or reach the network are refused. */
export interface GeoGebraSpec {
  kind: "geogebra";
  title?: string;
  caption?: string;
  commands: string[];
  /** "2d" (the graphics view) or "3d" (the 3D view). */
  view: "2d" | "3d";
  /** The algebra view beside the graphics: what each object is, as GeoGebra writes it. */
  algebra: boolean;
  /** xmin, xmax, ymin, ymax (2d), or with zmin, zmax (3d). */
  window?: number[];
  height: number;
}

/** A Mermaid diagram: flowcharts, sequence, state and class diagrams, mind maps, laid out by Mermaid. */
export interface MermaidSpec {
  kind: "mermaid";
  title?: string;
  caption?: string;
  code: string;
}

/** A TikZ picture (a tikzpicture or a tikzcd commutative diagram), compiled to SVG on this machine
 *  (lib/tikz.ts): textbook figures and commutative diagrams. */
export interface TikzSpec {
  kind: "tikz";
  title?: string;
  caption?: string;
  code: string;
}

/** GeoGebra commands that run a script, reach the network or reach outside the figure. */
export const GEOGEBRA_REFUSED = /\b(Execute|RunClickScript|RunUpdateScript|SetClickScript|SetUpdateScript|JavaScript|OpenURL)\b|https?:|<\s*script/i;

/** The kinds a learner steps through by key or click. */
export const STEPPED = ["equation", "diagram", "numbers"] as const;

export type Spec =
  | PlotSpec | GridSpec | NetSpec | EquationSpec | DiagramSpec | NumbersSpec | StatementSpec | PlaneSpec
  | FormulaSpec | SentenceSpec | DistributionSpec | DerivationSpec | FormulasSpec | GeoGebraSpec | MermaidSpec | TikzSpec;

export interface Checked {
  spec: Spec;
  /** One per curve, in order, for a plot; for a plane, the matrix's four entries (row by row) then
   *  each vector's x and y; for a formula or a sentence, its plot's curves, then its plane's entries
   *  and vectors as for a plane; for a sentence, its outputs come first, in the order named; for a
   *  network of formulas, one per formula with `f`, in the order listed. Empty otherwise. */
  fns: ((vars: Record<string, number>) => number)[];
}

export class SpecError extends Error {}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

const text = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

/** Check a figure's parameters: each named, with a finite range and a starting value inside it. */
function checkParams(raw: unknown): Param[] {
  const params = (raw ?? []) as Param[];
  if (!Array.isArray(params)) throw new SpecError("params must be an array");
  for (const p of params) {
    if (!p || typeof p.name !== "string" || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(p.name)) {
      throw new SpecError("every parameter needs a name like k or alpha");
    }
    if (!finite(p.from) || !finite(p.to) || p.from >= p.to) {
      throw new SpecError(`parameter ${p.name} needs from < to, both finite`);
    }
    if (!finite(p.value)) throw new SpecError(`parameter ${p.name} needs a starting value`);
  }
  return params;
}

/** An expression (or a plain number) in the declared names, compiled, or the reason it is refused. */
function expression(v: unknown, declared: Set<string>, what: string): (vars: Record<string, number>) => number {
  if (finite(v)) return () => v;
  if (!text(v)) throw new SpecError(`${what} needs a number or an expression`);
  let tree;
  try {
    tree = parse(v);
  } catch (e) {
    throw new SpecError(`${what} (${v}): ${e instanceof ExprError ? e.message : String(e)}`);
  }
  for (const n of names(tree)) {
    if (!declared.has(n)) throw new SpecError(`${what} uses "${n}", which is not a declared parameter`);
  }
  return compile(v);
}

function range(v: unknown, what: string): [number, number] {
  if (!Array.isArray(v) || v.length !== 2 || !finite(v[0]) || !finite(v[1])) {
    throw new SpecError(`${what} must be two finite numbers, e.g. [-6, 6]`);
  }
  if (v[0] >= v[1]) throw new SpecError(`${what} must run low to high, got [${v[0]}, ${v[1]}]`);
  return [v[0], v[1]];
}

function rect(cells: unknown, what: string): number[][] {
  if (!Array.isArray(cells) || cells.length === 0) {
    throw new SpecError(`${what} must be a non-empty array of rows`);
  }
  const w = Array.isArray(cells[0]) ? (cells[0] as unknown[]).length : -1;
  if (w <= 0) throw new SpecError(`${what} rows must be non-empty arrays`);
  for (const [i, row] of cells.entries()) {
    if (!Array.isArray(row) || row.length !== w) {
      throw new SpecError(`${what} row ${i + 1} has ${Array.isArray(row) ? row.length : "?"} cells, expected ${w}`);
    }
    for (const [j, c] of row.entries()) {
      if (!finite(c)) throw new SpecError(`${what} cell ${i + 1},${j + 1} is not a number`);
    }
  }
  return cells as number[][];
}

/**
 * Read a fence's contents and check it all the way down.
 *
 * Throws `SpecError` with a sentence the lesson can show. The messages name
 * what to change rather than what went wrong internally, because the person
 * reading one is usually the person who has to fix the lesson.
 */
export function check(source: string): Checked {
  let raw: unknown;
  try {
    raw = JSON.parse(source);
  } catch (e) {
    throw new SpecError(`not valid JSON: ${e instanceof Error ? e.message : String(e)}`);
  }
  // `typeof [] === "object"`, so arrays have to be refused by name or a
  // list falls through to the kind check and is reported as a bad kind.
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new SpecError("a figure must be a JSON object");
  }
  const s = raw as Record<string, unknown>;

  if (s.kind === "plot") {
    const x = range(s.x, "x");
    const y = s.y === undefined ? undefined : range(s.y, "y");
    if (!Array.isArray(s.curves) || s.curves.length === 0) {
      throw new SpecError("a plot needs at least one curve");
    }

    const params = checkParams(s.params);
    const declared = new Set(params.map((p) => p.name));
    declared.add("x");

    const fns: Checked["fns"] = [];
    for (const [i, c] of (s.curves as Curve[]).entries()) {
      if (!c || typeof c.f !== "string" || c.f.trim() === "") {
        throw new SpecError(`curve ${i + 1} needs an expression in "f"`);
      }
      let tree;
      try {
        tree = parse(c.f);
      } catch (e) {
        throw new SpecError(
          `curve ${i + 1} (${c.label ?? c.f}): ${e instanceof ExprError ? e.message : String(e)}`,
        );
      }
      // Every free name must be turnable, or the figure has a knob nobody
      // can reach -- the same fault the config validator refuses elsewhere
      // in this repo, for the same reason.
      for (const n of names(tree)) {
        if (!declared.has(n)) {
          throw new SpecError(
            `curve ${i + 1} uses "${n}", which is neither x nor a declared parameter`,
          );
        }
      }
      fns.push(compile(c.f));
    }

    return { spec: { ...(s as unknown as PlotSpec), x, y, curves: s.curves as Curve[], params }, fns };
  }

  if (s.kind === "grid") {
    const cells = rect(s.cells, "cells");
    const kernel = s.kernel === undefined ? undefined : rect(s.kernel, "kernel");
    const win = s.window as GridSpec["window"];
    if (win !== undefined) {
      if (!finite(win?.w) || !finite(win?.h) || win.w < 1 || win.h < 1) {
        throw new SpecError("window needs whole w and h of at least 1");
      }
      if (win.w > cells[0].length || win.h > cells.length) {
        throw new SpecError(
          `window ${win.w}x${win.h} does not fit a ${cells[0].length}x${cells.length} grid`,
        );
      }
    }
    if (kernel && win && (kernel[0].length !== win.w || kernel.length !== win.h)) {
      throw new SpecError("the kernel and the window must be the same size");
    }
    return { spec: { ...(s as unknown as GridSpec), cells, kernel }, fns: [] };
  }

  if (s.kind === "net") {
    const layers = s.layers as NetSpec["layers"];
    if (!Array.isArray(layers) || layers.length < 2) {
      throw new SpecError("a net needs at least two layers");
    }
    for (const [i, l] of layers.entries()) {
      if (!l || !finite(l.n) || l.n < 1 || l.n > 64) {
        throw new SpecError(`layer ${i + 1} needs a count n between 1 and 64`);
      }
    }
    return { spec: s as unknown as NetSpec, fns: [] };
  }

  if (s.kind === "equation") {
    const steps = s.steps as EquationSpec["steps"];
    if (!Array.isArray(steps) || steps.length < 1 || steps.length > 12) {
      throw new SpecError("an equation needs 1 to 12 steps");
    }
    for (const [i, st] of steps.entries()) {
      if (!st || !text(st.tex)) throw new SpecError(`equation step ${i + 1} needs its LaTeX in "tex"`);
    }
    return { spec: s as unknown as EquationSpec, fns: [] };
  }

  if (s.kind === "diagram") {
    const nodes = s.nodes as DiagramSpec["nodes"];
    const edges = (s.edges ?? []) as DiagramSpec["edges"];
    if (!Array.isArray(nodes) || nodes.length < 1 || nodes.length > 12) {
      throw new SpecError("a diagram needs 1 to 12 boxes");
    }
    const ids = new Set<string>();
    for (const [i, n] of nodes.entries()) {
      if (!n || !text(n.id) || !text(n.label)) throw new SpecError(`box ${i + 1} needs an id and a label`);
      if (ids.has(n.id)) throw new SpecError(`two boxes share the id ${JSON.stringify(n.id)}`);
      ids.add(n.id);
    }
    if (!Array.isArray(edges)) throw new SpecError("edges must be an array");
    for (const [i, e] of edges.entries()) {
      if (!e || !ids.has(e.from) || !ids.has(e.to)) {
        throw new SpecError(`arrow ${i + 1} must join two boxes that exist`);
      }
    }
    return { spec: { ...(s as unknown as DiagramSpec), edges, direction: s.direction === "down" ? "down" : "right" }, fns: [] };
  }

  if (s.kind === "numbers") {
    const columns = s.columns as string[];
    const rows = s.rows as unknown[][];
    if (!Array.isArray(columns) || columns.length < 1 || columns.length > 6) {
      throw new SpecError("a table needs 1 to 6 columns");
    }
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 12) {
      throw new SpecError("a table needs 1 to 12 rows");
    }
    for (const [i, r] of rows.entries()) {
      if (!Array.isArray(r) || r.length !== columns.length) {
        throw new SpecError(`row ${i + 1} has ${Array.isArray(r) ? r.length : "?"} cells, expected ${columns.length}`);
      }
    }
    return { spec: { ...(s as unknown as NumbersSpec), columns: columns.map(String), rows: rows.map((r) => r.map(String)) }, fns: [] };
  }

  if (s.kind === "statement") {
    if (!text(s.text)) throw new SpecError("a statement needs its sentence in \"text\"");
    return { spec: s as unknown as StatementSpec, fns: [] };
  }

  if (s.kind === "plane") {
    const m = s.matrix as unknown[][];
    if (!Array.isArray(m) || m.length !== 2 || m.some((r) => !Array.isArray(r) || r.length !== 2)) {
      throw new SpecError("a plane needs a 2x2 matrix, as [[a, b], [c, d]]");
    }
    const params = checkParams(s.params);
    const declared = new Set(params.map((p) => p.name));
    const fns: Checked["fns"] = [];
    m.forEach((r, i) => r.forEach((v, j) => fns.push(expression(v, declared, `matrix entry ${i + 1},${j + 1}`))));
    const vectors = (s.vectors ?? []) as PlaneSpec["vectors"] & object;
    if (!Array.isArray(vectors) || vectors.length > 6) throw new SpecError("a plane takes at most 6 vectors");
    vectors.forEach((v, i) => {
      fns.push(expression(v?.x, declared, `vector ${i + 1}'s x`));
      fns.push(expression(v?.y, declared, `vector ${i + 1}'s y`));
    });
    const extent = s.extent === undefined ? 4 : s.extent;
    if (!finite(extent) || extent < 1 || extent > 20) throw new SpecError("extent must be between 1 and 20");
    return { spec: { ...(s as unknown as PlaneSpec), params, vectors, extent }, fns };
  }

  if (s.kind === "formula") return checkFormula(s);
  if (s.kind === "sentence") return checkSentence(s);
  if (s.kind === "distribution") return checkDistribution(s);
  if (s.kind === "derivation") {
    const steps = s.steps as DerivationSpec["steps"];
    if (!Array.isArray(steps) || steps.length < 2 || steps.length > 16) throw new SpecError("a derivation needs 2 to 16 steps");
    steps.forEach((st, i) => {
      if (!st || !text(st.tex)) throw new SpecError(`derivation step ${i + 1} needs its LaTeX in "tex"`);
    });
    return { spec: { ...(s as unknown as DerivationSpec), spotlight: s.spotlight !== false }, fns: [] };
  }
  if (s.kind === "formulas") return checkFormulas(s);

  if (s.kind === "geogebra") {
    const commands = s.commands as unknown[];
    if (!Array.isArray(commands) || commands.length < 1 || commands.length > 80) {
      throw new SpecError("a GeoGebra figure needs 1 to 80 commands");
    }
    commands.forEach((c, i) => {
      if (!text(c)) throw new SpecError(`command ${i + 1} is empty`);
      if ((c as string).length > 400) throw new SpecError(`command ${i + 1} is longer than 400 characters`);
      const bad = GEOGEBRA_REFUSED.exec(c as string);
      if (bad) throw new SpecError(`command ${i + 1} uses ${bad[0]}, which a lesson's figure may not`);
    });
    const view = s.view === "3d" ? "3d" : "2d";
    const win = s.window as unknown[] | undefined;
    if (win !== undefined && (!Array.isArray(win) || ![4, 6].includes(win.length) || win.some((n) => !finite(n)))) {
      throw new SpecError("window is [xmin, xmax, ymin, ymax], or with zmin, zmax for 3d");
    }
    const height = finite(s.height) ? Math.max(240, Math.min(640, s.height as number)) : 420;
    return { spec: { kind: "geogebra", title: s.title as string | undefined, caption: s.caption as string | undefined, commands: commands as string[], view, algebra: s.algebra === true, window: win as number[] | undefined, height }, fns: [] };
  }

  if (s.kind === "tikz") {
    const code = s.code as string;
    if (!text(code)) throw new SpecError(`a TikZ figure needs its code in "code"`);
    // The same refusals the compiler makes, here so a figure that would be refused never reaches it.
    const why = tikzRefusal(code);
    if (why) throw new SpecError(why);
    return { spec: { kind: "tikz", title: s.title as string | undefined, caption: s.caption as string | undefined, code }, fns: [] };
  }

  if (s.kind === "mermaid") {
    if (!text(s.code)) throw new SpecError(`a Mermaid diagram needs its source in "code"`);
    if ((s.code as string).length > 6000) throw new SpecError("a Mermaid diagram longer than 6000 characters is too big for a lesson");
    if (/\bclick\b|javascript:|<\s*script|%%\{\s*init/i.test(s.code as string)) {
      throw new SpecError("a lesson's diagram may not carry click handlers, scripts or its own configuration");
    }
    return { spec: { kind: "mermaid", title: s.title as string | undefined, caption: s.caption as string | undefined, code: s.code as string }, fns: [] };
  }

  throw new SpecError(
    `unknown figure kind ${JSON.stringify(s.kind)} -- expected "plot", "grid", "net", "equation", "diagram", "numbers", "statement", "plane", "formula", "sentence", "distribution", "derivation", "formulas", "geogebra", "mermaid" or "tikz"`,
  );
}

/** Sample a curve across the x range.
 *
 *  Non-finite results are kept as nulls rather than dropped, so a gap in a
 *  function -- `log(x)` below zero, a division by zero -- draws as a gap
 *  instead of a straight line across the discontinuity. */
export function sample(
  f: (vars: Record<string, number>) => number,
  x0: number,
  x1: number,
  n: number,
  vars: Record<string, number>,
): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = 0; i < n; i++) {
    const x = x0 + ((x1 - x0) * i) / (n - 1);
    let v: number;
    try {
      v = f({ ...vars, x });
    } catch {
      v = NaN;
    }
    out.push(Number.isFinite(v) ? v : null);
  }
  return out;
}

/* --- the explorable kinds ---------------------------------------------------------------------- */

/** Parameters keyed by name, each checked (tangle.ts), as SpecErrors. */
function tangleParams(raw: unknown): Record<string, TangleParam> {
  if (raw === undefined) return {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new SpecError("params must map each name to its value and range");
  const out: Record<string, TangleParam> = {};
  Object.entries(raw as Record<string, unknown>).forEach(([name, r], i) => {
    try {
      out[name] = readParam(name, r, i);
    } catch (e) {
      throw new SpecError(e instanceof Error ? e.message : String(e));
    }
  });
  return out;
}

/** A plot of curves in x and the declared names, compiled in order. */
function plotOf(raw: unknown, declared: Set<string>, what: string): { plot: FormulaPlot; fns: Checked["fns"] } {
  const r = raw as Record<string, unknown>;
  const x = range(r.x, `${what}'s x`);
  const y = r.y === undefined ? undefined : range(r.y, `${what}'s y`);
  const curves = r.curves as Curve[];
  if (!Array.isArray(curves) || !curves.length || curves.length > 4) throw new SpecError(`${what} needs 1 to 4 curves`);
  const scope = new Set([...declared, "x"]);
  const fns = curves.map((c, i) => expression(c?.f, scope, `${what}'s curve ${i + 1}`));
  return { plot: { ...(r as unknown as FormulaPlot), x, y, curves }, fns };
}

/** A plane driven by the declared names: its matrix then its vectors, as a plane figure compiles them. */
function planeOf(raw: unknown, declared: Set<string>): { plane: FormulaSpec["plane"]; fns: Checked["fns"] } {
  const r = raw as Record<string, unknown>;
  const m = r.matrix as unknown[][];
  if (!Array.isArray(m) || m.length !== 2 || m.some((row) => !Array.isArray(row) || row.length !== 2)) {
    throw new SpecError("the plane needs a 2x2 matrix, as [[a, b], [c, d]]");
  }
  const fns: Checked["fns"] = [];
  m.forEach((row, i) => row.forEach((v, j) => fns.push(expression(v, declared, `matrix entry ${i + 1},${j + 1}`))));
  const vectors = (r.vectors ?? []) as NonNullable<PlaneSpec["vectors"]>;
  if (!Array.isArray(vectors) || vectors.length > 6) throw new SpecError("a plane takes at most 6 vectors");
  vectors.forEach((v, i) => {
    fns.push(expression(v?.x, declared, `vector ${i + 1}'s x`));
    fns.push(expression(v?.y, declared, `vector ${i + 1}'s y`));
  });
  const extent = r.extent === undefined ? 4 : r.extent;
  if (!finite(extent) || extent < 1 || extent > 20) throw new SpecError("extent must be between 1 and 20");
  return { plane: { ...(r as unknown as NonNullable<FormulaSpec["plane"]>), vectors, extent }, fns };
}

function checkFormula(s: Record<string, unknown>): Checked {
  if (!text(s.tex)) throw new SpecError(`a formula needs its LaTeX in "tex"`);
  const tex = s.tex as string;
  const used = markers(tex, TANGLE_RE);
  if (!used.length) throw new SpecError("a formula needs at least one \\tangle{name} to drag");
  const params = tangleParams(s.params);
  const missing = used.filter((n) => !(n in params));
  const unused = Object.keys(params).filter((n) => !used.includes(n));
  if (missing.length) throw new SpecError(`\\tangle{${missing[0]}} has no entry in "params"`);
  if (unused.length) throw new SpecError(`parameter ${unused[0]} is never marked with \\tangle{${unused[0]}}`);
  let notes: Record<string, TangleNote>;
  try {
    notes = readNotes(tex, s.notes, used);
  } catch (e) {
    throw new SpecError(e instanceof Error ? e.message : String(e));
  }
  if (s.plot !== undefined && s.plane !== undefined) throw new SpecError("a formula drives a plot or a plane, not both");
  const declared = new Set(used);
  const fns: Checked["fns"] = [];
  let plot: FormulaPlot | undefined;
  let plane: FormulaSpec["plane"];
  if (s.plot !== undefined) {
    const p = plotOf(s.plot, declared, "the plot");
    plot = p.plot;
    fns.push(...p.fns);
  }
  if (s.plane !== undefined) {
    const p = planeOf(s.plane, declared);
    plane = p.plane;
    fns.push(...p.fns);
  }
  return { spec: { kind: "formula", title: s.title as string | undefined, caption: s.caption as string | undefined, tex, params, notes, revealAll: s.revealAll === true, plot, plane }, fns };
}

function checkSentence(s: Record<string, unknown>): Checked {
  if (!text(s.text)) throw new SpecError(`a sentence needs its words in "text"`);
  const params = tangleParams(s.params);
  const rawChoices = (s.choices ?? {}) as Record<string, unknown>;
  const choices: Record<string, string[]> = {};
  for (const [name, list] of Object.entries(rawChoices)) {
    if (!NAME.test(name)) throw new SpecError(`a choice needs a name like size, not ${JSON.stringify(name)}`);
    if (!Array.isArray(list) || list.length < 2 || list.some((c) => !text(c))) throw new SpecError(`choice ${name} needs two or more options`);
    choices[name] = list as string[];
  }
  // A choice is a number to an output: the index of the option shown, from 0.
  const declared = new Set([...Object.keys(params), ...Object.keys(choices)]);
  const rawOutputs = (s.outputs ?? {}) as Record<string, unknown>;
  const outputs: SentenceSpec["outputs"] = {};
  const fns: Checked["fns"] = [];
  for (const [name, raw] of Object.entries(rawOutputs)) {
    if (!NAME.test(name)) throw new SpecError(`an output needs a name like total, not ${JSON.stringify(name)}`);
    const r = (typeof raw === "string" ? { f: raw } : raw) as Record<string, unknown>;
    fns.push(expression(r?.f, declared, `output ${name}`));
    outputs[name] = {
      f: String(r.f),
      digits: Number.isInteger(r.digits) ? (r.digits as number) : 2,
      prefix: typeof r.prefix === "string" ? r.prefix : "",
      suffix: typeof r.suffix === "string" ? r.suffix : "",
    };
  }
  const known = new Set([...declared, ...Object.keys(outputs)]);
  for (const piece of sentencePieces(s.text as string)) {
    if (piece.kind === "slot" && !known.has(piece.name)) throw new SpecError(`{${piece.name}} is not a parameter, a choice or an output`);
  }
  let plot: FormulaPlot | undefined;
  if (s.plot !== undefined) {
    const p = plotOf(s.plot, new Set([...declared, ...Object.keys(outputs)]), "the plot");
    plot = p.plot;
    fns.push(...p.fns);
  }
  return { spec: { kind: "sentence", text: s.text as string, caption: s.caption as string | undefined, params, choices, outputs, plot }, fns };
}

function checkDistribution(s: Record<string, unknown>): Checked {
  const family = s.family as string;
  const f = FAMILIES[family];
  if (!f) throw new SpecError(`unknown family ${JSON.stringify(family)} -- one of ${Object.keys(FAMILIES).join(", ")}`);
  const given = (s.params ?? {}) as Record<string, unknown>;
  for (const k of Object.keys(given)) if (!(k in f.params)) throw new SpecError(`${family} has parameters ${Object.keys(f.params).join(", ")}, not ${k}`);
  const params: Record<string, number> = {};
  const steps: Record<string, number> = {};
  const rawSteps = (s.steps ?? {}) as Record<string, unknown>;
  for (const [k, d] of Object.entries(f.params)) {
    const v = given[k] === undefined ? d : given[k];
    if (!finite(v)) throw new SpecError(`parameter ${k} must be a number`);
    const step = finite(rawSteps[k]) && (rawSteps[k] as number) > 0 ? (rawSteps[k] as number) : f.integer?.includes(k) ? 1 : f.probability?.includes(k) ? 0.01 : 10 ** (Math.floor(Math.log10(Math.abs(v) || 1)) - 1);
    const [lo, hi] = distBounds(family, k, step);
    if ((lo !== null && v < lo) || (hi !== null && v > hi)) throw new SpecError(`parameter ${k} = ${v} is outside what ${family} allows`);
    if (f.integer?.includes(k) && !Number.isInteger(v)) throw new SpecError(`parameter ${k} must be a whole number`);
    params[k] = v;
    steps[k] = step;
  }
  if (family === "randint" && params.high <= params.low) throw new SpecError("randint needs high above low");
  if (s.text !== undefined && (!text(s.text) || !(s.text as string).includes("{dist}"))) throw new SpecError(`a distribution's sentence needs {dist} where the number goes`);
  const digits = Number.isInteger(s.digits) ? (s.digits as number) : 1;
  return {
    spec: { kind: "distribution", title: s.title as string | undefined, caption: s.caption as string | undefined, family, params, steps, template: text(s.template) ? (s.template as string) : "{mean} ± {sd}", text: s.text as string | undefined, digits },
    fns: [],
  };
}

function checkFormulas(s: Record<string, unknown>): Checked {
  const raw = s.formulas as Record<string, unknown>;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new SpecError("formulas must map each name to its LaTeX");
  const entries = Object.entries(raw);
  if (entries.length < 2 || entries.length > 12) throw new SpecError("a network needs 2 to 12 formulas");
  const params = tangleParams(s.params);
  const names = entries.map(([n]) => n);
  const formulas: FormulasSpec["formulas"] = [];
  for (const [name, r] of entries) {
    if (!NAME.test(name)) throw new SpecError(`a formula needs a name like mu, not ${JSON.stringify(name)}`);
    const o = (typeof r === "string" ? { tex: r } : r) as Record<string, unknown>;
    if (!text(o.tex)) throw new SpecError(`formula ${name} needs its LaTeX in "tex"`);
    const tex = o.tex as string;
    const uses = markers(tex, USE_RE);
    for (const u of uses) if (!names.includes(u)) throw new SpecError(`formula ${name} uses \\use{${u}}, which is not a formula here`);
    if (uses.includes(name)) throw new SpecError(`formula ${name} uses itself`);
    // What \use{name} draws: the left side of its first top-level "=", else the name.
    const lhs = tex.replace(/\\note\{[^}]*\}\{([^}]*)\}/g, "$1").split("=")[0].trim();
    const symbol = text(o.symbol) ? (o.symbol as string) : tex.includes("=") && lhs ? lhs : name;
    formulas.push({ name, tex, symbol, label: text(o.label) ? (o.label as string) : name, f: text(o.f) ? (o.f as string) : undefined, digits: Number.isInteger(o.digits) ? (o.digits as number) : 3, uses });
  }
  const allTex = formulas.map((f) => f.tex).join(" ");
  const used = markers(allTex, TANGLE_RE);
  const missing = used.filter((n) => !(n in params));
  const unused = Object.keys(params).filter((n) => !used.includes(n));
  if (missing.length) throw new SpecError(`\\tangle{${missing[0]}} has no entry in "params"`);
  if (unused.length) throw new SpecError(`parameter ${unused[0]} is never marked with \\tangle{${unused[0]}}`);
  let notes: Record<string, TangleNote>;
  try {
    notes = readNotes(allTex, s.notes, used);
  } catch (e) {
    throw new SpecError(e instanceof Error ? e.message : String(e));
  }
  const rows: Record<string, number> = {};
  for (const [name, r] of entries) {
    const row = (r as { row?: unknown })?.row;
    if (finite(row) && row >= 0) rows[name] = row;
  }
  let laid: string[][];
  try {
    laid = layers(names, Object.fromEntries(formulas.map((f) => [f.name, f.uses])), rows);
  } catch (e) {
    throw new SpecError(e instanceof Error ? e.message : String(e));
  }
  // A formula's value comes from the numbers and the formulas it may read: those it uses, or any above it.
  const fns: Checked["fns"] = [];
  for (const f of formulas) {
    if (f.f) fns.push(expression(f.f, new Set([...used, ...names.filter((n) => n !== f.name)]), `formula ${f.name}'s value`));
  }
  return { spec: { kind: "formulas", title: s.title as string | undefined, caption: s.caption as string | undefined, formulas, params, notes, layers: laid }, fns };
}

