import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";
import { isModel } from "@/lib/models";
import { isStyle, readMaking, readStory, startStory } from "@/lib/story";

export const dynamic = "force-dynamic";

/** A unit's story, or null when it has none yet; and the video being made for it, if one is. */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string; unit: string }> }) {
  const { slug, unit } = await params;
  const book = await findBook(slug);
  if (!book?.bookMd) return NextResponse.json({ error: "no such source" }, { status: 404 });
  const [story, making] = await Promise.all([readStory(book.bookMd, unit), readMaking(book.bookMd, unit)]);
  return NextResponse.json({ story, making });
}

/** Make a unit's story: `{ model, style }`. Answers with the job to follow. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string; unit: string }> }) {
  const { slug, unit } = await params;
  const book = await findBook(slug);
  if (!book?.bookMd) return NextResponse.json({ error: "no such source" }, { status: 404 });
  const { model, style } = (await req.json().catch(() => ({}))) as { model?: string; style?: string };
  try {
    const job = await startStory(book.bookMd, unit, model && isModel(model) ? model : "local", isStyle(style) ? style : "crux");
    return NextResponse.json({ job: { id: job.id, state: job.state } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
