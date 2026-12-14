import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";
import { setSourceFlow, sourceFlow } from "@/lib/sourceflow";
import { bookSlug } from "@/lib/state";

export const dynamic = "force-dynamic";

const FLOW_ID = /^[a-z0-9_-]+@v\d+$/;

async function stateSlug(slug: string): Promise<string | null> {
  const book = await findBook(slug);
  return book?.bookMd ? bookSlug(book.bookMd) : null;
}

/** The flow this source runs: its blocks, the implementation filling each, and every flow to switch to. */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const id = await stateSlug((await params).slug);
  if (!id) return NextResponse.json({ error: "no such source" }, { status: 404 });
  try {
    return NextResponse.json(await sourceFlow(id));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

/** The learner's press in the source's room: this source runs `{flow}` from now on. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const id = await stateSlug((await params).slug);
  if (!id) return NextResponse.json({ error: "no such source" }, { status: 404 });
  const b = (await req.json().catch(() => null)) as { flow?: string } | null;
  if (!b?.flow || !FLOW_ID.test(b.flow)) return NextResponse.json({ error: "say which flow: {flow: <name>@v<n>}" }, { status: 400 });
  try {
    await setSourceFlow(id, b.flow);
    return NextResponse.json(await sourceFlow(id));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
