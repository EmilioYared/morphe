import { NextResponse } from "next/server";

import { keepVote, readVotes, type Choice } from "@/lib/taste";

export const dynamic = "force-dynamic";

/** The votes of one taste round: `?a=<run>&b=<run>`. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  return NextResponse.json({ votes: await readVotes(q.get("a") ?? "", q.get("b") ?? "") });
}

/** Keep one vote, the learner's own: `{a, b, piece, choice: "a" | "b" | "even", note, left}`. */
export async function POST(req: Request) {
  let body: { a?: string; b?: string; piece?: string; choice?: Choice; note?: string; left?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "not JSON" }, { status: 400 });
  }
  if (!body.a || !body.b || !body.piece || !body.choice || !body.left) {
    return NextResponse.json({ error: "a, b, piece, choice and left are needed" }, { status: 400 });
  }
  try {
    const votes = await keepVote(body.a, body.b, { piece: body.piece, choice: body.choice, note: body.note ?? "", left: body.left });
    return NextResponse.json({ votes });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
