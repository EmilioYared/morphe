/**
 * What has happened to a codebase's decisions, joined onto the graph.
 *
 * Three stages write three files and none of them could be seen: a
 * derivation lands in `rederivings/`, a practice attempt in
 * `practice.json`, a structural baseline in `fingerprint.json`. All of it
 * was readable only by running the CLI and opening JSON.
 *
 * They are joined here rather than drawn apart because they are three
 * facts about one thing. In front of a decision the questions are *did I
 * derive this*, *does it still come back*, and *has the code it rests on
 * moved* — and they are only answerable together. Three panels would make
 * a reader hold the join in their head.
 *
 * Nothing here computes staleness: that means walking the repository, which
 * is a thing a page render must not do. The baseline's own date is read,
 * and the live comparison is asked for by the reader, through the route
 * that runs it.
 */
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

import { REPO } from "./library.ts";

export const TUTOR_STATE = path.join(REPO, "packages", "tutor", "state");

/** How far a decision has got with the learner. */
export interface DecisionState {
  id: string;
  /** A derivation was opened for it. */
  started: boolean;
  /** The learner reached the mechanism. Only then is it practised. */
  derived: boolean;
  /** Turns so far, learner and tutor. */
  turns: number;
  /** Turns the tutor tried to send that named the mechanism too early. */
  refused: number;
  practised: number;
  /** Consecutive practices it has come back on. */
  streak: number;
  /** ISO date it next comes round, when it has been practised. */
  due: string | null;
}

export interface Baseline {
  taken: string | null;
  commit: string | null;
  files: number;
}

export interface CodeState {
  decisions: Record<string, DecisionState>;
  baseline: Baseline | null;
  /** Derivations opened, of the decisions that exist. */
  started: number;
  derived: number;
  /** Derived and due today or earlier. */
  dueNow: number;
}

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch {
    return null;
  }
}

function blank(id: string): DecisionState {
  return {
    id, started: false, derived: false, turns: 0, refused: 0,
    practised: 0, streak: 0, due: null,
  };
}

/**
 * The state of every decision of one source.
 *
 * `ids` comes from the decision map, so a session left behind by a map
 * that has since been re-derived is ignored rather than drawn as a
 * decision that no longer exists.
 */
export async function readCodeState(slug: string, ids: string[]): Promise<CodeState> {
  const dir = path.join(TUTOR_STATE, decodeURIComponent(slug));
  const known = new Set(ids);
  const decisions: Record<string, DecisionState> = {};
  for (const id of ids) decisions[id] = blank(id);

  let names: string[] = [];
  try {
    names = await readdir(path.join(dir, "rederivings"));
  } catch {
    /* none opened yet */
  }
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    const id = name.slice(0, -5);
    if (!known.has(id)) continue;
    const rec = await readJson<{
      reached?: boolean;
      turns?: unknown[];
      refused?: unknown[];
    }>(path.join(dir, "rederivings", name));
    if (!rec) continue;
    decisions[id].started = true;
    decisions[id].derived = Boolean(rec.reached);
    decisions[id].turns = (rec.turns ?? []).length;
    decisions[id].refused = (rec.refused ?? []).length;
  }

  const practice = await readJson<{
    records?: Record<string, { practised?: number; streak?: number; due?: string }>;
  }>(path.join(dir, "practice.json"));
  for (const [id, rec] of Object.entries(practice?.records ?? {})) {
    if (!known.has(id)) continue;
    decisions[id].practised = rec.practised ?? 0;
    decisions[id].streak = rec.streak ?? 0;
    decisions[id].due = rec.due ?? null;
  }

  const fp = await readJson<{
    taken?: string;
    commit?: string | null;
    files?: Record<string, unknown>;
  }>(path.join(dir, "fingerprint.json"));

  const today = new Date().toISOString().slice(0, 10);
  const rows = Object.values(decisions);
  return {
    decisions,
    baseline: fp
      ? { taken: fp.taken ?? null, commit: fp.commit ?? null,
          files: Object.keys(fp.files ?? {}).length }
      : null,
    started: rows.filter((d) => d.started).length,
    derived: rows.filter((d) => d.derived).length,
    // Derived and never practised is due at once, which is what the
    // scheduler says too: a mechanism reached once and never recalled is
    // the one most likely to have gone.
    dueNow: rows.filter((d) => d.derived && (!d.due || d.due <= today)).length,
  };
}

/** What a refresh found, in the shape `refresh.py` prints with `--json`. */
export interface Refreshed {
  action: "BASELINE" | "SKIP" | "PARTIAL" | "ARCHITECTURE" | "FULL";
  why: string;
  n: number;
  baseline?: boolean;
  fingerprinted?: number;
  freshness: { state: string; why?: string; head?: string; recorded?: string };
  touched: { id: string; mechanism: string; because: string[] }[];
}
