import { NextResponse } from "next/server";

import { readRound, tasteRuns } from "@/lib/taste";

export const dynamic = "force-dynamic";

/** The taste rounds for the machine: the tutoring runs to pick two from, or a round of two (`?a=&b=`). */
export async function GET(req: Request) {
  try {
    const q = new URL(req.url).searchParams;
    const a = q.get("a");
    const b = q.get("b");
    if (a && b) {
      const round = await readRound(a, b);
      return round ? NextResponse.json({ round }) : NextResponse.json({ error: "one of those runs is not in the Sandbox" }, { status: 404 });
    }
    return NextResponse.json({ runs: await tasteRuns() });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
