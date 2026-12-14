import { NextResponse } from "next/server";

import { readHarness } from "@/lib/agent-harness";

export const dynamic = "force-dynamic";

/** The agent's own harness: its components with their versions, and its library of lessons. */
export async function GET() {
  try {
    return NextResponse.json(await readHarness());
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
