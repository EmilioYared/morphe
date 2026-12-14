/**
 * ENHANCE, the easter egg: point at a picture, type ENHANCE in capitals, and it is rendered for
 * real, a level more each time it is typed. This is the part with no page in it: reading the word
 * out of the keys, the pictures as shapes in three dimensions, and those shapes on the screen.
 *
 * Every picture is described the same way, as tubes: a knot is a loop of short tubes, a plant its
 * branches. A tube has two ends in space, a radius, a colour and how much it glows; the renderer
 * (`components/b/enhance/`) draws any list of them. A new picture that can be enhanced only has to
 * say what tubes it is.
 */

export const WORD = "ENHANCE";
/** Letters further apart than this start the word again. */
export const GAP_MS = 2000;
/** How far it goes: in place, then large, then closer. */
export const MAX_LEVEL = 3;

export interface Typed {
  text: string;
  at: number;
}

/** The letters typed so far toward ENHANCE, after one more key, and whether the word is complete.
 *  Only capitals count, so B's own single-letter shortcuts never collide with it. */
export function typeKey(prev: Typed, key: string, now: number): { typed: Typed; done: boolean } {
  if (key.length !== 1 || key < "A" || key > "Z") return { typed: { text: "", at: now }, done: false };
  let text = now - prev.at > GAP_MS ? "" : prev.text;
  text += key;
  // Keep the longest ending of what was typed that is a beginning of the word.
  while (text && !WORD.startsWith(text)) text = text.slice(1);
  if (text === WORD) return { typed: { text: "", at: now }, done: true };
  return { typed: { text, at: now }, done: false };
}

export type V3 = [number, number, number];
export interface Tube {
  a: V3;
  b: V3;
  r: number;
  rgb: V3;
  glow: number;
}
/** A picture as tubes at a time (seconds) and a level of detail (1, 2, 3). */
export type Shape = (t: number, detail: number) => Tube[];

/** A closed line as tubes, every `step`th point, given depth so it loops over and under itself. */
export function loopTubes(points: [number, number][], z: (i: number, n: number) => number, r: number, rgb: V3, glow: number, step = 1): Tube[] {
  const pts = points.filter((_, i) => i % step === 0);
  const n = pts.length;
  return pts.map((p, i) => {
    const q = pts[(i + 1) % n];
    return { a: [p[0], p[1], z(i, n)], b: [q[0], q[1], z((i + 1) % n, n)], r, rgb, glow };
  });
}

/** The trefoil knot, MORPHE's logo, as a true knot: each crossing one strand over the other. */
export function trefoilTubes(segments: number, rgb: V3 = [1, 0.84, 0.2], r = 0.09): Tube[] {
  const pts: [number, number][] = [];
  const zs: number[] = [];
  for (let i = 0; i < segments; i++) {
    const t = (i / segments) * Math.PI * 2;
    pts.push([(Math.sin(t) + 2 * Math.sin(2 * t)) / 3, (Math.cos(t) - 2 * Math.cos(2 * t)) / 3]);
    zs.push(-Math.sin(3 * t) / 3);
  }
  return loopTubes(pts, (i) => zs[i], r, rgb, 1);
}

export interface PlantStroke {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  depth: number;
  lit: boolean;
}

/** A plant as tubes: thick at the trunk, thin at the twigs, lit where its units were sat with,
 *  each branch turned a little out of the page so it stands in space. Leaves are short bright tubes. */
export function plantTubes(strokes: PlantStroke[], leaves: { x: number; y: number }[], box: [number, number, number, number]): Tube[] {
  const [x0, y0, x1, y1] = box;
  const s = 2 / Math.max(1e-6, Math.max(x1 - x0, y1 - y0));
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const turn = (x: number, y: number): V3 => {
    const px = (x - cx) * s;
    const py = -(y - cy) * s;
    // Out of the page by how far it is from the trunk, alternating side by side.
    return [px * 0.85, py, Math.sin(px * 3.1 + py * 1.7) * 0.35 * Math.abs(px)];
  };
  const out: Tube[] = strokes.map((k) => ({
    a: turn(k.x1, k.y1),
    b: turn(k.x2, k.y2),
    r: [0.06, 0.035, 0.022][Math.min(2, k.depth)] ?? 0.02,
    rgb: k.lit ? [1, 0.84, 0.2] : [0.42, 0.5, 0.78],
    glow: k.lit ? 1 : 0.35,
  }));
  for (const l of leaves) {
    const p = turn(l.x, l.y);
    out.push({ a: p, b: [p[0] + 0.07, p[1] + 0.06, p[2] + 0.03], r: 0.045, rgb: [0.3, 1, 0.45], glow: 1.2 });
  }
  return out;
}

export interface Camera {
  yaw: number;
  pitch: number;
  /** World units to the eye; nearer is larger. */
  dist: number;
  /** Pixels across the picture's unit. */
  scale: number;
}

/** The tubes on the screen, 12 numbers each: both ends (x, y in pixels, depth, radius in pixels),
 *  then colour and glow. Depth grows toward the eye. */
export function project(tubes: Tube[], cam: Camera, w: number, h: number, out?: Float32Array): Float32Array {
  const f = out && out.length >= tubes.length * 12 ? out : new Float32Array(tubes.length * 12);
  const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  const put = (v: V3, r: number, o: number) => {
    const x = v[0] * cy + v[2] * sy;
    const z0 = -v[0] * sy + v[2] * cy;
    const y = v[1] * cp - z0 * sp;
    const z = v[1] * sp + z0 * cp;
    const k = cam.dist / Math.max(0.2, cam.dist - z);
    f[o] = w / 2 + x * k * cam.scale;
    f[o + 1] = h / 2 - y * k * cam.scale;
    f[o + 2] = z * cam.scale;
    f[o + 3] = r * k * cam.scale;
  };
  tubes.forEach((t, i) => {
    const o = i * 12;
    put(t.a, t.r, o);
    put(t.b, t.r, o + 4);
    f[o + 8] = t.rgb[0];
    f[o + 9] = t.rgb[1];
    f[o + 10] = t.rgb[2];
    f[o + 11] = t.glow;
  });
  return f;
}
