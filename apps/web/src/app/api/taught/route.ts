import { NextResponse } from "next/server";

import { draftable } from "@/lib/formal.server";
import { startTaught } from "@/lib/pipeline";
import { bookSlug } from "@/lib/state";
import { readTaught } from "@/lib/taught";

export const dynamic = "force-dynamic";

const MODELS = new Set(["opus", "sonnet", "haiku", "local"]);

/** Every unit's record of what its sittings taught; with `?slug=&unit=`, that unit's alone (the
 *  page names a source by its folder, the record by the book's own id, and this joins them). */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const slug = url.searchParams.get("slug");
  const unit = url.searchParams.get("unit");
  const records = await readTaught();
  // One source's records alone (its own Diagram stage), not every source's to be filtered there.
  const only = url.searchParams.get("source");
  if (only) return NextResponse.json({ records: records.filter((r) => r.source === only) });
  if (!slug || !unit) return NextResponse.json({ records });
  const source = (await draftable(null)).find((s) => decodeURIComponent(s.slug) === decodeURIComponent(slug));
  if (!source) return NextResponse.json({ record: null });
  const id = await bookSlug(source.bookMd);
  return NextResponse.json({ record: records.find((x) => x.source === id && x.unit === unit) ?? null });
}

/** Extract what one sitting taught: `{ slug, unit, seq, model }`. Answers with the job to follow. */
export async function POST(req: Request) {
  const { slug, unit, seq, model, whole } = (await req.json()) as { slug?: string; unit?: string; seq?: number; model?: string; whole?: boolean };
  const source = (await draftable(null)).find((s) => decodeURIComponent(s.slug) === decodeURIComponent(slug ?? ""));
  if (!source) return NextResponse.json({ error: "no such source with units" }, { status: 404 });
  if (!unit || !source.units.some((u) => u.id === unit)) return NextResponse.json({ error: "no such unit" }, { status: 400 });
  const m = model && MODELS.has(model) ? model : "local";
  try {
    const job = await startTaught(source.bookMd, unit, Number(seq) || 1, m, whole === true);
    return NextResponse.json({ job });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
