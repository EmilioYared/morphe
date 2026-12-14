import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";
import { buildPrompt, cleanKnobs, isUnitId, KNOBS } from "@/lib/teach";

export const dynamic = "force-dynamic";

/**
 * The prompt stage four would be given for one unit.
 *
 * Built by `teach.py` on every request rather than cached: the whole point
 * of showing it is that it is assembled from the tutor's config, and a
 * cached copy would stop reflecting an edit to `Knobs.md` — which is the
 * one question this page exists to answer.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ slug: string; unit: string }> },
) {
  const { slug, unit } = await params;
  // A unit id and nothing else: this becomes a subprocess argument.
  if (!isUnitId(unit)) {
    return NextResponse.json({ error: "not a unit id" }, { status: 404 });
  }
  const book = await findBook(slug);
  if (!book?.bookMd) return NextResponse.json({ error: "no such book" }, { status: 404 });

  const q = new URL(req.url).searchParams;
  const asked: Record<string, string | undefined> = {};
  for (const k of Object.keys(KNOBS)) {
    const v = q.get(k);
    if (v !== null) asked[k] = v;
  }
  const { knobs, refused } = cleanKnobs(asked);

  try {
    const prompt = await buildPrompt(book.bookMd, unit, knobs);
    // A knob that was asked for and dropped is reported, not swallowed:
    // otherwise the page shows a default-built prompt as though it were
    // the one requested.
    return NextResponse.json(refused.length ? { ...prompt, refused } : prompt);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
