import { NextResponse } from "next/server";

import type { Refreshed } from "@/lib/codestate";
import { findBook } from "@/lib/library";
import { pyJson } from "@/lib/pipeline";

export const dynamic = "force-dynamic";
/** Walking a repository and fingerprinting it is seconds for a small one
 *  and longer for a large one. Well short of a conversion. */
export const maxDuration = 120;

/**
 * Has the code moved on since it was learned?
 *
 * A GET, and read-only on purpose: `refresh.py` only records a new
 * baseline when asked, and this never asks. A check that re-baselines
 * while reporting would make every second look say "nothing changed",
 * whatever happened in between — so the one destructive thing this stage
 * can do is not reachable from a page load.
 *
 * It is not computed during the render either. The answer needs the
 * repository walked, and a page that does that on every view is a page
 * that is slow for a reason nobody can see.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const book = await findBook(slug);
  if (!book) return NextResponse.json({ error: "no such source" }, { status: 404 });
  if (book.kind !== "codebase") {
    return NextResponse.json(
      { error: "only a codebase can go stale; a book does not change after it is read" },
      { status: 400 },
    );
  }

  try {
    const out = await pyJson<Refreshed>("refresh.py",
                                        [decodeURIComponent(slug), "--json"], 110_000);
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
