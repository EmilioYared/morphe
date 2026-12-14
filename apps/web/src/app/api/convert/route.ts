import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";
import { kaggleReady, startConvert } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

/**
 * Start a conversion for a book that already has a PDF recorded.
 *
 * Returns as soon as the child is spawned. The run takes hours, there is no
 * cancel, and the child is detached so a server restart does not kill it --
 * which also means starting one commits the GPU time.
 */
export async function POST(req: Request) {
  const { slug } = (await req.json()) as { slug?: string };
  if (!slug) return NextResponse.json({ error: "slug required" }, { status: 400 });

  const book = await findBook(slug);
  if (!book) return NextResponse.json({ error: "no such book" }, { status: 404 });
  // A codebase is read where it lies and a playlist is transcribed; neither
  // is converted from a PDF, and neither has one. Said here rather than
  // left to `!book.pdf`, because "no PDF recorded" reads as a source that
  // lost its file rather than one that never had one.
  if (book.kind !== "book" && book.kind !== "paper") {
    return NextResponse.json(
      { error: `A ${book.kind} is not converted from a PDF. It has its own intake.` },
      { status: 400 },
    );
  }
  if (!book.pdf) {
    return NextResponse.json(
      { error: "No PDF recorded for this book, so there is nothing to convert." },
      { status: 400 },
    );
  }
  if (!kaggleReady()) {
    return NextResponse.json(
      { error: "No Kaggle credentials found at ~/.kaggle/credentials.json." },
      { status: 400 },
    );
  }

  try {
    return NextResponse.json(await startConvert(book.pdf, book.dir, book.kind));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
