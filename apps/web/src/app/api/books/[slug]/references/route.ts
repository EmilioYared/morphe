import path from "node:path";

import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";
import { pyRead } from "@/lib/pipeline";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * A paper's references and what in the library cites it (`cite.py`). Read-only, and remembered until
 * the paper's text or outline changes; who cites it is found by searching every other source's text,
 * so a source added later is found on the next change.
 */
export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const book = await findBook((await params).slug);
  if (!book?.bookMd) return NextResponse.json({ error: "this source has not been converted" }, { status: 404 });
  if (book.kind !== "paper") return NextResponse.json({ error: `A ${book.kind} has no references stage.` }, { status: 400 });
  try {
    return NextResponse.json(await pyRead("cite.py", [book.bookMd, "--json"], 110_000, [book.bookMd, path.join(path.dirname(book.bookMd), "outline.json")]));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
