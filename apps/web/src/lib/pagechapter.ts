/**
 * Which chapter a page of the PDF belongs to.
 *
 * Pure and free of `node:` imports, because the reader runs in the browser and
 * `scripts/test.ts` runs this directly.
 */

interface PagedChapter {
  i: number;
  startPage: number | null;
  endPage: number | null;
}

/**
 * The chapter holding `page`, or `current` when the page cannot say.
 *
 * A book's chapters share one PDF, so their page ranges run on from each other
 * and a page names exactly one chapter. A course's chapters are a PDF each, so
 * every range restarts at 1 and a page number says nothing about the chapter.
 * Ranges that run back are how the two are told apart. Two chapters of a
 * book may share the page one ends and the next begins on, and that page
 * stays with whichever of the two is current.
 */
export function chapterAtPage(chapters: PagedChapter[], page: number, current: number): number {
  let last = 0;
  for (const c of chapters) {
    if (c.startPage === null || c.endPage === null) continue;
    if (c.startPage < last) return current;
    last = c.endPage;
  }
  const holds = (c: PagedChapter) =>
    c.startPage !== null && c.endPage !== null && c.startPage <= page && page <= c.endPage;
  const here = chapters.find((c) => c.i === current);
  if (here && holds(here)) return current;
  return chapters.find(holds)?.i ?? current;
}
