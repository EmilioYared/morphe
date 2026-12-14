import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";
import path from "node:path";

import { INGEST, modelReady, pyJson } from "@/lib/pipeline";
import { DEFAULT_MODEL, isModel } from "@/lib/models";

export const dynamic = "force-dynamic";
/** One model call, and a retry if the first answer is refused. */
export const maxDuration = 1000;


/** Decide where to start in a repository, and what to teach in what order. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const book = await findBook(slug);
  if (!book) return NextResponse.json({ error: "no such source" }, { status: 404 });
  if (book.kind !== "codebase") {
    return NextResponse.json({ error: `A ${book.kind} has no code plan.` }, { status: 400 });
  }
  const body = (await req.json().catch(() => ({}))) as { model?: string; approach?: string; adopt?: string };
  const grounded = body.approach === "grounded";
  const model = body.model ?? DEFAULT_MODEL;
  if (body.adopt !== undefined && !/^[\w.-]+$/.test(body.adopt)) {
    return NextResponse.json({ error: "no such sandbox run" }, { status: 400 });
  }
  if (!isModel(model)) {
    return NextResponse.json({ error: `unknown model: ${model}` }, { status: 400 });
  }
  if (!body.adopt) {
    const unready = await modelReady(model);
    if (unready) return NextResponse.json({ error: unready }, { status: 400 });
  }
  const args = [book.dir, "--model", model];
  if (grounded) args.push("--approach", "grounded");
  if (grounded && body.adopt) args.push("--adopt", path.join(INGEST, "sandbox", "runs", `${body.adopt}.json`));
  try {
    return NextResponse.json(await pyJson("codeplan.py", args, 950_000));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
