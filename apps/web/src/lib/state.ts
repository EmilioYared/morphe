/**
 * Where a source's machine-written state lives: `packages/tutor/state/<slug>/`, outside the
 * library, because a source's own folder is source material and must survive a re-parse. And
 * how many sittings it has had.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { REPO } from "./library.ts";

export function stateDir(bookSlug: string): string {
  return path.join(REPO, "packages", "tutor", "state", bookSlug);
}

/** The book's own id, from the frontmatter the stitcher wrote. */
export async function bookSlug(bookMd: string): Promise<string> {
  const head = (await readFile(bookMd, "utf8")).slice(0, 600).replace(/\r\n/g, "\n");
  const m = /^book:\s*"?([^"\n]+)"?/m.exec(head);
  return (m?.[1] ?? path.basename(path.dirname(bookMd))).trim();
}

/**
 * How many sittings a source has on disk, under `state/<book>/sittings/`. Every file counts,
 * including `004-02-2.json`: a second sitting of a unit is a second sitting.
 */
export async function sittingCount(bookMd: string | null): Promise<number> {
  if (!bookMd) return 0;
  try {
    const dir = path.join(stateDir(await bookSlug(bookMd)), "sittings");
    return (await readdir(dir)).filter((n) => n.endsWith(".json")).length;
  } catch {
    return 0;
  }
}
