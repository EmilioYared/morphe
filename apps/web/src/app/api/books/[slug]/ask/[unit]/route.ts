import { NextResponse } from "next/server";

import { askQuestion, isChatId, MAX_QUESTION } from "@/lib/ask";
import { findBook } from "@/lib/library";
import { modelReady } from "@/lib/pipeline";
import { isUnitId } from "@/lib/teach";
import { isModel } from "@/lib/models";

export const dynamic = "force-dynamic";
export const maxDuration = 920;

async function at(slug: string, unit: string) {
  // A unit id and nothing else: this becomes a subprocess argument.
  if (!isUnitId(unit)) return null;
  const book = await findBook(slug);
  if (!book?.bookMd) return null;
  return { bookMd: book.bookMd, assets: `/api/books/${encodeURIComponent(slug)}/asset` };
}

/**
 * Ask one question while reading this unit, in a chat or in a new one.
 * Model calls and lookups on Wikipedia or docs.python.org.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ slug: string; unit: string }> },
) {
  const { slug, unit } = await params;
  const b = await at(slug, unit);
  if (!b) return NextResponse.json({ error: "no such unit" }, { status: 404 });

  const body = (await req.json().catch(() => ({}))) as {
    question?: unknown;
    selection?: unknown;
    chat?: unknown;
    model?: unknown;
  };
  const model = body.model === undefined || body.model === "" ? undefined : body.model;
  if (model !== undefined && !isModel(model)) {
    return NextResponse.json({ error: `unknown model: ${String(model)}` }, { status: 400 });
  }
  const chat = typeof body.chat === "string" && body.chat ? body.chat : null;
  if (chat && !isChatId(chat)) return NextResponse.json({ error: "no such chat" }, { status: 404 });
  const question = typeof body.question === "string" ? body.question.trim() : "";
  const selection = typeof body.selection === "string" ? body.selection.trim() : "";
  if (!question) return NextResponse.json({ error: "Write a question first." }, { status: 400 });
  if (question.length > MAX_QUESTION || selection.length > MAX_QUESTION) {
    return NextResponse.json(
      { error: `Keep questions and highlights under ${MAX_QUESTION} characters.` },
      { status: 400 },
    );
  }
  const unready = await modelReady(model);
  if (unready) return NextResponse.json({ error: unready }, { status: 400 });

  try {
    return NextResponse.json(
      await askQuestion(b.bookMd, unit, question, selection || null, chat, b.assets, model),
    );
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
