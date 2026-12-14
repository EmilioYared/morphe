import { NextResponse } from "next/server";

import { notesSources, readNotes } from "@/lib/notes";

export const dynamic = "force-dynamic";

/** The sources that have notes; with `?source=`, that source's records in unit order; with `?all=1`,
 *  every source and every record, for the graph to filter itself. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const source = url.searchParams.get("source");
  if (source) return NextResponse.json({ records: await readNotes(source) });
  const sources = await notesSources();
  if (url.searchParams.get("all")) {
    const records = (await Promise.all(sources.map((s) => readNotes(s.slug)))).flat();
    return NextResponse.json({ sources, records });
  }
  return NextResponse.json({ sources });
}
