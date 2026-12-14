/**
 * A codebase's decision graph as a figure.
 *
 * The geometry lives here rather than in the component for the same reason
 * the roadmap's does: a graph drawn with the wrong edge still looks like a
 * graph. Laid out, it can be checked.
 *
 * What the figure has to say, in order of what it is for:
 *
 * **The horizontal axis is construction order, not time or file order.** A
 * decision sits one column right of the furthest decision it presupposes,
 * so the leftmost column is what the root problem forces before anything
 * else exists. That is the order the thing would be built in from nothing,
 * which is the order it can be re-derived in -- and it is recoverable from
 * the graph rather than from the ids, so a map whose numbering disagrees
 * with its own dependencies is drawn the way its dependencies say.
 *
 * **A decision's weight is how forced it was.** The constraint count is
 * drawn as ticks, because two constraints and five are a real difference:
 * a decision with five is one the problem left almost no room in, and a
 * learner asked to derive it will get there. One with two is a choice, and
 * a learner may reasonably land somewhere else.
 *
 * **Edges point from what must exist to what it allows.** Drawn left to
 * right, so following them forward is building the system up and following
 * them back is asking "what did this need first".
 *
 * It is not a dependency graph of files. Those exist -- the survey has one
 * -- and it is a different picture: files are what the code is, decisions
 * are what it was built by, and the second is the one that can be taught.
 */
import { depths } from "./depths.ts";

export type Layer = "instance" | "model" | "structure" | "meta";

export interface Constraint {
  constraint: string;
  breaks: string;
}

export interface Decision {
  id: string;
  title: string;
  problem?: string;
  given?: string;
  constraints?: Constraint[];
  decision?: { name?: string; definition?: string; in_this_code?: string };
  options?: { approach: string; tradeoff: string }[];
  evidence?: { commits?: string[]; files?: string[]; note?: string };
  presupposes?: string[];
  layer?: string;
  rung?: number;
}

export interface DecisionMap {
  slug?: string;
  origin?: string;
  root_problem?: string;
  decisions?: Decision[];
  notes?: string;
  history_read?: boolean;
  commit?: string | null;
}

/** One drawn decision, in figure coordinates. */
export interface Cell {
  id: string;
  title: string;
  /** The mechanism, named as engineers outside the repository would. */
  name: string;
  layer: Layer | "unknown";
  rung: number | null;
  /** How forced it was: the number of constraints that produced it. */
  forced: number;
  files: number;
  commits: number;
  /** How far the learner has got with it, when that is known. */
  state?: {
    started: boolean;
    derived: boolean;
    practised: number;
    streak: number;
    due: string | null;
  };
  /** A file this decision rests on changed since the baseline. */
  stale?: string[];
  depth: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Link {
  from: string;
  to: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface Figure {
  cells: Cell[];
  links: Link[];
  /** How many decisions sit at each depth, left to right. */
  columns: number[];
  width: number;
  height: number;
  /** Presupposed ids naming no decision in the map. Marked, never dropped. */
  unresolved: string[];
}

export const CELL_W = 188;
export const CELL_H = 76;
export const COL_GAP = 58;
export const ROW_GAP = 16;
export const PAD = 10;

const LAYERS = new Set(["instance", "model", "structure", "meta"]);

/**
 * The figure.
 *
 * An empty map is a figure with no cells rather than a thrown error: a
 * repository whose decisions have not been derived yet is a normal state,
 * and the page says so rather than failing.
 */
export function plan(
  map: DecisionMap | null | undefined,
  state?: Record<string, Cell["state"]>,
  stale?: Record<string, string[]>,
): Figure {
  const decisions = map?.decisions ?? [];
  const known = new Set(decisions.map((d) => d.id));

  // An edge runs from what must exist to what it allows. `presupposes`
  // names the former, so the arrow is drawn the other way round from the
  // way the field reads.
  const edges: { from: string; to: string }[] = [];
  const unresolved: string[] = [];
  for (const d of decisions) {
    for (const p of d.presupposes ?? []) {
      if (known.has(p)) edges.push({ from: p, to: d.id });
      else if (!unresolved.includes(p)) unresolved.push(p);
    }
  }

  const depth = depths(decisions.map((d) => ({ id: d.id })), edges);

  // Column membership, keeping each column in the map's own order so a
  // reading of the figure matches a reading of the file.
  const byDepth = new Map<number, Decision[]>();
  for (const d of decisions) {
    const k = depth.get(d.id) ?? 0;
    if (!byDepth.has(k)) byDepth.set(k, []);
    byDepth.get(k)!.push(d);
  }

  const lastDepth = Math.max(-1, ...[...byDepth.keys()]);
  const columns: number[] = [];
  for (let k = 0; k <= lastDepth; k++) columns.push((byDepth.get(k) ?? []).length);

  const tallest = Math.max(0, ...columns);
  const height = tallest ? PAD * 2 + tallest * CELL_H + (tallest - 1) * ROW_GAP : 0;
  const width = columns.length
    ? PAD * 2 + columns.length * CELL_W + (columns.length - 1) * COL_GAP
    : 0;

  const cells: Cell[] = [];
  for (let k = 0; k <= lastDepth; k++) {
    const here = byDepth.get(k) ?? [];
    const block = here.length * CELL_H + Math.max(0, here.length - 1) * ROW_GAP;
    // Columns are centred against each other so a short column does not
    // read as "these happen first".
    const top = PAD + (height - PAD * 2 - block) / 2;
    here.forEach((d, i) => {
      const layer = String(d.layer ?? "");
      cells.push({
        id: d.id,
        title: d.title ?? d.id,
        name: d.decision?.name ?? "",
        layer: (LAYERS.has(layer) ? layer : "unknown") as Layer | "unknown",
        rung: typeof d.rung === "number" ? d.rung : null,
        forced: (d.constraints ?? []).length,
        files: (d.evidence?.files ?? []).length,
        commits: (d.evidence?.commits ?? []).length,
        state: state?.[d.id],
        stale: stale?.[d.id],
        depth: k,
        x: PAD + k * (CELL_W + COL_GAP),
        y: top + i * (CELL_H + ROW_GAP),
        w: CELL_W,
        h: CELL_H,
      });
    });
  }

  const at = new Map(cells.map((c) => [c.id, c]));
  const links: Link[] = [];
  for (const e of edges) {
    const a = at.get(e.from);
    const b = at.get(e.to);
    if (!a || !b) continue;
    links.push({
      from: e.from,
      to: e.to,
      x1: a.x + a.w,
      y1: a.y + a.h / 2,
      x2: b.x,
      y2: b.y + b.h / 2,
    });
  }

  return { cells, links, columns, width, height, unresolved };
}

/**
 * The path for one edge: out of the right face, into the left face.
 *
 * A cubic with horizontal handles, so every edge leaves and arrives
 * horizontally however far it travels. A straight line between centres
 * would cross the cells it passes and read as touching them.
 */
export function wire(l: Link): string {
  const dx = Math.max(18, (l.x2 - l.x1) / 2);
  return `M ${l.x1} ${l.y1} C ${l.x1 + dx} ${l.y1}, ${l.x2 - dx} ${l.y2}, ${l.x2} ${l.y2}`;
}

/**
 * What a decision rests on and what rests on it, by id.
 *
 * Both directions, because the two questions a reader has in front of one
 * cell are "what did this need" and "what did this make possible", and the
 * second cannot be read off the cell itself.
 */
export function neighbours(map: DecisionMap | null | undefined, id: string) {
  const decisions = map?.decisions ?? [];
  const self = decisions.find((d) => d.id === id);
  const needs = (self?.presupposes ?? []).filter((p) => decisions.some((d) => d.id === p));
  const allows = decisions
    .filter((d) => (d.presupposes ?? []).includes(id))
    .map((d) => d.id);
  return { needs, allows };
}
