/**
 * Stage four's prompt, as the desk shows it.
 *
 * Nothing here builds a prompt. `services/ingest/pipeline/teach.py` does
 * that, from the tutor's config files, and this shells out to it and
 * renders what comes back — so the page cannot drift from what the
 * pipeline would actually send. A TypeScript port of the beat segmentation
 * and the banding table would be the same logic in two places, and the one
 * that is wrong would be the one nobody runs.
 *
 * It is slower than reading a file. It is also the only version that is
 * true.
 */
import { pyJson, pyRead, tutorWatch } from "./pipeline.ts";
import {
  CHANNEL,
  cleanKnobs,
  isUnitId,
  type Beat,
  type Plan,
  type Prompt,
} from "./tutor.ts";

// The knob table, the id check and the type shapes are pure, and live in
// `tutor.ts` so a client component can import them without dragging
// `node:child_process` into the browser bundle. Re-exported here so the
// routes that already import them from this module keep working.
export { CHANNEL, cleanKnobs, isUnitId, KNOBS } from "./tutor.ts";
export type { Audit, Beat, Plan, Prompt } from "./tutor.ts";

export async function buildPrompt(
  bookMd: string,
  unit: string,
  overrides: Record<string, string> = {},
): Promise<Prompt> {
  if (!isUnitId(unit)) throw new Error(`not a unit id: ${unit}`);
  const { knobs } = cleanKnobs(overrides);
  // The channel the desk actually teaches on, so the prompt shown is the
  // prompt sent. Left to default, `teach.py` builds for `Interaction.md`'s
  // active channel — the terminal — and the page would promise that what
  // you read is what would be sent while showing a different question
  // limit and a different unfamiliar-term wording.
  const args = [bookMd, "--unit", unit, "--channel", CHANNEL, "--json"];
  for (const [k, v] of Object.entries(knobs)) args.push("--knob", `${k}=${v}`);

  const d = await pyRead<{
    plan: Record<string, unknown>;
    brief: string;
    lesson: string;
  }>("teach.py", args, 30_000, await tutorWatch(bookMd, "segments", "partition.json", "sittings"));
  const p = d.plan;
  const beat = (b: unknown): Beat => {
    const s = b as Record<string, unknown>;
    return {
      n: Number(s.n),
      firstSentence: Number(s.first_sentence),
      lastSentence: Number(s.last_sentence),
      words: Number(s.words ?? 0),
      opening: String(s.opening ?? ""),
    };
  };

  return {
    brief: d.brief,
    lesson: d.lesson,
    plan: {
      unit: String(p.unit),
      title: String(p.title ?? ""),
      chapter: Number(p.chapter ?? 0),
      chapterTitle: String(p.chapter_title ?? ""),
      pages: (p.pages as [number, number] | null) ?? null,
      words: Number(p.words ?? 0),
      knobs: (p.knobs as Record<string, string>) ?? {},
      profile: p.profile as Plan["profile"],
      beats: ((p.beats ?? []) as unknown[]).map(beat),
      nextSitting: ((p.next_sitting ?? []) as unknown[]).map(beat),
    },
  };
}
