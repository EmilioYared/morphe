/**
 * Stories on the server: read from `packages/tutor/state/<source>/story/<unit>.json`, and made by
 * `story.py` as a job, since it is one long model call and a check of every scene.
 */
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { findPython, INGEST, pyJson, spawnRun, STATE, type Job } from "@/lib/pipeline";
import { bookSlug } from "@/lib/state";
import type { Story } from "@/lib/storytypes";

const UNIT = /^\d{3}-\d{2}$/;

async function dir(bookMd: string): Promise<string> {
  return path.join(STATE, await bookSlug(bookMd), "story");
}

export async function readStory(bookMd: string, unit: string): Promise<Story | null> {
  if (!UNIT.test(unit)) return null;
  try {
    return JSON.parse(await readFile(path.join(await dir(bookMd), `${unit}.json`), "utf8")) as Story;
  } catch {
    return null;
  }
}

/** How a unit was told: the story-first video, the earlier beats in Manim, or simple diagrams. */
export type TellingStyle = "crux" | "video" | "manim" | "scenes";
export interface Telling {
  style: TellingStyle;
  label: string;
  /** The story in force (`<unit>.json`); the others were set aside when it was made. */
  current: boolean;
  story: Story;
}
const TOLD: Record<TellingStyle, string> = { crux: "crux first", video: "story-first video", manim: "manim beats", scenes: "simple diagrams" };
const styleOf = (s: Story): TellingStyle =>
  s.kind === "video" ? "video" : s.kind === "manim" ? (s.telling === "crux" ? "crux" : "manim") : "scenes";

/** Every way a unit has been told, the newest of each style: the story in force, then those set
 *  aside in `story/replaced/` (their media stay where they were), so one can be switched to another
 *  without making anything again. */
export async function readTellings(bookMd: string, unit: string): Promise<Telling[]> {
  if (!UNIT.test(unit)) return [];
  const home = await dir(bookMd);
  const out: Telling[] = [];
  const add = (s: Story | null, current: boolean) => {
    if (!s || !Array.isArray(s.scenes)) return;
    const style = styleOf(s);
    if (!out.some((t) => t.style === style)) out.push({ style, label: TOLD[style], current, story: s });
  };
  add(await readStory(bookMd, unit), true);
  const aside = (await readdir(path.join(home, "replaced")).catch(() => [] as string[]))
    .filter((f) => f.startsWith(`${unit}.`) && /^\d{3}-\d{2}\.\d{8}-\d{6}\.json$/.test(f))
    .sort()
    .reverse();
  for (const f of aside) {
    try {
      add(JSON.parse(await readFile(path.join(home, "replaced", f), "utf8")) as Story, false);
    } catch {
      // A record that cannot be read is passed over.
    }
  }
  return out;
}

/** A unit's video as it is being made (`<unit>.making.json`, `story.py`): the map and the scenes
 *  made so far, the rest pending. Null when none is being made. */
export async function readMaking(bookMd: string, unit: string): Promise<Story | null> {
  if (!UNIT.test(unit)) return null;
  try {
    return JSON.parse(await readFile(path.join(await dir(bookMd), `${unit}.making.json`), "utf8")) as Story;
  } catch {
    return null;
  }
}

/** The units of a source that have a story: `<unit>.json` only, not one still being made. */
export async function storied(bookMd: string): Promise<Set<string>> {
  try {
    return new Set((await readdir(await dir(bookMd))).filter((f) => /^\d{3}-\d{2}\.json$/.test(f)).map((f) => f.replace(/\.json$/, "")));
  } catch {
    return new Set();
  }
}

/** How long each storied unit's story runs, in seconds: its scenes' narration (`sync.video`, else
 *  `audio.seconds`) added up. A unit whose record carries no timings is left out. */
export async function storyLengths(bookMd: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const d = await dir(bookMd).catch(() => null);
  if (!d) return out;
  for (const unit of await storied(bookMd)) {
    try {
      const rec = JSON.parse(await readFile(path.join(d, `${unit}.json`), "utf8")) as {
        scenes?: { sync?: { video?: number }; audio?: { seconds?: number } }[];
      };
      const secs = (rec.scenes ?? []).reduce((n, sc) => n + (sc.sync?.video ?? sc.audio?.seconds ?? 0), 0);
      if (secs > 0) out.set(unit, Math.round(secs));
    } catch {
      /* A record being written is timed next time. */
    }
  }
  return out;
}

/** Record that the learner watched a unit's story to its end, so stories made later from the sources
 *  linked to this one by citation build on it. */
export async function markSeen(bookMd: string, unit: string): Promise<string> {
  if (!UNIT.test(unit)) throw new Error("no such unit");
  const r = await pyJson<{ seen: string }>("story.py", [bookMd, "--unit", unit, "--seen"], 30_000);
  return r.seen;
}

/** Every body unit's story, one after another (`story.py --unit all`): units that have one are
 *  skipped, and a unit that fails is recorded while the next goes on. */
/** How a story is told: `crux`, the whole unit crux first in Manim, every idea of its plan given a
 *  scene (the default, 2026-12-04); `video`, story first in Manim; `scenes`, the first design, simple
 *  diagrams the app draws, one model call, as short as the ideas allow. */
export type StoryStyle = "crux" | "video" | "scenes";
export const isStyle = (s: unknown): s is StoryStyle => s === "crux" || s === "video" || s === "scenes";

export async function startAllStories(bookMd: string, model = "sonnet", style: StoryStyle = "crux"): Promise<Job> {
  const python = findPython();
  if (!python) throw new Error("No Python found. Create services/ingest/.venv.");
  if (!existsSync(bookMd)) throw new Error(`No such book.md: ${bookMd}`);
  return spawnRun(python, [path.join(INGEST, "pipeline", "story.py"), bookMd, "--unit", "all", "--model", model, "--mode", style], bookMd, await dir(bookMd), "story");
}

export async function startStory(bookMd: string, unit: string, model = "local", style: StoryStyle = "crux"): Promise<Job> {
  if (!UNIT.test(unit)) throw new Error("no such unit");
  const python = findPython();
  if (!python) throw new Error("No Python found. Create services/ingest/.venv.");
  if (!existsSync(bookMd)) throw new Error(`No such book.md: ${bookMd}`);
  // Through the flow in use (`flow.py exec story`): the style is the Story block's implementation of the same name.
  return spawnRun(python, [path.join(INGEST, "pipeline", "flow.py"), "exec", "story", bookMd, "--unit", unit, "--impl", style, "--set", `model=${model}`],
    bookMd, await dir(bookMd), "story");
}
