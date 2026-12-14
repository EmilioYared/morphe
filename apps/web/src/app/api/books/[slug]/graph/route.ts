import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";
import { pyJson } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

/**
 * Build the code graph, replacing the last one.
 *
 * Local and free: it reads the repository and calls no model. A repository that
 * has moved is reported in `codegraph.py`'s own words.
 */
export async function POST(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const book = await findBook(slug);
  if (!book) return NextResponse.json({ error: "no such source" }, { status: 404 });
  if (book.kind !== "codebase") {
    return NextResponse.json({ error: `A ${book.kind} has no code graph.` }, { status: 400 });
  }
  try {
    return NextResponse.json(await pyJson("codegraph.py", [book.dir], 300_000));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
