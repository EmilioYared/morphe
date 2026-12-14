/**
 * How fast a told video plays, chosen by the learner and kept on this machine for every player.
 * The browser keeps a voice's pitch as it speeds up. `<` and `>` step it, as on YouTube.
 */
export const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;
const KEY = "ke.video.rate";

export function readRate(): number {
  try {
    const r = Number(localStorage.getItem(KEY));
    return (RATES as readonly number[]).includes(r) ? r : 1;
  } catch {
    return 1;
  }
}

export function keepRate(r: number): void {
  try {
    localStorage.setItem(KEY, String(r));
  } catch {}
}

/** The next rate up (`dir` 1) or down (-1), staying within the list. */
export function stepRate(r: number, dir: 1 | -1): number {
  const i = RATES.indexOf(r as (typeof RATES)[number]);
  return RATES[Math.max(0, Math.min(RATES.length - 1, (i < 0 ? 1 : i) + dir))];
}

export const rateLabel = (r: number) => `${r}×`;
