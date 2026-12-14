/**
 * Finding sources among many: a pure search over the index `philos.ts` keeps in memory, so the same
 * code answers the console, Home and the sources list, and can be measured at any size.
 *
 * A query is words and filters. A word matches when the title holds it; every word must match. A kind
 * named on its own or as `kind:paper` filters by kind, `stage:notes` (or new, started, done) by stage.
 * Results come back a page at a time with the total and the count of each kind among the matches, so
 * a list of a hundred thousand is never sent whole.
 */

export const KIND_NAMES = ["book", "paper", "course", "playlist", "document", "repository", "site"] as const;
export type Stage = "convert" | "prepare" | "tutor" | "notes";
export const STAGES: Stage[] = ["convert", "prepare", "tutor", "notes"];

export interface IndexedSource {
  slug: string;
  title: string;
  kind: string;
  /** Convert, Prepare, Tutor, Notes: whether each has been reached. */
  stages: [boolean, boolean, boolean, boolean];
  /** When it was last sat with, ms since the epoch; 0 for never. */
  last: number;
  /** The title, lower-cased once when indexed. */
  key: string;
}

export type Sort = "relevance" | "recent" | "name" | "progress";
export type StageFilter = Stage | "new" | "started" | "";

export interface SearchQuery {
  q?: string;
  kind?: string;
  stage?: StageFilter;
  sort?: Sort;
  offset?: number;
  limit?: number;
}

export interface SearchResult {
  total: number;
  /** How many matches each kind has, before the kind filter: what each kind chip would show. */
  kinds: Record<string, number>;
  items: Omit<IndexedSource, "key">[];
}

/** Words and filters out of what was typed. */
export function parseQuery(q: string): { words: string[]; kind: string; stage: StageFilter } {
  let kind = "";
  let stage: StageFilter = "";
  const words: string[] = [];
  for (const raw of q.toLowerCase().split(/\s+/).filter(Boolean)) {
    const [k, v] = raw.includes(":") ? raw.split(":", 2) : ["", raw];
    if ((k === "kind" || k === "") && (KIND_NAMES as readonly string[]).includes(v) && !kind) kind = v;
    else if (k === "stage" && ([...STAGES, "new", "started"] as string[]).includes(v)) stage = v as StageFilter;
    else if (!k) words.push(raw);
  }
  return { words, kind, stage };
}

const reached = (s: IndexedSource) => s.stages.filter(Boolean).length;
const passesStage = (s: IndexedSource, stage: StageFilter) =>
  !stage ? true : stage === "new" ? s.last === 0 : stage === "started" ? s.last > 0 : s.stages[STAGES.indexOf(stage)];

/** The index with its orders sorted once, when it is built, so a search never sorts the whole of it. */
export interface SourceIndex {
  /** As built: the order a scan for words reads fastest. */
  all: IndexedSource[];
  recent: IndexedSource[];
  name: IndexedSource[];
  progress: IndexedSource[];
}

const byKey = (a: IndexedSource, b: IndexedSource) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

export function prepareIndex(all: IndexedSource[]): SourceIndex {
  return {
    all,
    recent: [...all].sort((a, b) => b.last - a.last || reached(b) - reached(a) || byKey(a, b)),
    name: [...all].sort(byKey),
    progress: [...all].sort((a, b) => reached(b) - reached(a) || b.last - a.last || byKey(a, b)),
  };
}

export function searchSources(index: SourceIndex, query: SearchQuery): SearchResult {
  const parsed = parseQuery(query.q ?? "");
  const kind = query.kind || parsed.kind;
  const stage = query.stage || parsed.stage;
  const words = parsed.words;
  const limit = Math.max(0, Math.min(500, query.limit ?? 50));
  const offset = Math.max(0, query.offset ?? 0);

  const sort: Sort = query.sort ?? (words.length ? "relevance" : "recent");
  // Ranked by relevance, the matches are few enough to sort, so the scan reads the index as built (the
  // fastest order to read); any other order is walked as it was sorted when the index was built.
  const ranked = sort === "relevance" && words.length > 0;
  const walk = ranked ? index.all : sort === "name" ? index.name : sort === "progress" ? index.progress : index.recent;
  const kinds: Record<string, number> = {};
  const hits: { s: IndexedSource; score: number }[] = [];
  for (const s of walk) {
    let score = 0;
    if (words.length) {
      let ok = true;
      for (const w of words) {
        const at = s.key.indexOf(w);
        if (at < 0) {
          ok = false;
          break;
        }
        // A word at the start of the title, or of one of its words, ranks above one inside a word.
        score += at === 0 ? 3 : s.key[at - 1] === " " ? 2 : 1;
      }
      if (!ok) continue;
    }
    if (!passesStage(s, stage)) continue;
    kinds[s.kind] = (kinds[s.kind] ?? 0) + 1;
    if (kind && s.kind !== kind) continue;
    hits.push({ s, score });
  }

  if (ranked) hits.sort((x, y) => y.score - x.score || y.s.last - x.s.last || byKey(x.s, y.s));

  return {
    total: hits.length,
    kinds,
    items: hits.slice(offset, offset + limit).map(({ s }) => ({ slug: s.slug, title: s.title, kind: s.kind, stages: s.stages, last: s.last })),
  };
}

/** What the index holds for one source, with its search key made once. */
export function indexed(s: Omit<IndexedSource, "key">): IndexedSource {
  return { ...s, key: s.title.toLowerCase() };
}
