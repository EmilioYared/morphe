/**
 * The local model's sandbox, as the page reads it: sets, workflows and runs from
 * `pipeline/sandbox.py`, and a run started as a job, since the local model takes minutes.
 *
 * Nothing here writes outside `services/ingest/sandbox/`: a run touches no segments and no
 * tutor state.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

import { isLocal, isModel } from "@/lib/models";
import { findPython, INGEST, listJobs, pyJson, pyRead, spawnRun, type Job } from "@/lib/pipeline";
import type { Key, Listing, Run } from "@/lib/sandboxtypes";

const HOME = path.join(INGEST, "sandbox");
export const SETS = path.join(HOME, "sets");
export const RUNS = path.join(HOME, "runs");
/** Names the pipeline writes: a run id, a set, a workflow version. Anything else is refused,
 *  since each one reaches a file path or a subprocess argument. */
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/;

/** What `workflows/active.json` names as in use: one switch, read by the app, the Sandbox and the machine. */
export async function readInUse(): Promise<Record<string, string>> {
  try {
    return JSON.parse(await readFile(path.join(INGEST, "pipeline", "workflows", "active.json"), "utf8")) as Record<string, string>;
  } catch {
    return {};
  }
}

export async function readListing(): Promise<Listing> {
  const [listed, jobs] = await Promise.all([
    // Remembered until a set, a run or a workflow changes: the page asked Python on every load.
    pyRead<Omit<Listing, "running">>("sandbox.py", ["list", "--json"], 60_000, [
      SETS,
      RUNS,
      path.join(INGEST, "pipeline", "workflows"),
      path.join(INGEST, "pipeline", "sandbox_tasks"),
    ]),
    listJobs(),
  ]);
  const live = jobs.find((j) => j.kind === "sandbox" && j.state === "running");
  return {
    ...listed,
    inUse: await readInUse(),
    // A file in the runs folder that is not a run (no summary) would break every view of the list.
    runs: listed.runs.filter((r) => r && r.summary && typeof r.summary === "object"),
    running: live ? { id: live.id, progress: live.progress, started: live.started } : null,
  };
}

export async function readRun(id: string): Promise<Run | null> {
  if (!NAME.test(id)) return null;
  let run: Omit<Run, "keys">;
  try {
    run = JSON.parse(await readFile(path.join(RUNS, `${id}.json`), "utf8"));
  } catch {
    return null;
  }
  // The key each item was scored against, from the set, so the page can draw both.
  const keys: Record<string, Key | null> = {};
  const paths: Record<string, string[]> = {};
  try {
    const set = JSON.parse(await readFile(path.join(SETS, `${run.set}.json`), "utf8")) as {
      items: { id: string; key: Key | null; files?: { path: string }[] }[];
    };
    for (const i of set.items) {
      keys[i.id] = i.key ?? null;
      if (i.files) paths[i.id] = i.files.map((f) => f.path);
    }
  } catch {
    /* A set since deleted: the run still shows its cuts. */
  }
  return { ...run, keys, paths };
}

/** Start a run of a set. The local model runs a workflow, the active one unless named; on Claude a
 *  task with variants runs the one named. */
export async function startSandbox(
  set: string,
  model: string,
  workflow?: string,
  env: Record<string, string> = {},
  /** Another copy of the pipeline to run (a candidate change's), over these same sets and runs. */
  pipelineDir: string = path.join(INGEST, "pipeline"),
  /** Run beside a run already going: only for a model that is not the local one, which answers one
   *  question at a time (a probe and its fresh baseline, both on Sonnet). */
  beside = false,
): Promise<Job> {
  if (!NAME.test(set)) throw new Error("no such set");
  if (!isModel(model)) throw new Error("unknown model");
  if (workflow !== undefined && !NAME.test(workflow)) throw new Error("no such workflow");
  const jobs = await listJobs();
  if (!(beside && model !== "local") && jobs.some((j) => j.kind === "sandbox" && j.state === "running")) {
    throw new Error("A sandbox run is already going. One local model answers one question at a time.");
  }
  const python = findPython();
  if (!python) throw new Error("No Python found. Create services/ingest/.venv.");
  const args = [path.join(pipelineDir, "sandbox.py"), "run", set, "--model", model];
  if (workflow) args.push("--workflow", workflow);
  return spawnRun(python, args, path.join(SETS, `${set}.json`), RUNS, "sandbox", env);
}
