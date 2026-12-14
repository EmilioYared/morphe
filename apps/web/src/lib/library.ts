/**
 * Where the books are, and which file is which.
 *
 * The library layout is not uniform, because it accumulated: the pipeline
 * writes `book.md` beside a `markdown/` directory of chapters, while a
 * source converted before that has its chapters flat in the folder. Both
 * are in the library right now, so every reader has to ask rather than
 * assume.
 */
import { mkdir, open, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

/**
 * The monorepo root, two levels above `apps/web`. `KE_ROOT` names another: a frontend in a worktree
 * of its own reads the main checkout's library, tutor state, kept nodes and pipeline through it.
 */
export const REPO = process.env.KE_ROOT ? path.resolve(process.env.KE_ROOT) : path.resolve(process.cwd(), "..", "..");
export const LIBRARY = process.env.KE_LIBRARY ?? path.join(REPO, "library");
export const BOOKS_DIR = path.join(LIBRARY, "Books");

/**
 * A source's original PDF, found in *this* library rather than wherever it
 * was ingested.
 *
 * Manifests record an absolute path from ingest time. Copy the library to
 * another machine or another checkout and that path still names the old
 * one, which `existsSync` happily confirms -- so the PDF opens, out of a
 * directory this app does not own, and deleting that directory empties the
 * comparison view with no error anywhere.
 *
 * The recorded path is therefore treated as a record, not an address: the
 * part from `library/` onward is re-rooted onto `LIBRARY`, and the absolute
 * path only gets a say when that misses.
 */
export function resolvePdf(recorded: string | null | undefined): string | null {
  if (!recorded) return null;
  const norm = recorded.replace(/\\/g, "/");
  const at = norm.toLowerCase().lastIndexOf("/library/");
  if (at >= 0) {
    const here = path.join(LIBRARY, norm.slice(at + "/library/".length));
    if (existsSync(here)) return here;
  }
  return existsSync(recorded) ? recorded : null;
}

/**
 * Papers live beside books rather than among them.
 *
 * They are read by the same routes and produce the same `book.md`, so this
 * module treats both as one list -- but a paper is not a book on the shelf,
 * it counts sections rather than chapters, and its intake has to bound the
 * body differently. Keeping the folders apart is what lets the count and
 * the noun stay honest while everything downstream stays shared.
 */
export const PAPERS_DIR = path.join(LIBRARY, "Papers");
/** A course of lecture PDFs. Once `course.stitch` has joined the
 *  converted parts, the folder holds a `book.md` like any other
 *  source, which is why it belongs on this list rather than being
 *  read out of the state directory. */
export const COURSES_DIR = path.join(LIBRARY, "Courses");
/** A crawled website. `crawl.stitch` writes a `book.md` from the saved
 *  pages, so once crawled it is read like any other source. */
export const SITES_DIR = path.join(LIBRARY, "websites");
export const SOURCE_DIRS: {
  dir: string;
  kind: "book" | "paper" | "course" | "site";
}[] = [
  { dir: BOOKS_DIR, kind: "book" },
  { dir: PAPERS_DIR, kind: "paper" },
  // Several PDFs in an order you give (course.py), stitched into one book.md.
  { dir: COURSES_DIR, kind: "course" },
  // { dir: SITES_DIR, kind: "site" },
];
/** Where a PDF is copied so it can be previewed and re-converted later. */
export const SHELF = path.join(BOOKS_DIR, "_Library", "unsorted");

export interface SourceManifest {
  title?: string;
  pdf?: string;
  url?: string;
  notes?: string;
  kind?: string;
}

export interface BookSource {
  /** Folder name, url-encoded for routing. */
  slug: string;
  title: string;
  /** Which intake this source took. A `book` and a `paper` are converted
   *  from a PDF; a `codebase` and a `playlist` are registered where they
   *  lie and never have one. All four end in one `book.md`, so only the
   *  intake and the noun on screen differ -- but *which* they were is not
   *  recoverable afterwards, and a codebase is the one kind that can go
   *  stale, so it has to be carried rather than flattened to "book". */
  kind: "book" | "paper" | "course" | "site" | "codebase" | "playlist" | "lesson" | "custom";
  dir: string;
  /** The stitched whole book, if the pipeline has produced one. */
  bookMd: string | null;
  pdf: string | null;
  /** Chapter markdown files, excluding `book.md`. */
  documents: number;
  bytes: number;
}

/**
 * Whether a markdown file in a source folder is one of its chapters.
 *
 * Two things it is not. A `_`-prefixed file is a note to the folder's
 * reader rather than content. And `book.md` is the whole book stitched into
 * one file, sitting beside the chapters it was made from -- counting it
 * adds a chapter the size of the book, which read as a 64th MacKay chapter
 * of 291,000 words and would have been taught from.
 */
export function isChapterMd(name: string): boolean {
  return name.endsWith(".md") && !name.startsWith("_") && name !== "book.md";
}

/** Where a source's chapters actually are. `markdown/` wins when it holds
 *  any, because a source with both has been through the converter and the
 *  loose files are leftovers. */
async function chapterDir(dir: string): Promise<string> {
  const nested = path.join(dir, "markdown");
  try {
    const names = await readdir(nested);
    if (names.some(isChapterMd)) return nested;
  } catch {
    /* no markdown/ */
  }
  return dir;
}

/**
 * Chapter count and size for a book whose only output is `book.md`.
 *
 * The page-converted path writes one stitched file and no loose chapters,
 * so counting files reports a finished book as empty. The frontmatter the
 * assembler wrote carries the count, and only its head is read -- these
 * files are megabytes and this runs for every book on the shelf.
 */
async function stitchedStats(bookMd: string): Promise<{ documents: number; bytes: number }> {
  const bytes = (await stat(bookMd).catch(() => null))?.size ?? 0;
  let head = "";
  try {
    const fh = await open(bookMd, "r");
    try {
      const buf = Buffer.alloc(600);
      const { bytesRead } = await fh.read(buf, 0, 600, 0);
      head = buf.subarray(0, bytesRead).toString("utf8").replace(/\r\n/g, "\n");
    } finally {
      await fh.close();
    }
  } catch {
    /* unreadable; the size alone is still worth reporting */
  }
  return { documents: Number(/^chapters:\s*(\d+)\s*$/m.exec(head)?.[1] ?? 0), bytes };
}

/** The folder's own record of what it is. A course writes `course.json`,
 *  because its registration carries the lecture order too and that is not
 *  a thing a `source.json` has ever held. */
const MANIFESTS = ["source.json", "course.json", "site.json"];

async function readManifest(dir: string): Promise<SourceManifest> {
  for (const name of MANIFESTS) {
    try {
      return JSON.parse(await readFile(path.join(dir, name), "utf8")) as SourceManifest;
    } catch {
      continue;
    }
  }
  return {};
}

/** The kinds a shelf folder may claim. Read from a file, so checked. */
const SHELF_KINDS = new Set<BookSource["kind"]>(["book", "paper", "course", "site"]);

/**
 * Every source on the shelves. Every page's layout and every request under `/books/<slug>` asks,
 * and a page's load is a burst of them, so the walk is shared for two seconds: a source added is
 * listed at most two seconds late.
 */
let shelves: { at: number; list: Promise<BookSource[]> } | null = null;

export function listBooks(): Promise<BookSource[]> {
  if (shelves && Date.now() - shelves.at < 2000) return shelves.list;
  const list = listBooksFresh();
  shelves = { at: Date.now(), list };
  list.catch(() => (shelves = null));
  return list;
}

async function listBooksFresh(): Promise<BookSource[]> {
  const out: BookSource[] = [];
  for (const root of SOURCE_DIRS) {
    out.push(...(await listIn(root.dir, root.kind)));
  }
  return out;
}

async function listIn(
  root: string,
  kind: "book" | "paper" | "course" | "site",
): Promise<BookSource[]> {
  let names: string[];
  try {
    names = await readdir(root);
  } catch {
    return [];
  }

  const out: BookSource[] = [];
  for (const name of names.sort()) {
    const found = await sourceAt(root, kind, name);
    if (found) out.push(found);
  }
  return out;
}

/** One source on a shelf, by its folder name, or null when there is none. Reads only that folder,
 *  so opening a source costs the same with ten sources or a hundred thousand. */
async function sourceAt(root: string, kind: "book" | "paper" | "course" | "site", name: string): Promise<BookSource | null> {
  // `_Library` is the PDF shelf, not a parsed source; a name that walks out of the shelf is none.
  if (name.startsWith("_") || /[\\/]/.test(name) || name === "." || name === "..") return null;
  const dir = path.join(root, name);
  if (!(await stat(dir).catch(() => null))?.isDirectory()) return null;

  const chapters = await chapterDir(dir);
  let documents = 0;
  let bytes = 0;
  for (const f of await readdir(chapters).catch(() => [])) {
    if (!isChapterMd(f)) continue;
    documents += 1;
    bytes += (await stat(path.join(chapters, f)).catch(() => null))?.size ?? 0;
  }

  const manifest = await readManifest(dir);
  const bookMd = [path.join(dir, "book.md"), path.join(dir, "markdown", "book.md")].find((p) =>
    existsSync(p),
  );

  // One stitched file and no chapters means the page-converted path, whose
  // count has to come from the file rather than from the directory.
  if (!documents && bookMd) ({ documents, bytes } = await stitchedStats(bookMd));

  return {
    slug: encodeURIComponent(name),
    title: manifest.title ?? name,
    // The folder's own claim, else the shelf it sits on -- never a
    // collapse to "book". This single expression has been written as a
    // special case three times (`findRegistered`, `listSources`, here)
    // and each time it flattened a kind that mattered: a paper listed as
    // a book, a codebase that could go stale listed as one that cannot.
    // A course is the kind that makes the shortcut impossible, so it is
    // now derived rather than enumerated.
    kind: SHELF_KINDS.has(manifest.kind as BookSource["kind"])
      ? (manifest.kind as BookSource["kind"])
      : kind,
    dir,
    bookMd: bookMd ?? null,
    pdf: resolvePdf(manifest.pdf),
    documents,
    bytes,
  };
}

export async function findBook(slug: string): Promise<BookSource | null> {
  const name = decodeURIComponent(slug);
  // Straight to its folder, shelf by shelf in the listing's order, never a walk of the whole library.
  for (const root of SOURCE_DIRS) {
    const hit = await sourceAt(root.dir, root.kind, name);
    if (hit) return hit;
  }
  return findRegistered(name);
}

/**
 * Which registration names a source, and what that kind counts.
 *
 * Kept beside `REGISTERED` in `sources.ts` on purpose: one of them
 * decides what the shelf lists and the other what `/books/<slug>`
 * opens, and a kind added to one and not the other is a source you can
 * see and cannot read.
 */
const REGISTRATIONS: { file: string; size: string; kind: "codebase" | "playlist" | "lesson" | "custom" }[] = [
  { file: "codebase.json", size: "files", kind: "codebase" },
  { file: "playlist.json", size: "videos", kind: "playlist" },
  // A kept node or a correspondence made a lesson (lessons.py): opened by its address, never listed.
  { file: "lesson.json", size: "layers", kind: "lesson" },
  { file: "document.json", size: "sections", kind: "custom" },
];

/**
 * A source registered outside the library, in the shape the book routes
 * expect.
 *
 * Every page under `/books/<slug>` starts from `findBook`, and all of
 * them want the same four things: a stitched markdown file, a title, a
 * size and whether there is a PDF. A codebase and a playlist have the
 * first three and never the fourth, so they resolve here rather than
 * needing four pages to learn what a repository or a lecture course is.
 *
 * Neither is a folder in the library. A codebase's source is a path or
 * a URL and the repository is read where it lies; a playlist's is a
 * URL, and what is on disk is one transcript per video. Both keep their
 * registration with the artefacts derived from them, under
 * `packages/tutor/state/`.
 */
async function findRegistered(name: string): Promise<BookSource | null> {
  const dir = path.join(REPO, "packages", "tutor", "state", name);
  for (const { file, size, kind } of REGISTRATIONS) {
    let reg: { title?: string; bytes?: number; [k: string]: unknown };
    try {
      reg = JSON.parse(await readFile(path.join(dir, file), "utf8"));
    } catch {
      continue;
    }
    const bookMd = path.join(dir, "book.md");
    return {
      slug: encodeURIComponent(name),
      title: reg.title ?? name,
      // The registration knows which it is, and saying "book" here threw
      // that away: a codebase is the only source that changes after it is
      // learned, and nothing downstream could tell one from a book.
      kind,
      dir,
      bookMd: existsSync(bookMd) ? bookMd : null,
      // Neither has printed pages, and saying "no pdf recorded" is the
      // truth rather than a gap.
      pdf: null,
      documents: typeof reg[size] === "number" ? (reg[size] as number) : 0,
      bytes: reg.bytes ?? 0,
    };
  }
  return null;
}

/**
 * Where one of a source's figures is on disk, or null if the path left it.
 *
 * `book.md` links its images one level above its own folder --
 * `<folder>/<pages>_images/<hash>.jpg` -- so the directory to resolve
 * against is whichever one holds that folder: `Books` for a book, `Papers`
 * for a paper. Taking it from the source's own `dir` is what stops a new
 * shelf needing a new route. Resolving every source under `Books` is how
 * the first paper's eight figures were extracted, written to disk and
 * linked correctly, and then served a 404 each while the text around them
 * rendered.
 *
 * The path comes from a request, so containment is the whole point: the
 * result must be inside this one source's folder, which `..` does not
 * survive. One source rather than the whole shelf is also the tighter
 * rule -- a book's slug cannot reach another book's figures.
 */
export function figureInSource(dir: string, rel: string): string | null {
  const root = path.resolve(dir);
  const full = path.resolve(path.dirname(root), rel);
  return full.startsWith(root + path.sep) ? full : null;
}

/**
 * A folder name from a PDF's filename.
 *
 * Library PDFs carry their provenance in the filename -- the author in
 * parentheses, then whichever site it came from -- and none of that belongs
 * in a folder name that will be read a hundred times. The parenthesised
 * tails go, and what is left is trimmed to something that fits a sidebar.
 */
export function slugFor(pdfPath: string): string {
  const stem = path.basename(pdfPath).replace(/\.pdf$/i, "");
  const clean = stem
    .replace(/\([^)]*\)/g, " ")
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/[,_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return (clean || stem).slice(0, 72).trim() || "book";
}

/**
 * Register a PDF as a source the pipeline can run on.
 *
 * Writes the folder and its `source.json` only. The conversion is started
 * separately, because it takes hours and the caller may want to look at the
 * outline first.
 */
export async function createBookSource(
  pdfPath: string,
  title?: string,
  kind: "book" | "paper" = "book",
): Promise<{ dir: string; slug: string; name: string; kind: "book" | "paper" }> {
  const name = slugFor(title || pdfPath);
  const dir = path.join(kind === "paper" ? PAPERS_DIR : BOOKS_DIR, name);
  if (existsSync(path.join(dir, "source.json"))) {
    throw new Error(`"${name}" is already a source. Delete its folder to start over.`);
  }
  await mkdir(dir, { recursive: true });
  await writeFile(
    path.join(dir, "source.json"),
    JSON.stringify({ kind, title: name, pdf: pdfPath }, null, 2),
    "utf8",
  );
  return { dir, slug: encodeURIComponent(name), name, kind };
}


/**
 * Which PDF a course chapter came from.
 *
 * A book is one PDF and a course is nine, so `source.json`'s single
 * `pdf` has nothing to point at and the compare view said there was
 * none — on a source made entirely of PDFs, which reads as the pipeline
 * having lost them.
 *
 * The join already exists in the stitched markdown: `stitch` writes a
 * `lecture` number into every `ke:chapter` marker, and `course.json`
 * lists the lectures in that order. So the chapter you are reading
 * names its own lecture, and the lecture names its file.
 *
 * Returns null rather than guessing when the chapter is unknown. A
 * course of nine decks showing the wrong one beside the text is worse
 * than showing none: the whole point of the view is that the two sides
 * are the same thing.
 */
export async function coursePdf(
  dir: string,
  bookMd: string,
  chapter: number,
): Promise<string | null> {
  let rec: {
    lectures?: { n?: number; parts?: { pdf?: string }[] }[];
  };
  try {
    rec = JSON.parse(await readFile(path.join(dir, "course.json"), "utf8"));
  } catch {
    return null;
  }
  if (!rec.lectures?.length) return null;

  let text: string;
  try {
    text = await readFile(bookMd, "utf8");
  } catch {
    return null;
  }

  // The marker for this chapter, and the lecture it names.
  const markers = [...text.matchAll(/<!--\s*ke:chapter\s*(\{.*?\})\s*-->/g)];
  for (const m of markers) {
    let meta: { i?: number; lecture?: number };
    try {
      meta = JSON.parse(m[1]);
    } catch {
      continue;
    }
    if (meta.i !== chapter) continue;
    const lec =
      rec.lectures.find((l) => l.n === meta.lecture) ??
      rec.lectures[(meta.lecture ?? 1) - 1];
    return resolvePdf(lec?.parts?.[0]?.pdf);
  }
  return null;
}
