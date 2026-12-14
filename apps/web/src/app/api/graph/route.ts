import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

import { NextResponse } from "next/server";

import { REPO } from "@/lib/library";
import { pyJson } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

const GRAPH = path.join(REPO, "knowledge", "graph");
const TAUGHT = path.join(REPO, "knowledge", "taught");

/** The newest change among what the graph is built from: kept records, identity and composition decisions. */
async function newestInput(): Promise<number> {
  let newest = 0;
  const look = async (p: string) => {
    const s = await stat(p).catch(() => null);
    if (s && s.mtimeMs > newest) newest = s.mtimeMs;
  };
  for (const src of await readdir(TAUGHT).catch(() => [] as string[])) {
    for (const f of await readdir(path.join(TAUGHT, src)).catch(() => [] as string[])) if (f.endsWith(".json")) await look(path.join(TAUGHT, src, f));
  }
  await look(path.join(GRAPH, "identity.json"));
  await look(path.join(GRAPH, "compositions.json"));
  return newest;
}

/** The knowledge graph as built (`graph.py build`), and whether something it is built from changed since. */
export async function GET() {
  const file = path.join(GRAPH, "graph.json");
  const built = await stat(file).catch(() => null);
  if (!built) return NextResponse.json({ graph: null, stale: true });
  try {
    const graph = JSON.parse(await readFile(file, "utf8"));
    return NextResponse.json({ graph, stale: (await newestInput()) > built.mtimeMs, built: new Date(built.mtimeMs).toISOString() });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

/** Build the graph again from what was kept (`{action: "build"}`): the record, then its index. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { action?: string };
  if (b.action !== "build") return NextResponse.json({ error: "build is the one action" }, { status: 400 });
  try {
    // Through the flow in use: its Graph block, the graph checked once built.
    const r = await pyJson<{ nodes: number; edges: number; index: { vectors_missing: number; why: string | null } }>("flow.py", ["exec", "graph"], 10 * 60_000);
    return NextResponse.json({ built: r });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
