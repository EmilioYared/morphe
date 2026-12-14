/**
 * The generative pieces MORPHE draws, each from what it shows, never decoration alone. Pure: no
 * canvas, so each is tested (`scripts/test.ts`) and drawn by its component.
 *
 * - `plant`: a source as an L-system plant on the programme guide. The axiom grows a trunk; each
 *   chapter rewrites to a branch off it, each unit to a twig on its chapter's branch. A twig is lit
 *   when the unit was sat with, and carries a leaf when something from it was kept.
 * - `lorenz` and `seedOf`: Diagrams' strange attractor, one orbit for each kept node, each started
 *   from its own key so the picture is the same every visit and grows with every node kept.
 * - `grayScott`: the bloom when keeping ends, reaction-diffusion grown from one seed for each node
 *   kept.
 * - `rule30`: an elementary cellular automaton whose first row has one live cell for each name
 *   given (a source, say), so each set of names grows its own pattern. Drawn nowhere yet.
 */

/** A string to a number in [0, 1), the same every time. */
export function seedOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1_000_003) / 1_000_003;
}

// ---------------------------------------------------------------- the plant

export interface PlantUnit {
  sat: boolean;
  kept: boolean;
}

export interface Plant {
  /** Each stroke: from, to, how deep in the plant (0 trunk, 1 chapter, 2 unit), whether lit. */
  strokes: { x1: number; y1: number; x2: number; y2: number; depth: number; lit: boolean }[];
  leaves: { x: number; y: number }[];
  /** The bounds the strokes fill. */
  box: [number, number, number, number];
}

/** The L-system string for a source: `F` a stroke forward, `[` `]` a branch, `+` `-` a turn, `c`
 *  a chapter's branch, `u`/`U` an unsat/sat unit's twig, `L` a leaf. One chapter at a time along the
 *  trunk, its side alternating. */
export function plantString(chapters: PlantUnit[][]): string {
  return chapters
    .map((units, i) => {
      const twigs = units.map((u, j) => `[${j % 2 ? "-" : "+"}${u.sat ? "U" : "u"}${u.kept ? "L" : ""}]${j < units.length - 1 ? "f" : ""}`).join("");
      return `F[${i % 2 ? "-" : "+"}c${twigs}]`;
    })
    .join("");
}

/** The turtle that reads it: the trunk goes up, a chapter's branch leans 40° off it and its twigs
 *  30° off that, each shorter than the one it grows from. */
export function plant(chapters: PlantUnit[][]): Plant {
  const s = plantString(chapters);
  const strokes: Plant["strokes"] = [];
  const leaves: Plant["leaves"] = [];
  let x = 0, y = 0, a = -Math.PI / 2;
  // The turn after `[` belongs to what grows next: a chapter leans 40° off the trunk, a twig 30°.
  const stack: [number, number, number][] = [];
  // The trunk is 30 tall however many chapters it carries, so a long book is a tall plant, not a
  // hairline; branches and twigs keep their length, so a source reads as wide as it is deep.
  const LEN = [30 / Math.max(1, chapters.length), 11, 7];
  const step = (len: number, d: number, on: boolean) => {
    const nx = x + Math.cos(a) * len, ny = y + Math.sin(a) * len;
    strokes.push({ x1: x, y1: y, x2: nx, y2: ny, depth: d, lit: on });
    x = nx;
    y = ny;
  };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const turn = s[i + 1] === "c" ? 0.7 : 0.52;
    if (ch === "F") step(LEN[0], 0, false);
    else if (ch === "c") step(LEN[1], 1, false);
    else if (ch === "f") step(2.4, 1, false);
    else if (ch === "u" || ch === "U") step(LEN[2], 2, ch === "U");
    else if (ch === "L") leaves.push({ x, y });
    else if (ch === "+") a += turn;
    else if (ch === "-") a -= turn;
    else if (ch === "[") stack.push([x, y, a]);
    else if (ch === "]") [x, y, a] = stack.pop()!;
  }
  // A plant whose chapters are all on is lit along its trunk and branches too.
  for (const st of strokes) if (st.depth < 2) st.lit = chapters.length > 0 && chapters.every((c) => c.some((u) => u.sat));
  const xs = strokes.flatMap((t) => [t.x1, t.x2]), ys = strokes.flatMap((t) => [t.y1, t.y2]);
  const box: Plant["box"] = xs.length ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : [0, 0, 1, 1];
  return { strokes, leaves, box };
}

// ---------------------------------------------------------------- the attractor

export type V3 = [number, number, number];

/** One step of Lorenz's system (σ 10, ρ 28, β 8/3) by the midpoint rule. */
export function lorenz([x, y, z]: V3, dt = 0.006): V3 {
  const f = ([a, b, c]: V3): V3 => [10 * (b - a), a * (28 - c) - b, a * b - (8 / 3) * c];
  const k = f([x, y, z]);
  const m: V3 = [x + (k[0] * dt) / 2, y + (k[1] * dt) / 2, z + (k[2] * dt) / 2];
  const k2 = f(m);
  return [x + k2[0] * dt, y + k2[1] * dt, z + k2[2] * dt];
}

/** Where a node's orbit starts: near the attractor, placed by its key, then run in so it is on it. */
export function orbitStart(key: string): V3 {
  const s = seedOf(key);
  let p: V3 = [Math.cos(s * 6.283) * 12, Math.sin(s * 6.283) * 12, 10 + s * 25];
  for (let i = 0; i < 400; i++) p = lorenz(p);
  return p;
}

// ---------------------------------------------------------------- the bloom

/** One step of Gray-Scott reaction-diffusion on a w×h torus (a, b in place). Coral growth: feed
 *  0.0545, kill 0.062. */
export function grayScott(a: Float32Array, b: Float32Array, w: number, h: number, feed = 0.0545, kill = 0.062): void {
  const na = new Float32Array(a.length), nb = new Float32Array(b.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const l = y * w + ((x + w - 1) % w), r = y * w + ((x + 1) % w), u = ((y + h - 1) % h) * w + x, d = ((y + 1) % h) * w + x;
      const la = a[l] + a[r] + a[u] + a[d] - 4 * a[i];
      const lb = b[l] + b[r] + b[u] + b[d] - 4 * b[i];
      const abb = a[i] * b[i] * b[i];
      na[i] = a[i] + (1.0 * la * 0.2 - abb + feed * (1 - a[i]));
      nb[i] = b[i] + (0.5 * lb * 0.2 + abb - (kill + feed) * b[i]);
    }
  a.set(na);
  b.set(nb);
}

/** The bloom's grid seeded with `n` small discs of b, placed by `seed`, spread across the grid. */
export function bloomSeeds(w: number, h: number, n: number, seed = "bloom"): { a: Float32Array; b: Float32Array } {
  const a = new Float32Array(w * h).fill(1), b = new Float32Array(w * h);
  for (let k = 0; k < Math.max(1, n); k++) {
    const cx = Math.floor(w * (0.12 + 0.76 * seedOf(`${seed}:${k}:x`)));
    const cy = Math.floor(h * (0.2 + 0.6 * seedOf(`${seed}:${k}:y`)));
    for (let dy = -3; dy <= 3; dy++)
      for (let dx = -3; dx <= 3; dx++) {
        if (dx * dx + dy * dy > 9) continue;
        const i = ((cy + dy + h) % h) * w + ((cx + dx + w) % w);
        b[i] = 1;
        a[i] = 0.5;
      }
  }
  return { a, b };
}

// ---------------------------------------------------------------- rule 30

/** A first row: one live cell for each name, placed by the name. */
export function firstRow(width: number, sources: string[]): Uint8Array {
  const row = new Uint8Array(width);
  for (const s of sources) row[Math.floor(seedOf(s) * width)] = 1;
  if (!sources.length) row[Math.floor(width / 2)] = 1;
  return row;
}

/** Wolfram's rule 30, one row to the next, wrapping at the edges. */
export function rule30(row: Uint8Array): Uint8Array {
  const n = row.length, out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const l = row[(i + n - 1) % n], c = row[i], r = row[(i + 1) % n];
    out[i] = (30 >> ((l << 2) | (c << 1) | r)) & 1;
  }
  return out;
}
