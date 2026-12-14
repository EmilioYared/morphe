import { existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import { readDeck } from "@/lib/cards";
import { findBook, REPO } from "@/lib/library";
import { notesSources } from "@/lib/notes";
import { readPartition } from "@/lib/partition";
import { endedUnits } from "@/lib/sitting";
import { listSources, type Source } from "@/lib/sources";
import { prepareIndex, indexed, searchSources, STAGES, type IndexedSource, type SourceIndex } from "@/lib/sourcesearch";
import { bookSlug, stateDir } from "@/lib/state";

const KIND: Record<string, string> = { custom: "hybrid", course: "hybrid", paper: "hybrid", codebase: "repository" };
export const kindName = (k: string) => KIND[k] ?? k;

/**
 * Every source, as four cheap facts each (which stages it reached, when it was last sat), read from
 * what is on disk without starting Python, and kept in memory. A request is answered from the index
 * it has; one older than a few minutes is rebuilt in the background, so no request waits on a walk
 * of the library except the very first.
 */
const FRESH_MS = 3 * 60_000;
let held: { at: number; index: Promise<SourceIndex> } | null = null;
let rebuilding = false;

export function sourceIndex(): Promise<SourceIndex> {
  if (!held) {
    held = { at: Date.now(), index: buildIndex() };
    held.index.catch(() => (held = null));
    return held.index;
  }
  if (Date.now() - held.at > FRESH_MS && !rebuilding) {
    rebuilding = true;
    const next = buildIndex();
    next
      .then(() => (held = { at: Date.now(), index: next }))
      .catch(() => {})
      .finally(() => (rebuilding = false));
  }
  return held.index;
}

/** A source was added or changed in a way the index should show now rather than in a few minutes. */
export function staleIndex() {
  if (held) held.at = 0;
}

async function factsOf(s: Source): Promise<IndexedSource> {
  const id = s.bookMd ? await bookSlug(s.bookMd).catch(() => decodeURIComponent(s.slug)) : decodeURIComponent(s.slug);
  const state = stateDir(id);
  const cut = s.bookMd ? existsSync(path.join(path.dirname(s.bookMd), "partition.json")) || existsSync(path.join(state, "partition.json")) : false;
  // The sittings folder's own time: it changes when a sitting is added, without reading every sitting.
  const sat = await stat(path.join(state, "sittings")).catch(() => null);
  return indexed({
    slug: s.slug,
    title: s.title,
    kind: kindName(s.kind),
    stages: [Boolean(s.bookMd) || s.kind === "codebase", cut, Boolean(sat), existsSync(path.join(REPO, "knowledge", "notes", id))],
    last: sat?.mtimeMs ?? 0,
  });
}

async function buildIndex(): Promise<SourceIndex> {
  const found = await listSources();
  const out: IndexedSource[] = [];
  // A few at a time: a hundred thousand at once would open a hundred thousand files together.
  for (let i = 0; i < found.length; i += 64) out.push(...(await Promise.all(found.slice(i, i + 64).map(factsOf))));
  // For measuring only: `KE_PHILOS_SYNTHETIC=100000` adds that many made-up sources (they open nothing),
  // so the console and the sources list can be timed at a size this machine does not hold.
  const extra = Number(process.env.KE_PHILOS_SYNTHETIC ?? 0);
  if (extra > 0) out.push(...synthetic(extra));
  return prepareIndex(out);
}

export interface HomeSource extends Omit<IndexedSource, "key"> {
  /** Body units sat, of all body units; read only for the sources Home shows. */
  sat: number;
  units: number;
}

export interface HomeData {
  total: number;
  /** How many sources have reached each of the four stages. */
  reached: number[];
  started: number;
  recent: HomeSource[];
  ready: HomeSource[];
  due: number;
  cards: number;
  notes: number;
}

/** Progress for the few sources a page shows: units sat of units, and the exact time last sat. */
async function withProgress(s: Omit<IndexedSource, "key">): Promise<HomeSource> {
  const src = await findBook(s.slug).catch(() => null);
  if (!src?.bookMd) return { ...s, sat: 0, units: 0 };
  const [cut, ended] = await Promise.all([readPartition(src.bookMd).catch(() => null), endedUnits(src.bookMd).catch(() => new Set<string>())]);
  const body = cut && !cut.stale ? cut.units.filter((u) => u.role === "body") : [];
  let last = s.last;
  try {
    const dir = path.join(stateDir(await bookSlug(src.bookMd)), "sittings");
    for (const f of await readdir(dir)) if (f.endsWith(".json")) last = Math.max(last, (await stat(path.join(dir, f))).mtimeMs);
  } catch {
    /* Never sat with. */
  }
  return { ...s, last, sat: Math.min(body.length, body.filter((u) => ended.has(u.id)).length), units: body.length };
}

/** Home: totals over every source, and progress for only the few it lists. */
export async function homeData(show = 30): Promise<HomeData> {
  const [index, deck, noted] = await Promise.all([sourceIndex(), readDeck().catch(() => []), notesSources().catch(() => [])]);
  const reached = STAGES.map((_, i) => index.all.reduce((n, s) => n + (s.stages[i] ? 1 : 0), 0));
  const recent = searchSources(index, { stage: "started", sort: "recent", limit: show });
  const ready = searchSources(index, { stage: "new", sort: "progress", limit: 12 });
  const [r, n] = await Promise.all([
    Promise.all(recent.items.map(withProgress)),
    Promise.all(ready.items.map(withProgress)),
  ]);
  r.sort((a, b) => b.last - a.last);
  const now = Date.now();
  return {
    total: index.all.length,
    reached,
    started: recent.total,
    recent: r,
    ready: n,
    due: deck.filter((c) => new Date(c.fsrs.due).getTime() <= now).length,
    cards: deck.length,
    notes: noted.reduce((k, x) => k + x.notes, 0),
  };
}

const WORDS = "homotopy type theory deep learning linear algebra neural networks graph calculus topology category quantum physics statistics probability geometry analysis introduction advanced guide course lectures notes systems inference".split(" ");
const KINDS = ["book", "paper", "course", "playlist", "document", "repository"];

function synthetic(n: number): IndexedSource[] {
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  return Array.from({ length: n }, (_, i) => {
    const title = Array.from({ length: 3 + Math.floor(rnd() * 5) }, () => WORDS[Math.floor(rnd() * WORDS.length)]).join(" ") + ` ${i}`;
    const r = rnd();
    return indexed({
      slug: `synthetic-${i}`,
      title: title[0].toUpperCase() + title.slice(1),
      kind: KINDS[i % KINDS.length],
      stages: [true, r > 0.2, r > 0.6, r > 0.9],
      last: r > 0.6 ? Date.now() - Math.floor(rnd() * 1e10) : 0,
    });
  });
}
