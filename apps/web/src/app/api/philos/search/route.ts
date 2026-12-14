import { NextResponse, type NextRequest } from "next/server";

import { sourceIndex } from "@/lib/philos";
import { searchSources, type Sort, type StageFilter } from "@/lib/sourcesearch";

export const dynamic = "force-dynamic";

/** Sources matching a query, a page at a time: `?q=&kind=&stage=&sort=&offset=&limit=`. */
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const index = await sourceIndex();
  const t = performance.now();
  const result = searchSources(index, {
    q: p.get("q") ?? "",
    kind: p.get("kind") ?? "",
    stage: (p.get("stage") ?? "") as StageFilter,
    sort: (p.get("sort") || undefined) as Sort | undefined,
    offset: Number(p.get("offset") ?? 0) || 0,
    limit: Number(p.get("limit") ?? 50) || 50,
  });
  return NextResponse.json({ ...result, all: index.all.length, ms: Math.round((performance.now() - t) * 10) / 10 });
}
