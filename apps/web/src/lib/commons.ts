/**
 * When each source was last tended: the newest file written in its tutor
 * state, a sitting, a chat, a segment. Read by File Manager's pasture column
 * and by the Librarian's brief.
 */
import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import { STATE } from "@/lib/pipeline";

/** Milliseconds since the epoch, or null when nothing was ever written. */
export async function lastTended(slug: string): Promise<number | null> {
  const root = path.join(STATE, slug);
  let newest = 0;
  const look = async (dir: string, depth: number) => {
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      return;
    }
    for (const n of names) {
      const p = path.join(dir, n);
      try {
        const s = await stat(p);
        if (s.isDirectory()) {
          if (depth > 0) await look(p, depth - 1);
        } else if (s.mtimeMs > newest) {
          newest = s.mtimeMs;
        }
      } catch {
        /* Gone while we looked. */
      }
    }
  };
  await look(root, 1);
  return newest || null;
}

/** Whole days between `then` and `now`. */
export function daysSince(then: number | null, now = Date.now()): number | null {
  return then === null ? null : Math.max(0, Math.floor((now - then) / 86_400_000));
}
