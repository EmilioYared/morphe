import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";
import { isModel } from "@/lib/models";
import { readPartition } from "@/lib/partition";
import { modelReady, pyJson } from "@/lib/pipeline";

export const dynamic = "force-dynamic";
/** A check is one model call, an answer two; the local model can take minutes. */
export const maxDuration = 900;

/**
 * Check first, then teach what is new (`frontier.py`): the learner's record for one unit, and its
 * steps. The unit id is matched against the partition, so nothing from the URL reaches the script
 * unchecked; the learner's answers go on stdin.
 */
async function unitOf(slug: string, unit: string) {
  const book = await findBook(slug);
  if (!book?.bookMd) return { error: "no such book", status: 404 } as const;
  const cut = await readPartition(book.bookMd);
  const found = cut?.units.find((u) => u.id === unit);
  if (!found) return { error: `No unit ${unit}.`, status: 404 } as const;
  return { bookMd: book.bookMd, unit: found.id } as const;
}

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string; unit: string }> }) {
  const { slug, unit } = await params;
  const u = await unitOf(slug, unit);
  if ("error" in u) return NextResponse.json({ error: u.error }, { status: u.status });
  try {
    return NextResponse.json(await pyJson<unknown>("frontier.py", [u.bookMd, "--unit", u.unit, "show"], 60_000));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ slug: string; unit: string }> }) {
  const { slug, unit } = await params;
  const u = await unitOf(slug, unit);
  if ("error" in u) return NextResponse.json({ error: u.error }, { status: u.status });
  const body = (await req.json().catch(() => ({}))) as {
    step?: string;
    model?: string;
    again?: boolean;
    answers?: Record<string, string>;
    said?: string;
  };
  if (body.step !== "check" && body.step !== "answer" && body.step !== "reply") {
    return NextResponse.json({ error: "step must be check, answer or reply" }, { status: 400 });
  }
  const args = [u.bookMd, "--unit", u.unit];
  if (body.model !== undefined) {
    if (!isModel(body.model)) return NextResponse.json({ error: `No model ${body.model}.` }, { status: 400 });
    const why = await modelReady(body.model);
    if (why) return NextResponse.json({ error: why }, { status: 409 });
    args.push("--model", body.model);
  }
  if (body.step === "check" && body.again) args.push("--again");
  args.push(body.step);
  const input =
    body.step === "answer"
      ? JSON.stringify({ answers: body.answers ?? {} })
      : body.step === "reply"
        ? JSON.stringify({ said: String(body.said ?? "").slice(0, 8000) })
        : undefined;
  try {
    return NextResponse.json(await pyJson<unknown>("frontier.py", args, 900_000, input));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
