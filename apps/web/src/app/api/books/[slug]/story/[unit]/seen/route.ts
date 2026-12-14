import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";
import { markSeen, readStory } from "@/lib/story";

export const dynamic = "force-dynamic";

/** The learner watched this unit's story to its end: what it taught is now theirs to build on. */
export async function POST(_req: Request, { params }: { params: Promise<{ slug: string; unit: string }> }) {
  const { slug, unit } = await params;
  const book = await findBook(slug);
  if (!book?.bookMd) return NextResponse.json({ error: "no such source" }, { status: 404 });
  if (!(await readStory(book.bookMd, unit))) return NextResponse.json({ error: "this unit has no story" }, { status: 404 });
  try {
    return NextResponse.json({ seen: await markSeen(book.bookMd, unit) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
