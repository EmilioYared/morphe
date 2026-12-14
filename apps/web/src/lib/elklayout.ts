/**
 * Where everything in a diagram goes, as ELK (the Eclipse Layout Kernel) works it out.
 *
 * Dreamware draws every piece itself, in its own 1-bit style; ELK only says where: which column
 * each box sits in so arrows cross as little as they can, the path each arrow takes around the
 * boxes (bending at right angles, as a 1990s diagramming tool would), and where each arrow's
 * label goes so no two labels overlap. A layered layout, foundations on the left.
 *
 * ELK is loaded only when a diagram asks for it, and works on the browser's side, so its
 * numbers never have to agree with a server's.
 */

export interface ElkNodeIn {
  id: string;
  width: number;
  height: number;
  /** ELK's options for this node alone, as a band's partition. */
  layoutOptions?: Record<string, string>;
}

export interface ElkEdgeIn {
  id: string;
  from: string;
  to: string;
  /** The label's size, when the arrow carries one. */
  label?: { width: number; height: number };
}

export interface Point {
  x: number;
  y: number;
}

export interface ElkPlaced {
  nodes: Map<string, Point>;
  /** Each arrow's route, start to end, and its label's centre. */
  edges: Map<string, { points: Point[]; label: Point | null }>;
  width: number;
  height: number;
}

interface ElkOut {
  width?: number;
  height?: number;
  children?: { id: string; x?: number; y?: number }[];
  edges?: {
    id: string;
    sections?: { startPoint: Point; endPoint: Point; bendPoints?: Point[] }[];
    labels?: { x?: number; y?: number; width?: number; height?: number }[];
  }[];
}

type Elk = { layout: (graph: unknown) => Promise<ElkOut> };
let engine: Promise<Elk> | null = null;

function load(): Promise<Elk> {
  // The bundled build runs ELK on this thread; a diagram here is a few dozen boxes, laid out in
  // milliseconds, so a worker would cost more than it saves.
  engine ??= import("elkjs/lib/elk.bundled.js").then((m) => {
    const ELK = (m as unknown as { default: new () => Elk }).default;
    return new ELK();
  });
  return engine;
}

/** The options a category's layout uses. Exported so a test can see what is asked for. */
export const OPTIONS: Record<string, string> = {
  "elk.algorithm": "layered",
  "elk.direction": "RIGHT",
  "elk.edgeRouting": "ORTHOGONAL",
  "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
  "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
  "elk.layered.spacing.nodeNodeBetweenLayers": "110",
  "elk.layered.spacing.edgeNodeBetweenLayers": "26",
  "elk.layered.spacing.edgeEdgeBetweenLayers": "14",
  "elk.spacing.nodeNode": "46",
  "elk.spacing.edgeNode": "22",
  "elk.spacing.edgeEdge": "14",
  "elk.spacing.edgeLabel": "4",
  "elk.edgeLabels.inline": "false",
  "elk.layered.edgeLabels.sideSelection": "SMART_DOWN",
  "elk.padding": "[top=24,left=24,bottom=24,right=24]",
  // Pieces that share no arrow are packed to the window's proportions, not strung in a row.
  "elk.separateConnectedComponents": "true",
  "elk.aspectRatio": "1.0",
  "elk.spacing.componentComponent": "36",
};

/** Lay a flat diagram out; `options` are laid over `OPTIONS` for one kind of diagram. */
export async function elkLayout(nodes: ElkNodeIn[], edges: ElkEdgeIn[], options: Record<string, string> = {}): Promise<ElkPlaced> {
  const elk = await load();
  const ids = new Set(nodes.map((n) => n.id));
  const out = await elk.layout({
    id: "root",
    layoutOptions: { ...OPTIONS, ...options },
    children: nodes.map((n) => ({ id: n.id, width: n.width, height: n.height, ...(n.layoutOptions ? { layoutOptions: n.layoutOptions } : {}) })),
    edges: edges
      .filter((e) => ids.has(e.from) && ids.has(e.to))
      .map((e) => ({
        id: e.id,
        sources: [e.from],
        targets: [e.to],
        labels: e.label ? [{ text: e.id, width: e.label.width, height: e.label.height }] : [],
      })),
  });
  // Whole pixels, so a line and the box it meets agree to the pixel.
  const r = (p: Point) => ({ x: Math.round(p.x), y: Math.round(p.y) });
  const placed: ElkPlaced = {
    nodes: new Map((out.children ?? []).map((c) => [c.id, r({ x: c.x ?? 0, y: c.y ?? 0 })])),
    edges: new Map(),
    width: Math.ceil(out.width ?? 0),
    height: Math.ceil(out.height ?? 0),
  };
  for (const e of out.edges ?? []) {
    const s = e.sections?.[0];
    if (!s) continue;
    const l = e.labels?.[0];
    placed.edges.set(e.id, {
      points: [s.startPoint, ...(s.bendPoints ?? []), s.endPoint].map(r),
      label: l && l.x != null && l.y != null ? r({ x: l.x + (l.width ?? 0) / 2, y: l.y + (l.height ?? 0) / 2 }) : null,
    });
  }
  return placed;
}

/** An orthogonal route as an SVG path, its corners rounded a little, as a plotter would. */
export function routePath(points: Point[], radius = 6): string {
  if (points.length < 2) return "";
  let d = `M${points[0].x},${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
    const inLen = Math.hypot(b.x - a.x, b.y - a.y);
    const outLen = Math.hypot(c.x - b.x, c.y - b.y);
    const k = Math.min(radius, inLen / 2, outLen / 2);
    const p = { x: b.x - ((b.x - a.x) / (inLen || 1)) * k, y: b.y - ((b.y - a.y) / (inLen || 1)) * k };
    const q = { x: b.x + ((c.x - b.x) / (outLen || 1)) * k, y: b.y + ((c.y - b.y) / (outLen || 1)) * k };
    d += ` L${p.x},${p.y} Q${b.x},${b.y} ${q.x},${q.y}`;
  }
  const z = points[points.length - 1];
  return `${d} L${z.x},${z.y}`;
}

export interface ElkGroupIn {
  id: string;
  children: ElkNodeIn[];
}

export interface ElkGrouped extends ElkPlaced {
  /** Each group's box, the room ELK left round its children and its title. */
  groups: Map<string, { x: number; y: number; width: number; height: number }>;
}

/**
 * Lay out boxes inside boxes: groups (a book) holding nodes (its files), with edges between
 * any two nodes, across groups or within one. Every coordinate comes back relative to the whole
 * drawing, so the caller never adds a group's offset to a child's.
 */
export async function elkGroups(groups: ElkGroupIn[], edges: ElkEdgeIn[], options: Record<string, string> = {}): Promise<ElkGrouped> {
  const elk = await load();
  const ids = new Set(groups.flatMap((g) => g.children.map((c) => c.id)));
  const out = (await elk.layout({
    id: "root",
    layoutOptions: {
      ...OPTIONS,
      "elk.hierarchyHandling": "INCLUDE_CHILDREN",
      "elk.json.shapeCoords": "ROOT",
      "elk.json.edgeCoords": "ROOT",
      ...options,
    },
    children: groups.map((g) => ({
      id: g.id,
      // Room at the top of a group for its title, as a 3.1 group box has.
      layoutOptions: { "elk.padding": "[top=40,left=18,bottom=18,right=18]" },
      children: g.children.map((c) => ({ id: c.id, width: c.width, height: c.height })),
    })),
    edges: edges
      .filter((e) => ids.has(e.from) && ids.has(e.to))
      .map((e) => ({
        id: e.id,
        sources: [e.from],
        targets: [e.to],
        labels: e.label ? [{ text: e.id, width: e.label.width, height: e.label.height }] : [],
      })),
  })) as ElkOut & {
    children?: { id: string; x?: number; y?: number; width?: number; height?: number; children?: { id: string; x?: number; y?: number }[] }[];
  };
  const r = (p: Point) => ({ x: Math.round(p.x), y: Math.round(p.y) });
  const placed: ElkGrouped = {
    nodes: new Map(),
    edges: new Map(),
    groups: new Map(),
    width: Math.ceil(out.width ?? 0),
    height: Math.ceil(out.height ?? 0),
  };
  for (const g of out.children ?? []) {
    placed.groups.set(g.id, { ...r({ x: g.x ?? 0, y: g.y ?? 0 }), width: Math.round(g.width ?? 0), height: Math.round(g.height ?? 0) });
    for (const c of g.children ?? []) placed.nodes.set(c.id, r({ x: c.x ?? 0, y: c.y ?? 0 }));
  }
  for (const e of out.edges ?? []) {
    const s = e.sections?.[0];
    if (!s) continue;
    const l = e.labels?.[0];
    placed.edges.set(e.id, {
      points: [s.startPoint, ...(s.bendPoints ?? []), s.endPoint].map(r),
      label: l && l.x != null && l.y != null ? r({ x: l.x + (l.width ?? 0) / 2, y: l.y + (l.height ?? 0) / 2 }) : null,
    });
  }
  return placed;
}
