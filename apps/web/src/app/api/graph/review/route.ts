import path from "node:path";

import { NextResponse } from "next/server";

import { REPO } from "@/lib/library";
import { pyJson, pyRead } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

export interface ReviewNode {
  id: string;
  title: string;
  source: string | null;
  unit: string | null;
  statement: string;
}

export interface Pending {
  identities: { a: ReviewNode; b: ReviewNode; verdict: string; general: string | null; reason: string; by: string }[];
  undecided: { a: ReviewNode; b: ReviewNode; why: { signature?: string; cosine?: number } }[];
  compositions: { composite: ReviewNode; parts: ReviewNode[]; how: string; by: string }[];
  count: number;
}

/** What in the graph waits for the learner's say (`graphreview.py pending`), read again when the graph or a decision changes. */
export async function GET() {
  try {
    const g = path.join(REPO, "knowledge", "graph");
    const watch = ["graph.json", "graph.db", "identity.json", "compositions.json"].map((f) => path.join(g, f));
    return NextResponse.json(await pyRead<Pending>("graphreview.py", ["pending"], 120_000, watch));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

type Say =
  | { kind: "identity"; a: string; b: string; verdict: "same" | "case_of" | "different"; general?: string }
  | { kind: "composition"; composite: string; parts: string[]; verdict: "keep" | "reject" };

const ID = /^taught:[^\s]+$/;

/** The learner's say: recorded, then the graph is built again. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as Say | null;
  let args: string[];
  if (b?.kind === "identity" && ID.test(b.a) && ID.test(b.b) && ["same", "case_of", "different"].includes(b.verdict)) {
    if (b.verdict === "case_of" && b.general !== b.a && b.general !== b.b) return NextResponse.json({ error: "case_of names the general one" }, { status: 400 });
    args = ["identity", b.a, b.b, b.verdict, ...(b.verdict === "case_of" ? ["--general", b.general as string] : [])];
  } else if (b?.kind === "composition" && ID.test(b.composite) && b.parts.length >= 2 && b.parts.every((p) => ID.test(p)) && ["keep", "reject"].includes(b.verdict)) {
    args = ["composition", b.composite, ...b.parts, b.verdict];
  } else {
    return NextResponse.json({ error: "an identity (a, b, same | case_of | different) or a composition (composite, parts, keep | reject)" }, { status: 400 });
  }
  try {
    return NextResponse.json(await pyJson<{ decided: boolean }>("graphreview.py", args, 10 * 60_000));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
