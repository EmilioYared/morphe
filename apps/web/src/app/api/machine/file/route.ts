import { NextResponse } from "next/server";

import { changedText, openChange } from "@/lib/change";
import { readRepoFile } from "@/lib/repo-view";
import { WriteRefused, changedSinceCommit, createRepoFile, hashText, saveRepoFile, touchedBy, writeGuard } from "@/lib/repo-write";

export const dynamic = "force-dynamic";

/**
 * One file of the repository for the machine's editor, `?path=` from the root: its text, the hash a
 * save gives back, whether it differs from git's HEAD, whether it may be written, and, when the open
 * change touched it, the change's copy of it for the diff.
 */
export async function GET(req: Request) {
  const rel = new URL(req.url).searchParams.get("path") ?? "";
  const file = await readRepoFile(rel);
  if (!file) return NextResponse.json({ error: `not a file the machine shows: ${rel}` }, { status: 404 });
  const guard = writeGuard(file.path);
  let change: { id: string; text: string } | null = null;
  try {
    const open = await openChange();
    if (open && open.state === "ready" && touchedBy(open.files, [], file.path)) {
      change = { id: open.id, text: ((await changedText(file.path)) ?? "").replace(/\r\n/g, "\n") };
    }
  } catch {
    /* No change to show beside it. */
  }
  return NextResponse.json({
    ...file,
    hash: file.text !== null ? hashText(file.text) : null,
    changed: await changedSinceCommit(file.path),
    writable: file.text !== null && !("refused" in guard),
    refused: "refused" in guard ? guard.refused : undefined,
    change,
  });
}

/** Save a file by hand: `{path, text, base}`, `base` the hash it was opened with. Never commits. */
export async function POST(req: Request) {
  // Only the app's own pages write: a JSON body (which another site cannot send without asking) from this host.
  const origin = req.headers.get("origin");
  if (!req.headers.get("content-type")?.startsWith("application/json") || (origin && new URL(origin).host !== req.headers.get("host"))) {
    return NextResponse.json({ error: "writes come from the machine's own editor" }, { status: 403 });
  }
  const b = (await req.json().catch(() => ({}))) as { path?: unknown; text?: unknown; base?: unknown; create?: unknown };
  // A new file: `{path, create: true}`, empty, made only where nothing is.
  if (b.create === true && typeof b.path === "string") {
    try {
      const made = await createRepoFile(b.path, typeof b.text === "string" ? b.text : "");
      return NextResponse.json({ ...made, changed: await changedSinceCommit(made.path) });
    } catch (e) {
      const status = e instanceof WriteRefused ? e.status : 500;
      return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status });
    }
  }
  if (typeof b.path !== "string" || typeof b.text !== "string" || typeof b.base !== "string") {
    return NextResponse.json({ error: "say the path, the text and the hash it was opened with" }, { status: 400 });
  }
  try {
    const saved = await saveRepoFile(b.path, b.text, b.base);
    return NextResponse.json({ ...saved, changed: await changedSinceCommit(saved.path) });
  } catch (e) {
    const status = e instanceof WriteRefused ? e.status : 500;
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status });
  }
}
