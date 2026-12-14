/**
 * Two bodies in four dimensions, for a correspondence (`components/b/Shadows.tsx`). A correspondence
 * says two structures are, in some sense, one thing; a four-dimensional body shows that the way a
 * shadow does: turned in four dimensions, its three-dimensional shadow keeps changing shape and it
 * is still one body. The run's structure is one body, the other structure the second, and the kind
 * of the claim decides which bodies they are and how they meet:
 *
 * - isomorphism: two tesseracts out of phase, one body once proved;
 * - equivalence: two tesseracts a quarter turn apart in four dimensions, which a tesseract carries to
 *   itself, so once proved they coincide: the same up to a symmetry;
 * - duality: a tesseract and a 16-cell, its dual: proved, the 16-cell's corners sit at the centres of
 *   the tesseract's eight cells;
 * - adjunction: two simplices that come to touch at one corner and never merge;
 * - shared structure: two tesseracts that come to share one cubic cell;
 * - representation: a tesseract and the cube it casts, which it settles into;
 * - analogy: a tesseract and a simplex, near each other, never one.
 *
 * `reach` (0 to 1, `reachOf` in `discovertypes.ts`) is how far Lean let them close. Pure: no canvas.
 */

export type V4 = [number, number, number, number];
export interface Body {
  verts: V4[];
  edges: [number, number][];
}
export type PairKind =
  | "isomorphism"
  | "equivalence"
  | "duality"
  | "adjunction"
  | "shared structure"
  | "representation"
  | "analogy";

/** Every pair of corners at distance `d` (within a little), as edges. */
function edgesAt(verts: V4[], d: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < verts.length; i++)
    for (let j = i + 1; j < verts.length; j++) {
      const s = Math.hypot(...verts[i].map((v, k) => v - verts[j][k]));
      if (Math.abs(s - d) < 1e-6) out.push([i, j]);
    }
  return out;
}

/** The tesseract: corners at (±1, ±1, ±1, ±1), 16 of them, 32 edges of length 2. */
export function tesseract(): Body {
  const verts: V4[] = [];
  for (let i = 0; i < 16; i++) verts.push([0, 1, 2, 3].map((k) => ((i >> k) & 1 ? 1 : -1)) as V4);
  return { verts, edges: edgesAt(verts, 2) };
}

/** The 16-cell, the tesseract's dual: corners at ±e_i, the centres of the tesseract's eight cells;
 *  every two corners not opposite are joined, 24 edges of length √2. */
export function sixteenCell(): Body {
  const verts: V4[] = [];
  for (let k = 0; k < 4; k++)
    for (const s of [1, -1]) {
      const v: V4 = [0, 0, 0, 0];
      v[k] = s;
      verts.push(v);
    }
  return { verts, edges: edgesAt(verts, Math.SQRT2) };
}

/** The 5-cell, the four-dimensional simplex: five corners, each joined to every other. */
export function simplex(): Body {
  const r = 1.25;
  const verts: V4[] = [
    [1, 1, 1, -1 / Math.sqrt(5)],
    [1, -1, -1, -1 / Math.sqrt(5)],
    [-1, 1, -1, -1 / Math.sqrt(5)],
    [-1, -1, 1, -1 / Math.sqrt(5)],
    [0, 0, 0, Math.sqrt(5) - 1 / Math.sqrt(5)],
  ].map((v) => v.map((x) => (x * r) / 1.6) as V4);
  const edges: [number, number][] = [];
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) edges.push([i, j]);
  return { verts, edges };
}

/** A cube in the hyperplane w = 0: the shadow a tesseract casts straight down its w axis. */
export function cube(): Body {
  const verts: V4[] = [];
  for (let i = 0; i < 8; i++) verts.push([...[0, 1, 2].map((k) => ((i >> k) & 1 ? 1 : -1)), 0] as V4);
  return { verts, edges: edgesAt(verts, 2) };
}

/** One body placed. `at` moves it in the four-dimensional frame before anything turns, so two bodies
 *  placed that way turn as one rigid thing (they meet where they meet, whatever the angle); `shift`
 *  moves its shadow sideways after the turn, so two bodies side by side stay side by side; `turn` is
 *  an extra turn in the x–w plane on top of the shared rotation. */
export interface Placed {
  body: Body;
  at?: V4;
  shift: number;
  turn: number;
}

const moved = (b: Body, f: (v: V4) => V4): Body => ({ verts: b.verts.map(f), edges: b.edges });

/** The two bodies of a claim of this kind, closed by `reach` (0 apart, 1 as far as the kind lets). */
export function pairFor(kind: PairKind, reach: number): [Placed, Placed] {
  const k = Math.max(0, Math.min(1, reach));
  const apart = 3.2 * (1 - k);
  const T = tesseract();
  switch (kind) {
    case "isomorphism":
      // Out of phase until proved: the other body lags by up to a third of a turn.
      return [
        { body: T, shift: -apart / 2, turn: 0 },
        { body: tesseract(), shift: apart / 2, turn: (1 - k) * (Math.PI / 3) },
      ];
    case "equivalence":
      // A quarter turn in x–w: a symmetry of the tesseract, so proved they coincide.
      return [
        { body: T, shift: -apart / 2, turn: 0 },
        { body: tesseract(), shift: apart / 2, turn: Math.PI / 2 },
      ];
    case "duality":
      return [
        { body: T, shift: -apart / 2, turn: 0 },
        { body: sixteenCell(), shift: apart / 2, turn: 0 },
      ];
    case "adjunction": {
      // The second simplex is the first reflected through the hyperplane at its apex (the one corner
      // highest in w): proved, they touch at that corner alone, and turn together from there.
      const A = simplex();
      const top = A.verts[4][3];
      const gap = (1 - k) * 1.2;
      const B = moved(A, ([x, y, z, w]) => [x, y, z, 2 * top - w + gap]);
      const mid: V4 = [0, 0, 0, -(top + gap / 2)];
      return [
        { body: A, at: mid, shift: 0, turn: 0 },
        { body: B, at: mid, shift: 0, turn: 0 },
      ];
    }
    case "shared structure": {
      // The second tesseract two along x from the first: proved, they share the cell x = 1.
      const d = 2 + apart * 0.4;
      return [
        { body: T, at: [-d / 2, 0, 0, 0], shift: 0, turn: 0 },
        { body: tesseract(), at: [d / 2, 0, 0, 0], shift: 0, turn: 0 },
      ];
    }
    case "representation":
      return [
        { body: T, shift: -apart / 2, turn: 0 },
        { body: cube(), shift: apart / 2, turn: 0 },
      ];
    case "analogy":
    default:
      // Never closer than 1.6: a likeness is not an identity.
      return [
        { body: T, shift: -(apart + 1.6) / 2, turn: 0 },
        { body: simplex(), shift: (apart + 1.6) / 2, turn: 0 },
      ];
  }
}

/** Rotate a point in four dimensions: `a` in the x–w plane, `b` in the y–z plane, `c` in z–w. */
export function rotate(v: V4, a: number, b: number, c: number): V4 {
  let [x, y, z, w] = v;
  [x, w] = [x * Math.cos(a) - w * Math.sin(a), x * Math.sin(a) + w * Math.cos(a)];
  [y, z] = [y * Math.cos(b) - z * Math.sin(b), y * Math.sin(b) + z * Math.cos(b)];
  [z, w] = [z * Math.cos(c) - w * Math.sin(c), z * Math.sin(c) + w * Math.cos(c)];
  return [x, y, z, w];
}

/** Four dimensions to the screen: perspective down w (the shadow), then down z, with a tilt.
 *  Returns x, y in units of the body's size, and how near the point is (for brightness). */
export function project(v: V4, tilt = 0.42): [number, number, number] {
  const [x, y, z, w] = v;
  // The eyes stand well outside every body (no corner is ever further than 4 from the centre), so
  // the perspective never passes through one.
  const k4 = 4 / (6.5 - w);
  const [X, Y, Z] = [x * k4, y * k4, z * k4];
  const Yt = Y * Math.cos(tilt) - Z * Math.sin(tilt);
  const Zt = Y * Math.sin(tilt) + Z * Math.cos(tilt);
  const k3 = 7 / (11 - Zt);
  return [X * k3, Yt * k3, Math.max(0, Math.min(1, (Zt + 5) / 10))];
}

/** A placed body's corners on screen at time `t`: the shared rotation, its own turn, then its shift. */
export function shadow(p: Placed, t: number, a0 = 0.6): [number, number, number][] {
  const at = p.at ?? [0, 0, 0, 0];
  return p.body.verts.map((v0) => {
    const v = v0.map((x, i) => x + at[i]) as V4;
    const r = rotate(v, a0 + t * 0.31 + p.turn, 0.5 + t * 0.17, 0.3 + t * 0.11);
    // The shift is applied after the turn, in the shadow's frame, so a body moves without tumbling.
    return project([r[0] + p.shift, r[1], r[2], r[3]]);
  });
}
