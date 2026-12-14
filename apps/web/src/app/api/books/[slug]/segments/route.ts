import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";
import { readPartition } from "@/lib/partition";
import { modelReady, startSegments } from "@/lib/pipeline";
import { latestRun } from "@/lib/segments";
import { readRunLog } from "@/lib/segmentview";
import { isModel } from "@/lib/models";

export const dynamic = "force-dynamic";


/** The latest whole-book run for this source, which the page polls while one is going. */
export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const book = await findBook(slug);
  if (!book) return NextResponse.json({ error: "no such book" }, { status: 404 });
  return NextResponse.json({ run: await latestRun(book.dir) });
}

/**
 * Segment every body unit that has no segments yet.
 *
 * Returns as soon as the run has started. A second start while one is going is
 * refused, because it would pay for the same units twice.
 */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const book = await findBook(slug);
  if (!book?.bookMd) return NextResponse.json({ error: "no such book" }, { status: 404 });

  const cut = await readPartition(book.bookMd);
  if (!cut) {
    return NextResponse.json({ error: "This source has not been partitioned." }, { status: 400 });
  }
  if (cut.stale) {
    return NextResponse.json(
      { error: "The partition is stale. Cut the source again first." },
      { status: 409 },
    );
  }

  const body = (await req.json().catch(() => ({}))) as { model?: string };
  if (body.model && !isModel(body.model)) {
    return NextResponse.json({ error: `unknown model: ${body.model}` }, { status: 400 });
  }
  const unready = await modelReady(body.model);
  if (unready) return NextResponse.json({ error: unready }, { status: 400 });
  if ((await latestRun(book.dir))?.state === "running") {
    return NextResponse.json({ error: "This source is already being segmented." }, { status: 409 });
  }

  try {
    const job = await startSegments(book.bookMd, book.dir, body.model ?? "local");
    return NextResponse.json({
      run: { id: job.id, state: job.state, error: null, ...readRunLog("") },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
