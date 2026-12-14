/**
 * One pipeline per kind of source.
 *
 * Until now the desk had one pipeline and assumed everything went
 * through it: five gates, hard-coded, applied to books, playlists,
 * websites and a custom drop alike. That reads as four kinds failing a
 * book's intake, when the truth is that nobody has built them a pipeline
 * yet -- a different claim, and a fairer one.
 *
 * So a kind declares its own gates, in order, and may declare none. A
 * kind with none is not broken and not hidden: it gets a track of its
 * own that says what is missing. When you tell me what a playlist or a
 * codebase should go through, it is a line in this file and a predicate;
 * nothing downstream has to learn about it.
 *
 * Pure, and free of `node:` imports, because the page that draws the
 * tracks runs in the browser.
 */
import type { SourceKind } from "./sources.ts";

export interface PipelineDef {
  kind: SourceKind;
  /**
   * Gates in order, each named for what it admits rather than for the
   * stage behind it. A source clears gate `i` by satisfying everything
   * up to it -- they are a sequence, not a set.
   */
  gates: string[];
}

/**
 * The book pipeline is the one that exists.
 *
 * Its first gate is the intake: every later stage starts from one stitched
 * `book.md`, so a source without one never enters. The other four are the
 * stages themselves.
 */
export const PIPELINES: PipelineDef[] = [
  { kind: "book", gates: ["intake", "convert", "partition", "segment", "tutor", "diagram", "correspond"] },
  // Several PDFs in an order the learner gives (course.py): each converted on Kaggle as a book is,
  // each a chapter, stitched into one book.md. From the stitch on it is a book, so its gates are.
  { kind: "course", gates: ["intake", "convert", "partition", "segment", "tutor", "diagram", "correspond"] },
  // A paper runs the book's gates unchanged, because after the stitch it
  // *is* a book.md and nothing downstream can tell the difference. Only
  // the bounding before the conversion differs -- a paper's structure
  // comes from its bookmarks and the back matter printed on the page,
  // where a book's comes from its printed contents -- and that happens
  // inside the intake rather than as a gate of its own.
  // Off for now: the focus is books and playlists.
  // { kind: "paper", gates: ["intake", "convert", "partition", "map", "tutor"] },
  // A book and a playlist differ only in how the medium becomes text: one is
  // converted from a PDF and the other transcribed from audio. After that
  // both are one stitched markdown file.
  {
    kind: "playlist",
    gates: ["intake", "transcribe", "partition", "segment", "tutor", "diagram", "correspond"],
  },
  // A repository is read, never run. It has no conversion and no partition:
  // the graph shows what depends on what, and the plan decides the units.
  {
    kind: "codebase",
    gates: ["intake", "graph", "plan", "segment", "tutor", "diagram", "correspond"],
  },
  // A site's second gate is its crawl, for the same reason a book's is
  // its conversion: it is how that medium becomes text. It is the only
  // one of them that reaches somebody else's server, which is why the
  // stage is bounded by robots.txt, a delay and a page cap rather than
  // by how fast the machine can go.
  // {
  //   kind: "site",
  //   gates: ["intake", "crawl", "partition", "map", "tutor"],
  // },
  // A document arrives as text: nothing to convert or transcribe, its headings already its chapters.
  { kind: "custom", gates: ["intake", "partition", "segment", "tutor", "diagram", "correspond"] },
];

export function pipelineFor(kind: SourceKind): PipelineDef {
  return PIPELINES.find((p) => p.kind === kind) ?? { kind, gates: [] };
}

/** Whether this kind has anywhere to go yet. */
export function hasPipeline(kind: SourceKind): boolean {
  return pipelineFor(kind).gates.length > 0;
}

/**
 * How many gates a source has cleared.
 *
 * `feeds` is the intake -- it has a stitched file -- and `done` is the
 * stations finished after it, so a book that converted but was never cut
 * has cleared two of five. A kind with no pipeline clears nothing,
 * because there is nothing to clear.
 */
export function cleared(kind: SourceKind, feeds: boolean, done: number): number {
  const n = pipelineFor(kind).gates.length;
  if (!n) return 0;
  if (!feeds) return 0;
  return Math.min(n, 1 + Math.max(0, done));
}

/** Counts at each gate: how many of `sources` cleared gate 0, 1, 2 ... */
export function through(gates: number, cleared: number[]): number[] {
  return Array.from({ length: gates }, (_, i) => cleared.filter((c) => c > i).length);
}
