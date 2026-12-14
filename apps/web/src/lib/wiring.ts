/**
 * How it works, as a circuit: the geometry the page draws, with no drawing in it.
 *
 * One trace runs through every stage of every flow in order, a row a flow, turning at each row's
 * end and running back the other way (a boustrophedon, as a circuit board routes one long bus), so
 * a source's journey is one line to follow. Each stage is a node on it, with a pad above for what
 * it reads and a pad below for what it writes. Every point on the trace has a distance along it,
 * `s`, so "how far the signal has come" is one number the page and the shader share.
 */

export interface WiringStageIn {
  id: string;
  where: string;
}
export interface WiringFlowIn {
  kind: string;
  stages: WiringStageIn[];
}

export interface WNode {
  id: string;
  /** Which flow, from 0, and which stage in it, from 0. */
  flow: number;
  i: number;
  x: number;
  y: number;
  /** Distance along the trace. */
  s: number;
  where: string;
}

/** A straight piece of copper: the trace itself or a node's stub to a pad. */
export interface WSeg {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** Distance along the trace at each end; a stub has its node's at both. */
  s0: number;
  s1: number;
  flow: number;
  stub: boolean;
}

export interface WPoint {
  x: number;
  y: number;
  s: number;
}

export interface WiringScene {
  nodes: WNode[];
  segs: WSeg[];
  /** Pads at the ends of the stubs, and the vias scattered along the board. */
  pads: WPoint[];
  vias: WPoint[];
  /** The trace as a polyline with the distance at each corner. */
  path: WPoint[];
  length: number;
  /** Where each flow's row begins, for its title. */
  rows: { flow: number; x: number; y: number; dir: 1 | -1 }[];
}

/** Space between stages on a row, between rows, and the run before a turn. */
export const STEP = 10;
export const ROW = 15;
const LEAD = 6;
const STUB = 3.2;

/** A small deterministic random, so the board is the same every time it is drawn. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function layWiring(flows: WiringFlowIn[]): WiringScene {
  const widest = Math.max(1, ...flows.map((f) => f.stages.length));
  const span = (widest - 1) * STEP;
  const nodes: WNode[] = [];
  const path: WPoint[] = [];
  const rows: WiringScene["rows"] = [];
  let s = 0;
  const go = (x: number, y: number) => {
    const last = path[path.length - 1];
    if (last) s += Math.abs(x - last.x) + Math.abs(y - last.y);
    path.push({ x, y, s });
  };

  // The signal comes in from the left of the first row.
  go(-LEAD * 2, 0);
  flows.forEach((f, fi) => {
    const dir: 1 | -1 = fi % 2 === 0 ? 1 : -1;
    const y = fi * ROW;
    const x0 = dir === 1 ? 0 : span;
    rows.push({ flow: fi, x: x0, y, dir });
    // A row's stages are spread across the widest row, so every row ends where the turn is.
    const gap = f.stages.length > 1 ? span / (f.stages.length - 1) : 0;
    f.stages.forEach((st, i) => {
      const x = x0 + dir * i * gap;
      go(x, y);
      nodes.push({ id: st.id, flow: fi, i, x, y, s, where: st.where });
    });
    // Out past the row's end, and down to the next row.
    const xe = dir === 1 ? span + LEAD : -LEAD;
    go(xe, y);
    if (fi < flows.length - 1) go(xe, y + ROW);
  });
  const length = s;

  const segs: WSeg[] = [];
  for (let k = 1; k < path.length; k++) {
    const a = path[k - 1];
    const b = path[k];
    if (a.x === b.x && a.y === b.y) continue;
    const flow = rowOf(rows, a.y === b.y ? a.y : b.y);
    segs.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, s0: a.s, s1: b.s, flow, stub: false });
  }
  const pads: WPoint[] = [];
  for (const n of nodes) {
    for (const d of [-1, 1]) {
      // A stub leaves the node, then bends, as a trace on a board does.
      const mx = n.x + 1.2 * d;
      const my = n.y + STUB * d;
      segs.push({ ax: n.x, ay: n.y + 0.9 * d, bx: n.x, by: my - 0.8 * d, s0: n.s, s1: n.s, flow: n.flow, stub: true });
      segs.push({ ax: n.x, ay: my - 0.8 * d, bx: mx, by: my, s0: n.s, s1: n.s, flow: n.flow, stub: true });
      pads.push({ x: mx, y: my, s: n.s });
    }
  }

  // Vias: the little plated holes a board is covered in, kept off the traces.
  const r = rng(7);
  const vias: WPoint[] = [];
  const minY = -ROW / 2;
  const maxY = (flows.length - 1) * ROW + ROW / 2;
  for (let k = 0; k < 900 && vias.length < 420; k++) {
    const x = -LEAD * 2 + r() * (span + LEAD * 4);
    const y = minY + r() * (maxY - minY);
    const row = Math.round(y / ROW);
    if (Math.abs(y - row * ROW) < STUB + 1.2) continue;
    vias.push({ x, y, s: nearestS(path, x, y) });
  }
  return { nodes, segs, pads, vias, path, length, rows };
}

function rowOf(rows: WiringScene["rows"], y: number): number {
  let best = 0;
  for (const r of rows) if (Math.abs(r.y - y) < Math.abs(rows[best].y - y)) best = r.flow;
  return best;
}

/** The trace's distance at its point nearest (x, y): a via lights when the signal passes it. */
function nearestS(path: WPoint[], x: number, y: number): number {
  let best = Infinity;
  let at = 0;
  for (let k = 1; k < path.length; k++) {
    const a = path[k - 1];
    const b = path[k];
    const len = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    if (!len) continue;
    const t = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / (len * len)));
    const px = a.x + (b.x - a.x) * t;
    const py = a.y + (b.y - a.y) * t;
    const d = (px - x) ** 2 + (py - y) ** 2;
    if (d < best) {
      best = d;
      at = a.s + t * len;
    }
  }
  return at;
}

/** The point on the trace at distance s, clamped to its ends. */
export function pointAt(path: WPoint[], s: number): { x: number; y: number } {
  if (!path.length) return { x: 0, y: 0 };
  if (s <= path[0].s) return { x: path[0].x, y: path[0].y };
  for (let k = 1; k < path.length; k++) {
    const a = path[k - 1];
    const b = path[k];
    if (s <= b.s) {
      const t = b.s === a.s ? 0 : (s - a.s) / (b.s - a.s);
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
  }
  const z = path[path.length - 1];
  return { x: z.x, y: z.y };
}

/** How far the signal has come for a reader between stage k and the next, a fraction f of the way. */
export function signalAt(nodes: WNode[], k: number, f: number): number {
  if (!nodes.length) return 0;
  // Before the first stage: coming in along the lead, reaching it as f reaches 1.
  if (k < 0) return nodes[0].s - STEP * (1 - Math.max(0, Math.min(1, f)));
  const a = nodes[Math.min(k, nodes.length - 1)];
  const b = nodes[Math.min(k + 1, nodes.length - 1)];
  return a.s + (b.s - a.s) * Math.max(0, Math.min(1, f));
}
