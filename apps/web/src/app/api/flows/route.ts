import path from "node:path";

import { NextResponse } from "next/server";

import { REPO } from "@/lib/library";
import { findPython, pyJson, pyRead, spawnRun } from "@/lib/pipeline";
import { setSourceFlow } from "@/lib/sourceflow";

export const dynamic = "force-dynamic";

const INGEST = path.join(REPO, "services", "ingest");
const PIPE = path.join(INGEST, "pipeline");

export interface FlowImpl {
  id: string;
  kind: "code" | "workflow" | "model" | "agent";
  about: string;
  measured_by: string | null;
  runnable: boolean;
  not_runnable: string;
}

export interface FlowBlock {
  name: string;
  about: string;
  takes: string[];
  uses: string[];
  gives: string[];
  script: string;
  scope: string;
  cache: boolean;
  impls: FlowImpl[];
}

export type FlowSettings = Record<string, { impl: string; model?: string; workflow?: string; teach?: string; [k: string]: unknown }>;

export interface FlowsView {
  active: string;
  connectors: { name: string; about: string; scope: string }[];
  blocks: FlowBlock[];
  flows: { id: string; about: string; blocks: FlowSettings; ok: boolean; problem?: string }[];
  bench: {
    sets: { name: string; source: string; units: string[]; made: string }[];
    runs: {
      id: string;
      set: string;
      flows: string[];
      blocks: string[];
      started: string;
      summary: Record<string, { opening: number | null; scored: number; segments: (number | null)[]; cost_usd: number }>;
      units: { unit: string; first_difference: string | null; openings: Record<string, number | null> }[];
    }[];
  };
}

/** The blocks, the flows and the benchmark's sets and runs, read again only when one of them changes. */
export async function GET() {
  try {
    const watch = [path.join(PIPE, "flows"), path.join(PIPE, "blocks.py"), path.join(INGEST, "sandbox", "flowsets"), path.join(INGEST, "sandbox", "runs", "flows")];
    const [d, bench] = await Promise.all([
      pyRead<Omit<FlowsView, "bench">>("flow.py", ["describe"], 60_000, watch),
      pyRead<FlowsView["bench"]>("flowbench.py", ["list"], 60_000, watch),
    ]);
    return NextResponse.json({ ...d, bench });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

type Act =
  | { action: "save"; from: string; about: string; name?: string; blocks: FlowSettings }
  | { action: "activate"; flow: string }
  | { action: "use"; flow: string; source: string }
  | { action: "bench"; set: string; flows: [string, string]; blocks: string[] };

const FLOW_ID = /^[a-z0-9_-]+@v\d+$/;
const WORD = /^[a-z0-9_-]+$/;
const SLUG = /^[A-Za-z0-9_.-]+$/;

/** Save a new version, put a flow in use (the learner's press), or start a benchmark (a job). */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as Act | null;
  try {
    if (b?.action === "save" && FLOW_ID.test(b.from) && b.blocks && typeof b.blocks === "object") {
      const body = JSON.stringify({ from: b.from, about: String(b.about ?? ""), name: b.name || undefined, blocks: b.blocks });
      return NextResponse.json(await pyJson<{ saved: string }>("flow.py", ["save"], 60_000, body));
    }
    if (b?.action === "use" && FLOW_ID.test(b.flow) && SLUG.test(b.source)) {
      // The learner's press in a source's room: this source runs that flow from now on.
      await setSourceFlow(b.source, b.flow);
      return NextResponse.json({ source: b.source, flow: b.flow });
    }
    if (b?.action === "activate" && FLOW_ID.test(b.flow)) {
      return NextResponse.json(await pyJson<{ active: string }>("flow.py", ["activate", b.flow], 60_000));
    }
    if (b?.action === "bench" && WORD.test(b.set) && b.flows?.length === 2 && b.flows.every((f) => FLOW_ID.test(f))
        && b.blocks?.length && b.blocks.every((x) => WORD.test(x))) {
      const python = findPython();
      if (!python) throw new Error("No Python found. Create services/ingest/.venv.");
      const out = path.join(INGEST, "sandbox", "runs", "flows");
      const job = await spawnRun(python, [path.join(PIPE, "flowbench.py"), "run", b.set, ...b.flows, "--blocks", b.blocks.join(",")], b.set, out, "flowbench");
      return NextResponse.json({ job });
    }
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
  return NextResponse.json({ error: "save {from, about, blocks}, activate {flow}, use {flow, source}, or bench {set, flows: [a, b], blocks}" }, { status: 400 });
}
