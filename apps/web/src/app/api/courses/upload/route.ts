import { createWriteStream, existsSync } from "node:fs";
import { mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline as pump } from "node:stream/promises";
import { NextResponse } from "next/server";

import { COURSES_DIR } from "@/lib/library";

export const dynamic = "force-dynamic";
/** Nine lecture decks is tens of megabytes over localhost. */
export const maxDuration = 600;

/**
 * Where a dropped deck waits until the course it belongs to exists.
 *
 * Not the book shelf: `library/Books/_Library/unsorted` is where a book's
 * own PDF lives, and dropping nine lecture decks into it would mix a
 * course's sources in among the books for good. Underscore-prefixed
 * because `listIn` skips those, so a half-built course never shows up on
 * the shelf as a source.
 */
const STAGE = path.join(COURSES_DIR, "_staged");

/** A batch id from the browser: it groups one person's drops. */
const BATCH = /^[a-z0-9]{6,32}$/;

/**
 * Take dropped PDFs and say where they landed.
 *
 * The browser hands over a name and bytes, never a path, so a dropped file
 * has to be written somewhere before an order can refer to it. The reply
 * is the saved path per file, in the order they arrived — which for a drop
 * is the order worth keeping, because someone dropping decks one at a time
 * is telling you the sequence by doing it.
 */
export async function POST(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected a file upload." }, { status: 400 });
  }

  const batch = String(form.get("batch") ?? "");
  if (!BATCH.test(batch)) {
    return NextResponse.json({ error: "bad batch id" }, { status: 400 });
  }

  const files = form.getAll("file").filter((f): f is File => f instanceof File);
  if (!files.length) {
    return NextResponse.json({ error: "No files in the upload." }, { status: 400 });
  }

  const dir = path.join(STAGE, batch);
  await mkdir(dir, { recursive: true });

  const saved: { pdf: string; name: string; bytes: number }[] = [];
  const refused: { name: string; why: string }[] = [];

  for (const file of files) {
    if (!/\.pdf$/i.test(file.name)) {
      refused.push({ name: file.name, why: "not a PDF" });
      continue;
    }
    // `basename` because a folder drop gives a relative path, and only the
    // leaf is wanted here: the order is recorded separately and does not
    // depend on the directory the deck came from.
    const leaf = path.basename(file.name);
    const dest = path.join(dir, leaf);
    try {
      if (existsSync(dest) && (await stat(dest)).size === file.size) {
        // Dropped twice, same bytes: keep the one already written rather
        // than spending the upload again.
        saved.push({ pdf: dest, name: leaf, bytes: file.size });
        continue;
      }
      await pump(Readable.fromWeb(file.stream() as never), createWriteStream(dest));
      saved.push({ pdf: dest, name: leaf, bytes: file.size });
    } catch (e) {
      refused.push({ name: leaf, why: e instanceof Error ? e.message : String(e) });
    }
  }

  return NextResponse.json({ batch, dir, saved, refused });
}

/**
 * Throw a staging batch away.
 *
 * Needed because dropping files commits bytes to disk before the course
 * they belong to exists, so anyone who changes their mind leaves a folder
 * of decks behind. Without this they accumulate silently under
 * `_staged/`, invisible to the shelf because `listIn` skips underscore
 * names — litter in the one directory the repo treats as precious.
 *
 * Confined to `_staged/<batch>`: the id is checked against `BATCH` and
 * joined under `STAGE`, and the resolved path is required to still be
 * inside it, so nothing outside the staging area can be named. A course
 * that has already been created owns its PDFs under its own folder and is
 * not reachable from here.
 */
export async function DELETE(req: Request) {
  const batch = new URL(req.url).searchParams.get("batch") ?? "";
  if (!BATCH.test(batch)) {
    return NextResponse.json({ error: "bad batch id" }, { status: 400 });
  }
  const dir = path.resolve(STAGE, batch);
  if (dir !== path.join(STAGE, batch) || !dir.startsWith(STAGE + path.sep)) {
    return NextResponse.json({ error: "not a staging folder" }, { status: 400 });
  }
  if (!existsSync(dir)) return NextResponse.json({ batch, removed: false });
  await rm(dir, { recursive: true, force: true });
  return NextResponse.json({ batch, removed: true });
}
