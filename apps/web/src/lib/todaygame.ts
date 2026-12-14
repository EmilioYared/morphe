/**
 * The rules of the daily list, kept pure so they can be tested.
 *
 * A finished task is worth its size in points, and plants a pattern in the
 * day's field: a still block for a small task, a blinker for a medium one, a
 * glider for a big one. What they do after that is up to Conway.
 */
import { step } from "./field.ts";

export type Size = 1 | 2 | 3;

export interface Task {
  id: string;
  text: string;
  size: Size;
  done: boolean;
  /** When it was finished, as an ISO time. */
  doneAt?: string;
  /** Brought over from an earlier day, which is named here. */
  from?: string;
}

export interface Day {
  date: string;
  done: number;
  total: number;
  points: number;
}

export const SIZE_NAMES: Record<Size, string> = { 1: "small", 2: "medium", 3: "big" };

export const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Points for a day: each finished task counts its size. */
export function points(tasks: Task[]): number {
  return tasks.reduce((n, t) => n + (t.done ? t.size : 0), 0);
}

/** The day before a `YYYY-MM-DD` date. */
export function dayBefore(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Days in a row with something finished.
 *
 * Today counts once something is done, but an empty today does not break the
 * streak yet: the day is not over.
 */
export function streak(days: Map<string, Day>, today: string): number {
  let at = (days.get(today)?.done ?? 0) > 0 ? today : dayBefore(today);
  let n = 0;
  while ((days.get(at)?.done ?? 0) > 0) {
    n += 1;
    at = dayBefore(at);
  }
  return n;
}

/** The longest run of days with something finished. */
export function bestStreak(days: Day[]): number {
  const done = new Set(days.filter((d) => d.done > 0).map((d) => d.date));
  let best = 0;
  for (const date of done) {
    if (done.has(dayBefore(date))) continue;
    let n = 0;
    let at = date;
    while (done.has(at)) {
      n += 1;
      const d = new Date(`${at}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() + 1);
      at = d.toISOString().slice(0, 10);
    }
    best = Math.max(best, n);
  }
  return best;
}

const SHAPES: Record<Size, [number, number][]> = {
  1: [[0, 0], [1, 0], [0, 1], [1, 1]],
  2: [[0, 1], [1, 1], [2, 1]],
  3: [[1, 0], [2, 1], [0, 2], [1, 2], [2, 2]],
};

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The day's field as it starts: one pattern for each finished task, placed by its id. */
export function plant(tasks: Task[], w: number, h: number): Uint8Array {
  const cells = new Uint8Array(w * h);
  for (const t of tasks) {
    if (!t.done) continue;
    const at = hash(t.id);
    const x = at % Math.max(1, w - 3);
    const y = Math.floor(at / 7919) % Math.max(1, h - 3);
    for (const [dx, dy] of SHAPES[t.size]) cells[(y + dy) * w + (x + dx)] = 1;
  }
  return cells;
}

/** The field after some generations, on a torus so a glider comes back round. */
export function grow(cells: Uint8Array, w: number, h: number, generations: number): Uint8Array {
  let now = cells;
  for (let g = 0; g < generations; g++) {
    // Pad by one cell each side with the far edge, so the shared step wraps.
    const pw = w + 2;
    const ph = h + 2;
    const padded = new Uint8Array(pw * ph);
    for (let y = 0; y < ph; y++) {
      for (let x = 0; x < pw; x++) {
        padded[y * pw + x] = now[((y - 1 + h) % h) * w + ((x - 1 + w) % w)];
      }
    }
    const next = step(padded, pw, ph);
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) out[y * w + x] = next[(y + 1) * pw + (x + 1)];
    }
    now = out;
  }
  return now;
}
