import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";
import { originalOf } from "@/lib/original";

export const dynamic = "force-dynamic";

/** A unit's original (`?unit=<id>`): its own text from the source, its PDF pages, its videos. */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const unit = new URL(req.url).searchParams.get("unit") ?? "";
  if (!/^\d{3}-\d{2}$/.test(unit)) return NextResponse.json({ error: "unit must be a unit id" }, { status: 400 });
  const book = await findBook(slug);
  if (!book) return NextResponse.json({ error: "no such source" }, { status: 404 });
  const original = await originalOf(book, slug, unit);
  if (!original) return NextResponse.json({ error: "no such unit, or the source is not cut yet" }, { status: 404 });
  return NextResponse.json(original);
}
