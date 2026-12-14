import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

import { figureInSource, findBook } from "@/lib/library";

export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
};

/**
 * A figure extracted from the PDF.
 *
 * `figureInSource` holds the rule and the reason: the path is resolved
 * against the directory that holds this source's folder, so a paper's
 * figures are found in `Papers` rather than looked for in `Books`, and the
 * result is contained to that one folder. Only image extensions are served,
 * so a contained path cannot be used to read a source's notes or its
 * `source.json` either.
 */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const book = await findBook(slug);
  if (!book) {
    return NextResponse.json({ error: "no such book" }, { status: 404 });
  }

  const rel = new URL(req.url).searchParams.get("p");
  if (!rel) return NextResponse.json({ error: "p required" }, { status: 400 });

  const full = figureInSource(book.dir, rel);
  if (!full) {
    return NextResponse.json({ error: "outside the source" }, { status: 403 });
  }

  const type = TYPES[path.extname(full).toLowerCase()];
  if (!type) return NextResponse.json({ error: "not an image" }, { status: 403 });

  const info = await stat(full).catch(() => null);
  if (!info?.isFile()) return NextResponse.json({ error: "no such figure" }, { status: 404 });

  const stream = createReadStream(full) as unknown as ReadableStream;
  return new NextResponse(stream, {
    headers: {
      "content-type": type,
      "content-length": String(info.size),
      // Keyed by content hash in the filename, so it never changes.
      "cache-control": "private, max-age=86400",
    },
  });
}
