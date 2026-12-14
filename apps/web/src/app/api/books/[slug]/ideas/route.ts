import { readdir } from "node:fs/promises";
import path from "node:path";

import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";
import { isModel } from "@/lib/models";
import { readPartition } from "@/lib/partition";
import { listJobs, modelReady, startIdeas } from "@/lib/pipeline";
import { bookSlug, stateDir } from "@/lib/state";

export const dynamic = "force-dynamic";

/** Where this source's plans are kept, which names its planning jobs. */
async function plansDir(bookMd: string): Promise<string> {
  return path.join(stateDir(await bookSlug(bookMd)), "plans");
}

/** This source's latest planning job, which the Ideas tab follows while it runs. */
export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const book = await findBook(slug);
  if (!book?.bookMd) return NextResponse.json({ error: "no such book" }, { status: 404 });
  const dir = await plansDir(book.bookMd);
  const job = (await listJobs()).find((j) => j.kind === "ideas" && path.resolve(j.outDir) === path.resolve(dir)) ?? null;
  // The units planned so far: plans/<unit>.json, and an older <unit>.plan.json beside the sittings.
  const planned = [
    ...new Set([
      ...(await readdir(dir).catch(() => [] as string[])).filter((n) => n.endsWith(".json")).map((n) => n.slice(0, -5)),
      ...(await readdir(path.join(path.dirname(dir), "sittings")).catch(() => [] as string[]))
        .filter((n) => n.endsWith(".plan.json"))
        .map((n) => n.slice(0, -10)),
    ]),
  ].sort();
  return NextResponse.json({ planned, job: job && { id: job.id, state: job.state, progress: job.progress, error: job.error, started: job.started } });
}

/**
 * Plan a unit's ideas ahead of its sitting, or every taught unit's: `{unit?, all?, model?, again?}`.
 * Only when the learner presses it; a second start while one runs is refused.
 */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const book = await findBook(slug);
  if (!book?.bookMd) return NextResponse.json({ error: "no such book" }, { status: 404 });
  const cut = await readPartition(book.bookMd);
  if (!cut || cut.stale) return NextResponse.json({ error: "Cut this source into units first (Partition)." }, { status: 400 });
  const b = (await req.json().catch(() => ({}))) as { unit?: string; all?: boolean; model?: string };
  const model = b.model ?? "local";
  if (!isModel(model)) return NextResponse.json({ error: `unknown model: ${model}` }, { status: 400 });
  const unit = b.all ? null : (b.unit ?? "");
  if (unit !== null && !cut.units.some((u) => u.id === unit && (u.role ?? "body") === "body")) {
    return NextResponse.json({ error: "not a taught unit of this source" }, { status: 400 });
  }
  const unready = await modelReady(model);
  if (unready) return NextResponse.json({ error: unready }, { status: 400 });
  const dir = await plansDir(book.bookMd);
  if ((await listJobs()).some((j) => j.kind === "ideas" && j.state === "running" && path.resolve(j.outDir) === path.resolve(dir))) {
    return NextResponse.json({ error: "This source is already being planned." }, { status: 409 });
  }
  const job = await startIdeas(book.bookMd, dir, model, unit);
  return NextResponse.json({ job: { id: job.id, state: job.state, progress: null, error: null, started: job.started } });
}
