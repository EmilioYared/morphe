import { NextResponse } from "next/server";

import { askLibrarian, isDraftId, MAX_MESSAGE, readLibrarianDraft, type Turn } from "@/lib/librarian";
import { isModel } from "@/lib/models";
import { modelReady } from "@/lib/pipeline";
import { DATE } from "@/lib/todaygame";

export const dynamic = "force-dynamic";
export const maxDuration = 640;

/** The reply so far, while a local model is still writing it. */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("draft");
  if (!isDraftId(id)) return NextResponse.json({ error: "no such draft" }, { status: 400 });
  return NextResponse.json({ draft: await readLibrarianDraft(id) });
}

/** One thing said to the Librarian, and its answer. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    message?: unknown;
    history?: unknown;
    model?: unknown;
    date?: unknown;
    draft?: unknown;
  };
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) return NextResponse.json({ error: "Say something first." }, { status: 400 });
  if (message.length > MAX_MESSAGE) {
    return NextResponse.json({ error: `Keep it under ${MAX_MESSAGE} characters.` }, { status: 400 });
  }
  const model = body.model === undefined || body.model === "" ? undefined : body.model;
  if (model !== undefined && !isModel(model)) {
    return NextResponse.json({ error: `unknown model: ${String(model)}` }, { status: 400 });
  }
  const date = typeof body.date === "string" && DATE.test(body.date) ? body.date : new Date().toISOString().slice(0, 10);
  const history: Turn[] = Array.isArray(body.history)
    ? body.history
        .filter((h): h is Turn => !!h && typeof h === "object" && typeof (h as Turn).text === "string")
        .map((h) => ({ role: h.role === "user" ? "user" : "librarian", text: h.text.slice(0, MAX_MESSAGE) }))
    : [];
  const unready = await modelReady(model);
  if (unready) return NextResponse.json({ error: unready }, { status: 400 });
  try {
    return NextResponse.json(await askLibrarian(message, history, date, model, isDraftId(body.draft) ? body.draft : null));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
