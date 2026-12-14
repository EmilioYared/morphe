import { NextResponse } from "next/server";

import { listDir } from "@/lib/repo-view";

export const dynamic = "force-dynamic";

/** A folder of the repository, for the machine's explorer: `?path=` from the root, empty for the root. */
export async function GET(req: Request) {
  const rel = new URL(req.url).searchParams.get("path") ?? "";
  const entries = await listDir(rel);
  if (!entries) return NextResponse.json({ error: `not a folder the explorer shows: ${rel || "(root)"}` }, { status: 404 });
  return NextResponse.json({ path: rel, entries });
}
