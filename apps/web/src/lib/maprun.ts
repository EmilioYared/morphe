/**
 * Reading a mapping run's log.
 *
 * `conceptmap.py --all` prints one line per unit as it goes, carrying the
 * unit's id, its concept count and what the call cost, then folds and prints
 * a grand total. This turns that stream into the three numbers the control
 * shows: how far it has got, what it has refused, and what it has spent.
 *
 * It lives here rather than in the component because the money is the part
 * worth testing, and `scripts/test.ts` runs under `--experimental-strip-types`,
 * which reads `.ts` and not JSX.
 *
 * Summing the per-unit prices rather than reading the fold's own total is
 * deliberate: the total is printed only when a run finishes, and a run that
 * is interrupted has still spent what it spent.
 */

/** `[ 7/46] 012-01  Some title   11 concepts  $0.0054` */
const DONE_LINE = /^\[\s*(\d+)\/(\d+)\]/;
const PRICE = /\$([0-9]*\.?[0-9]+)\s*$/;
const REFUSED = /^\[\s*\d+\/\d+\]\s+\S+\s+REFUSED/;

export interface MapProgress {
  /** Units mapped and saved. */
  done: number;
  /** Units in this run, learnt from the unit lines themselves. */
  total: number;
  /** Units the model produced something unusable for. */
  refused: number;
  /** Dollars actually charged so far. */
  spent: number;
}

export function readProgress(log: string): MapProgress {
  let done = 0;
  let total = 0;
  let refused = 0;
  let spent = 0;
  for (const line of log.split("\n")) {
    const m = DONE_LINE.exec(line);
    if (!m) continue;
    total = Number(m[2]) || total;
    if (REFUSED.test(line)) {
      refused += 1;
      continue;
    }
    done += 1;
    const p = PRICE.exec(line.trimEnd());
    if (p) spent += Number(p[1]) || 0;
  }
  return { done, total, refused, spent };
}

/** Dollars, at a precision that suits the size. A run of forty units costs
 *  cents, and a single unit costs a fraction of one. */
export function money(n: number): string {
  return `$${n < 0.01 ? n.toFixed(4) : n.toFixed(2)}`;
}

/**
 * The median cost of mapping one unit on haiku, measured over the 58 maps
 * of UnderstandingDeepLearning. An estimate from one book, shown as one.
 */
export const USD_PER_UNIT = 0.0054;
