import { NextResponse } from "next/server";

import { GRADES, nodeIndex, previews, review, syncDeck, view, type GradeName } from "@/lib/cards";
import { isModel } from "@/lib/models";
import { pyJson } from "@/lib/pipeline";
import { readTaught } from "@/lib/taught";

export const dynamic = "force-dynamic";

/** The deck, every node kept from a sitting a card: each as it shows now, soonest first, with when
 *  each grade would bring the due ones back. */
export async function GET() {
  const records = await readTaught();
  if (!records.length) {
    return NextResponse.json({ cards: [], due: 0, total: 0, empty: "Nothing has been kept from a sitting yet. Press Keep what was taught at the end of one." });
  }
  const deck = await syncDeck(records);
  const now = Date.now();
  const index = nodeIndex(records);
  const cards = deck
    .map((c) => {
      const v = view(c, index);
      if (!v) return null;
      const due = new Date(v.due).getTime() <= now;
      return { ...v, isDue: due, next: due ? previews(c) : null };
    })
    .filter(Boolean)
    .sort((a, b) => a!.due.localeCompare(b!.due));
  return NextResponse.json({ cards, due: cards.filter((c) => c!.isDue).length, total: cards.length });
}

/** `{action: "grade", id, answer, model}` asks a model how well the answer knew the card;
 *  `{action: "review", id, grade, answer, suggested}` records the learner's grade. */
export async function POST(req: Request) {
  const body = (await req.json()) as { action?: string; id?: string; answer?: string; model?: string; grade?: string; suggested?: string | null };
  const records = await readTaught();
  const isGrade = (g: unknown): g is GradeName => typeof g === "string" && (GRADES as readonly string[]).includes(g);
  const deck = await syncDeck(records);
  const card = deck.find((c) => c.id === body.id);
  if (!card) return NextResponse.json({ error: "no such card" }, { status: 404 });

  if (body.action === "grade") {
    if (!body.model || !isModel(body.model)) return NextResponse.json({ error: "unknown model" }, { status: 400 });
    const v = view(card, records);
    if (!v) return NextResponse.json({ error: "this card's node is no longer kept" }, { status: 410 });
    try {
      const out = await pyJson<Record<string, unknown>>("cardgrade.py", [], 300_000,
        JSON.stringify({ front: v.front, back: v.back, answer: body.answer ?? "", model: body.model }));
      return NextResponse.json(out);
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
    }
  }
  if (body.action === "review") {
    if (!isGrade(body.grade)) return NextResponse.json({ error: "grade must be again, hard, good or easy" }, { status: 400 });
    const done = await review(card.id, body.grade, body.answer ?? "", isGrade(body.suggested) ? body.suggested : null);
    return NextResponse.json({ ok: true, due: done?.fsrs.due });
  }
  return NextResponse.json({ error: "unknown action" }, { status: 400 });
}
