import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";
import { isModel } from "@/lib/models";
import { partitionBook } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

/** The widest and narrowest a unit may be allowed to get.
 *
 *  A threshold from the browser reaches a subprocess argument, so it is
 *  bounded rather than trusted -- and the bounds are also the only sensible
 *  ones: below a few hundred words the cut is finer than a chapter's own
 *  argument, and above twenty thousand it stops cutting anything. */
const MIN_THRESHOLD = 200;
const MAX_THRESHOLD = 20_000;

/**
 * Cut a converted book into units.
 *
 * Answers with the cut rather than a job id: the stage is local, takes about
 * a second, and writes one file. Nothing to poll and nothing to resume.
 *
 * Re-running is safe and is the point -- `partition.json` is derived, so a
 * second cut of the same book.md replaces the first, and a cut of a changed
 * book.md is exactly what a stale partition needs.
 */
export async function POST(req: Request) {
  const { slug, threshold, model } = (await req.json()) as { slug?: string; threshold?: number; model?: string };
  if (!slug) return NextResponse.json({ error: "slug required" }, { status: 400 });

  if (threshold !== undefined) {
    if (!Number.isInteger(threshold) || threshold < MIN_THRESHOLD || threshold > MAX_THRESHOLD) {
      return NextResponse.json(
        { error: `threshold must be a whole number between ${MIN_THRESHOLD} and ${MAX_THRESHOLD}` },
        { status: 400 },
      );
    }
  }

  // A model name reaches a subprocess argument, so only a known one passes. "none" cuts by the
  // headings alone, as Partition always did.
  if (model !== undefined && model !== "none" && !isModel(model)) {
    return NextResponse.json({ error: "unknown model" }, { status: 400 });
  }

  const book = await findBook(slug);
  if (!book) return NextResponse.json({ error: "no such source" }, { status: 404 });
  if (!book.bookMd) {
    return NextResponse.json(
      {
        error:
          "This source has no book.md yet, so there is nothing to cut. Convert it first.",
      },
      { status: 400 },
    );
  }

  try {
    return NextResponse.json(await partitionBook(book.bookMd, threshold, model));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
