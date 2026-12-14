import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";
import { isModel } from "@/lib/models";
import { isStyle, startAllStories } from "@/lib/story";

export const dynamic = "force-dynamic";

/** Make every unit's story that is missing, one after another: `{ model, style }`. Answers with the job. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const book = await findBook(slug);
  if (!book?.bookMd) return NextResponse.json({ error: "no such source" }, { status: 404 });
  const { model, style } = (await req.json().catch(() => ({}))) as { model?: string; style?: string };
  try {
    const job = await startAllStories(book.bookMd, model && isModel(model) ? model : "sonnet", isStyle(style) ? style : "crux");
    return NextResponse.json({ job: { id: job.id, state: job.state } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
