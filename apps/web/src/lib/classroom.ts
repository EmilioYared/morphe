/**
 * A unit taught as a classroom (unit@v5, `workflows/classroom.py`): slides whose parts the narration
 * reveals and lights, and quizzes between ideas, written by the pipeline and played by
 * `ClassroomPlayer`.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { findPython, INGEST, jobAlive, loadJob, spawnRun } from "./pipeline.ts";
import { bookSlug, stateDir } from "./state.ts";

const UNIT = /^\d{3}-\d{2}$/;

// ---------------------------------------------------------------------------------- ours, in the background
//
// MORPHE's own classroom (unit@v5) takes two to three minutes, so it is made as a background job rather
// than inside a request (2026-12-06): the learner can start one unit's, go to the next and start that one
// too, as many at once as they like. Each unit being made has a small record naming its job
// (`<state>/<source>/classroom-making/<unit>.json`); a unit already being made is not started twice, and
// the record goes once the job ends, when the sitting it wrote is there to read.

export interface Making {
  state: "running" | "failed";
  started: string;
  error?: string;
}

const makingPath = async (bookMd: string, unit: string) =>
  path.join(stateDir(await bookSlug(bookMd)), "classroom-making", `${unit}.json`);

/** Whether this unit's classroom is being made, or failed to be; null when neither. */
export async function classroomMaking(bookMd: string, unit: string): Promise<Making | null> {
  if (!UNIT.test(unit)) return null;
  const f = await makingPath(bookMd, unit);
  let rec: { job: string; started: string };
  try {
    rec = JSON.parse(await readFile(f, "utf8"));
  } catch {
    return null;
  }
  const job = await loadJob(rec.job);
  if (job && jobAlive(job)) return { state: "running", started: rec.started };
  if (job?.state === "done") {
    const { rm } = await import("node:fs/promises");
    await rm(f, { force: true });
    return null;
  }
  // Failed, or its process is gone: the log's last lines say why.
  let why = job?.error ?? "the job stopped";
  try {
    const log = (await readFile(job?.logPath ?? "", "utf8")).trim().split(/\r?\n/);
    const last = log.filter((l) => l.trim()).slice(-3).join(" ");
    if (last) why = last.slice(-400);
  } catch {
    /* No log: the job's own word. */
  }
  return { state: "failed", started: rec.started, error: why };
}

/** Start making this unit's classroom in the background, unless it is being made already. */
export async function startClassroomSitting(bookMd: string, unit: string, model: string): Promise<Making> {
  if (!UNIT.test(unit)) throw new Error("no such unit");
  const now = await classroomMaking(bookMd, unit);
  if (now?.state === "running") return now;
  const python = findPython();
  if (!python) throw new Error("No Python found. Create services/ingest/.venv.");
  const job = await spawnRun(
    python,
    [path.join(INGEST, "pipeline", "sitting.py"), bookMd, "--unit", unit, "--start", "--way", "classroom",
     "--model", model, "--knob", "questions=off", "--json"],
    bookMd,
    stateDir(await bookSlug(bookMd)),
    "classroom",
  );
  const f = await makingPath(bookMd, unit);
  await mkdir(path.dirname(f), { recursive: true });
  const started = new Date().toISOString();
  await writeFile(f, JSON.stringify({ job: job.id, started }), "utf8");
  return { state: "running", started };
}
