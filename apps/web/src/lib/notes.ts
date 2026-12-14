/**
 * Notes, the graph's first layer: what each sitting taught, written down by `notes.py` as
 * `knowledge/notes/<source>/<unit>.json`, each note with the earlier notes it builds on.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { REPO } from "./library.ts";

const HOME = path.join(REPO, "knowledge", "notes");
const STATE = path.join(REPO, "packages", "tutor", "state");

export interface Note {
  id: string;
  title: string;
  kind: string;
  idea: string;
  explanation: string;
  quote: string;
  builds_on: string[];
  unlinked?: string[];
}

export interface NotesRecord {
  source: string;
  unit: string;
  title: string;
  sitting: number;
  made: string;
  model: string;
  ms: number;
  cost_usd: number;
  notes: Note[];
  dropped: { title: string; why: string; quote?: string }[];
}

export interface NotesSource {
  slug: string;
  title: string;
  units: number;
  notes: number;
  arrows: number;
}

async function json<T>(p: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(p, "utf8")) as T;
  } catch {
    return null;
  }
}

/** The source's own title, from its book.md's frontmatter when it lives in the tutor's state. */
async function titleOf(slug: string): Promise<string> {
  try {
    const head = (await readFile(path.join(STATE, slug, "book.md"), "utf8")).slice(0, 800);
    const m = head.match(/^title:\s*"?(.+?)"?\s*$/m);
    return m ? m[1] : slug;
  } catch {
    return slug;
  }
}

/** One source's records, in unit order. */
export async function readNotes(slug: string): Promise<NotesRecord[]> {
  const dir = path.join(HOME, slug);
  const files = (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith(".json")).sort();
  const out: NotesRecord[] = [];
  for (const f of files) {
    const r = await json<NotesRecord>(path.join(dir, f));
    if (r) out.push(r);
  }
  return out;
}

/** Every source that has notes, with how much it holds. */
export async function notesSources(): Promise<NotesSource[]> {
  const slugs = (await readdir(HOME, { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory()).map((d) => d.name);
  const out: NotesSource[] = [];
  for (const slug of slugs) {
    const recs = await readNotes(slug);
    if (!recs.length) continue;
    const notes = recs.flatMap((r) => r.notes);
    out.push({ slug, title: await titleOf(slug), units: recs.length, notes: notes.length, arrows: notes.reduce((n, x) => n + x.builds_on.length, 0) });
  }
  return out.sort((a, b) => b.notes - a.notes);
}
