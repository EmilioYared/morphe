import path from "node:path";

import { NextResponse } from "next/server";

import { isModel } from "@/lib/models";
import { REPO } from "@/lib/library";
import { pyJson, pyRead } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

/** A question answered may take the local model a few minutes: a few rounds of lookups and a check. */
const ASK_MS = 15 * 60_000;

export interface GraphCite {
  id: string;
  title: string;
  source: string;
  unit: string;
  sitting: number;
  kept: string | null;
  tutor_said: string;
}

export interface GraphAnswer {
  question: string;
  answer: string | null;
  taught: boolean | null;
  cites: GraphCite[];
  /** Nodes about a neighbouring idea, named beside "not taught" (graphqa@v3 on). */
  related?: Omit<GraphCite, "tutor_said">[];
  problems: string[];
  steps: { kind: string; calls?: { tool: string; args: Record<string, unknown> }[]; by?: string; problems?: string[] }[];
  cost_usd: number;
  model: string;
  workflow: string | null;
}

/** The model a question runs on when none is named: graph_agent in Models.md, read again only when it changes. */
export async function GET() {
  try {
    const models = path.join(REPO, "packages", "tutor", "config", "Models.md");
    return NextResponse.json(await pyRead<{ model: string }>("graphqa.py", ["--default-model", "--json"], 30_000, [models]));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

/** Ask the knowledge graph's agent: `{question, model?}`. It answers only from the graph. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { question?: unknown; model?: unknown };
  const question = typeof b.question === "string" ? b.question.trim() : "";
  if (!question) return NextResponse.json({ error: "ask a question" }, { status: 400 });
  if (question.length > 2000) return NextResponse.json({ error: "a question of under 2,000 characters" }, { status: 400 });
  const args = ["--ask", "-", "--json"];
  if (typeof b.model === "string" && b.model) {
    if (!isModel(b.model)) return NextResponse.json({ error: "unknown model" }, { status: 400 });
    args.push("--model", b.model);
  }
  try {
    return NextResponse.json(await pyJson<GraphAnswer>("graphqa.py", args, ASK_MS, question));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
