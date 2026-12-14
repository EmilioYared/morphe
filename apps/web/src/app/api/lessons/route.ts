import { NextResponse } from "next/server";

import { pyJson } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

const NAME = /^[\w.-]+$/;

/** Make a lesson of a kept node or a correspondence (lessons.py), and say where it is: `{slug, unit}`. */
export async function POST(req: Request) {
  let b: { kind?: string; source?: string; unit?: string; seq?: string; node?: string; run?: string; claim?: number };
  try {
    b = await req.json();
  } catch {
    return NextResponse.json({ error: "not JSON" }, { status: 400 });
  }
  let args: string[];
  if (b.kind === "node" && [b.source, b.unit, b.seq, b.node].every((x) => typeof x === "string" && NAME.test(x))) {
    args = ["node", b.source!, b.unit!, b.seq!, b.node!];
  } else if (b.kind === "discovery" && typeof b.run === "string" && NAME.test(b.run) && Number.isInteger(b.claim) && b.claim! >= 0) {
    args = ["discovery", b.run, String(b.claim)];
  } else {
    return NextResponse.json({ error: "a lesson is of a node (source, unit, seq, node) or a discovery (run, claim)" }, { status: 400 });
  }
  try {
    const out = await pyJson<{ slug?: string; unit?: string; error?: string }>("lessons.py", args, 60_000);
    if (out.error || !out.slug) return NextResponse.json({ error: out.error ?? "no lesson was made" }, { status: 404 });
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
