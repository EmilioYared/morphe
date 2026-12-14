/** The teaching plan for a repository, as `codeplan.py` wrote it; with the grounded approach, the
 *  study it was made from (`codestudy.json`), and the sandbox runs it could adopt. */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { INGEST } from "./pipeline.ts";

export interface PlanUnit {
  id: string;
  title: string;
  why: string;
  files: string[];
  lines: number;
  /** With the grounded approach: the abstraction it teaches (or a part of). */
  abstraction?: number;
}

export interface CodePlan {
  made: string;
  /** How it was made: units of files (absent), or the grounded approach's abstractions. */
  approach?: "grounded";
  model: string | null;
  cost_usd: number | null;
  start: { file: string; why: string };
  units: PlanUnit[];
  skip: { file: string; why: string }[];
  /** Files taught before something they depend on. Allowed, and shown. */
  taught_early: { file: string; before: string }[];
  cleared?: { segments_dropped: number; sittings_moved_to: string | null };
}

/** The grounded approach's study, kept beside the plan: files named by path. */
export interface CodeStudyKept {
  made: string;
  model: string;
  cost_usd: number;
  summary: string;
  abstractions: { name: string; description: string; files: string[]; units: string[] }[];
  relationships: { from: number; to: number; label: string; grounded: boolean; evidence: string[] }[];
  order: number[];
  chapters: { abstraction: number; name: string; markdown: string; code_blocks: number; verbatim: number; unit: string | null }[];
  problems: string[];
}

export async function readCodeStudy(dir: string): Promise<CodeStudyKept | null> {
  try {
    return JSON.parse(await readFile(path.join(dir, "codestudy.json"), "utf8")) as CodeStudyKept;
  } catch {
    return null;
  }
}

/** Sandbox runs holding a grounded study of this repository, newest first: what can be adopted. */
export async function adoptableRuns(slug: string): Promise<{ id: string; started: string; cost_usd: number; abstractions: number }[]> {
  const runs = path.join(INGEST, "sandbox", "runs");
  let names: string[] = [];
  try {
    names = (await readdir(runs)).filter((n) => n.includes("codestudy") && n.endsWith(".json"));
  } catch {
    return [];
  }
  const out = [];
  for (const n of names) {
    try {
      const r = JSON.parse(await readFile(path.join(runs, n), "utf8")) as {
        id: string; started: string; items: { id: string; cost_usd: number; answer: { variant?: string; abstractions?: unknown[] } | null }[];
      };
      const it = r.items.find((i) => i.id === slug && i.answer?.variant === "grounded");
      if (it) out.push({ id: r.id, started: r.started, cost_usd: it.cost_usd, abstractions: it.answer?.abstractions?.length ?? 0 });
    } catch {
      /* A run being written, or not one of these. */
    }
  }
  return out.sort((a, b) => b.id.localeCompare(a.id));
}

export async function readCodePlan(dir: string): Promise<CodePlan | null> {
  try {
    return JSON.parse(await readFile(path.join(dir, "codeplan.json"), "utf8")) as CodePlan;
  } catch {
    return null;
  }
}
