/**
 * A place in a sequence, as a colour.
 *
 * Whatever has an order gets its colour from where it sits: a chapter in a book,
 * a segment in a unit, a unit in a plan, a stage in a pipeline, a column in a
 * dependency graph. The colours are hard steps and never blend, because the
 * identity is pixels.
 */
import type { CSSProperties } from "react";

const STOPS = ["orange", "rose", "violet", "blue", "cyan", "green"];

/** The token for item `i` of `n`, first item on the first stop. */
export function place(i: number, n: number): string {
  const at = Math.floor((Math.max(i, 0) / Math.max(n, 1)) * STOPS.length);
  return `var(--d-${STOPS[Math.min(at, STOPS.length - 1)]})`;
}

/** The same, as the `--c` a component's styles read. */
export function tone(i: number, n: number): CSSProperties {
  return { "--c": place(i, n) } as CSSProperties;
}
