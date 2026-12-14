import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";
import { readPartition } from "@/lib/partition";
import { modelReady, segmentOneUnit } from "@/lib/pipeline";
import { latestRun, readSegments } from "@/lib/segments";
import { isModel } from "@/lib/models";

export const dynamic = "force-dynamic";
/** One model call, and a retry when the first answer is refused. */
export const maxDuration = 1200;


/** One unit's segments, to read beside a sitting. Writes nothing. */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ slug: string; unit: string }> },
) {
  const { slug, unit } = await params;
  const book = await findBook(slug);
  if (!book?.bookMd) return NextResponse.json({ error: "no such book" }, { status: 404 });
  const cut = await readPartition(book.bookMd);
  const found = cut?.units.find((u) => u.id === unit);
  if (!found) return NextResponse.json({ error: `No unit ${unit}.` }, { status: 404 });
  const result = await readSegments(book.bookMd, found);
  if (!result) return NextResponse.json({ error: `Unit ${unit} has no segments.` }, { status: 404 });
  return NextResponse.json({
    stale: result.stale,
    segments: result.segments.map((s) => ({ words: s.words, text: s.text })),
  });
}

/**
 * Segment one unit, replacing what it had, and wait for the answer.
 *
 * A refusal comes back as a result naming its problems, and writes nothing.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ slug: string; unit: string }> },
) {
  const { slug, unit } = await params;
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
  // Matched against the partition, so a request's text never reaches the subprocess.
  const found = cut.units.find((u) => u.id === unit);
  if (!found) return NextResponse.json({ error: `No unit ${unit}.` }, { status: 404 });
  if (found.role !== "body") {
    return NextResponse.json(
      { error: `Unit ${unit} is ${found.role} matter, which is not segmented.` },
      { status: 400 },
    );
  }

  const body = (await req.json().catch(() => ({}))) as { model?: string };
  if (body.model && !isModel(body.model)) {
    return NextResponse.json({ error: `unknown model: ${body.model}` }, { status: 400 });
  }
  const unready = await modelReady(body.model);
  if (unready) return NextResponse.json({ error: unready }, { status: 400 });

  // The run would reach this unit too, and pay for it a second time.
  if ((await latestRun(book.dir))?.state === "running") {
    return NextResponse.json({ error: "The whole book is being segmented." }, { status: 409 });
  }

  try {
    return NextResponse.json(await segmentOneUnit(book.bookMd, found.id, body.model ?? "local"));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
