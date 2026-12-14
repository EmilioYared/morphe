/**
 * The segments, as the desk needs them.
 *
 * `teachable.py` writes one `<unit>.seg.json` per unit under the source's state
 * folder, each segment a slice of the unit's text by character offset. This reads
 * them back, and says when the text has since changed under them, because the
 * offsets would then point at different words.
 */
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { bookSlug, stateDir } from "./state.ts";
import { taughtText, type Unit } from "./partition.ts";
import { listJobs, readLog } from "./pipeline.ts";
import { readRunLog, type SegmentRun } from "./segmentview.ts";

export interface Segment {
  firstSentence: number;
  lastSentence: number;
  startLine: number;
  endLine: number;
  words: number;
  /** The segment's text, exactly as the book has it. */
  text: string;
}

export interface UnitSegments {
  model: string | null;
  made: string;
  cost: number | null;
  retried: boolean;
  sentences: number;
  /** The unit's text no longer matches what these were cut from. */
  stale: boolean;
  segments: Segment[];
}

/** One unit's result in brief, for the whole-book view. */
export interface UnitSummary {
  /** Words per segment, in order. */
  words: number[];
  cost: number;
}

function dir(slug: string): string {
  return path.join(stateDir(slug), "segments");
}

/** Which units have segments on disk, each in brief. */
export async function segmentSummaries(bookMd: string): Promise<Map<string, UnitSummary>> {
  const at = dir(await bookSlug(bookMd));
  const out = new Map<string, UnitSummary>();
  const names = await readdir(at).catch(() => [] as string[]);
  for (const name of names.filter((n) => n.endsWith(".seg.json"))) {
    try {
      const raw = JSON.parse(await readFile(path.join(at, name), "utf8")) as {
        text_sha256?: string;
        cost_usd?: number;
        segments?: { words?: number }[];
      };
      if (typeof raw.text_sha256 !== "string") continue;
      out.set(name.slice(0, -9), {
        words: (raw.segments ?? []).map((s) => Number(s.words ?? 0)),
        cost: raw.cost_usd ?? 0,
      });
    } catch {
      // A file being written by a run right now. The next read will have it.
    }
  }
  return out;
}

export async function readSegments(bookMd: string, unit: Unit): Promise<UnitSegments | null> {
  // Only a unit id from the partition reaches this path, never one from a request.
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(
      await readFile(path.join(dir(await bookSlug(bookMd)), `${unit.id}.seg.json`), "utf8"),
    );
  } catch {
    return null;
  }
  // A file from before segments were sentence ranges has no offsets to cut with.
  if (typeof raw.text_sha256 !== "string") return null;
  const lines = (await taughtText(bookMd)).split("\n");
  const text = lines.slice(unit.startLine - 1, unit.endLine).join("\n");
  const stale = createHash("sha256").update(text, "utf8").digest("hex") !== raw.text_sha256;
  // The offsets count code points, as Python's do. A JavaScript string counts
  // UTF-16 units, which disagree on any character outside the basic plane.
  const chars = Array.from(text);
  return {
    model: (raw.model as string) ?? null,
    made: String(raw.made ?? ""),
    cost: (raw.cost_usd as number) ?? null,
    retried: Boolean(raw.retried),
    sentences: Number(raw.sentences ?? 0),
    stale,
    segments: ((raw.segments ?? []) as Record<string, unknown>[]).map((s) => ({
      firstSentence: Number(s.first_sentence),
      lastSentence: Number(s.last_sentence),
      startLine: Number(s.start_line),
      endLine: Number(s.end_line),
      words: Number(s.words ?? 0),
      text: chars.slice(Number(s.char_start), Number(s.char_end)).join(""),
    })),
  };
}

/** This source's latest whole-book run, with its counts read from its log. */
export async function latestRun(outDir: string): Promise<SegmentRun | null> {
  const job = (await listJobs()).find((j) => j.kind === "segment" && j.outDir === outDir);
  if (!job) return null;
  return {
    id: job.id,
    state: job.state,
    error: job.error,
    ...readRunLog(await readLog(job.logPath, 200_000)),
  };
}
