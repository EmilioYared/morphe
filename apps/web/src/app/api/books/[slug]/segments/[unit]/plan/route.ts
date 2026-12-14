import { NextResponse } from "next/server";

import { readIdeaPlan } from "@/lib/ideaplan";
import { findBook } from "@/lib/library";
import { readPartition } from "@/lib/partition";

export const dynamic = "force-dynamic";

/** The unit's plan of ideas, when a crux-first sitting with questions off has made one. Writes nothing. */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ slug: string; unit: string }> },
) {
  const { slug, unit } = await params;
  const book = await findBook(slug);
  if (!book?.bookMd) return NextResponse.json({ error: "no such book" }, { status: 404 });
  const cut = await readPartition(book.bookMd);
  if (!cut?.units.some((u) => u.id === unit)) {
    return NextResponse.json({ error: `No unit ${unit}.` }, { status: 404 });
  }
  return NextResponse.json({ plan: await readIdeaPlan(book.bookMd, unit) });
}
