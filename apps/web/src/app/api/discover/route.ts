import { NextResponse } from "next/server";

import { listDiscoveries, startDiscovery } from "@/lib/discover";

export const dynamic = "force-dynamic";

/** Every run of discovering correspondences, and the one going if there is one. */
export async function GET() {
  try {
    return NextResponse.json(await listDiscoveries());
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

/** Start a run: `{title, lean, from, model}`. Answers with the job and the run's id. */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { title?: string; lean?: string; from?: string; model?: string; question?: string };
    const { job, id } = await startDiscovery(body);
    return NextResponse.json({ id, job: { id: job.id, state: job.state } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
