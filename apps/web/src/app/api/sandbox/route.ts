import { NextResponse } from "next/server";

import { readListing, startSandbox } from "@/lib/sandbox";

export const dynamic = "force-dynamic";

/** The sandbox's sets, workflows and runs, and the run in progress if there is one. */
export async function GET() {
  try {
    return NextResponse.json(await readListing());
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

/** Start a run: `{set, model, workflow?}`. Answers with the job; the page follows it. */
export async function POST(req: Request) {
  const { set, model, workflow } = (await req.json()) as { set?: string; model?: string; workflow?: string };
  if (!set || !model) return NextResponse.json({ error: "set and model required" }, { status: 400 });
  try {
    const job = await startSandbox(set, model, workflow || undefined);
    return NextResponse.json({ job: { id: job.id, state: job.state } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
