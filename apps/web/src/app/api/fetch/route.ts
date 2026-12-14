import { NextResponse } from "next/server";

import { kaggleReady, startCaptions, startCodebase, startPlaylist } from "@/lib/pipeline";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** A folder name. Checked, never silently sanitised: a slug that would
 *  escape its directory is refused rather than quietly rewritten into
 *  something the caller did not ask for. */
const SAFE = /^[a-z0-9][a-z0-9._-]{0,80}$/;

/** A slug from whatever the source is called, when none was given. */
function slugFrom(origin: string): string {
  let base = origin.trim();
  try {
    const u = new URL(base);
    // A repository URL names itself in its last segment; a playlist URL
    // names itself in a query parameter and not in its path at all.
    const id = u.searchParams.get("list") ?? u.searchParams.get("v");
    const tail = u.pathname.split("/").filter(Boolean).pop();
    base = id ?? tail ?? u.hostname;
  } catch {
    // A local path: its folder name is what it is called.
    base = base.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? base;
  }
  return (
    base
      .replace(/\.git$/i, "")
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "source"
  );
}

export async function POST(req: Request) {
  // Everything, including what looks like it cannot throw: a handler
  // that throws past its own error handling returns an empty 500, and an
  // empty 500 is the one failure that says nothing at all.
  try {
    return await begin(req);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) },
      { status: 500 },
    );
  }
}

async function begin(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    kind?: string;
    origin?: string;
    title?: string;
    slug?: string;
    limit?: number;
    method?: "captions" | "transcribe";
  };

  const kind = body.kind;
  const origin = (body.origin ?? "").trim();
  if (kind !== "codebase" && kind !== "playlist") {
    return NextResponse.json(
      { error: "kind must be 'codebase' or 'playlist'" },
      { status: 400 },
    );
  }
  if (!origin) {
    return NextResponse.json(
      {
        error:
          kind === "codebase"
            ? "Give a GitHub URL or a path to a folder on this machine."
            : "Give a YouTube playlist or video URL.",
      },
      { status: 400 },
    );
  }

  // A playlist comes in from its captions unless asked to be transcribed; only transcription runs
  // on a rented GPU, so only it needs Kaggle, said before starting rather than an hour in.
  const transcribe = kind === "playlist" && body.method === "transcribe";
  if (transcribe && !kaggleReady()) {
    return NextResponse.json(
      {
        error:
          "Transcribing needs Kaggle credentials. Put kaggle.json in ~/.kaggle, then try again.",
      },
      { status: 400 },
    );
  }

  const slug = (body.slug ?? "").trim() || (kind === "playlist" && body.title?.trim() ? slugFrom(body.title.trim()) : slugFrom(origin));
  if (!SAFE.test(slug)) {
    return NextResponse.json(
      { error: `"${slug}" is not usable as a folder name.` },
      { status: 400 },
    );
  }

  const job =
    kind === "codebase"
      ? await startCodebase(origin, slug, body.title?.trim() || undefined)
      : transcribe
        ? await startPlaylist(origin, slug, Number(body.limit) || 0)
        : await startCaptions(origin, slug, body.title?.trim() || undefined, Number(body.limit) || 0);

  return NextResponse.json({ job, slug });
}
