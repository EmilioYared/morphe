import { createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline as pump } from "node:stream/promises";
import { NextResponse } from "next/server";

import { COURSES_DIR } from "@/lib/library";

export const dynamic = "force-dynamic";
export const maxDuration = 600;

/** Where files chosen in the browser wait until their source exists (`hybridsource.py` moves the batch in). */
const STAGE = path.join(COURSES_DIR, "_staged");
const BATCH = /^[a-z0-9]{6,32}$/;
/** What a hybrid source takes, and the pictures a Markdown file shows. */
const TAKES = /\.(pdf|md|markdown|txt|png|jpe?g|gif|webp|svg)$/i;

/** A path inside the batch, from the browser's relative path; null when it would leave it. */
function inside(rel: string): string | null {
  const parts = rel.replace(/\\/g, "/").split("/").filter((p) => p && p !== ".");
  if (!parts.length || parts.some((p) => p === ".." || /[<>:"|?*\x00-\x1f]/.test(p))) return null;
  return parts.join(path.sep);
}

/**
 * Take files chosen in the browser, each with its path inside what was chosen (`rel`), and say where
 * they landed. A folder keeps its own layout, so a Markdown file still finds the pictures beside it.
 */
export async function POST(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected a file upload." }, { status: 400 });
  }
  const batch = String(form.get("batch") ?? "");
  if (!BATCH.test(batch)) return NextResponse.json({ error: "bad batch id" }, { status: 400 });
  const files = form.getAll("file").filter((f): f is File => f instanceof File);
  const rels = form.getAll("rel").map(String);
  if (!files.length) return NextResponse.json({ error: "No files in the upload." }, { status: 400 });

  const root = path.join(STAGE, batch);
  const saved: { path: string; rel: string }[] = [];
  const refused: { name: string; why: string }[] = [];
  for (const [i, file] of files.entries()) {
    const rel = inside(rels[i] || file.name);
    if (!rel) {
      refused.push({ name: file.name, why: "not a path inside what was chosen" });
      continue;
    }
    if (!TAKES.test(rel)) {
      refused.push({ name: rel, why: "not a PDF, Markdown or a picture" });
      continue;
    }
    const dest = path.join(root, rel);
    await mkdir(path.dirname(dest), { recursive: true });
    try {
      await pump(Readable.fromWeb(file.stream() as never), createWriteStream(dest));
      saved.push({ path: dest, rel: rel.split(path.sep).join("/") });
    } catch (e) {
      refused.push({ name: rel, why: e instanceof Error ? e.message : String(e) });
    }
  }
  return NextResponse.json({ root, saved, refused });
}

/** Take back a batch that will not become a source. */
export async function DELETE(req: Request) {
  const batch = new URL(req.url).searchParams.get("batch") ?? "";
  if (!BATCH.test(batch)) return NextResponse.json({ error: "bad batch id" }, { status: 400 });
  await rm(path.join(STAGE, batch), { recursive: true, force: true });
  return NextResponse.json({ ok: true });
}
