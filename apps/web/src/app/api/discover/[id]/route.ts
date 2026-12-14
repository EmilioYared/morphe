import { NextResponse } from "next/server";

import { deleteDiscovery, readDiscovery, validId } from "@/lib/discover";

export const dynamic = "force-dynamic";

/** One run's record. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const rec = await readDiscovery(id);
  return rec ? NextResponse.json(rec) : NextResponse.json({ error: "no such run" }, { status: 404 });
}

/** Delete a run, its record and its input. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!validId(id)) return NextResponse.json({ error: "no such run" }, { status: 404 });
  try {
    await deleteDiscovery(id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 409 });
  }
}
