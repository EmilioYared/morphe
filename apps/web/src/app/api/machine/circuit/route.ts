import { NextResponse } from "next/server";

import { readCircuit } from "@/lib/circuit";

export const dynamic = "force-dynamic";

/** MORPHE's own circuit: every file of the app and what depends on what (`selfgraph.py`). */
export async function GET() {
  try {
    return NextResponse.json(await readCircuit());
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
