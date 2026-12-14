/**
 * The partition, as the desk needs it.
 *
 * `partition.py` writes `partition.json` beside `book.md`: the units a model
 * would be handed, each one a whole chapter or a run of sub-chapters, with
 * the printed pages it came from. Reading it here is what lets the cut be
 * judged against the paper instead of against its own arithmetic.
 *
 * Like the page index, it carries the book's line and byte count, and like
 * the page index it is refused when those no longer match -- a unit whose
 * line numbers point into a book that has since been rewritten is worse
 * than no unit at all.
 */
import { fromFiles } from "./memo.ts";
import { readFile } from "node:fs/promises";
import path from "node:path";

export interface Unit {
  id: string;
  chapter: number;
  chapterTitle: string;
  role: "front" | "body" | "back";
  title: string;
  part: number;
  parts: number;
  startLine: number;
  endLine: number;
  words: number;
  cut: string;
  headings: string[];
  /** First and last PDF page, when the page index covered the range. */
  pages: [number, number] | null;
  printed: [string, string] | null;
  flags: string[];
}

export interface Section {
  /** Null for a chapter that has no sub-chapters: the run is the chapter. */
  title: string | null;
  /** Which of the chapter's sub-headings opens this run, or null for the
   *  chapter's own opening. This is what a hand-made cut records: the
   *  sections array skips empty unheaded runs, so its own index is not the
   *  same number and a cut placed on it would land in the wrong place. */
  sub: number | null;
  startLine: number;
  endLine: number;
  words: number;
  pages: [number, number] | null;
  /** The unit this sub-chapter ended up inside. */
  unit: string | null;
}

export interface Shape {
  index: number;
  title: string;
  role: "front" | "body" | "back";
  startLine: number;
  endLine: number;
  words: number;
  pages: [number, number] | null;
  printed: [string, string] | null;
  /** The ids this chapter became, in order. */
  units: string[];
  sections: Section[];
}

/** How the chapters inside a chapter were found, when a model was asked (`partmodel.py`). */
export interface ChaptersInside {
  model: string;
  /** Chapters asked about: body chapters over the limit with sub-headings. */
  asked: number;
  /** Chapters named and kept, across all of them. */
  found: number;
  /** Named, but refused by code as never a chapter ("Exercises", "Definition 8.5.1"). */
  refused: number;
  /** Chapters whose answer could not be used, and so were cut by the headings alone. */
  unusable: number;
  costUsd: number;
}

export interface Partition {
  threshold: number;
  chaptersInside: ChaptersInside | null;
  stale: boolean;
  pageIndex: string;
  units: Unit[];
  chapters: Shape[];
  summary: {
    chapters: number;
    units: number;
    bodyUnits: number;
    bodyChapters: number;
    bodyWords: number;
    wholeChapters: number;
    median: number;
    smallest: number;
    largest: number;
    oversized: number;
    sections: number;
  };
}

interface RawSection {
  title: string | null;
  /** Optional: partitions written before hand-made cuts existed lack it. */
  sub?: number | null;
  start_line: number;
  end_line: number;
  words: number;
  pages?: { pdf: [number, number] | null; printed: [string, string] | null };
  unit: string | null;
}

interface RawShape {
  index: number;
  title: string;
  role: string;
  start_line: number;
  end_line: number;
  words: number;
  pages?: { pdf: [number, number] | null; printed: [string, string] | null };
  units: string[];
  sections: RawSection[];
}

interface RawUnit {
  id: string;
  chapter: number;
  chapter_title: string;
  role: string;
  title: string;
  part: number;
  parts: number;
  start_line: number;
  end_line: number;
  words: number;
  cut: string;
  headings?: string[];
  pages?: { pdf: [number, number] | null; printed: [string, string] | null };
  flags?: string[];
}

/**
 * The text a unit's line numbers count in: the file the partition was cut from, which
 * `partition.json` names. That is `book.md`, or its clean view (`book.clean.md`) with the
 * page furniture hidden; the pipeline's `conceptmap.book_lines` reads the same one.
 */
export async function taughtText(bookMd: string): Promise<string> {
  let name = "book.md";
  try {
    const raw = JSON.parse(await readFile(path.join(path.dirname(bookMd), "partition.json"), "utf8")) as { book?: string };
    if (raw.book) name = raw.book;
  } catch {
    /* No partition: the book as converted. */
  }
  const file = path.join(path.dirname(bookMd), name);
  return (await readFile(file, "utf8").catch(() => readFile(bookMd, "utf8"))).replace(/\r\n/g, "\n");
}

export async function readPartition(bookMd: string): Promise<Partition | null> {
  // Reading it means reading the whole book to see whether the cut is current, and every page
  // asks for every source: remembered until the partition or the book's text changes.
  const dir = path.dirname(bookMd);
  return fromFiles(`partition:${bookMd}`, [path.join(dir, "partition.json"), bookMd, path.join(dir, "book.clean.md")], () =>
    readPartitionFresh(bookMd),
  );
}

async function readPartitionFresh(bookMd: string): Promise<Partition | null> {
  const at = path.join(path.dirname(bookMd), "partition.json");
  let raw: {
    book?: string;
    book_lines?: number;
    book_bytes?: number;
    threshold_words?: number;
    page_index?: string;
    summary?: Record<string, number>;
    units?: RawUnit[];
    chapters?: RawShape[];
    chapters_inside?: {
      model?: string;
      asked?: number;
      cost_usd?: number;
      chapters?: Record<string, { divisions?: string[]; refused?: unknown[]; error?: string }>;
    } | null;
  };
  try {
    raw = JSON.parse(await readFile(at, "utf8"));
  } catch {
    return null;
  }
  if (!raw.units?.length) return null;

  // Compared against the book as this module reads it, line endings
  // normalised, for the same reason the page index is.
  // Against the text it was cut from, which may be the clean view rather than book.md.
  const text = await taughtText(bookMd);
  const lines = text.split("\n").length - 1;
  const stale =
    raw.book_lines !== lines || raw.book_bytes !== Buffer.byteLength(text, "utf8");

  const role = (r: string) =>
    (r === "front" || r === "back" ? r : "body") as Unit["role"];
  const s = raw.summary ?? {};
  return {
    threshold: raw.threshold_words ?? 0,
    chaptersInside: raw.chapters_inside
      ? {
          model: raw.chapters_inside.model ?? "a model",
          asked: raw.chapters_inside.asked ?? 0,
          found: Object.values(raw.chapters_inside.chapters ?? {}).reduce((a, c) => a + (c.divisions?.length ?? 0), 0),
          refused: Object.values(raw.chapters_inside.chapters ?? {}).reduce((a, c) => a + (c.refused?.length ?? 0), 0),
          unusable: Object.values(raw.chapters_inside.chapters ?? {}).filter((c) => c.error).length,
          costUsd: raw.chapters_inside.cost_usd ?? 0,
        }
      : null,
    stale,
    pageIndex: raw.page_index ?? "missing",
    units: raw.units.map((u) => ({
      id: u.id,
      chapter: u.chapter,
      chapterTitle: u.chapter_title,
      role: role(u.role),
      title: u.title,
      part: u.part,
      parts: u.parts,
      startLine: u.start_line,
      endLine: u.end_line,
      words: u.words,
      cut: u.cut,
      headings: u.headings ?? [],
      pages: u.pages?.pdf ?? null,
      printed: u.pages?.printed ?? null,
      flags: u.flags ?? [],
    })),
    chapters: (raw.chapters ?? []).map((c) => ({
      index: c.index,
      title: c.title,
      role: role(c.role),
      startLine: c.start_line,
      endLine: c.end_line,
      words: c.words,
      pages: c.pages?.pdf ?? null,
      printed: c.pages?.printed ?? null,
      units: c.units ?? [],
      sections: (c.sections ?? []).map((x) => ({
        title: x.title,
        sub: x.sub ?? null,
        startLine: x.start_line,
        endLine: x.end_line,
        words: x.words,
        pages: x.pages?.pdf ?? null,
        unit: x.unit,
      })),
    })),
    summary: {
      chapters: s.chapters ?? 0,
      units: s.units ?? 0,
      bodyUnits: s.body_units ?? 0,
      bodyChapters: s.body_chapters ?? 0,
      bodyWords: s.body_words ?? 0,
      wholeChapters: s.whole_chapters ?? 0,
      median: s.median_words ?? 0,
      smallest: s.smallest ?? 0,
      largest: s.largest ?? 0,
      oversized: s.oversized ?? 0,
      sections: s.sections ?? 0,
    },
  };
}
