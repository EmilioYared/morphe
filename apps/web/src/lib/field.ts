/**
 * The field: one simulation the whole page samples.
 *
 * Every moving thing in this interface is a window onto *this* grid. The
 * hero takes a wide strip, a lane header a thin one, the scroll gauge a
 * single column, a graph node a disc around itself. Nothing animates on
 * its own.
 *
 * That is a performance decision and an aesthetic one, and the aesthetic
 * one matters more. Six components each running their own loop are six
 * widgets on six timers, and they look like it — nothing lines up,
 * nothing shares a pulse. Sampling one field means a wave crossing the
 * page passes through the hero, then the lanes, then the vault, because
 * it is the same wave. The page reads as one organism rather than a
 * collection of effects.
 *
 * Two layers, and they do different jobs:
 *
 * - **`wave`** is the standing interference pattern, computed once from
 *   the sources on the shelf and never again. It does not move. It
 *   decides where structure is *permitted*.
 * - **`cells`** is Conway's Life, stepped on a slow clock, running only
 *   where the wave allows. Structure grows along the bright fringes and
 *   dies in the troughs.
 *
 * No React and no DOM in this file, so the rules can be tested directly
 * rather than inferred from pixels.
 */

/** Cells across and down. About 14k cells: a step is microseconds. */
export const FIELD_W = 160;
export const FIELD_H = 90;

/** A crest: bright enough that the wave deposits material here. */
export const SOW = 0.62;

/** A source, emitting from its own lane at the left edge. */
export interface Emitter {
  /** 0..1 down the field — which pipeline this source belongs to. */
  y: number;
  /** How much material it brought. Taller wave. */
  weight: number;
}

/** A window onto the field, in cells. */
export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type RGB = readonly [number, number, number];

/**
 * How a sampled region is coloured: the page's ground, the grey of the wave,
 * and the distortion spectrum, the only colour on the site. Passed in because
 * this file has no DOM.
 */
export interface Palette {
  ground: RGB;
  wave: RGB;
  /** Stops of a cycle: the colours a lens splits light into. */
  spectrum: readonly RGB[];
}

/** Keep in step with `--ink-0` and the `--d-*` tokens in globals.css. */
export const INK: Palette = {
  ground: [0x0a, 0x0a, 0x09],
  wave: [0x5c, 0x5b, 0x56],
  spectrum: [
    [0xff, 0x6a, 0x1a],
    [0xff, 0x3d, 0x7f],
    [0xb4, 0x5c, 0xff],
    [0x4d, 0x8d, 0xff],
    [0x2f, 0xdc, 0xe0],
    [0x4d, 0xea, 0x8a],
  ],
};

/** A colour on the spectrum's cycle, in hard steps. `f` wraps, so any number will do. */
export function hue(palette: Palette, f: number): RGB {
  const stops = palette.spectrum;
  return stops[Math.floor((((f % 1) + 1) % 1) * stops.length) % stops.length];
}

/**
 * The summed wave from every source, normalised to 0..1.
 *
 * Each emitter sits just off the left edge of its own lane, so the
 * fringes open rightward the way a diffraction pattern does. Where two
 * sources arrive in phase the field is bright; where they cancel it is
 * dark. The bright pattern is in neither source alone, which is the
 * claim the picture is making about a graph built from many books.
 *
 * Computed once. It is the fixed part of the page.
 */
export interface Waves {
  /** How strongly each cell is driven. Fixed. */
  amp: Float32Array;
  /** Where in the cycle each cell sits. Fixed. */
  phase: Float32Array;
}

/**
 * The wave from every source: amplitude and phase, computed once.
 *
 * Stored decomposed rather than summed so the pattern can *travel* for a
 * multiply-add per cell instead of a full recomputation. That is not an
 * optimisation looking for a use. A standing wave gates Life onto narrow
 * fringes, and a one-cell band starves: the first version of this field
 * collapsed from fourteen thousand cells to fourteen still lifes in
 * under a second and then sat there. A travelling wave keeps arriving
 * somewhere new, so structure is continually born at the advancing
 * fringe and dies behind it — which is also a better picture of what the
 * system does than a frozen pattern was.
 */
export function waves(emitters: Emitter[], w = FIELD_W, h = FIELD_H): Waves {
  const amp = new Float32Array(w * h);
  const phase = new Float32Array(w * h);
  if (!emitters.length) return { amp, phase };

  // Summing cos(d) terms as a single phasor: the real and imaginary
  // parts add, and the resultant gives one amplitude and one phase per
  // cell. That is what lets the whole field advance by a scalar.
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      let re = 0;
      let im = 0;
      for (const e of emitters) {
        const dx = c + 6;
        const dy = (r - e.y * h) * 2.1;
        const d = Math.sqrt(dx * dx + dy * dy);
        // Cylindrical spreading: a wave expanding in two dimensions
        // loses amplitude as 1/sqrt(d), not 1/d. The steeper law looked
        // plausible and meant the pattern died about a fifth of the way
        // across — every crest, and so every living cell, crowded into
        // the left edge while two thirds of the field sat inert. The
        // correct law carries the fringes to the far side and still
        // leaves them densest near the sources, which is the reading
        // that was wanted.
        const a = e.weight / Math.sqrt(1 + d * 0.006);
        // Long enough that a fringe spans several cells of the 4x4 dither.
        // Any shorter and the two alias, and the wave reads as noise.
        const k = d * 0.15;
        re += a * Math.cos(k);
        im += a * Math.sin(k);
      }
      const i = r * w + c;
      amp[i] = Math.sqrt(re * re + im * im);
      phase[i] = Math.atan2(im, re);
    }
  }
  let peak = 0;
  for (let i = 0; i < amp.length; i++) if (amp[i] > peak) peak = amp[i];
  if (peak > 0) for (let i = 0; i < amp.length; i++) amp[i] /= peak;
  return { amp, phase };
}

/**
 * The wave as it stands at time `t`, normalised 0..1.
 *
 * One cosine per cell. `into` is reused between frames so a travelling
 * field does not allocate fourteen thousand floats sixty times a second.
 */
export function at(wv: Waves, t: number, into?: Float32Array): Float32Array {
  const out = into && into.length === wv.amp.length ? into : new Float32Array(wv.amp.length);
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.abs(wv.amp[i] * Math.cos(wv.phase[i] - t));
  }
  return out;
}

/** The field frozen at t=0 — the standing pattern, for tests and for a
 *  reduced-motion render that shows the shape without the travel. */
export function interference(
  emitters: Emitter[],
  w = FIELD_W,
  h = FIELD_H,
): Float32Array {
  return at(waves(emitters, w, h), 0);
}

/** A small deterministic generator, so a given shelf always seeds the
 *  same field and the page does not reshuffle itself on every reload. */
function rng(seed: number): () => number {
  let s = seed || 0x9e3779b9;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

/**
 * The starting generation: structure where the wave is bright, plus one
 * cell per note.
 *
 * The notes are the part that is not simulated. A note exists because
 * somebody wrote it, so it starts alive wherever it falls — the field's
 * own structure, plus what has really been put in the vault.
 */
export function seed(
  wave: Float32Array,
  notes = 0,
  w = FIELD_W,
  h = FIELD_H,
  at = 0x9e3779b9,
  /** How thickly the crests start out planted. */
  density = 0.5,
): Uint8Array {
  const cells = new Uint8Array(w * h);
  const next = rng(at);
  for (let i = 0; i < cells.length; i++) {
    if (wave[i] > SOW && next() < wave[i] * density) cells[i] = 1;
  }
  for (let n = 0; n < notes; n++) cells[Math.floor(next() * cells.length)] = 1;
  return cells;
}

/**
 * One generation of Conway, and nothing else.
 *
 * The wave used to gate this — a cell could only live where the field
 * was bright. That reads well and does not survive the wave *moving*: a
 * travelling crest switches permission on and off under every cell twice
 * a cycle, so nothing lives long enough to become anything. The first
 * version of this field died to fourteen still lifes; gating a moving
 * wave killed it outright.
 *
 * So the two layers divide differently, and better. The wave decides
 * where structure is **born** (`sow`); Conway decides what **becomes of
 * it**. Birth is driven, survival is earned, and neither rule is fighting
 * the other.
 *
 * The edges do not wrap. A torus sends gliders back around and the field
 * ends up busier than the data it was drawn from.
 */
export function step(
  cells: Uint8Array,
  w = FIELD_W,
  h = FIELD_H,
): Uint8Array {
  const out = new Uint8Array(cells.length);
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const i = r * w + c;
      let n = 0;
      for (let dr = -1; dr <= 1; dr++) {
        const rr = r + dr;
        if (rr < 0 || rr >= h) continue;
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const cc = c + dc;
          if (cc < 0 || cc >= w) continue;
          n += cells[rr * w + cc];
        }
      }
      out[i] = n === 3 || (n === 2 && cells[i]) ? 1 : 0;
    }
  }
  return out;
}

/**
 * The smallest arrangements Conway does not immediately destroy.
 *
 * A lone cell has no neighbours and dies on the next generation, so
 * scattering single cells at the crest fed the field nothing: it read as
 * a faint sparkle that never became structure. These are the three
 * cheapest things that survive contact with the rules — one that stays,
 * one that pulses, one that moves — so the crest deposits something with
 * a future instead of confetti.
 */
const SHAPES: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  // Still: a 2x2 that persists untouched until something reaches it.
  [[0, 0], [1, 0], [0, 1], [1, 1]],
  // Pulsing: three in a row, flipping between horizontal and vertical.
  [[0, 0], [1, 0], [2, 0]],
  // Travelling: walks diagonally until it meets something.
  [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]],
];

/**
 * Deposit structure where the wave is cresting.
 *
 * Conway on its own is a closed system: it has exactly as much material
 * as it started with and spends it. The wave is what makes this one open
 * — each generation its crest drops a few small shapes, which then live
 * or die on their own terms.
 *
 * `rate` is per crest-cell and wants to stay very low. It is a seed
 * drill, not a fill: too much and the field saturates into noise, which
 * is the same thing as showing nothing.
 */
export function sow(
  cells: Uint8Array,
  wave: Float32Array,
  next: () => number,
  rate = 0.0022,
  w = FIELD_W,
  h = FIELD_H,
  /** Returns how many shapes were planted, so a caller can tell a quiet
   *  generation from a busy one without counting cells itself. */
): number {
  let planted = 0;
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      if (wave[r * w + c] <= SOW || next() >= rate) continue;
      const shape = SHAPES[Math.floor(next() * SHAPES.length) % SHAPES.length];
      planted += 1;
      for (const [dx, dy] of shape) {
        const x = c + dx;
        const y = r + dy;
        if (x >= 0 && x < w && y >= 0 && y < h) cells[y * w + x] = 1;
      }
    }
  }
  return planted;
}

/**
 * How a window renders what it is looking at.
 *
 * The same field, read three ways, because the page is a phase
 * transition and these are its states. At the top the material is
 * continuous and undifferentiated; through the middle it is being
 * quantized into cells; at the bottom only the discrete structure is
 * left. Scrolling down is watching signal become structure, which is
 * what the pipelines between those two points actually do.
 */
export type Phase = "wave" | "dither" | "cells";

/** A 4x4 ordered (Bayer) matrix, normalised to 0..1.
 *
 *  Ordered rather than random: error diffusion would shimmer between
 *  frames because each cell's threshold would depend on its neighbours'
 *  rounding, and a field that is already moving does not need a second
 *  source of movement. A fixed threshold per position means a cell only
 *  changes when the thing it is drawing changes. */
const BAYER = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
].map((v) => (v + 0.5) / 16);

/** A touch on the field, in cells, and how many ticks ago it landed. */
export interface Stone {
  x: number;
  y: number;
  age: number;
}

/** Ticks a stone's ring lasts. */
export const STONE_LIFE = 26;

/**
 * Add each stone's ring to the wave, in place.
 *
 * A ring travels outward and fades, so the dither displaces where it passes
 * and settles behind it. Only cells near the ring are touched, and because
 * the crest crosses `SOW`, a ring can leave Life behind it. `tint`, when given,
 * records how strongly each cell is disturbed, which `paint` shows as colour.
 */
export function ripple(
  wave: Float32Array,
  stones: Stone[],
  w = FIELD_W,
  h = FIELD_H,
  tint?: Float32Array,
): void {
  for (const st of stones) {
    const r = st.age * 1.5;
    const reach = Math.ceil(r + 7);
    const fade = 1 - st.age / STONE_LIFE;
    if (fade <= 0) continue;
    const top = Math.max(0, Math.floor(st.y - reach));
    const bottom = Math.min(h - 1, Math.ceil(st.y + reach));
    const left = Math.max(0, Math.floor(st.x - reach));
    const right = Math.min(w - 1, Math.ceil(st.x + reach));
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const off = Math.hypot(x - st.x, (y - st.y) * 1.6) - r;
        if (Math.abs(off) > 7) continue;
        const i = y * w + x;
        const reachHere = fade * Math.exp(-(off * off) / 12);
        const v = wave[i] + 0.7 * reachHere * Math.cos(off * 1.1);
        wave[i] = v < 0 ? 0 : v > 1 ? 1 : v;
        if (tint && reachHere > tint[i]) tint[i] = reachHere;
      }
    }
  }
}

/**
 * Paint one window of the field into an RGBA buffer.
 *
 * `out` is `ImageData.data` in the browser and a plain array in a test. A
 * region reaching past an edge is clipped to the ground colour rather than
 * wrapping, so a window cannot show the far side of the field at its border.
 */
export function paint(
  out: Uint8ClampedArray,
  cells: Uint8Array,
  wave: Float32Array,
  region: Region,
  w = FIELD_W,
  h = FIELD_H,
  palette: Palette = INK,
  phase: Phase = "wave",
  /** How disturbed each cell is, 0 to 1. A disturbed pixel takes colour. */
  tint?: Float32Array,
): void {
  const { ground, wave: mid } = palette;
  // Bands across the field, so a cell's colour says where it is.
  const colourAt = (x: number, y: number) => hue(palette, (x / w) * 0.9 + (y / h) * 0.5);

  for (let ry = 0; ry < region.h; ry++) {
    for (let rx = 0; rx < region.w; rx++) {
      const o = (ry * region.w + rx) * 4;
      const fx = region.x + rx;
      const fy = region.y + ry;
      const inside = fx >= 0 && fx < w && fy >= 0 && fy < h;
      const i = fy * w + fx;

      if (inside && cells[i] === 1) {
        const c = colourAt(fx, fy);
        out[o] = c[0];
        out[o + 1] = c[1];
        out[o + 2] = c[2];
        out[o + 3] = 255;
        continue;
      }

      let t = 0;
      if (inside && phase === "dither") {
        // Squared, so the troughs open up and the crests read as bands of
        // pixels rather than an even grey.
        t = wave[i] * wave[i] > BAYER[(fy & 3) * 4 + (fx & 3)] ? 1 : 0;
      } else if (inside && phase === "wave") {
        t = wave[i] * 0.55;
      }
      let r = ground[0] + (mid[0] - ground[0]) * t;
      let g = ground[1] + (mid[1] - ground[1]) * t;
      let b = ground[2] + (mid[2] - ground[2]) * t;
      // A pixel is coloured or it is not. As a ring fades it dissolves through
      // the dither rather than dimming, so no pixel is ever a muddy in-between.
      const stir = inside && t > 0 && tint ? tint[i] * 1.6 : 0;
      if (stir > BAYER[(fy & 3) * 4 + (fx & 3)]) {
        [r, g, b] = colourAt(fx, fy) as [number, number, number];
      }
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = 255;
    }
  }
}
