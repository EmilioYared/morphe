import path from "node:path";

import { NextResponse } from "next/server";

import { REPO } from "@/lib/library";
import { pyRead } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

export interface G3Piece {
  id: string;
  source: string;
  unit: string;
  unit_title: string | null;
  seq: string;
  title: string;
  words: { taught: string; book: string };
  math: { statement: string; plain: string; symbols: { symbol: string; meaning: string }[] };
  form: {
    framing: string | null;
    why: string;
    context: { name: string; type: string; level?: string; meaning?: string }[];
    declarations: { name: string; signature: string; meaning?: string }[];
    laws: { name: string; statement: string; tex: string | null; evidence: string | null }[];
  };
  check: { checker: string | null; status: string | null; module: string | null; code: string; laws: Record<string, string> };
  structures: { name: string; status: string; by: string }[];
  x: number;
  z: number;
  cx: number;
  cz: number;
  depth: number;
}

export interface G3Data {
  pieces: G3Piece[];
  structures: { name: string; x: number; z: number; holds: { id: string; status: string }[] }[];
  correspondences: { from: string; to: string; to_kept: boolean; kind: string; title: string; mapping: string; preserves: string[]; status: string }[];
  compositions: { composite: string; parts: string[]; how: string; status: string }[];
  side: number;
  max_depth: number;
  built: boolean;
}

/** The graph laid out for its 3D views (`graph3d.py`), read again only when the graph or a kept record changes. */
export async function GET() {
  try {
    const watch = [path.join(REPO, "knowledge", "graph"), path.join(REPO, "knowledge", "taught")];
    return NextResponse.json(await pyRead<G3Data>("graph3d.py", ["--json"], 120_000, watch));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
