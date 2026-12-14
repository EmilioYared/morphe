import type { Metadata } from "next";

import { SourceBrowser, type BrowseQuery } from "@/components/philos/SourceBrowser";
import { sourceIndex } from "@/lib/philos";
import { searchSources, type Sort, type StageFilter } from "@/lib/sourcesearch";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Every source" };

/** Every source: searched, filtered and sorted on the server, drawn a screen at a time. */
export default async function Sources({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const p = await searchParams;
  const initial: BrowseQuery = {
    q: p.q ?? "",
    kind: p.kind ?? "",
    stage: (p.stage ?? "") as StageFilter,
    sort: (p.sort ?? "") as Sort | "",
  };
  const index = await sourceIndex();
  const first = searchSources(index, { ...initial, sort: initial.sort || undefined, limit: 100 });
  return <SourceBrowser initial={initial} first={{ ...first, all: index.all.length }} />;
}
