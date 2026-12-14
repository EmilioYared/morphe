import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { NextResponse } from "next/server";

import { coursePdf, findBook } from "@/lib/library";

export const dynamic = "force-dynamic";

/**
 * Stream the source PDF.
 *
 * Only ever a path this source already recorded -- `source.json`'s for a
 * book, or the lecture a course's own chapter marker names -- never a
 * path from the request. `chapter` selects among files the course
 * already listed; it cannot introduce one, so the route still cannot be
 * made to read anything else on the machine.
 */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const book = await findBook(slug);
  if (!book) return NextResponse.json({ error: "no such source" }, { status: 404 });

  // A course is made of PDFs but has no single one, so the chapter being
  // read decides which. A book ignores this and serves its own.
  const n = Number(new URL(req.url).searchParams.get("chapter")) || 1;
  const file =
    book.kind === "course" && book.bookMd
      ? await coursePdf(book.dir, book.bookMd, n)
      : book.pdf;

  if (!file) {
    return NextResponse.json(
      {
        error:
          book.kind === "course"
            ? `No PDF recorded for chapter ${n} of this course.`
            : "no PDF linked",
      },
      { status: 404 },
    );
  }

  const size = (await stat(file)).size;
  // Asked only whether there is one (the reader, before it opens a hybrid source's chapter): no bytes.
  if (req.method === "HEAD") {
    return new NextResponse(null, { headers: { "content-type": "application/pdf", "content-length": String(size) } });
  }
  const stream = createReadStream(file) as unknown as ReadableStream;
  return new NextResponse(stream, {
    headers: {
      "content-type": "application/pdf",
      "content-length": String(size),
      "content-disposition": "inline",
      // Re-aimed at a new page on every chapter change, and the
      // viewer may reload to honour the fragment. 11 MB has to come
      // from cache when it does.
      "cache-control": "private, max-age=3600",
    },
  });
}

/** Whether this chapter has a PDF, without sending it. */
export async function HEAD(req: Request, ctx: { params: Promise<{ slug: string }> }) {
  return GET(req, ctx);
}
