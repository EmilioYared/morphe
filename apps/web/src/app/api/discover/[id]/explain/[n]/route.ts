import { NextResponse } from "next/server";

import { readExplanation, startExplain } from "@/lib/explain";
import { isModel } from "@/lib/models";

export const dynamic = "force-dynamic";

/** A claim's explanation, or null when it has none yet. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; n: string }> }) {
  const { id, n } = await params;
  return NextResponse.json({ explanation: await readExplanation(id, Number(n)) });
}

/** Explain a claim: `{ model }`. One model call; answers with the job to follow. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string; n: string }> }) {
  const { id, n } = await params;
  const { model } = (await req.json().catch(() => ({}))) as { model?: string };
  try {
    const job = await startExplain(id, Number(n), model && isModel(model) ? model : "local");
    return NextResponse.json({ job: { id: job.id, state: job.state } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
