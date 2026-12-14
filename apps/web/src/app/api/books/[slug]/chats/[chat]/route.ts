import { NextResponse } from "next/server";

import { deleteChat, isChatId, readChat } from "@/lib/ask";
import { findBook } from "@/lib/library";

export const dynamic = "force-dynamic";

/** One chat, every question in it with its answer rendered. */
export async function GET(
  _: Request,
  { params }: { params: Promise<{ slug: string; chat: string }> },
) {
  const { slug, chat } = await params;
  if (!isChatId(chat)) return NextResponse.json({ error: "no such chat" }, { status: 404 });
  const book = await findBook(slug);
  if (!book?.bookMd) return NextResponse.json({ error: "no such source" }, { status: 404 });
  try {
    return NextResponse.json(
      await readChat(book.bookMd, chat, `/api/books/${encodeURIComponent(slug)}/asset`),
    );
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

/** Delete one chat, for good. */
export async function DELETE(
  _: Request,
  { params }: { params: Promise<{ slug: string; chat: string }> },
) {
  const { slug, chat } = await params;
  if (!isChatId(chat)) return NextResponse.json({ error: "no such chat" }, { status: 404 });
  const book = await findBook(slug);
  if (!book?.bookMd) return NextResponse.json({ error: "no such source" }, { status: 404 });
  try {
    const deleted = await deleteChat(book.bookMd, chat);
    if (!deleted) return NextResponse.json({ error: "no such chat" }, { status: 404 });
    return NextResponse.json({ deleted });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
