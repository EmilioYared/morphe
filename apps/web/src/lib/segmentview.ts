/**
 * What the segments page works out from what it is given.
 *
 * Pure and free of `node:` imports, because the page runs in the browser and
 * `scripts/test.ts` runs this directly.
 */
import { readProgress } from "./maprun.ts";

export interface SegmentRun {
  id: string;
  state: "running" | "done" | "failed" | "unknown";
  /** Units saved so far. */
  done: number;
  /** Units in this run. Zero until the run has said. */
  total: number;
  refused: number;
  refusedUnits: string[];
  spent: number;
  error: string | null;
}

const TOTAL_LINE = /^(\d+) unit\(s\) to segment/m;
const REFUSED_UNIT = /^\[\s*\d+\/\d+\]\s+(\S+)\s+REFUSED/gm;

/** A whole-book run's log, as the counts the page shows. */
export function readRunLog(log: string): Pick<SegmentRun, "done" | "total" | "refused" | "refusedUnits" | "spent"> {
  const { done, total, refused, spent } = readProgress(log);
  return {
    done,
    total: total || Number(TOTAL_LINE.exec(log)?.[1] ?? 0),
    refused,
    refusedUnits: [...log.matchAll(REFUSED_UNIT)].map((m) => m[1]),
    spent,
  };
}

/**
 * Dollars per unit, measured on a few units of one book and shown as an estimate.
 * Opus has not been measured, so it gets no estimate rather than a guess.
 */
const USD_PER_UNIT: Record<string, number> = { haiku: 0.0034, sonnet: 0.05 };

export function estimate(model: string, units: number): number | null {
  const each = USD_PER_UNIT[model];
  return each === undefined ? null : each * units;
}

/** Items grouped under their chapter, keeping the order they came in. */
export function byChapter<T extends { chapter: number }>(items: T[]): { chapter: number; items: T[] }[] {
  const out: { chapter: number; items: T[] }[] = [];
  for (const item of items) {
    const last = out.at(-1);
    if (last?.chapter === item.chapter) last.items.push(item);
    else out.push({ chapter: item.chapter, items: [item] });
  }
  return out;
}

/** Where each cut falls in a unit, as fractions of its words. */
export function cutsAt(words: number[]): number[] {
  const total = words.reduce((a, b) => a + b, 0);
  if (total === 0) return [];
  let run = 0;
  return words.slice(0, -1).map((w) => {
    run += w;
    return run / total;
  });
}

/** Markdown as one line, with anything too large to excerpt named instead. */
function plain(markdown: string): string {
  return markdown
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/\$\$[\s\S]*?\$\$/g, " [equation] ")
    .replace(/```[\s\S]*?```/g, " [code] ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " [figure] ")
    .replace(/^#{1,6}\s+(.+)$/gm, "**$1**")
    .replace(/\s+/g, " ")
    .trim();
}

/** What an excerpt can stop between. Inline maths and bold stay whole, so they still render. */
const PIECES = /\*\*[^*]+\*\*|\$[^$]+\$|\S+/g;

/**
 * How a segment opens and closes, as markdown, which is what a cut is judged by.
 *
 * A short segment is returned whole as `open`, with no `close` repeating it.
 */
export function edges(markdown: string, length = 180): { open: string; close: string | null } {
  const text = plain(markdown);
  if (text.length <= length * 2) return { open: text, close: null };
  const pieces = text.match(PIECES) ?? [];
  const take = (from: string[]) => {
    const kept: string[] = [];
    let size = 0;
    for (const piece of from) {
      if (kept.length && size + piece.length > length) break;
      kept.push(piece);
      size += piece.length + 1;
    }
    return kept;
  };
  return {
    open: take(pieces).join(" "),
    close: take([...pieces].reverse()).reverse().join(" "),
  };
}
