/**
 * A unit's plan of ideas, as Segments shows it.
 *
 * A crux-first sitting with questions off teaches a unit by its ideas, not its segments: planned
 * once, when its first sitting starts (`sitting.plan_ideas`, unit@v3's steps), and kept in
 * `state/<book>/plans/<unit>.json`. A plan made before that folder existed sits at
 * `state/<book>/sittings/<unit>.plan.json` and is read too. Each idea names the unit's sentences it
 * covers, numbered as Segments numbers them.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { bookSlug, stateDir } from "./state.ts";

export interface PlanSentence {
  n: number;
  text: string;
  words: number;
}

export interface PlanIdea {
  title: string;
  crux: string;
  /** Sentence numbers, ascending. */
  sentences: number[];
  /** What the idea needs taught before it, as the plan says. */
  needs: string[];
}

export interface IdeaPlanView {
  made: string;
  model: string | null;
  workflow: string | null;
  cost: number | null;
  ideas: PlanIdea[];
  /** Sentences no idea teaches (a heading, a caption...), each run with the plan's reason. */
  furniture: { sentences: number[]; why: string }[];
  /** Sentences the plan left out that code gave to the idea beside them. */
  attached: number[];
  /** The ideas, by index, each sitting teaches. */
  groups: number[][];
  sentences: PlanSentence[];
  /** Where it was read from, relative to the source's state folder. */
  file: string;
}

const nums = (v: unknown): number[] =>
  Array.isArray(v) ? v.map(Number).filter((n) => Number.isInteger(n)) : [];

/** The unit's plan, or null when no sitting has planned it. Only a partition's unit id reaches this. */
export async function readIdeaPlan(bookMd: string, unit: string): Promise<IdeaPlanView | null> {
  const dir = stateDir(await bookSlug(bookMd));
  for (const rel of [path.join("plans", `${unit}.json`), path.join("sittings", `${unit}.plan.json`)]) {
    let raw: Record<string, unknown>;
    try {
      raw = JSON.parse(await readFile(path.join(dir, rel), "utf8"));
    } catch {
      continue;
    }
    const ideas = Array.isArray(raw.ideas) ? (raw.ideas as Record<string, unknown>[]) : [];
    return {
      made: String(raw.made ?? ""),
      model: typeof raw.model === "string" ? raw.model : null,
      workflow: typeof raw.workflow === "string" ? raw.workflow : null,
      cost: typeof raw.cost_usd === "number" ? raw.cost_usd : null,
      ideas: ideas.map((i) => ({
        title: String(i.title ?? ""),
        crux: String(i.crux ?? ""),
        sentences: nums(i.sentences).sort((a, b) => a - b),
        needs: Array.isArray(i.needs) ? i.needs.map(String) : [],
      })),
      furniture: (Array.isArray(raw.furniture) ? (raw.furniture as Record<string, unknown>[]) : []).map((f) => ({
        sentences: nums(f.sentences).sort((a, b) => a - b),
        why: String(f.why ?? ""),
      })),
      attached: nums(raw.attached),
      groups: Array.isArray(raw.groups) ? (raw.groups as unknown[]).map(nums) : [],
      sentences: (Array.isArray(raw.sentences) ? (raw.sentences as Record<string, unknown>[]) : []).map((s) => ({
        n: Number(s.n),
        text: String(s.text ?? ""),
        words: Number(s.words ?? 0),
      })),
      file: rel.split(path.sep).join("/"),
    };
  }
  return null;
}


/** The units of a book that have a plan of ideas: `plans/<unit>.json`, or an older `<unit>.plan.json` beside the sittings. */
export async function plannedUnits(bookMd: string): Promise<Set<string>> {
  const dir = stateDir(await bookSlug(bookMd));
  const plans = (await readdir(path.join(dir, "plans")).catch(() => [] as string[])).filter((n) => n.endsWith(".json")).map((n) => n.slice(0, -5));
  const old = (await readdir(path.join(dir, "sittings")).catch(() => [] as string[])).filter((n) => n.endsWith(".plan.json")).map((n) => n.slice(0, -10));
  return new Set([...plans, ...old]);
}
