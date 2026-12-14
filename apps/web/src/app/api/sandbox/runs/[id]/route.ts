import { NextResponse } from "next/server";

import { readRun } from "@/lib/sandbox";

export const dynamic = "force-dynamic";

/** One run in full: every item's cuts, score and trace, with the key it was scored against. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const run = await readRun((await params).id);
  if (!run) return NextResponse.json({ error: "no such run" }, { status: 404 });
  return NextResponse.json(run);
}
