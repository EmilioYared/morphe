/**
 * Where a moved panel sits. Pure, so the limits can be tested without a browser.
 */
export interface Placed {
  x: number;
  y: number;
  w: number;
  /** Null until it has been resized, so it fits its content until then. */
  h: number | null;
}

const MIN_W = 280;
const MIN_H = 160;
/** How much of a panel stays on screen, so it can always be grabbed again. */
const KEEP = 120;
const HEADER = 44;

/** Keep a panel a usable size, with its header reachable: below `top`, where an app's own bar
 *  ends, as well as inside the window. */
export function clamp(
  p: Placed,
  viewW: number,
  viewH: number,
  top = 0,
): Placed {
  const w = Math.max(MIN_W, Math.min(p.w, viewW));
  const h = p.h === null ? null : Math.max(MIN_H, Math.min(p.h, viewH));
  return {
    w,
    h,
    x: Math.max(KEEP - w, Math.min(p.x, viewW - KEEP)),
    y: Math.max(top, Math.min(p.y, viewH - HEADER)),
  };
}

/** A stored position, or null if it is not one. */
export function parsePlaced(text: string | null): Placed | null {
  if (!text) return null;
  try {
    const p = JSON.parse(text) as Partial<Placed> | null;
    if (
      !p ||
      ![p.x, p.y, p.w].every((n) => typeof n === "number" && Number.isFinite(n))
    )
      return null;
    const h = typeof p.h === "number" && Number.isFinite(p.h) ? p.h : null;
    return { x: p.x!, y: p.y!, w: p.w!, h };
  } catch {
    return null;
  }
}
