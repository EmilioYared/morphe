import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";
import { chapterHtml, chapterMarkdown, chapterPages } from "@/lib/render";

export const dynamic = "force-dynamic";

/**
 * One chapter, rendered, or its pure markdown with `?raw=1`.
 *
 * Per chapter rather than per book: one MacKay is 6,000 expressions and
 * 601 figures, which is tens of seconds of KaTeX and a DOM that makes
 * scrolling stutter. The pane asks for chapters as it reaches them.
 */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const url = new URL(req.url);
  const i = Number.parseInt(url.searchParams.get("ch") ?? "", 10);
  if (!Number.isFinite(i) || i < 1) {
    return NextResponse.json({ error: "ch must be a chapter number" }, { status: 400 });
  }

  const book = await findBook(slug);
  if (!book) return NextResponse.json({ error: "no such book" }, { status: 404 });
  if (!book.bookMd) return NextResponse.json({ error: "not converted yet" }, { status: 409 });

  if (url.searchParams.get("raw")) {
    const md = await chapterMarkdown(book.bookMd, book.title, i);
    if (md === null) return NextResponse.json({ error: "no such chapter" }, { status: 404 });
    return new NextResponse(md, {
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  }

  const assets = `/api/books/${encodeURIComponent(slug)}/asset`;

  // Paged: one section per page of the PDF, so the two panes can be scrolled
  // against each other. Null when the book was converted before pages were
  // recorded, and the caller falls back to the continuous form.
  if (url.searchParams.get("paged")) {
    const paged = await chapterPages(book.bookMd, book.title, i, assets);
    if (paged) return NextResponse.json(paged);
  }

  const out = await chapterHtml(book.bookMd, book.title, i, assets);
  if (!out) return NextResponse.json({ error: "no such chapter" }, { status: 404 });
  return NextResponse.json(out);
}
