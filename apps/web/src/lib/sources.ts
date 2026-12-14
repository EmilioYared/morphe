/**
 * Everything in the library, whatever kind it is.
 *
 * `library.ts` reads `Books/` and knows the shape of a parsed book. This
 * sits above it and reads the whole shelf: `Playlists/` of transcribed
 * episodes, `websites/`, a `Custom/` drop, and `Codebases/` when there is
 * one. The landing page needs all of them, because the thing it has to
 * show is which sources the pipeline actually takes and which are only
 * sitting there.
 *
 * The distinction that matters is `bookMd`. Every stage of this desk's
 * pipeline starts from one stitched markdown file -- `partition.py`,
 * `conceptmap.py` and `sitting.py` all take a `book_md` -- so a source
 * without one has no stations to run, regardless of how much text is in
 * its folder. Four of the eight sources on the shelf today are in that
 * position, and saying so is more useful than leaving them off.
 */
import { readdir, readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

import { LIBRARY, REPO, SOURCE_DIRS, isChapterMd, listBooks } from "./library.ts";

export type SourceKind =
  | "book"
  | "paper"
  | "course"
  | "playlist"
  | "codebase"
  | "site"
  | "custom";

export interface KindSpec {
  kind: SourceKind;
  /** The folder under `library/`. */
  dir: string;
  /** Plural, for a group heading. */
  label: string;
  /** Singular, for when there is exactly one. */
  one: string;
  /** What one of this kind's parts is called. */
  part: string;
}

/**
 * The kinds, in the order they are drawn.
 *
 * `Codebases/` is listed before it exists. A kind with no folder is not an
 * error and not hidden -- it is drawn dormant, which is the honest way to
 * show a kind the shelf is ready for and has nothing of.
 */
export const KINDS: KindSpec[] = [
  // Off for now: the focus is books and playlists.
  { kind: "book", dir: "Books", label: "books", one: "book", part: "chapters" },
  // A paper counts sections, not chapters. Its intake differs from a
  // book's only in bounding the body -- a paper's bookmarks cover the
  // numbered sections and nothing else, so the bibliography has to be
  // found by what is printed on the page. Everything after that is the
  // book flow, because what comes out is the same `book.md`.
  // { kind: "paper", dir: "Papers", label: "papers", one: "paper", part: "sections" },
  // A course counts lectures, not chapters -- and a lecture can arrive as
  // two PDFs, so its file count and its lecture count differ. It is the
  // only source whose order is given rather than found: a book's order is
  // its binding, a playlist's comes from the API, and a folder of decks
  // has only what the filenames happen to say.
  { kind: "course", dir: "Courses", label: "courses", one: "course", part: "lectures" },
  { kind: "playlist", dir: "Playlists", label: "playlists", one: "playlist", part: "episodes" },
  // A codebase has no library folder; `scanCodebases` finds it in the
  // state directory instead. The entry stays so the kind keeps its
  // place in the order, its label and its colour.
  { kind: "codebase", dir: "", label: "codebases", one: "codebase", part: "files" },
  // { kind: "site", dir: "websites", label: "sites", one: "site", part: "pages" },
  // A document is Markdown given to the system as it is (the manual, notes): it has no library
  // folder either, and is registered beside its state, as a playlist is.
  { kind: "custom", dir: "", label: "documents", one: "document", part: "sections" },
];

export interface Source {
  kind: SourceKind;
  /** Folder name, url-encoded, as the book routes expect it. */
  slug: string;
  title: string;
  dir: string;
  /** The one file every stage starts from, or `null`. */
  bookMd: string | null;
  /** Chapters, episodes, files -- whatever this kind counts. */
  size: number;
  bytes: number;
  /** Where a codebase actually lives: a local path or a GitHub URL. */
  origin?: string | null;
}

/**
 * Which registration file names a source of each kind, and what that
 * kind counts as its size.
 *
 * A registered source is one whose origin is not a folder in the
 * library. A codebase is a path or a URL and the repository stays where
 * it is. A playlist is a URL, and what landed on disk is a transcript
 * per video -- the only copy of the content, because the audio is not
 * kept. Either way the registration lives beside the artefacts derived
 * from it, in `packages/tutor/state/<slug>/`.
 *
 * That also keeps the rule the library is under: source material is
 * write-denied, and a stage that had to write a stitched file into it
 * would be asking for an exception it does not need.
 */
const REGISTERED: { kind: SourceKind; file: string; size: string }[] = [
  { kind: "codebase", file: "codebase.json", size: "files" },
  { kind: "playlist", file: "playlist.json", size: "videos" },
  { kind: "custom", file: "document.json", size: "sections" },
];

interface Registration {
  title?: string;
  origin?: string;
  bytes?: number;
  /** The library folder the registration was built from, if any. */
  transcripts?: string;
  [key: string]: unknown;
}

/** Case- and separator-insensitive, because these come from two sides. */
function key(p: string): string {
  return path.resolve(p).replace(/\\/g, "/").toLowerCase();
}

/**
 * Sources registered in the state directory rather than the library.
 *
 * `folders` is the library folders these were built from. A playlist's
 * transcripts live in one, and it has to be reported so the library
 * scan does not list the same playlist a second time under its folder
 * name.
 */
async function scanRegistered(): Promise<{ sources: Source[]; folders: Set<string> }> {
  const state = path.join(REPO, "packages", "tutor", "state");
  const names = (await readdir(state).catch(() => [])).sort();
  const sources: Source[] = [];
  const folders = new Set<string>();
  for (const { kind, file, size } of REGISTERED) {
    for (const name of names) {
      const dir = path.join(state, name);
      let reg: Registration;
      try {
        reg = JSON.parse(await readFile(path.join(dir, file), "utf8")) as Registration;
      } catch {
        continue;
      }
      if (reg.transcripts) folders.add(key(reg.transcripts));
      const bookMd = path.join(dir, "book.md");
      sources.push({
        kind,
        slug: encodeURIComponent(name),
        title: reg.title ?? name,
        dir,
        bookMd: existsSync(bookMd) ? bookMd : null,
        size: typeof reg[size] === "number" ? (reg[size] as number) : 0,
        bytes: reg.bytes ?? 0,
        origin: reg.origin ?? null,
      });
    }
  }
  return { sources, folders };
}

/**
 * Kinds `listSources` must not scan itself.
 *
 * Derived from `SOURCE_DIRS` rather than listed, because the two drifting
 * apart is a bug that renders every source of the forgotten kind twice,
 * under one React key, and says nothing until the console does. That is
 * exactly what happened when `listBooks` grew to cover `Papers/` and this
 * skip list did not.
 *
 * A codebase is here for a different reason: `scanRegistered` returns it,
 * and it has no folder in the library to scan at all.
 */
export const SCANNED_ELSEWHERE: ReadonlySet<SourceKind> = new Set<SourceKind>([
  ...SOURCE_DIRS.map((d) => d.kind),
  "codebase",
]);

/** Everything on the shelf, books first, then the other kinds in order. */
export async function listSources(): Promise<Source[]> {
  // A lesson (a node or a correspondence taught like a unit) is opened by its address, never shelved.
  const shelved = (await listBooks()).filter((b): b is typeof b & { kind: Exclude<typeof b.kind, "lesson"> } => b.kind !== "lesson");
  const out: Source[] = shelved.map((b) => ({
    // Its own kind, not "book". `listBooks` covers two shelves now and
    // flattening them here listed a paper as a book -- and, with the skip
    // list below out of step, listed it twice.
    kind: b.kind,
    slug: b.slug,
    title: b.title,
    dir: b.dir,
    bookMd: b.bookMd,
    size: b.documents,
    bytes: b.bytes,
  }));
  const { sources: registered, folders } = await scanRegistered();
  for (const k of KINDS) {
    // Books have a reader of their own: it knows that a page-converted
    // book has its chapter count in the frontmatter rather than in the
    // directory, which a file count would report as one chapter. Papers
    // go through that same reader -- `listBooks` walks both shelves --
    // and a codebase has one that does not look in the library at all.
    //
    // Papers were missing from this list while `listBooks` had already
    // started covering them, so every paper was read twice and rendered
    // twice under one key. Anything `listBooks` returns belongs here.
    if (SCANNED_ELSEWHERE.has(k.kind)) continue;
    for (const s of await scanKind(k)) {
      // A registered source may also have a library folder holding what
      // it was built from -- a playlist's transcripts do. That folder is
      // the same source, not a second one, and the registration is the
      // copy worth keeping: it has the stitched file and the origin URL,
      // where the folder has only its own name.
      if (!folders.has(key(s.dir))) out.push(s);
    }
  }
  out.push(...registered);
  return out;
}

/** One kind's folder. Missing is normal and gives nothing. */
async function scanKind(k: KindSpec): Promise<Source[]> {
  if (!k.dir) return [];
  const root = path.join(LIBRARY, k.dir);
  let names: string[];
  try {
    names = (await readdir(root)).sort();
  } catch {
    return [];
  }

  const out: Source[] = [];
  for (const name of names) {
    // `_Library` and its like are shelves of raw files, not sources.
    if (name.startsWith("_") || name.startsWith(".")) continue;
    const dir = path.join(root, name);
    if (!(await stat(dir).catch(() => null))?.isDirectory()) continue;

    let size = 0;
    let bytes = 0;
    for (const f of await readdir(dir).catch(() => [])) {
      if (!isChapterMd(f)) continue;
      size += 1;
      bytes += (await stat(path.join(dir, f)).catch(() => null))?.size ?? 0;
    }
    out.push({
      kind: k.kind,
      slug: encodeURIComponent(name),
      title: name,
      dir,
      bookMd: [path.join(dir, "book.md"), path.join(dir, "markdown", "book.md")].find((p) =>
        existsSync(p),
      ) ?? null,
      size,
      bytes,
    });
  }
  return out;
}

/** The kinds that have a folder, with how many sources are in each. A kind
 *  with none is kept, at zero, so the shelf shows what it is ready for. */
export function byKind(sources: Source[]): { spec: KindSpec; sources: Source[] }[] {
  return KINDS.map((spec) => ({ spec, sources: sources.filter((s) => s.kind === spec.kind) }));
}
