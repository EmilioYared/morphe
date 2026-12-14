import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";

export const dynamic = "force-dynamic";

/**
 * The cuts a person made by hand, per chapter.
 *
 * Its own file beside the book rather than an edit to `partition.json`,
 * because that one is generated and the next cut would undo the edit — the
 * same trap `ontology.json` sets elsewhere in this repo.
 *
 * An entry names a heading twice over: its index among the chapter's
 * sub-headings, and its text. The index is what the cut uses; the text is
 * what lets the choice survive the book being re-stitched under it.
 */
interface Pick {
  at: number;
  title: string;
}

const MAX_CHAPTERS = 400;
const MAX_PICKS = 200;

function file(dir: string) {
  return path.join(dir, "cuts.json");
}

export async function GET(req: Request) {
  const slug = new URL(req.url).searchParams.get("slug");
  if (!slug) return NextResponse.json({ error: "slug required" }, { status: 400 });
  const book = await findBook(slug);
  if (!book) return NextResponse.json({ error: "no such source" }, { status: 404 });

  try {
    const raw = JSON.parse(await readFile(file(book.dir), "utf8")) as unknown;
    const chapters = (raw as { chapters?: unknown })?.chapters;
    return NextResponse.json({ chapters: chapters ?? {} });
  } catch {
    // No file is the ordinary case: nothing has been cut by hand yet.
    return NextResponse.json({ chapters: {} });
  }
}

/**
 * Replace the overrides for one chapter.
 *
 * One chapter at a time, not the whole file: two tabs open on different
 * chapters would otherwise overwrite each other, and the loser would have
 * no way to tell.
 *
 * An empty list removes the chapter's entry, which is how a chapter is
 * handed back to the automatic rule.
 */
export async function POST(req: Request) {
  const body = (await req.json()) as {
    slug?: string;
    chapter?: number;
    picks?: Pick[];
  };
  const { slug, chapter, picks } = body;

  if (!slug) return NextResponse.json({ error: "slug required" }, { status: 400 });
  if (!Number.isInteger(chapter) || chapter! < 1 || chapter! > MAX_CHAPTERS) {
    return NextResponse.json({ error: "chapter must be a whole number" }, { status: 400 });
  }
  if (!Array.isArray(picks) || picks.length > MAX_PICKS) {
    return NextResponse.json(
      { error: `picks must be an array of at most ${MAX_PICKS}` },
      { status: 400 },
    );
  }
  for (const p of picks) {
    if (!p || !Number.isInteger(p.at) || p.at < 0 || typeof p.title !== "string") {
      return NextResponse.json(
        { error: "every pick needs a whole `at` and a `title`" },
        { status: 400 },
      );
    }
  }

  const book = await findBook(slug);
  if (!book) return NextResponse.json({ error: "no such source" }, { status: 404 });

  let all: Record<string, Pick[]> = {};
  try {
    const raw = JSON.parse(await readFile(file(book.dir), "utf8")) as {
      chapters?: Record<string, Pick[]>;
    };
    if (raw?.chapters && typeof raw.chapters === "object") all = raw.chapters;
  } catch {
    // Starting fresh.
  }

  // Sorted and deduplicated here rather than in the cut: two picks on one
  // heading is not an error worth refusing, it is the same cut asked for
  // twice.
  const seen = new Set<number>();
  const clean = picks
    .filter((p) => (seen.has(p.at) ? false : (seen.add(p.at), true)))
    .sort((a, b) => a.at - b.at);

  if (clean.length === 0) delete all[String(chapter)];
  else all[String(chapter)] = clean;

  await writeFile(
    file(book.dir),
    JSON.stringify(
      {
        // Said in the file, because the next person to open it will not have
        // read this route.
        note: "Hand-made cut points, read by services/ingest/pipeline/partition.py. Each entry is a sub-heading of that chapter: `at` is its position, `title` is its text, and the text wins if they disagree.",
        chapters: all,
      },
      null,
      1,
    ),
    "utf8",
  );

  return NextResponse.json({ chapters: all });
}
