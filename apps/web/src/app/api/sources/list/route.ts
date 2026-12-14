import { NextResponse } from "next/server";

import { listSources } from "@/lib/sources";

export const dynamic = "force-dynamic";

/** Every source by name, for the finder: no stages read, so it answers at once. */
export async function GET() {
  const found = await listSources();
  return NextResponse.json(
    found.map((s) => ({ slug: s.slug, title: s.title, kind: s.kind })),
  );
}
