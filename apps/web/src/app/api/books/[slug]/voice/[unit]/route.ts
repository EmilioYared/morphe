import { createReadStream, existsSync } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";
import { findPython, INGEST, jobAlive, loadJob, pyJson, spawnRun } from "@/lib/pipeline";
import { bookSlug, stateDir } from "@/lib/state";
import { isUnitId } from "@/lib/teach";

export const dynamic = "force-dynamic";

const CLIP = /^p\d{3}\.wav$/;

interface Manifest {
  voice: string;
  total: number;
  done: number;
  finished: boolean;
  clips: Record<string, { file: string; seconds: number }>;
}

async function where(slug: string, unit: string, seq: number) {
  const book = await findBook(slug);
  if (!book?.bookMd || !isUnitId(unit)) return null;
  const dir = path.join(stateDir(await bookSlug(book.bookMd)), "voice", `${unit}-${Math.max(1, seq)}`);
  return { book, bookMd: book.bookMd, dir };
}

/**
 * A classroom sitting's natural voice (`classroom_voice.py`): `?seq=N` says what has been made and whether
 * it is being made; `?seq=N&file=p001.wav` is one phrase's clip.
 */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string; unit: string }> }) {
  const { slug, unit } = await params;
  const q = new URL(req.url).searchParams;
  const seq = Number(q.get("seq")) || 1;
  const at = await where(slug, unit, seq);
  if (!at) return NextResponse.json({ error: "no such unit" }, { status: 404 });

  const file = q.get("file");
  if (file) {
    if (!CLIP.test(file) || !existsSync(path.join(at.dir, file))) return NextResponse.json({ error: "no such clip" }, { status: 404 });
    const f = path.join(at.dir, file);
    return new NextResponse(createReadStream(f) as unknown as ReadableStream, {
      headers: { "content-type": "audio/wav", "content-length": String((await stat(f)).size), "cache-control": "private, max-age=3600" },
    });
  }

  const manifest = await readFile(path.join(at.dir, "manifest.json"), "utf8").then((t) => JSON.parse(t) as Manifest).catch(() => null);
  const rec = await readFile(path.join(at.dir, "job.json"), "utf8").then((t) => JSON.parse(t) as { job: string }).catch(() => null);
  const job = rec ? await loadJob(rec.job) : null;
  const making = Boolean(job && jobAlive(job));
  let error: string | null = null;
  if (job && !making && !manifest?.finished) {
    // Stopped before the end: the log's last line says why.
    const log = await readFile(job.logPath ?? "", "utf8").catch(() => "");
    error = log.trim().split(/\r?\n/).filter(Boolean).pop()?.slice(-300) ?? "the voicing stopped";
  }
  return NextResponse.json({ manifest, making, error });
}

/** Make the natural voice for this classroom sitting, in the background. Only when the learner asks. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string; unit: string }> }) {
  const { slug, unit } = await params;
  const body = (await req.json().catch(() => ({}))) as { seq?: number };
  const seq = Number(body.seq) || 1;
  const at = await where(slug, unit, seq);
  if (!at) return NextResponse.json({ error: "no such unit" }, { status: 404 });
  const python = findPython();
  if (!python) return NextResponse.json({ error: "The pipeline's Python is missing: run the setup script." }, { status: 409 });

  const rec = await readFile(path.join(at.dir, "job.json"), "utf8").then((t) => JSON.parse(t) as { job: string }).catch(() => null);
  const running = rec ? await loadJob(rec.job) : null;
  if (running && jobAlive(running)) return NextResponse.json({ making: true });

  const ready = await pyJson<{ why_not: string | null }>("classroom_voice.py", ["--ready"], 60_000).catch((e: unknown) => ({
    why_not: e instanceof Error ? e.message : String(e),
  }));
  if (ready.why_not) return NextResponse.json({ error: `The natural voice cannot be made here: ${ready.why_not}.` }, { status: 409 });

  await mkdir(at.dir, { recursive: true });
  const job = await spawnRun(
    python,
    [path.join(INGEST, "pipeline", "classroom_voice.py"), at.bookMd, "--unit", unit, "--seq", String(seq)],
    at.bookMd,
    at.dir,
    "voice",
  );
  await writeFile(path.join(at.dir, "job.json"), JSON.stringify({ job: job.id, started: new Date().toISOString() }), "utf8");
  return NextResponse.json({ making: true });
}
