import { NextResponse } from "next/server";

import { listChats } from "@/lib/ask";
import { findBook } from "@/lib/library";

export const dynamic = "force-dynamic";

/** This source's chats with the assistant, the most recently used first. */
export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const book = await findBook(slug);
  if (!book?.bookMd) return NextResponse.json({ error: "no such source" }, { status: 404 });
  try {
    return NextResponse.json({ chats: await listChats(book.bookMd) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
