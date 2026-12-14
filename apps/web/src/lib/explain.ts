/**
 * Findings explained, on the server: read from `<discoveries>/<id>.explain-<n>.json`, beside the run's
 * record, and made by `explain.py` as a job, since it is one model call and a check of every scene.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { DISCOVERIES, readDiscovery, validId } from "@/lib/discover";
import { isModel } from "@/lib/models";
import { findPython, INGEST, spawnRun, type Job } from "@/lib/pipeline";
import type { Explanation } from "@/lib/storytypes";

const file = (id: string, n: number) => path.join(DISCOVERIES, `${id}.explain-${n}.json`);
const validClaim = (n: number) => Number.isInteger(n) && n >= 0 && n < 64;

/** A claim's explanation, or null when it has none yet (or when the record no longer has that claim
 *  where the explanation says, so a stale one is never shown against another claim). */
export async function readExplanation(id: string, n: number): Promise<Explanation | null> {
  if (!validId(id) || !validClaim(n)) return null;
  try {
    const e = JSON.parse(await readFile(file(id, n), "utf8")) as Explanation;
    const run = await readDiscovery(id);
    if (!run || run.hypotheses[n]?.title !== e.claim_title) return null;
    return e;
  } catch {
    return null;
  }
}

export async function startExplain(id: string, n: number, model = "local"): Promise<Job> {
  if (!validId(id) || !validClaim(n)) throw new Error("no such claim");
  if (!isModel(model)) throw new Error("unknown model");
  const record = path.join(DISCOVERIES, `${id}.json`);
  if (!existsSync(record)) throw new Error("no such run");
  const run = await readDiscovery(id);
  if (!run?.hypotheses[n]) throw new Error("the run has no such claim");
  const python = findPython();
  if (!python) throw new Error("No Python found. Create services/ingest/.venv.");
  return spawnRun(python, [path.join(INGEST, "pipeline", "explain.py"), record, "--claim", String(n), "--model", model], record, DISCOVERIES, "explain");
}
