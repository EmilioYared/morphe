/**
 * What sittings taught, as nodes (`services/ingest/pipeline/taught.py`): each in the tutor's
 * words, then in mathematics, then in the categorical form the author used, then in Lean. Read
 * from `knowledge/taught/<source>/<unit>.json`, one entry per sitting.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { REPO } from "./library.ts";
import { fromFiles } from "./memo.ts";

const HOME = path.join(REPO, "knowledge", "taught");

import type { TaughtRecord } from "./taughttypes.ts";

export type { TaughtNode, TaughtRecord, TaughtSitting } from "./taughttypes.ts";
export { allNodes } from "./taughttypes.ts";

/** Every record, parsed once and remembered until a record file is added, removed or changed: the
 *  cards, Diagrams and the Librarian each read them all, and each used to parse every file. */
export async function readTaught(): Promise<TaughtRecord[]> {
  const files: string[] = [];
  let sources: string[] = [];
  try {
    sources = await readdir(HOME);
  } catch {
    return [];
  }
  for (const s of sources.sort()) {
    try {
      for (const f of (await readdir(path.join(HOME, s))).filter((x) => x.endsWith(".json")).sort()) files.push(path.join(HOME, s, f));
    } catch {
      /* Not a folder of records. */
    }
  }
  return fromFiles(`taught:${files.join("|")}`, files, async () => {
    const out: TaughtRecord[] = [];
    for (const f of files) {
      try {
        out.push(JSON.parse(await readFile(f, "utf8")) as TaughtRecord);
      } catch {
        /* A record that cannot be read is left out. */
      }
    }
    return out;
  });
}
