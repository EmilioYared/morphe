import path from "node:path";

import { NextResponse } from "next/server";

import { cleanEvidence, cleanPage, type CleanEvidence } from "@/lib/cleanevidence";
import { findBook } from "@/lib/library";
import { partitionBook, pyJson, pyRead, tutorWatch } from "@/lib/pipeline";

export const dynamic = "force-dynamic";
/** Reading a converted book for repeated paragraphs is a second or two; cutting it again is too. */
export const maxDuration = 120;

export interface CleanBlock {
  text: string;
  count: number;
  key?: string;
  /** Chosen to stay in the text whatever its count (`clean.keep.json`). */
  kept?: boolean;
}

export interface CleanReport {
  blocks: CleanBlock[];
  paragraphs: number;
  words: number;
  total_words: number;
  pages: number;
  needed: number;
  made?: string;
  /** Only on a GET: the source's kind, and what the check looked at. */
  kind?: string;
  evidence?: CleanEvidence | null;
}

/**
 * What cleaning would hide from the stages after Convert. A GET, read-only: it never writes
 * the clean view, so looking can never change what is taught.
 */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const book = await findBook((await params).slug);
  if (!book?.bookMd) {
    return NextResponse.json(
      { error: "this source has not been converted", kind: book?.kind ?? null },
      { status: 404 },
    );
  }
  try {
    // `?page=<n>`: that page's paragraphs, the hidden ones and the candidates marked.
    const page = Number(new URL(req.url).searchParams.get("page"));
    if (page > 0) return NextResponse.json(await cleanPage(book.bookMd, page));
    const dir = path.dirname(book.bookMd);
    const [report, evidence] = await Promise.all([
      pyRead<CleanReport>("clean.py", [book.bookMd, "--json"], 110_000, [
        ...(await tutorWatch(book.bookMd)),
        path.join(dir, "clean.json"),
        path.join(dir, "page_index.json"),
      ]),
      cleanEvidence(book.bookMd).catch(() => null),
    ]);
    return NextResponse.json({ ...report, kind: book.kind, evidence });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

/**
 * `{ action: "apply" }` writes the clean view beside book.md, which is never changed;
 * `{ action: "undo" }` drops it. Either way the book is cut again at once, since Partition and
 * everything after it read the text the cut names.
 */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const book = await findBook((await params).slug);
  if (!book?.bookMd) return NextResponse.json({ error: "this source has not been converted" }, { status: 404 });
  const { action } = (await req.json().catch(() => ({}))) as { action?: string };
  if (action !== "apply" && action !== "undo") {
    return NextResponse.json({ error: "action must be apply or undo" }, { status: 400 });
  }
  try {
    const done = await pyJson<CleanReport | { undone: true }>(
      "clean.py",
      [book.bookMd, action === "apply" ? "--apply" : "--undo", "--json"],
      110_000,
    );
    const cut = await partitionBook(book.bookMd);
    return NextResponse.json({ done, cut: cut.summary });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
