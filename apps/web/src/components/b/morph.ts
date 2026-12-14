/**
 * The form: MORPHE's mascot, one closed line of light that keeps finding its shape. Each form is
 * the same number of points round a closed line, so any two can be blended point by point.
 *
 * - rest: it drifts from one simple form to the next;
 * - near: it holds the form it is in, brighter;
 * - think: it morphs fast and a little unsteadily, searching;
 * - kept: it settles into its own form, the trefoil knot, and glows once. That knot is the logo.
 */
const TAU = Math.PI * 2;
const N = 360;

export type Mood = "rest" | "near" | "think" | "kept";
type Pt = [number, number];

const FORMS: Record<string, (u: number) => Pt> = {
  circle: (u) => [Math.cos(u), Math.sin(u)],
  eight: (u) => [Math.sin(u), 0.62 * Math.sin(2 * u)],
  rose: (u) => {
    const r = 0.5 + 0.5 * Math.cos(3 * u);
    return [r * Math.cos(u), r * Math.sin(u)];
  },
  square: (u) => {
    const c = Math.cos(u);
    const s = Math.sin(u);
    return [
      Math.sign(c) * Math.abs(c) ** 0.32 * 0.9,
      Math.sign(s) * Math.abs(s) ** 0.32 * 0.9,
    ];
  },
  wave: (u) => [Math.cos(u), 0.45 * Math.sin(u) + 0.22 * Math.sin(5 * u)],
  trefoil: (u) => [
    (Math.sin(u) + 2 * Math.sin(2 * u)) / 3,
    (Math.cos(u) - 2 * Math.cos(2 * u)) / 3,
  ],
};
const SEQ = ["circle", "eight", "rose", "square", "wave"];
const PTS: Record<string, Pt[]> = Object.fromEntries(
  Object.entries(FORMS).map(([k, f]) => [
    k,
    Array.from({ length: N }, (_, i) => f((i / N) * TAU)),
  ]),
);
export const TREFOIL = PTS.trefoil;
export const CIRCLE = PTS.circle;

export const ease = (x: number) =>
  x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
export const blend = (a: Pt[], b: Pt[], k: number): Pt[] =>
  a.map(([x, y], i) => [x + (b[i][0] - x) * k, y + (b[i][1] - y) * k]);

/** One mascot's memory between frames: where it was, and when its mood last changed. */
export class Form {
  private mood: Mood = "rest";
  private since = 0;
  private last: Pt[] = PTS.circle;
  private from: Pt[] = PTS.circle;

  set(mood: Mood, t: number) {
    if (mood === this.mood) return;
    this.mood = mood;
    this.since = t;
    this.from = this.last;
  }

  /** The line at time t (seconds), and how brightly to draw it. */
  at(t: number): { p: Pt[]; glow: number } {
    let p: Pt[];
    let glow = 0.85;
    if (this.mood === "kept") {
      p = blend(this.from, TREFOIL, ease(Math.min(1, (t - this.since) / 0.9)));
      glow = 0.9 + 0.9 * Math.max(0, 1 - Math.abs(t - this.since - 1) * 2.2);
    } else if (this.mood === "near") {
      p = this.last;
      glow = 1.25;
    } else {
      const think = this.mood === "think";
      const hold = think ? 0.25 : 2.6;
      const morph = think ? 0.45 : 1.3;
      const step = hold + morph;
      const n = Math.floor(t / step);
      const f = (t % step) - hold;
      p = blend(
        PTS[SEQ[n % SEQ.length]],
        PTS[SEQ[(n + 1) % SEQ.length]],
        f <= 0 ? 0 : ease(Math.min(1, f / morph)),
      );
      // Coming back from another mood, ease from where it was rather than jump.
      const back = Math.min(1, (t - this.since) / 0.6);
      if (back < 1) p = blend(this.from, p, ease(back));
      if (think) {
        p = p.map(([x, y], i) => [
          x + 0.025 * Math.sin(t * 13 + i * 0.21),
          y + 0.025 * Math.cos(t * 11 + i * 0.17),
        ]);
        glow = 1.05;
      }
    }
    this.last = p;
    return { p, glow };
  }
}

const LIGHTS = ["#ff1e34", "#1eff50", "#2848ff"];

/**
 * The line, drawn three times (red a little left, green, blue a little right) and added as light
 * adds, so it is white where the three meet and fringed where they part; with a soft halo when
 * there is room for one.
 */
export function strokeForm(
  ctx: CanvasRenderingContext2D,
  p: Pt[],
  size: number,
  glow: number,
  { spread = size / 160, width = Math.max(1.4, size / 150), halo = true } = {},
) {
  const c = size / 2;
  const s = size * 0.38;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.lineJoin = "round";
  const passes: [number, number, number][] = halo
    ? [
        [size * 0.04, 0.35, width * 3],
        [0, 0.95, width],
      ]
    : [[0, 1, width]];
  for (const [blur, alpha, w] of passes) {
    ctx.shadowBlur = blur;
    LIGHTS.forEach((col, ch) => {
      ctx.strokeStyle = col;
      ctx.shadowColor = col;
      ctx.globalAlpha = Math.min(1, alpha * glow);
      ctx.lineWidth = w;
      ctx.beginPath();
      p.forEach(([x, y], i) => {
        const X = c + x * s + (ch - 1) * spread;
        const Y = c + y * s;
        if (i) ctx.lineTo(X, Y);
        else ctx.moveTo(X, Y);
      });
      ctx.closePath();
      ctx.stroke();
    });
  }
  ctx.restore();
}
