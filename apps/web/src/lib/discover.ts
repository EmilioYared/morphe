/**
 * Discovering correspondences, on the server: runs read from `discoveries/` (or `KE_DISCOVERIES`),
 * and a run started as a job, since every check loads Mathlib. Each run is two files, its input
 * (`<id>.input.json`) and, once it ends, its record (`<id>.json`).
 */
import { readdir, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

import { isModel } from "@/lib/models";
import { findPython, INGEST, listJobs, spawnRun, type Job } from "@/lib/pipeline";
import { allNodes, readTaught } from "@/lib/taught";
import { checkOf } from "@/lib/taughttypes";
import { countsOf, type Discovery, type DiscoveryHead, type Startable } from "@/lib/discovertypes";

import { REPO } from "./library.ts";

export const DISCOVERIES = process.env.KE_DISCOVERIES || path.join(REPO, "discoveries");
const ID = /^\d{8}-\d{6}-[a-z0-9]{4}$/;
export const MAX_LEAN = 40_000;

export const validId = (id: string) => ID.test(id);

async function json<T>(f: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(f, "utf8")) as T;
  } catch {
    return null;
  }
}

/** Every run, newest first, and whether one is going. */
export async function listDiscoveries(): Promise<{ runs: DiscoveryHead[]; running: { id: string; progress: string | null } | null }> {
  let names: string[] = [];
  try {
    names = await readdir(DISCOVERIES);
  } catch {
    names = [];
  }
  const jobs = await listJobs();
  const live = jobs.filter((j) => j.kind === "discover" && j.state === "running");
  const liveIds = new Set(live.map((j) => path.basename(j.pdf).replace(/\.input\.json$/, "")));
  const runs: DiscoveryHead[] = [];
  for (const n of names.filter((n) => n.endsWith(".input.json"))) {
    const id = n.replace(/\.input\.json$/, "");
    if (!validId(id)) continue;
    const rec = await json<Discovery>(path.join(DISCOVERIES, `${id}.json`));
    if (rec) {
      runs.push({
        id, title: rec.title, started: rec.started, running: false, from: rec.from, counts: countsOf(rec.hypotheses), problems: rec.problems.length, cost_usd: rec.cost_usd,
        kinds: [...new Set(rec.hypotheses.map((h) => h.kind))],
        claims: rec.hypotheses.map((h) => `${h.title} ${h.other}`.slice(0, 300)),
      });
    } else {
      const inp = await json<{ title?: string; started?: string; from?: string }>(path.join(DISCOVERIES, n));
      runs.push({ id, title: inp?.title ?? "A structure", started: inp?.started ?? "", running: liveIds.has(id), from: inp?.from });
    }
  }
  runs.sort((a, b) => b.id.localeCompare(a.id));
  const now = live[0];
  return { runs, running: now ? { id: path.basename(now.pdf).replace(/\.input\.json$/, ""), progress: now.progress } : null };
}

export async function readDiscovery(id: string): Promise<(Discovery & { id: string }) | null> {
  if (!validId(id)) return null;
  const rec = await json<Discovery>(path.join(DISCOVERIES, `${id}.json`));
  return rec ? { ...rec, id } : null;
}

export async function deleteDiscovery(id: string): Promise<boolean> {
  if (!validId(id)) return false;
  const { running } = await listDiscoveries();
  if (running?.id === id) throw new Error("That run is still going.");
  await rm(path.join(DISCOVERIES, `${id}.json`), { force: true });
  await rm(path.join(DISCOVERIES, `${id}.input.json`), { force: true });
  return true;
}

/** The kept nodes a run can start from: those whose Lean was checked or admitted. */
export async function startables(): Promise<Startable[]> {
  const out: Startable[] = [];
  for (const n of allNodes(await readTaught())) {
    const c = checkOf(n);
    if (!c || c.checker !== "lean" || !c.code || (c.status !== "checked" && c.status !== "admitted")) continue;
    out.push({ key: `${n.source}/${n.unit}/${n.seq}/${n.id}`, title: n.title, source: n.source, unit: n.unit, status: c.status, code: c.code });
  }
  return out;
}

/** Start a run. One at a time: each holds Lean and Mathlib in memory for minutes. */
export async function startDiscovery(input: { title?: string; lean?: string; from?: string; model?: string; question?: string }): Promise<{ job: Job; id: string }> {
  const lean = (input.lean ?? "").trim();
  if (!lean) throw new Error("There is no Lean to start from.");
  if (lean.length > MAX_LEAN) throw new Error(`That is more Lean than a run takes (${MAX_LEAN.toLocaleString("en-US")} characters at most).`);
  const model = input.model ?? "local";
  if (!isModel(model)) throw new Error("unknown model");
  const from = input.from && /^(pasted|node:[\w./-]+)$/.test(input.from) ? input.from : "pasted";
  const { running } = await listDiscoveries();
  if (running) throw new Error("A run is already going. Lean checks one at a time.");
  const python = findPython();
  if (!python) throw new Error("No Python found. Create services/ingest/.venv.");
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  const id = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${Math.random().toString(36).slice(2, 6).padEnd(4, "0")}`;
  await mkdir(DISCOVERIES, { recursive: true });
  const inFile = path.join(DISCOVERIES, `${id}.input.json`);
  const title = (input.title ?? "").trim().slice(0, 200) || "A structure";
  const question = (input.question ?? "").trim().slice(0, 1000);
  await writeFile(inFile, JSON.stringify({ title, lean, from, model, question, started: d.toISOString() }, null, 1), "utf8");
  const job = await spawnRun(
    python,
    [path.join(INGEST, "pipeline", "discover.py"), "--input", inFile, "--out", path.join(DISCOVERIES, `${id}.json`), "--model", model],
    inFile,
    DISCOVERIES,
    "discover",
  );
  return { job, id };
}
