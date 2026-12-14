/**
 * A change to MORPHE, asked for from inside it (drafts/rsi/PLAN.md, step 5).
 *
 * The learner says what should be different and points at where. An agent (Claude, through the
 * `claude` CLI, with file tools only: no shell, no web) makes the change in a worktree of its own,
 * a copy of the app on a branch `change/<id>`, so nothing the learner is using moves. Then:
 *
 * - **probe**, when the learner presses it and the change touches the tutor's prompts: the Sandbox
 *   runs the version in use over its set with the candidate's prompts (`KE_HARNESS`), beside the
 *   latest run without them;
 * - **accept**: the change is committed on its branch and merged into the app (the dev server
 *   reloads it); what it changed of the backend (`services/`, `packages/tutor/config/`) is also
 *   committed on `backend` and copied into the main checkout, the way every backend change goes;
 * - **revert**: the worktree and its branch are removed, and nothing else was ever touched.
 *
 * One change at a time. Each is kept as a record in `.agent/changes/<id>.json`, with the agent's
 * steps in `<id>.jsonl`: what was asked, what was done, what it scored, what the learner decided.
 * Those records are what the agent's own harness learns from (step 6): each decision sets a lesson
 * drafting (`reflect`), whose verdict code reads off the probe, and the learner keeps or discards it.
 */
import { execFile, spawn, spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { assemble, lessonText, LIBRARY, type Verdict } from "./agent-harness.ts";
import { REPO } from "./library.ts";
import { CODE_ROOT } from "./repo-view.ts";

const run = promisify(execFile);

export const CHANGES = path.join(CODE_ROOT, ".agent", "changes");
/** The change's own copy of the app, beside the checkout. */
export const WORKTREE = path.resolve(CODE_ROOT, "..", "KW-change");
const BACKEND = path.resolve(CODE_ROOT, "..", "KW-backend");
const BACKEND_PATHS = ["services/", "packages/tutor/config/"];
const HARNESS_DIR = "packages/tutor/config/harness";
/** The models a change may be made with. */
export const AGENT_MODELS = ["sonnet", "opus"] as const;

export type ChangeState = "proposing" | "proposed" | "running" | "ready" | "failed" | "accepted" | "reverted";

/**
 * One of two candidates a change may start from (Harness²'s Propose): its own copy of the app and
 * agent, A the general way and B the narrow way. Each can be measured (Probe); then the learner
 * composes them, or takes one, into the change itself (Compose).
 */
export interface Candidate {
  name: "a" | "b";
  /** What it was asked to be. */
  angle: string;
  dir: string;
  branch: string;
  pid: number | null;
  session: string | null;
  steps: Step[];
  summary: string | null;
  cost_usd: number | null;
  error: string | null;
  done: boolean;
  files: { path: string; added: number; removed: number }[];
  probe: Probe | null;
}

export interface Step {
  /** What the agent did: read, edit, write, find, or said. */
  kind: "read" | "edit" | "write" | "find" | "said" | "asked";
  what: string;
}

export interface Probe {
  job: string;
  set: string;
  /** The set's task, and the measure its score is read by. */
  task?: string;
  metric?: string;
  workflow: string;
  /** The run of the candidate, once it has finished. */
  run?: string;
  overall?: number | null;
  /** The run without the candidate it is compared with: the fresh one run beside it when there was
   *  one, else the latest on record, on the same set and workflow. */
  baseline?: { run: string; overall: number | null; fresh?: boolean } | null;
}

/** A run without the change, started beside its probe on the same set and workflow, so the two are
 *  measured at the same moment by the same judge: one for the change, shared by its candidates. */
export interface FreshBase {
  job: string;
  set: string;
  workflow: string;
}

export interface ChangeRecord {
  id: string;
  prompt: string;
  /** The files the learner pointed at. */
  aim: string[];
  model: string;
  state: ChangeState;
  started: string;
  finished: string | null;
  branch: string;
  /** The commit the change started from. */
  base: string;
  pid: number | null;
  steps: Step[];
  /** The agent's closing words: what it changed and why. */
  summary: string | null;
  cost_usd: number | null;
  error: string | null;
  files: { path: string; added: number; removed: number }[];
  /** It changes the tutor's prompts, so the Sandbox can measure it. */
  probeable: boolean;
  /** Workflow versions the change added (a new `def vN` in workflows/<task>.py), found when it is
   *  accepted; each can then be made the version in use (`useVersion`), and `used` says it was. */
  versions?: { task: string; version: string; used?: string }[];
  probe: Probe | null;
  decided: string | null;
  /** What accepting it committed, where. */
  commits: string[];
  /** The parts of its own harness the agent read (`agent-harness.ts`). */
  reads?: string[];
  /** What the learner said when deciding, for the lesson. */
  why?: string | null;
  /** The lesson this decision leaves, once drafted; kept in the library only if the learner keeps it. */
  lesson?: LessonDraft | null;
  /** Its copies served for preview, before it is accepted: the change's own, or a candidate's. */
  previews?: Partial<Record<PreviewOf, Preview>>;
  /** The run without it started beside a probe (`probeChange(..., fresh)`). */
  fresh?: FreshBase | null;
  /** The two candidates it started from, when it was asked for two (`startChange(..., two)`). */
  candidates?: Candidate[];
  /** How the change itself came from them: "composed" from both, or "took a" / "took b". */
  from?: string | null;
  /** The agent's session, resumed by each refinement (`refineChange`). */
  session?: string | null;
  /** How many times the agent has been run on this change: the first ask and each refinement. */
  rounds?: number;
  /** The checks the machine ran on the change's copy before the decision (`checkChange`). */
  checks?: Check[];
  checking?: boolean;
}

export interface Check {
  name: string;
  ok: boolean;
  /** The last lines it printed. */
  tail: string;
  at: string;
}

export interface LessonDraft {
  state: "reflecting" | "drafted" | "kept" | "discarded" | "failed";
  verdict: Verdict;
  title?: string;
  text?: string;
  cost_usd?: number | null;
  pid?: number | null;
  /** In the library, once kept. */
  file?: string;
  error?: string;
}

const ID = /^[a-z0-9-]{6,40}$/;
const file = (id: string) => path.join(CHANGES, `${id}.json`);
const log = (id: string) => path.join(CHANGES, `${id}.jsonl`);

/** Written whole or not at all (a temporary file renamed over it), so a read never sees half a record. */
function save(r: ChangeRecord): void {
  mkdirSync(CHANGES, { recursive: true });
  const tmp = `${file(r.id)}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(r, null, 1), "utf8");
  renameSync(tmp, file(r.id));
}

/**
 * Git, one call at a time: the panel and the diff tab both poll, and two `git add` at once in the
 * change's worktree collide on its index lock.
 */
let queue: Promise<unknown> = Promise.resolve();
function git(cwd: string, ...args: string[]): Promise<string> {
  const next = queue.then(async () => (await run("git", args, { cwd, maxBuffer: 32 * 1024 * 1024 })).stdout);
  queue = next.catch(() => undefined);
  return next;
}

/** The `claude` executable: `KE_CLAUDE` (or `node:<script>`, a stand-in for tests), else the first `claude.exe` (or `claude`) on the path. */
function findClaude(): string | null {
  if (process.env.KE_CLAUDE) return process.env.KE_CLAUDE;
  const r = spawnSync(process.platform === "win32" ? "where" : "which", ["claude"], { encoding: "utf8" });
  const found = (r.stdout ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return found.find((f) => f.toLowerCase().endsWith(".exe")) ?? (process.platform === "win32" ? null : found[0] ?? null);
}

function alive(pid: number | null): boolean {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}


// ------------------------------------------------------------------ reading the agent's log

/** The agent's steps, closing words and cost, from its stream of events. */
export function readLog(text: string): { steps: Step[]; summary: string | null; cost: number | null; error: string | null; done: boolean; results: number; session: string | null } {
  const steps: Step[] = [];
  let summary: string | null = null;
  let cost: number | null = null;
  let error: string | null = null;
  let done = false;
  let results = 0;
  let session: string | null = null;
  const rel = (p: unknown) => String(p ?? "").replace(/\\/g, "/").replace(/^.*?KW-change\//i, "");
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim().startsWith("{")) continue;
    let ev: { type?: string; message?: { content?: unknown[] }; result?: string; total_cost_usd?: number; is_error?: boolean; subtype?: string; session_id?: string; text?: string };
    try {
      ev = JSON.parse(line);
    } catch {
      continue;
    }
    if (ev.session_id) session = ev.session_id;
    if (ev.type === "learner" && ev.text) {
      // A refinement: the learner's words, written into the log before the agent resumes.
      steps.push({ kind: "asked", what: ev.text.slice(0, 600) });
      error = null;
      continue;
    }
    if (ev.type === "assistant" && Array.isArray(ev.message?.content)) {
      for (const c of ev.message!.content as { type: string; name?: string; text?: string; input?: Record<string, unknown> }[]) {
        if (c.type === "tool_use") {
          const i = c.input ?? {};
          if (c.name === "Read") steps.push({ kind: "read", what: rel(i.file_path) });
          else if (c.name === "Edit" || c.name === "MultiEdit") steps.push({ kind: "edit", what: rel(i.file_path) });
          else if (c.name === "Write") steps.push({ kind: "write", what: rel(i.file_path) });
          else if (c.name === "Glob" || c.name === "Grep") steps.push({ kind: "find", what: String(i.pattern ?? "") });
        } else if (c.type === "text" && c.text?.trim()) {
          steps.push({ kind: "said", what: c.text.trim().slice(0, 600) });
        }
      }
    } else if (ev.type === "result") {
      done = true;
      results += 1;
      summary = ev.result?.trim() || null;
      // Each round reports its own cost: the change's is their sum.
      if (typeof ev.total_cost_usd === "number") cost = (cost ?? 0) + ev.total_cost_usd;
      if (ev.is_error) error = ev.subtype ?? "the agent stopped with an error";
    }
  }
  return { steps, summary, cost, error, done, results, session };
}

// ------------------------------------------------------------------ the change's diff

/** Every file the change touched, new ones included, with lines added and removed. */
async function changedFiles(dir: string = WORKTREE): Promise<ChangeRecord["files"]> {
  await git(dir, "add", "-A", "--intent-to-add");
  const out = await git(dir, "diff", "HEAD", "--numstat");
  return out
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => {
      const [a, r, ...p] = l.split("\t");
      return { path: p.join("\t"), added: Number(a) || 0, removed: Number(r) || 0 };
    });
}

/** The change as a unified diff, one entry a file. */
export async function changeDiff(dir: string = WORKTREE): Promise<{ path: string; patch: string }[]> {
  if (!existsSync(dir)) return [];
  await git(dir, "add", "-A", "--intent-to-add");
  const out = await git(dir, "diff", "HEAD");
  return out
    .split(/^(?=diff --git )/m)
    .filter((c) => c.startsWith("diff --git"))
    .map((c) => ({ path: /^diff --git a\/(.+?) b\//.exec(c)?.[1] ?? "", patch: c }));
}

// ------------------------------------------------------------------ the record, brought up to date

async function finish(r: ChangeRecord): Promise<ChangeRecord> {
  if (r.state !== "running") return r;
  const text = existsSync(log(r.id)) ? readFileSync(log(r.id), "utf8") : "";
  const got = readLog(text);
  r.steps = got.steps;
  r.session = got.session ?? r.session ?? null;
  const rounds = r.rounds ?? 1;
  if (got.results < rounds && alive(r.pid)) {
    save(r);
    return r;
  }
  r.summary = got.summary;
  r.cost_usd = got.cost;
  r.finished = new Date().toISOString();
  try {
    r.files = await changedFiles();
  } catch (e) {
    r.error = `could not read the change: ${e instanceof Error ? e.message : e}`;
  }
  // Anything the Sandbox runs can be measured: the pipeline's code and workflows, and its prompts.
  r.probeable = r.files.some((f) => f.path.startsWith("services/ingest/pipeline/") || f.path.startsWith("packages/tutor/config/"));
  if (got.error || (!got.done && !r.files.length)) {
    r.state = "failed";
    r.error = got.error ?? "the agent stopped before it finished";
  } else r.state = r.files.length ? "ready" : "failed";
  if (r.state === "failed" && !r.error) r.error = "the agent changed nothing";
  save(r);
  return r;
}

export async function readChange(id: string): Promise<ChangeRecord | null> {
  if (!ID.test(id) || !existsSync(file(id))) return null;
  let r: ChangeRecord;
  try {
    r = JSON.parse(readFileSync(file(id), "utf8")) as ChangeRecord;
  } catch {
    return null;
  }
  return reflected(await finish(await proposed(r)));
}

/** Every change asked for, newest first. */
export async function listChanges(): Promise<ChangeRecord[]> {
  const names = (await readdir(CHANGES).catch(() => [])).filter((n) => n.endsWith(".json")).sort().reverse();
  const out: ChangeRecord[] = [];
  for (const n of names) {
    const r = await readChange(n.slice(0, -5));
    if (r) out.push(r);
  }
  return out;
}

/** The change still open (running or waiting for the learner), if any. */
export async function openChange(): Promise<ChangeRecord | null> {
  return (await listChanges()).find((r) => ["proposing", "proposed", "running", "ready"].includes(r.state)) ?? null;
}

// ------------------------------------------------------------------ starting one

export async function startChange(prompt: string, aim: string[], model: string, two = false): Promise<ChangeRecord> {
  if (!prompt.trim()) throw new Error("say what should change");
  if (!(AGENT_MODELS as readonly string[]).includes(model)) throw new Error("unknown model");
  if (await openChange()) throw new Error("A change is already open: accept or revert it first.");
  const claude = findClaude();
  if (!claude) throw new Error("No claude executable found (set KE_CLAUDE).");

  const now = new Date();
  const id = `${now.toISOString().slice(0, 19).replace(/[-:T]/g, "").slice(0, 12)}-${Math.random().toString(36).slice(2, 6)}`;
  const branch = `change/${id}`;
  if (existsSync(WORKTREE)) {
    // A worktree left by a change that never finished cleanly.
    await git(CODE_ROOT, "worktree", "remove", "--force", WORKTREE).catch(() => undefined);
  }
  const base = (await git(CODE_ROOT, "rev-parse", "HEAD")).trim();
  await git(CODE_ROOT, "worktree", "add", "-b", branch, WORKTREE, base);

  const task = [
    `The learner asks: ${prompt.trim()}`,
    aim.length ? `They pointed at:\n${aim.map((a) => `- ${a}`).join("\n")}` : "They did not point at anything; find where this lives.",
    "Read what you need, make the change in this copy of the app, then say in two to four sentences what you changed, why, and what should be measured to know it helped.",
  ].join("\n\n");

  mkdirSync(CHANGES, { recursive: true });
  const harness = await assemble(prompt, aim);
  const r0 = (): ChangeRecord => ({
    id, prompt: prompt.trim(), aim, model, state: "running", started: now.toISOString(), finished: null, branch, base,
    pid: null, steps: [], summary: null, cost_usd: null, error: null, files: [], probeable: false,
    probe: null, decided: null, commits: [], reads: harness.reads, why: null, lesson: null, rounds: 1, session: null,
  });
  if (two) return propose(r0(), claude, harness, task);
  const child = runAgent(claude, model, harness.text, task, id, null);

  const r: ChangeRecord = { ...r0(), pid: child.pid ?? null };
  save(r);
  return r;
}

// ------------------------------------------------------------------ the learner's decisions

/** Measure the candidate: the Sandbox runs the tutor in use over `set`, reading the change's prompts. */
export async function probeChange(id: string, set: string, workflow: string, fresh = true): Promise<ChangeRecord> {
  const r = await readChange(id);
  if (!r || r.state !== "ready") throw new Error("no change waiting to be measured");
  if (!r.probeable) throw new Error("this change touches nothing the Sandbox runs (the pipeline or its prompts)");
  const { readInUse, readListing, RUNS, SETS, startSandbox } = await import("./sandbox.ts");
  const listing = await readListing();
  const s = listing.sets.find((x) => x.name === set);
  if (!s) throw new Error(`no such set: ${set}`);
  const task = s.task;
  // "in use": the version the app runs for the set's task, as active.json names it (the tutor's
  // crux-first one for the tutor); "crux" is kept as a name for that.
  if (workflow === "in use" || workflow === "crux") {
    const names = await readInUse();
    workflow = (task === "tutor" ? names["tutor.crux"] : undefined) ?? names[task] ?? listing.workflows[task]?.active ?? "v1";
  }
  // The change's own copy of the pipeline (its code, workflows and prompts) over the shared sets,
  // into the shared runs, its run named after the change.
  const job = await startSandbox(
    set,
    "sonnet",
    workflow,
    {
      KE_HARNESS: path.join(WORKTREE, HARNESS_DIR),
      KE_CANDIDATE: r.id,
      KE_SANDBOX_SETS: SETS,
      KE_SANDBOX_RUNS: RUNS,
    },
    path.join(WORKTREE, "services", "ingest", "pipeline"),
    fresh,
  );
  r.probe = { job: job.id, set, task, metric: listing.tasks[task]?.metrics?.[0]?.key ?? "overall", workflow };
  if (fresh) await startFreshBase(r, set, workflow);
  save(r);
  return r;
}

/** The run without the change, beside its probe: this checkout's own pipeline and prompts, named
 *  after the change with `-base`. Started once a set and workflow; a second probe on them shares it. */
async function startFreshBase(r: ChangeRecord, set: string, workflow: string): Promise<void> {
  if (r.fresh && r.fresh.set === set && r.fresh.workflow === workflow) return;
  const { RUNS, SETS, startSandbox } = await import("./sandbox.ts");
  const job = await startSandbox(
    set,
    "sonnet",
    workflow,
    { KE_HARNESS: path.join(CODE_ROOT, HARNESS_DIR), KE_CANDIDATE: `${r.id}-base`, KE_SANDBOX_SETS: SETS, KE_SANDBOX_RUNS: RUNS },
    path.join(CODE_ROOT, "services", "ingest", "pipeline"),
    true,
  );
  r.fresh = { job: job.id, set, workflow };
}

/**
 * What a probe is compared with: the fresh run beside it once it has finished; nothing yet while it
 * runs (`undefined`, so the result waits for it); else, when there was none or it failed, the
 * latest run on record without any change.
 */
async function baselineFor(
  r: ChangeRecord,
  p: Probe,
  listing: Awaited<ReturnType<typeof import("./sandbox.ts").readListing>>,
): Promise<Probe["baseline"] | undefined> {
  const key = p.metric ?? "overall";
  if (r.fresh && r.fresh.set === p.set && r.fresh.workflow === p.workflow) {
    const mine = listing.runs.find((x) => x.id.endsWith(`-${r.id}-base`));
    if (mine) return { run: mine.id, overall: (mine.summary[key] as number | undefined) ?? null, fresh: true };
    const { listJobs } = await import("./pipeline.ts");
    const job = (await listJobs()).find((j) => j.id === r.fresh!.job);
    if (job && job.state === "running") return undefined;
  }
  const base = listing.runs.find((x) => x.set === p.set && x.workflow === `${p.task ?? "tutor"}@${p.workflow}` && !/-\d{12}-[a-z0-9]{4}(-[ab]|-base)?$/.test(x.id));
  return base ? { run: base.id, overall: (base.summary[key] as number | undefined) ?? null } : null;
}

/** The probe's run and its baseline, once the run has finished. */
export async function probeResult(r: ChangeRecord): Promise<ChangeRecord> {
  if (!r.probe || r.probe.run) return r;
  const { readListing } = await import("./sandbox.ts");
  const listing = await readListing();
  const flow = `${r.probe.task ?? "tutor"}@${r.probe.workflow}`;
  const key = r.probe.metric ?? "overall";
  const mine = listing.runs.find((x) => x.id.endsWith(`-${r.id}`));
  if (!mine) return r;
  void flow;
  const baseline = await baselineFor(r, r.probe, listing);
  if (baseline === undefined) return r;
  r.probe.run = mine.id;
  r.probe.overall = (mine.summary[key] as number | undefined) ?? null;
  r.probe.baseline = baseline;
  save(r);
  return r;
}

async function removeWorktree(r: ChangeRecord): Promise<void> {
  stopPreviews(r);
  // Never let a borrowed node_modules link reach `worktree remove`.
  unlinkModules();
  for (const c of r.candidates ?? []) unlinkIn(c.dir);
  await git(CODE_ROOT, "worktree", "remove", "--force", WORKTREE).catch(() => undefined);
  await git(CODE_ROOT, "branch", "-D", r.branch).catch(() => undefined);
  for (const c of r.candidates ?? []) {
    await git(CODE_ROOT, "worktree", "remove", "--force", c.dir).catch(() => undefined);
    await git(CODE_ROOT, "branch", "-D", c.branch).catch(() => undefined);
  }
}

export async function revertChange(id: string, why = ""): Promise<ChangeRecord> {
  const r = await readChange(id);
  if (!r || !["ready", "failed", "running", "proposing", "proposed"].includes(r.state)) throw new Error("no open change to revert");
  for (const c of r.candidates ?? []) {
    if (!c.done && alive(c.pid)) {
      try {
        process.kill(c.pid!);
      } catch {
        /* Already gone. */
      }
    }
  }
  if (r.state === "running" && alive(r.pid)) {
    try {
      process.kill(r.pid!);
    } catch {
      /* Already gone. */
    }
  }
  const diff = await diffText();
  await removeWorktree(r);
  r.state = "reverted";
  r.decided = new Date().toISOString();
  r.finished ??= r.decided;
  r.why = why.trim() || null;
  save(r);
  if (r.files.length) reflect(r, diff);
  return r;
}

export async function acceptChange(id: string, why = ""): Promise<ChangeRecord> {
  const r = await readChange(id);
  if (!r || r.state !== "ready") throw new Error("no change waiting to be accepted");
  const diff = await diffText();
  const subject = `change: ${r.prompt.split("\n")[0].slice(0, 60)}`;
  const body = `${r.prompt}\n\n${r.summary ?? ""}\n\nAsked for and accepted from inside MORPHE (change ${r.id}, made by ${r.model}).`;

  // The workflow versions it adds: a `def vN` its copy has that the base did not.
  r.versions = await addedVersions(r);

  // 1. The change, on its own branch, merged into the app the learner is running.
  await git(WORKTREE, "add", "-A");
  await git(WORKTREE, "commit", "-q", "-m", subject, "-m", body);
  const head = (await git(CODE_ROOT, "rev-parse", "HEAD")).trim();
  if (head === r.base) await git(CODE_ROOT, "merge", "--ff-only", r.branch);
  else await git(CODE_ROOT, "cherry-pick", r.branch);
  r.commits.push(`app: ${(await git(CODE_ROOT, "rev-parse", "--short", "HEAD")).trim()}`);

  // 2. What it changed of the backend: on `backend` first, then copied into the main checkout.
  const back = r.files.map((f) => f.path).filter((p) => BACKEND_PATHS.some((b) => p.startsWith(b)));
  if (back.length && existsSync(BACKEND)) {
    const patch = await git(WORKTREE, "diff", "HEAD~1", "HEAD", "--", ...back);
    const tmp = path.join(CHANGES, `${r.id}.backend.patch`);
    writeFileSync(tmp, patch, "utf8");
    await git(BACKEND, "apply", "--whitespace=nowarn", tmp);
    await git(BACKEND, "add", "--", ...back);
    await git(BACKEND, "commit", "-q", "-m", subject, "-m", body, "--", ...back);
    const b = (await git(BACKEND, "rev-parse", "--short", "HEAD")).trim();
    r.commits.push(`backend: ${b}`);
    if (path.resolve(REPO) !== path.resolve(CODE_ROOT) && existsSync(REPO)) {
      await git(REPO, "checkout", "backend", "--", "services", "packages/tutor/config");
      await git(REPO, "commit", "-q", "-m", `web: the backend from backend (${b}: ${subject})`, "--", "services", "packages/tutor/config");
      r.commits.push(`main checkout: ${(await git(REPO, "rev-parse", "--short", "HEAD")).trim()}`);
    }
  }

  await removeWorktree(r);
  r.state = "accepted";
  r.decided = new Date().toISOString();
  r.why = why.trim() || null;
  save(r);
  reflect(r, diff);
  return r;
}

/** The text of a file as the change has it, for reading beside the diff. */
export async function changedText(rel: string): Promise<string | null> {
  const p = path.resolve(WORKTREE, rel);
  if (path.relative(WORKTREE, p).startsWith("..")) return null;
  return readFile(p, "utf8").catch(() => null);
}

// ------------------------------------------------------------------ the lesson a decision leaves

const reflectOut = (id: string) => path.join(CHANGES, `${id}.reflect.json`);

async function diffText(): Promise<string> {
  try {
    return (await changeDiff()).map((d) => d.patch).join("").slice(0, 6000);
  } catch {
    return "";
  }
}

/**
 * How the change went, by its measurement alone: better or worse than the run without it by more
 * than a hundredth, or neither; confounded when there was nothing to compare with; unmeasured when
 * it was never probed. Code decides this, never the model writing the lesson.
 */
export function verdictOf(r: Pick<ChangeRecord, "probe">): Verdict {
  const p = r.probe;
  if (!p?.run) return "unmeasured";
  if (typeof p.overall !== "number" || typeof p.baseline?.overall !== "number") return "confounded";
  const d = p.overall - p.baseline.overall;
  return d > 0.01 ? "helped" : d < -0.01 ? "hurt" : "no effect";
}

const REFLECT = `You keep the library of an agent that changes a learning app, MORPHE, when the learner using it
asks. Write the lesson of one change, for the agent to read before it makes a similar change.

Answer in plain text: the first line a title of at most ten words; then two to four sentences on
what worked or did not, and what to do next time. Say only what the facts below support. Do not
invent scores, reasons or files. If the learner reverted it and gave no reason, say the reason is
unknown rather than guessing.`;

/** Sets the lesson drafting, in the background, on Claude Haiku: a few tenths of a cent. */
function reflect(r: ChangeRecord, diff: string): void {
  const verdict = verdictOf(r);
  const claude = findClaude();
  if (!claude) {
    r.lesson = { state: "failed", verdict, error: "no claude executable" };
    save(r);
    return;
  }
  const p = r.probe;
  const measured =
    verdict === "unmeasured"
      ? "It was not measured."
      : `Measured in the Sandbox (${p?.task ?? "tutor"} ${p?.workflow} on ${p?.set}): ${p?.metric ?? "overall"} ${p?.baseline?.overall ?? "unknown"} without it, ${p?.overall ?? "unknown"} with it${p?.baseline?.fresh ? " (both run at the same moment)" : " (against the latest run on record, which may be days older)"}. Verdict: ${verdict}.`;
  // A change that started from two candidates: what each was, what it did, how it scored, and which
  // the learner took. The lesson is about that choice as much as about the change.
  const cands = r.candidates?.length
    ? [
        `It started from two candidates, and the learner ${r.from === "composed" ? "had a third run compose the change from both" : r.from ? `${r.from.replace("took", "took candidate")} as it was` : "chose between them"}:`,
        ...r.candidates.map((c) => {
          const score = c.probe?.run ? `measured ${c.probe.metric} ${c.probe.baseline?.overall ?? "unknown"} → ${c.probe.overall ?? "unknown"} on ${c.probe.set}` : "not measured";
          return `- ${c.name.toUpperCase()} (${c.angle}) changed ${c.files.map((f) => f.path).join(", ") || "nothing"}, ${score}, $${(c.cost_usd ?? 0).toFixed(2)}. It said: ${(c.summary ?? "(nothing)").slice(0, 700)}`;
        }),
      ].join("\n")
    : "";
  // What the learner asked for after the first round, in their words.
  const asked = r.steps.filter((s) => s.kind === "asked").map((s) => `- ${s.what}`);
  const rounds = (r.rounds ?? 1) > 1 ? `It took ${r.rounds} rounds. After the first, the learner asked:\n${asked.join("\n")}` : "";
  const facts = [
    `The learner asked: ${r.prompt}`,
    r.aim.length ? `Aimed at: ${r.aim.join(", ")}` : "",
    `What the agent said it did: ${r.summary ?? "(nothing)"}`,
    `Files changed: ${r.files.map((f) => `${f.path} (+${f.added} -${f.removed})`).join(", ")}`,
    measured,
    cands,
    rounds,
    r.checks?.length
      ? `The machine ran checks on the change's copy before the decision (the agent itself cannot run anything): ${r.checks.map((c) => `${c.name} ${c.ok ? "passed" : "failed"}`).join("; ")}.`
      : "No checks were run on it before the decision.",
    `The learner ${r.state}ed it${r.why ? `, saying: ${r.why}` : ", without saying why"}.`,
    diff ? `The diff (cut at 6000 characters):\n${diff}` : "",
  ].filter(Boolean).join("\n\n");

  const [exe, pre] = claude.startsWith("node:") ? [process.execPath, [claude.slice(5)]] : [claude, []];
  const out = openSync(reflectOut(r.id), "w");
  const child = spawn(
    exe,
    [...pre, "-p", "--model", "haiku", "--output-format", "json", "--append-system-prompt", REFLECT,
      "--disallowedTools", "Bash", "Read", "Edit", "MultiEdit", "Write", "Glob", "Grep", "WebFetch", "WebSearch", "Task", "NotebookEdit"],
    // Outside the repository, so it reads no CLAUDE.md: only these facts.
    { cwd: tmpdir(), detached: true, stdio: ["pipe", out, out], env: { ...process.env } },
  );
  child.stdin?.end(facts);
  child.unref();
  r.lesson = { state: "reflecting", verdict, pid: child.pid ?? null };
  save(r);
}

/** The lesson's draft, read once the reflection has answered. */
async function reflected(r: ChangeRecord): Promise<ChangeRecord> {
  if (r.lesson?.state !== "reflecting") return r;
  const raw = existsSync(reflectOut(r.id)) ? readFileSync(reflectOut(r.id), "utf8").trim() : "";
  let got: { result?: string; total_cost_usd?: number; is_error?: boolean } | null = null;
  try {
    got = raw ? JSON.parse(raw.slice(raw.indexOf("{"))) : null;
  } catch {
    got = null;
  }
  if (got && !got.is_error && got.result?.trim()) {
    const [title, ...rest] = got.result.trim().split("\n");
    r.lesson = { ...r.lesson, state: "drafted", title: title.replace(/^#+\s*|[*_]/g, "").trim().slice(0, 90), text: rest.join("\n").trim(), cost_usd: got.total_cost_usd ?? null };
    save(r);
  } else if (got?.is_error || (!alive(r.lesson.pid ?? null) && raw)) {
    r.lesson = { ...r.lesson, state: "failed", error: "the reflection did not answer" };
    save(r);
  }
  return r;
}

/** Keeps a drafted lesson in the library, committed, so every later change near it reads it. */
export async function keepLesson(id: string, title?: string, text?: string): Promise<ChangeRecord> {
  const r = await readChange(id);
  if (!r?.lesson || r.lesson.state !== "drafted") throw new Error("no lesson waiting to be kept");
  const date = (r.decided ?? new Date().toISOString()).slice(0, 10);
  const name = `${date}-${r.id}.md`;
  const lesson = {
    title: (title ?? r.lesson.title ?? "").trim() || r.prompt.slice(0, 60),
    change: r.id,
    asked: r.prompt,
    files: r.files.map((f) => f.path),
    verdict: r.lesson.verdict,
    decided: r.state === "reverted" ? ("reverted" as const) : ("accepted" as const),
    date,
    from: r.candidates?.length ? `${r.from ?? "chose"} from A (the general way) and B (the narrow way)` : undefined,
    text: (text ?? r.lesson.text ?? "").trim(),
  };
  mkdirSync(LIBRARY, { recursive: true });
  writeFileSync(path.join(LIBRARY, name), lessonText(lesson), "utf8");
  const index = path.join(LIBRARY, "INDEX.md");
  const line = `- [${lesson.title}](${name}) — ${lesson.decided}, ${lesson.verdict}\n`;
  writeFileSync(index, (existsSync(index) ? readFileSync(index, "utf8").replace(/\s*$/, "\n\n") : "") + line, "utf8");
  await git(CODE_ROOT, "add", "--", ".agent/library");
  await git(CODE_ROOT, "commit", "-q", "-m", `agent: a lesson kept, ${lesson.title.slice(0, 50)}`, "--", ".agent/library");
  r.lesson = { ...r.lesson, state: "kept", file: `.agent/library/${name}`, title: lesson.title, text: lesson.text };
  save(r);
  return r;
}

export async function discardLesson(id: string): Promise<ChangeRecord> {
  const r = await readChange(id);
  if (!r?.lesson || (r.lesson.state !== "drafted" && r.lesson.state !== "failed")) throw new Error("no lesson waiting");
  r.lesson = { ...r.lesson, state: "discarded" };
  save(r);
  return r;
}

// ------------------------------------------------------------------ checks the machine runs on a change

const MODULES = path.join(WORKTREE, "apps", "web", "node_modules");

/** Removes the borrowed node_modules link from the change's copy, if it is there. Only ever a link. */
function unlinkModules(): void {
  try {
    if (lstatSync(MODULES).isSymbolicLink()) unlinkSync(MODULES);
  } catch {
    /* Not there. */
  }
}

async function step(name: string, cmd: string, args: string[], cwd: string, timeout: number): Promise<Check> {
  try {
    const { stdout, stderr } = await run(cmd, args, { cwd, timeout, maxBuffer: 64 * 1024 * 1024 });
    return { name, ok: true, tail: `${stdout}${stderr}`.trim().split(/\r?\n/).slice(-3).join("\n"), at: new Date().toISOString() };
  } catch (e) {
    const x = e as { stdout?: string; stderr?: string; message?: string };
    const out = `${x.stdout ?? ""}${x.stderr ?? ""}`.trim() || x.message || String(e);
    return { name, ok: false, tail: out.split(/\r?\n/).filter((l) => /error|fail|Error|not ok/.test(l)).slice(0, 6).join("\n") || out.split(/\r?\n/).slice(-6).join("\n"), at: new Date().toISOString() };
  }
}

/**
 * The checks the agent cannot run (it has no shell), run by the machine on the change's copy when
 * the learner presses for them: every changed Python file compiles, the prompt and Sandbox tests,
 * and for the web app its typecheck and tests, with the app's node_modules lent through a link that
 * is removed afterwards. Local and free. Kept on the record, so the decision and its lesson see them.
 */
export async function checkChange(id: string): Promise<ChangeRecord> {
  const r = await readChange(id);
  if (!r || r.state !== "ready") throw new Error("no change waiting to be checked");
  if (r.checking) throw new Error("its checks are already running");
  r.checking = true;
  r.checks = [];
  save(r);
  void (async () => {
    const checks: Check[] = [];
    const { findPython } = await import("./pipeline.ts");
    const python = findPython();
    const ingest = path.join(WORKTREE, "services", "ingest");
    const py = r.files.map((f) => f.path).filter((p) => p.endsWith(".py"));
    if (python && py.length) {
      checks.push(await step("Python compiles", python, ["-m", "py_compile", ...py.map((p) => path.join(WORKTREE, p))], WORKTREE, 60_000));
      for (const t of ["test_prompts.py", "test_sandbox.py"]) checks.push(await step(t, python, [path.join("tests", t)], ingest, 300_000));
    }
    if (r.files.some((f) => f.path.startsWith("apps/web/"))) {
      lendModules(WORKTREE);
      try {
        const web = path.join(WORKTREE, "apps", "web");
        checks.push(await step("typecheck", process.execPath, [path.join(web, "node_modules", "typescript", "bin", "tsc"), "--noEmit"], web, 600_000));
        checks.push(await step("web tests", process.execPath, ["--experimental-strip-types", "scripts/test.ts"], web, 600_000));
      } finally {
        // A preview of the change still runs on the borrowed modules: leave its link.
        if (!alive((await readChange(id))?.previews?.change?.pid ?? null)) unlinkModules();
      }
    }
    const now = (await readChange(id)) ?? r;
    now.checks = checks;
    now.checking = false;
    save(now);
  })().catch((e) => {
    r.checking = false;
    r.checks = [{ name: "the checks", ok: false, tail: String(e), at: new Date().toISOString() }];
    save(r);
  });
  return r;
}

// ------------------------------------------------------------------ the agent, run and resumed

/** Runs the agent in the change's copy, appending its stream to the change's log; `session` resumes it. */
function runAgent(claude: string, model: string, system: string, task: string, id: string, session: string | null, cwd: string = WORKTREE, logPath: string = log(id)) {
  const out = openSync(logPath, "a");
  // `node:<script>` stands a script in for the CLI, for testing the mechanics without a model.
  const [exe, pre] = claude.startsWith("node:") ? [process.execPath, [claude.slice(5)]] : [claude, []];
  const child = spawn(
    exe,
    [
      ...pre,
      "-p",
      ...(session ? ["--resume", session] : []),
      "--model", model,
      "--output-format", "stream-json",
      "--verbose",
      "--permission-mode", "acceptEdits",
      "--allowedTools", "Read", "Edit", "MultiEdit", "Write", "Glob", "Grep",
      "--disallowedTools", "Bash", "WebFetch", "WebSearch", "Task", "NotebookEdit",
      "--append-system-prompt", system,
    ],
    { cwd, detached: true, stdio: ["pipe", out, out], env: { ...process.env } },
  );
  child.stdin?.end(task);
  child.unref();
  return child;
}

/**
 * A change refined in conversation: the learner's words to the same agent, which resumes its session
 * in the same copy of the app and changes it further. The diff, the summary and the cost cover every
 * round; checks and a probe run before are cleared, since the change they measured has moved.
 */
export async function refineChange(id: string, words: string): Promise<ChangeRecord> {
  const r = await readChange(id);
  if (!r || r.state !== "ready") throw new Error("no change waiting to be refined");
  if (!words.trim()) throw new Error("say what to change");
  if (!r.session) throw new Error("this change's agent left no session to resume");
  const claude = findClaude();
  if (!claude) throw new Error("No claude executable found (set KE_CLAUDE).");
  // The learner's words go into the log first, so the steps read as a conversation.
  writeFileSync(log(id), JSON.stringify({ type: "learner", text: words.trim() }) + "\n", { flag: "a" });
  const harness = await assemble(`${r.prompt}\n${words}`, r.aim);
  const task = `The learner read your change and asks: ${words.trim()}\n\nChange this copy of the app further, then say again in two to four sentences what the change now does as a whole.`;
  const child = runAgent(claude, r.model, harness.text, task, id, r.session);
  r.state = "running";
  r.pid = child.pid ?? null;
  r.rounds = (r.rounds ?? 1) + 1;
  r.finished = null;
  r.checks = [];
  r.checking = false;
  r.probe = null;
  save(r);
  return r;
}

// ------------------------------------------------------------------ two candidates (Harness²: Propose, Probe, Compose)

const ANGLES: Record<"a" | "b", string> = {
  a: "Make it the general way: a rule that would hold for every source, unit or case like this one, stated once where such rules live.",
  b: "Make it the narrow way: the smallest change that fixes exactly the case the learner describes, touching as little as you can.",
};

const candLog = (id: string, name: string) => path.join(CHANGES, `${id}.${name}.jsonl`);

/** Two agents, each in its own copy, A general and B narrow; the change's own copy waits for Compose. */
async function propose(r: ChangeRecord, claude: string, harness: { text: string }, task: string): Promise<ChangeRecord> {
  r.candidates = [];
  for (const name of ["a", "b"] as const) {
    const dir = path.resolve(CODE_ROOT, "..", `KW-change-${name}`);
    const branch = `${r.branch}-${name}`;
    if (existsSync(dir)) await git(CODE_ROOT, "worktree", "remove", "--force", dir).catch(() => undefined);
    await git(CODE_ROOT, "worktree", "add", "-b", branch, dir, r.base);
    const child = runAgent(claude, r.model, harness.text, `${task}\n\n${ANGLES[name]}`, r.id, null, dir, candLog(r.id, name));
    r.candidates.push({
      name, angle: ANGLES[name], dir, branch, pid: child.pid ?? null, session: null, steps: [], summary: null,
      cost_usd: null, error: null, done: false, files: [], probe: null,
    });
  }
  r.state = "proposing";
  save(r);
  return r;
}

/** The candidates brought up to date; when both are done the change waits for the learner. */
async function proposed(r: ChangeRecord): Promise<ChangeRecord> {
  if (r.state !== "proposing" || !r.candidates) return r;
  for (const c of r.candidates) {
    if (c.done) continue;
    const got = readLog(existsSync(candLog(r.id, c.name)) ? readFileSync(candLog(r.id, c.name), "utf8") : "");
    c.steps = got.steps;
    c.session = got.session;
    if (got.results < 1 && alive(c.pid)) continue;
    c.done = true;
    c.summary = got.summary;
    c.cost_usd = got.cost;
    c.error = got.error;
    c.files = await changedFiles(c.dir).catch(() => []);
  }
  if (r.candidates.every((c) => c.done)) {
    r.state = r.candidates.some((c) => c.files.length) ? "proposed" : "failed";
    if (r.state === "failed") r.error = "neither candidate changed anything";
    r.cost_usd = r.candidates.reduce((n, c) => n + (c.cost_usd ?? 0), 0);
  }
  save(r);
  return r;
}

/** Measure one candidate: the Sandbox runs its own copy over a set, beside the latest run without it. */
export async function probeCandidate(id: string, name: string, set: string, fresh = true): Promise<ChangeRecord> {
  const r = await readChange(id);
  const c = r?.candidates?.find((x) => x.name === name);
  if (!r || r.state !== "proposed" || !c) throw new Error("no candidate waiting to be measured");
  const { readInUse, readListing, RUNS, SETS, startSandbox } = await import("./sandbox.ts");
  const listing = await readListing();
  const s = listing.sets.find((x) => x.name === set);
  if (!s) throw new Error(`no such set: ${set}`);
  const names = await readInUse();
  const workflow = (s.task === "tutor" ? names["tutor.crux"] : undefined) ?? names[s.task] ?? listing.workflows[s.task]?.active ?? "v1";
  const job = await startSandbox(set, "sonnet", workflow, {
    KE_HARNESS: path.join(c.dir, HARNESS_DIR),
    KE_CANDIDATE: `${r.id}-${c.name}`,
    KE_SANDBOX_SETS: SETS,
    KE_SANDBOX_RUNS: RUNS,
  }, path.join(c.dir, "services", "ingest", "pipeline"), fresh);
  c.probe = { job: job.id, set, task: s.task, metric: listing.tasks[s.task]?.metrics?.[0]?.key ?? "overall", workflow };
  if (fresh) await startFreshBase(r, set, workflow);
  save(r);
  return r;
}

/** Each candidate's probe and its baseline, once its run has finished. */
export async function candidateResults(r: ChangeRecord): Promise<ChangeRecord> {
  const waiting = (r.candidates ?? []).filter((c) => c.probe && !c.probe.run);
  if (!waiting.length) return r;
  const { readListing } = await import("./sandbox.ts");
  const listing = await readListing();
  for (const c of waiting) {
    const p = c.probe!;
    const mine = listing.runs.find((x) => x.id.endsWith(`-${r.id}-${c.name}`));
    if (!mine) continue;
    const key = p.metric ?? "overall";
    const baseline = await baselineFor(r, p, listing);
    if (baseline === undefined) continue;
    p.run = mine.id;
    p.overall = (mine.summary[key] as number | undefined) ?? null;
    p.baseline = baseline;
  }
  save(r);
  return r;
}

/** The text of a candidate's diff, cut for a model to read. */
async function candText(c: Candidate, limit = 6000): Promise<string> {
  return (await changeDiff(c.dir)).map((d) => d.patch).join("").slice(0, limit);
}

/** Compose: an agent reads both candidates (their words, diffs and scores) and makes the change from them. */
export async function composeChange(id: string): Promise<ChangeRecord> {
  const r = await readChange(id);
  if (!r || r.state !== "proposed" || !r.candidates) throw new Error("no candidates waiting to be composed");
  const claude = findClaude();
  if (!claude) throw new Error("No claude executable found (set KE_CLAUDE).");
  const parts: string[] = [`The learner asks: ${r.prompt}`];
  for (const c of r.candidates) {
    const p = c.probe;
    const score = p?.run
      ? `Measured on ${p.set} (${p.task} ${p.workflow}): ${p.metric} ${p.baseline?.overall ?? "unknown"} without it, ${p.overall ?? "unknown"} with it.`
      : "Not measured.";
    parts.push(`## Candidate ${c.name.toUpperCase()} (${c.angle})\n\nIt said: ${c.summary ?? "(nothing)"}\n\n${score}\n\nIts diff:\n${await candText(c)}`);
  }
  parts.push(
    "Make the change in this copy of the app from these two candidates: keep what the learner's request and the measurements support, and leave what they do not. If one is clearly better, make that one. Then say in two to four sentences what you took from each and why.",
  );
  const harness = await assemble(r.prompt, r.aim);
  const child = runAgent(claude, r.model, harness.text, parts.join("\n\n"), r.id, null);
  r.state = "running";
  r.pid = child.pid ?? null;
  r.rounds = 1;
  r.from = "composed";
  save(r);
  return r;
}

/** Take one candidate as the change, as it is: its diff applied to the change's own copy. */
export async function takeCandidate(id: string, name: string): Promise<ChangeRecord> {
  const r = await readChange(id);
  const c = r?.candidates?.find((x) => x.name === name);
  if (!r || r.state !== "proposed" || !c) throw new Error("no candidate waiting to be taken");
  await git(c.dir, "add", "-A", "--intent-to-add");
  const patch = await git(c.dir, "diff", "HEAD", "--binary");
  if (!patch.trim()) throw new Error("that candidate changed nothing");
  const tmp = path.join(CHANGES, `${r.id}.${name}.patch`);
  writeFileSync(tmp, patch, "utf8");
  await git(WORKTREE, "apply", "--whitespace=nowarn", tmp);
  r.files = await changedFiles();
  r.summary = c.summary;
  r.steps = c.steps;
  r.probe = c.probe;
  r.session = null;
  r.probeable = r.files.some((f) => f.path.startsWith("services/ingest/pipeline/") || f.path.startsWith("packages/tutor/config/"));
  r.state = "ready";
  r.from = `took ${name}`;
  r.finished = new Date().toISOString();
  save(r);
  return r;
}

// ------------------------------------------------------------------ the version in use, switched

const WORKFLOWS = "services/ingest/pipeline/workflows";
const ACTIVE = `${WORKFLOWS}/active.json`;
const vdefs = (text: string) => new Set([...text.matchAll(/^def (v\d+)\(/gm)].map((m) => m[1]));

/** The versions the change's copy defines in a workflow that its base did not. */
async function addedVersions(r: ChangeRecord): Promise<{ task: string; version: string }[]> {
  const out: { task: string; version: string }[] = [];
  for (const f of r.files) {
    const m = /^services\/ingest\/pipeline\/workflows\/(\w+)\.py$/.exec(f.path);
    if (!m) continue;
    const now = vdefs(await readFile(path.join(WORKTREE, f.path), "utf8").catch(() => ""));
    const then = vdefs(await git(WORKTREE, "show", `${r.base}:${f.path}`).catch(() => ""));
    for (const v of now) if (!then.has(v)) out.push({ task: m[1], version: v });
  }
  return out;
}

/**
 * Make a version the one in use: one line of `workflows/active.json`, changed on `backend` first and
 * then copied into this checkout and the main one, as every backend change is. `key` is a task, or
 * `tutor.crux` for the crux-first tutor. The version must exist in the task's workflow.
 */
export async function useVersion(key: string, version: string, id?: string): Promise<{ key: string; version: string; was: string | null; commits: string[] }> {
  const task = key.split(".")[0];
  if (!/^\w+(\.\w+)?$/.test(key) || !/^v\d+$/.test(version)) throw new Error("not a task and version");
  const src = path.join(CODE_ROOT, WORKFLOWS, `${task}.py`);
  if (!vdefs(await readFile(src, "utf8").catch(() => "")).has(version)) throw new Error(`${task} has no version ${version}`);
  const home = existsSync(BACKEND) ? BACKEND : CODE_ROOT;
  const file = path.join(home, ACTIVE);
  const active = JSON.parse(await readFile(file, "utf8")) as Record<string, string>;
  const was = active[key] ?? null;
  if (was === version) return { key, version, was, commits: [] };
  active[key] = version;
  writeFileSync(file, JSON.stringify(active, null, 1) + "\n", "utf8");
  const subject = `workflows: ${key} in use is ${version}${was ? ` (was ${was})` : ""}`;
  const commits: string[] = [];
  await git(home, "commit", "-q", "-m", subject, "--", ACTIVE);
  commits.push(`${home === BACKEND ? "backend" : "app"}: ${(await git(home, "rev-parse", "--short", "HEAD")).trim()}`);
  if (home === BACKEND) {
    for (const [name, dir] of [["app", CODE_ROOT], ["main checkout", REPO]] as const) {
      if (!existsSync(dir) || (name === "main checkout" && path.resolve(dir) === path.resolve(CODE_ROOT))) continue;
      await git(dir, "checkout", "backend", "--", ACTIVE);
      await git(dir, "commit", "-q", "-m", `web: the backend from backend (${subject})`, "--", ACTIVE);
      commits.push(`${name}: ${(await git(dir, "rev-parse", "--short", "HEAD")).trim()}`);
    }
  }
  if (id) {
    const r = await readChange(id);
    const v = r?.versions?.find((x) => x.task === task && x.version === version);
    if (r && v) {
      v.used = key;
      save(r);
    }
  }
  return { key, version, was, commits };
}

// ------------------------------------------------------------------ a change seen before it is accepted

export type PreviewOf = "change" | "a" | "b";
export interface Preview {
  port: number;
  pid: number | null;
  started: string;
  /** Answering on its port (read when the record is), so the frame is shown only once it can load. */
  ready?: boolean;
}
const PREVIEW_PORTS: Record<PreviewOf, number> = { change: 3150, a: 3151, b: 3152 };
const previewLog = (id: string, of: PreviewOf) => path.join(CHANGES, `${id}.preview-${of}.log`);

/** Lends the checkout's node_modules to a copy (a junction), unless it already has them. */
function lendModules(dir: string): void {
  const to = path.join(dir, "apps", "web", "node_modules");
  if (existsSync(to)) return;
  symlinkSync(path.join(CODE_ROOT, "apps", "web", "node_modules"), to, "junction");
}

function unlinkIn(dir: string): void {
  const to = path.join(dir, "apps", "web", "node_modules");
  try {
    if (lstatSync(to).isSymbolicLink()) unlinkSync(to);
  } catch {
    /* Not there. */
  }
}

/** Stops a process and its children: `next dev` serves from a child of the one started. */
function killTree(pid: number | null): void {
  if (!pid || !alive(pid)) return;
  try {
    if (process.platform === "win32") spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    else process.kill(-pid);
  } catch {
    /* Already gone. */
  }
}

function stopPreviews(r: ChangeRecord): void {
  for (const p of Object.values(r.previews ?? {})) killTree(p?.pid ?? null);
  r.previews = {};
}

/**
 * Serves a copy of the app as the change (or one candidate) has it, on its own port, so the learner
 * sees it before accepting: `next dev` in that copy, on the main checkout's data (KE_ROOT), with the
 * checkout's node_modules lent to it. It compiles on demand, so the first page takes a while.
 */
export async function startPreview(id: string, of: PreviewOf): Promise<ChangeRecord> {
  const r = await readChange(id);
  if (!r) throw new Error("no such change");
  const dir = of === "change" ? WORKTREE : r.candidates?.find((c) => c.name === of)?.dir;
  if (!dir || !existsSync(dir)) throw new Error(of === "change" ? "the change has no copy to preview yet" : `no candidate ${of} to preview`);
  if (of === "change" ? !["ready", "running"].includes(r.state) : !["proposed", "proposing"].includes(r.state)) throw new Error("nothing to preview at this point");
  const old = r.previews?.[of];
  if (old && alive(old.pid)) return r;
  lendModules(dir);
  const web = path.join(dir, "apps", "web");
  const next = path.join(CODE_ROOT, "apps", "web", "node_modules", "next", "dist", "bin", "next");
  const port = PREVIEW_PORTS[of];
  const out = openSync(previewLog(id, of), "w");
  const child = spawn(process.execPath, [next, "dev", "-p", String(port)], {
    cwd: web,
    detached: true,
    windowsHide: true,
    stdio: ["ignore", out, out],
    env: {
      ...process.env,
      KE_ROOT: process.env.KE_ROOT || REPO,
      // `.next`, which tsconfig already includes: any other folder makes next dev rewrite tsconfig.json,
      // and that rewrite would land in the change's diff. The copy's `.next` is its own.
      KE_DIST_DIR: ".next",
      KE_TURBO_ROOT: path.dirname(CODE_ROOT),
      NODE_ENV: "development",
    },
  });
  child.unref();
  r.previews = { ...(r.previews ?? {}), [of]: { port, pid: child.pid ?? null, started: new Date().toISOString() } };
  save(r);
  return r;
}

export async function stopPreview(id: string, of: PreviewOf): Promise<ChangeRecord> {
  const r = await readChange(id);
  if (!r) throw new Error("no such change");
  killTree(r.previews?.[of]?.pid ?? null);
  if (r.previews) delete r.previews[of];
  save(r);
  return r;
}

/** Marks each preview that answers on its port; drops one whose process has gone. */
export async function previewState(r: ChangeRecord): Promise<ChangeRecord> {
  if (!r.previews) return r;
  for (const [of, p] of Object.entries(r.previews) as [PreviewOf, Preview | undefined][]) {
    if (!p) continue;
    if (!alive(p.pid)) {
      delete r.previews[of];
      continue;
    }
    p.ready = await fetch(`http://localhost:${p.port}/api/health-preview`, { signal: AbortSignal.timeout(1500) })
      .then(() => true)
      .catch(() => false);
  }
  return r;
}
