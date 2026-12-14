import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";
import { renderTurn } from "@/lib/render";

export const dynamic = "force-dynamic";

/** A lesson is a dozen fragments; rendering them one request each would be
 *  visible. This takes them together and answers in the same order. */
const MAX_PARTS = 64;
const MAX_CHARS = 400_000;

/**
 * Markdown to HTML, for text the desk shows but did not write.
 *
 * Server-side because that is where the sanitiser and KaTeX are, and
 * because a lesson comes back from a model: the page renders no markup it
 * was handed without this pass over it first.
 *
 * `slug` only sets where a figure's `src` is resolved from. A lesson that
 * embeds one of the book's own figures needs the asset route for that
 * source; without a slug the refs are left alone and simply do not load,
 * which is better than pointing them at another book's assets.
 */
export async function POST(req: Request) {
  const { parts, slug } = (await req.json()) as { parts?: string[]; slug?: string };

  if (!Array.isArray(parts)) {
    return NextResponse.json({ error: "parts must be an array" }, { status: 400 });
  }
  if (parts.length > MAX_PARTS) {
    return NextResponse.json(
      { error: `at most ${MAX_PARTS} parts in one request` },
      { status: 400 },
    );
  }
  const total = parts.reduce((a, p) => a + (typeof p === "string" ? p.length : 0), 0);
  if (total > MAX_CHARS) {
    return NextResponse.json({ error: "too much text in one request" }, { status: 400 });
  }
  for (const p of parts) {
    if (typeof p !== "string") {
      return NextResponse.json({ error: "every part must be a string" }, { status: 400 });
    }
  }

  let base = "";
  if (slug) {
    const book = await findBook(slug);
    if (book) base = `/api/books/${encodeURIComponent(slug)}/asset`;
  }

  try {
    const out = await Promise.all(parts.map((p) => renderTurn(p, base)));
    return NextResponse.json({
      html: out.map((r) => r.html),
      mathErrors: out.reduce((a, r) => a + r.mathErrors, 0),
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}
