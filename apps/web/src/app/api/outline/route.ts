import { tmpdir } from "node:os";
import path from "node:path";
import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";
import { outline } from "@/lib/pipeline";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Stage 1 only: chapter titles to exact page ranges.
 *
 * Three seconds, no upload, no GPU. Always worth running before a
 * conversion -- it is the stage that actually fails, and a book whose
 * outline comes back empty would otherwise burn hours of the weekly
 * allowance to produce something unusable.
 */
export async function POST(req: Request) {
  const { slug } = (await req.json()) as { slug?: string };
  const book = slug ? await findBook(slug) : null;
  if (!book?.pdf) return NextResponse.json({ error: "no PDF to read" }, { status: 400 });

  const out = path.join(tmpdir(), "ke-outline", path.basename(book.dir));
  return NextResponse.json(await outline(book.pdf, out));
}
