/**
 * Driving the Kaggle conversion.
 *
 * The conversion itself stays on Kaggle, in Python, and is not reimplemented
 * here: stage 3 is MinerU on a vLLM server sharded across two T4s. This
 * module starts `pipeline/run.py`, follows it, and records enough beside the
 * output that a run survives the server restarting.
 *
 * A conversion takes hours, so everything here is built around the job
 * outliving the request that started it. The child is detached and its
 * output is appended to a log file; nothing is held in memory that matters.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, createWriteStream } from "node:fs";
import { readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { REPO } from "./library.ts";
import { OLLAMA, claudeFallback, localModel } from "./machine.ts";
import { isLocal } from "./models.ts";

export const INGEST = path.join(REPO, "services", "ingest");
/** Where a codebase and a playlist keep their registration, beside the
 *  artefacts derived from them. Neither is a folder in the library:
 *  a repository is read where it lies and a playlist is a URL. */
export const STATE = path.join(REPO, "packages", "tutor", "state");
/** Where run records live. Beside the ingest work, not in the library. */
const RUNS = path.join(INGEST, "work", "_web_runs");

export type JobState = "running" | "done" | "failed" | "unknown";

/**
 * Which stage a run belongs to.
 *
 * Runs are found by the folder they write to, and both stages write against
 * the same book -- so without this a mapping run appears on the convert
 * screen as a conversion, with its log read as a conversion's log. Records
 * written before this existed have no `kind` and are read as conversions,
 * which is what they were.
 */
export type JobKind = "convert" | "map" | "segment" | "ideas" | "course" | "crawl" | "fetch" | "formalize" | "sandbox" | "taught" | "discover" | "story" | "explain" | "flowbench" | "classroom" | "voice";

export interface Job {
  id: string;
  kind: JobKind;
  /** The source folder the output lands in. */
  outDir: string;
  /** The conversion's PDF, or the book.md a map was built from. */
  pdf: string;
  state: JobState;
  pid: number | null;
  started: string;
  finished: string | null;
  /** The last line the pipeline printed, for a progress hint. */
  progress: string | null;
  error: string | null;
  logPath: string;
}

/**
 * The Python that can run the pipeline.
 *
 * The ingest venv first: `requirements.txt` pins what the orchestration
 * half needs (the `kaggle` client, `pymupdf` for the local outline), and a
 * bare system Python will not have them.
 */
export function findPython(): string | null {
  const candidates = [
    path.join(INGEST, ".venv", "Scripts", "python.exe"),
    path.join(INGEST, ".venv", "bin", "python"),
    process.env.KE_PYTHON ?? "",
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) ?? null;
}

/**
 * Run one ingest script to completion and parse its JSON.
 *
 * For the stages that answer a request rather than outliving it: the
 * prompt build, a sitting turn, a bench. Unlike `spawnRun` below, the
 * child is attached and its output is the return value.
 *
 * `timeoutMs` is the caller's because the range is enormous — `teach.py`
 * assembles a prompt in under a second, and one bench arm is a model call
 * that has taken thirty-five.
 */
export async function pyJson<T>(
  script: string,
  args: string[],
  timeoutMs: number,
  /** Sent on stdin, for what does not belong in a command line, such as a learner's answer. */
  input?: string,
): Promise<T> {
  const python = findPython();
  if (!python) throw new Error("No Python found. Create services/ingest/.venv.");

  const raw = await new Promise<string>((resolve, reject) => {
    // An argv array, never a shell string: the book path has spaces in it
    // and the unit id came off a URL.
    const child = spawn(python, [path.join(INGEST, "pipeline", script), ...args], {
      cwd: INGEST,
      env: { ...process.env, PYTHONIOENCODING: "utf-8" },
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`${script} did not answer within ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    if (input !== undefined) child.stdin.end(input, "utf8");
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      // The Python says what is wrong in its own words; the last line of a
      // traceback is the sentence worth showing.
      else reject(new Error(err.trim().split("\n").pop() ?? `${script} exited ${code}`));
    });
  });
  return JSON.parse(raw) as T;
}

/**
 * What a read-only script answered, remembered with a fingerprint of the files the answer came
 * from: each one's name, time and size, the files of a folder two levels down. A request whose
 * fingerprint matches gets the answer it had; any change to those files runs the script again.
 * A fingerprint is a few `stat` calls; the script is a Python process, and the tutor's window
 * started four or five of them each time it opened.
 */
const READS = new Map<string, { sig: string; value: unknown }>();

async function fingerprint(paths: string[]): Promise<string> {
  const { readdir, stat } = await import("node:fs/promises");
  const parts: string[] = [];
  const walk = async (p: string, depth: number): Promise<void> => {
    let s;
    try {
      s = await stat(p);
    } catch {
      parts.push(`${p}:-`);
      return;
    }
    if (!s.isDirectory()) {
      parts.push(`${p}:${s.mtimeMs}:${s.size}`);
      return;
    }
    if (depth <= 0) return;
    let names: string[];
    try {
      // Python's own byte-code cache changes when Python runs, not when the answer would.
      names = (await readdir(p)).filter((n) => n !== "__pycache__").sort();
    } catch {
      return;
    }
    parts.push(`${p}/[${names.length}]`);
    await Promise.all(names.map((n) => walk(path.join(p, n), depth - 1)));
  };
  await Promise.all(paths.map((p) => walk(p, 2)));
  return parts.sort().join("|");
}

/** `pyJson` for a script that only reads, remembered until a file in `watch` changes. */
export async function pyRead<T>(script: string, args: string[], timeoutMs: number, watch: string[]): Promise<T> {
  const key = [script, ...args].join("\u0000");
  const sig = await fingerprint(watch);
  const hit = READS.get(key);
  if (hit && hit.sig === sig) return structuredClone(hit.value) as T;
  const value = await pyJson<T>(script, args, timeoutMs);
  READS.delete(key);
  READS.set(key, { sig, value });
  if (READS.size > 200) READS.delete(READS.keys().next().value as string);
  return structuredClone(value);
}

/** The files a book's tutoring reads depend on: its text and partition, its state, the tutor's config. */
export async function tutorWatch(bookMd: string, ...within: string[]): Promise<string[]> {
  const { bookSlug, stateDir } = await import("./state.ts");
  const dir = path.dirname(bookMd);
  const state = stateDir(await bookSlug(bookMd));
  return [
    bookMd,
    path.join(dir, "book.clean.md"),
    path.join(dir, "partition.json"),
    path.join(REPO, "packages", "tutor", "config"),
    ...within.map((w) => path.join(state, w)),
  ];
}

/** Whether the Kaggle client has credentials to work with. */
export function kaggleReady(): boolean {
  const home = process.env.USERPROFILE ?? process.env.HOME ?? "";
  return (
    Boolean(process.env.KAGGLE_KEY) ||
    existsSync(path.join(home, ".kaggle", "credentials.json")) ||
    existsSync(path.join(home, ".kaggle", "kaggle.json"))
  );
}

/**
 * Whether the `claude` CLI is on PATH, which the map stage calls once per
 * unit. Resolved the way `conceptmap.py` resolves it -- `shutil.which` and
 * this search the same PATH -- so the answer here is the answer there.
 *
 * It is the server's PATH that matters, not a terminal's: the run is a child
 * of this process. A CLI that works in PowerShell and not here means the dev
 * server was started from a shell that could not see it.
 */
export function claudeReady(): string | null {
  const exts = process.platform === "win32"
    ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT").split(";")
    : [""];
  for (const dir of (process.env.PATH ?? "").split(path.delimiter).filter(Boolean)) {
    for (const ext of exts) {
      const exe = path.join(dir, `claude${ext}`);
      if (existsSync(exe)) return exe;
    }
  }
  return null;
}

/**
 * Why a model cannot be used right now, or null when it can.
 *
 * `local` needs Ollama running with the model pulled; anything else needs the
 * `claude` CLI on this server's PATH, unless the local model stands in for it
 * (Setup's choice, on by default), as `claude_cli.stand_in` does in the pipeline.
 */
export async function modelReady(model: string | undefined): Promise<string | null> {
  if (!isLocal(model) && !claudeReady() && claudeFallback()) model = "local";
  if (isLocal(model)) {
    const tag = model === "local" ? localModel() : (model ?? "").slice("local:".length);
    try {
      const r = await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(4000) });
      const d = (await r.json()) as { models?: { name?: string; model?: string }[] };
      const have = (d.models ?? []).some((m) => m.name === tag || m.model === tag);
      return have ? null : `Ollama is running but does not have ${tag}. Pull it in Setup (/setup), or run: ollama pull ${tag}`;
    } catch {
      return `Ollama is not running at ${OLLAMA}. Start Ollama, then try again.`;
    }
  }
  return claudeReady()
    ? null
    : "The `claude` CLI is not on this server's PATH. Restart the dev server from a shell that can see it.";
}

function recordPath(id: string): string {
  return path.join(RUNS, `${id}.json`);
}

async function save(job: Job): Promise<void> {
  mkdirSync(RUNS, { recursive: true });
  await writeFile(recordPath(job.id), JSON.stringify(job, null, 1), "utf8");
}

/**
 * Run stage 1 only: chapter titles to exact page ranges.
 *
 * Three seconds, no upload, no GPU. Always do this before a conversion --
 * it is the stage that actually fails, and a book whose outline comes back
 * empty would otherwise burn hours of the weekly allowance to produce
 * something unusable.
 */
export async function outline(
  pdf: string,
  outDir: string,
  kind: "book" | "paper" = "book",
): Promise<{ ok: boolean; output: string }> {
  const python = findPython();
  if (!python) return { ok: false, output: "No Python found. Create services/ingest/.venv." };

  return new Promise((resolve) => {
    const child = spawn(python, [path.join(INGEST, "pipeline", "run.py"), pdf, "--outline",
                                 "--kind", kind, "--out", outDir], {
      cwd: INGEST,
      env: { ...process.env, PYTHONIOENCODING: "utf-8" },
    });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ ok: code === 0, output: out }));
    child.on("error", (e) => resolve({ ok: false, output: String(e) }));
  });
}

/**
 * Start a conversion.
 *
 * Returns as soon as the child is spawned: the run takes hours and nothing
 * useful can be reported by waiting. There is no cancel -- the child is
 * detached and survives this process, which is deliberate so a restart does
 * not kill a run, and which means starting one commits the GPU time.
 */
export async function startConvert(
  pdf: string,
  outDir: string,
  kind: "book" | "paper" = "book",
): Promise<Job> {
  const python = findPython();
  if (!python) throw new Error("No Python found. Create services/ingest/.venv.");
  if (!existsSync(pdf)) throw new Error(`No such PDF: ${pdf}`);
  // `--kind` only changes how the outline is built: a paper's bookmarks
  // cover its numbered sections and not its bibliography, so the body has
  // to be bounded by what is printed on the page. The conversion itself is
  // the same page batches either way.
  return spawnRun(
    python,
    [path.join(INGEST, "pipeline", "run.py"), pdf, "--kind", kind, "--out", outDir],
    pdf,
    outDir,
  );
}

/**
 * Segment every body unit that has none yet, in one detached child.
 *
 * Resumable like the stage it replaces: a unit with a file is skipped, so a run
 * that dies costs only the units it had not reached.
 */
/** Plan a unit's ideas ahead of its sitting (`planideas.py`), one unit or every taught unit. */
export async function startIdeas(bookMd: string, outDir: string, model = "local", unit: string | null = null): Promise<Job> {
  const python = findPython();
  if (!python) throw new Error("No Python found. Create services/ingest/.venv.");
  if (!existsSync(bookMd)) throw new Error(`No such book.md: ${bookMd}`);
  // One unit goes through the flow in use (`flow.py exec`), which checks the plan it writes; every
  // unit is still planideas.py's own loop.
  return spawnRun(
    python,
    unit
      ? [path.join(INGEST, "pipeline", "flow.py"), "exec", "ideas", bookMd, "--unit", unit, "--set", `model=${model}`]
      : [path.join(INGEST, "pipeline", "planideas.py"), bookMd, "--all", "--model", model],
    bookMd,
    outDir,
    "ideas",
  );
}

export async function startSegments(bookMd: string, outDir: string, model = "local"): Promise<Job> {
  const python = findPython();
  if (!python) throw new Error("No Python found. Create services/ingest/.venv.");
  if (!existsSync(bookMd)) throw new Error(`No such book.md: ${bookMd}`);
  return spawnRun(
    python,
    [
      path.join(INGEST, "pipeline", "teachable.py"),
      bookMd,
      "--all",
      "--model",
      model,
      // One model on one GPU answers one request at a time; four at once would
      // only queue, and the last would run out of time waiting.
      ...(isLocal(model) ? ["--jobs", "1"] : []),
    ],
    bookMd,
    outDir,
    "segment",
  );
}

/**
 * Add a unit to the knowledge graph: its olog into the knowledge base, then its
 * mathematics into Lean, then rebuild the graph (`unitgraph.py`). Minutes, not hours:
 * a model call for the olog, and for the Lean a model call and a check of about half a
 * minute per round.
 */
export async function startFormalize(bookMd: string, unit: string, model = "opus"): Promise<Job> {
  const python = findPython();
  if (!python) throw new Error("No Python found. Create services/ingest/.venv.");
  if (!existsSync(bookMd)) throw new Error(`No such book.md: ${bookMd}`);
  return spawnRun(
    python,
    [path.join(INGEST, "pipeline", "unitgraph.py"), bookMd, "--unit", unit, "--model", model],
    bookMd,
    path.join(REPO, "services", "formal"),
    "formalize",
  );
}

/**
 * Extract what one sitting taught (`taught.py`): each mathematical thing the tutor taught as a
 * node, then its mathematics, its categorical form as the author framed it, and its Lean. A few
 * model calls a node and a Lean check a round; minutes, and cents to a dollar or two.
 */
export async function startTaught(bookMd: string, unit: string, seq: number, model = "local", whole = false): Promise<Job> {
  const python = findPython();
  if (!python) throw new Error("No Python found. Create services/ingest/.venv.");
  if (!existsSync(bookMd)) throw new Error(`No such book.md: ${bookMd}`);
  return spawnRun(
    python,
    [
      // Through the flow in use, which checks the record it writes (`flow.py exec keep`).
      path.join(INGEST, "pipeline", "flow.py"), "exec", "keep", bookMd, "--unit", unit,
      // The whole unit: every sitting read as one, every segment accounted for, each idea judged.
      ...(whole ? ["--set", "whole=1"] : ["--set", `seq=${seq}`]),
      "--set", `model=${model}`,
    ],
    bookMd,
    path.join(REPO, "knowledge", "taught"),
    "taught",
  );
}

/** The shape `partition.py --json` answers with. */
export interface Cut {
  file: string;
  summary: { units: number; body: number; front: number; back: number; words: number };
  chapters: number;
}

/**
 * Cut a book into units, and wait for it.
 *
 * Not a detached job like converting or mapping, because it is neither slow
 * nor costly: it reads one file, writes one beside it, and is done inside a
 * second. A job id to poll would be more machinery than the work.
 */
export async function partitionBook(bookMd: string, threshold?: number, model?: string): Promise<Cut> {
  if (!existsSync(bookMd)) throw new Error(`No such book.md: ${bookMd}`);
  const args = [bookMd, "--json"];
  if (threshold) args.push("--threshold", String(threshold));
  // A model reads the headings first to find the chapters inside a chapter (`partmodel.py`).
  if (model && model !== "none") args.push("--model", model);
  // 90s without a model: a second is typical, but the first run pays for Python's startup and
  // a 400-page book is bigger than anything measured here. With one, each chapter over the
  // limit is a call, and the local model takes them one at a time, up to half a minute each.
  return pyJson<Cut>("partition.py", args, model && model !== "none" ? 1_800_000 : 90_000);
}

/**
 * Spawn a long run, record it, and follow it into a log file.
 *
 * Split out of `startConvert` so the plumbing can be exercised against a
 * command that costs nothing. The conversion itself takes hours and cannot
 * be stopped, so it is not something to find broken by running it.
 */
export async function spawnRun(
  exe: string,
  args: string[],
  pdf: string,
  outDir: string,
  kind: JobKind = "convert",
  /** More environment for the run, such as a candidate change's prompts (`KE_HARNESS`). */
  env: Record<string, string> = {},
): Promise<Job> {
  mkdirSync(RUNS, { recursive: true });
  mkdirSync(outDir, { recursive: true });
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const logPath = path.join(RUNS, `${id}.log`);
  const log = createWriteStream(logPath, { flags: "a" });

  const child = spawn(exe, args, {
    cwd: INGEST,
    env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUNBUFFERED: "1", ...env },
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  child.unref();

  const job: Job = {
    id,
    kind,
    outDir,
    pdf,
    state: "running",
    pid: child.pid ?? null,
    started: new Date().toISOString(),
    finished: null,
    progress: null,
    error: null,
    logPath,
  };
  await save(job);

  child.on("close", async (code) => {
    const fresh = (await loadJob(id)) ?? job;
    fresh.state = code === 0 ? "done" : "failed";
    fresh.finished = new Date().toISOString();
    if (code !== 0) fresh.error = `pipeline exited ${code}; see the log`;
    await save(fresh);
  });

  return job;
}

export async function loadJob(id: string): Promise<Job | null> {
  try {
    const job = JSON.parse(await readFile(recordPath(id), "utf8")) as Job;
    // Written before runs had a kind. Every one of them was a conversion.
    job.kind ??= "convert";
    return job;
  } catch {
    return null;
  }
}

/**
 * Every run, newest first, with the progress line refreshed from the log.
 *
 * A job recorded as running whose process is gone is reported `unknown`
 * rather than `running`: the server may have restarted under it, and
 * claiming a run is live when nothing is watching it is the state that
 * reads exactly like a measurement and is not one.
 */
export async function listJobs(): Promise<Job[]> {
  let names: string[];
  try {
    names = await readdir(RUNS);
  } catch {
    return [];
  }
  const jobs: Job[] = [];
  for (const n of names.filter((n) => n.endsWith(".json"))) {
    const job = await loadJob(n.replace(/\.json$/, ""));
    if (!job) continue;
    job.progress = await tailLine(job.logPath);
    if (job.state === "running" && !alive(job.pid)) job.state = "unknown";
    jobs.push(job);
  }
  return jobs.sort((a, b) => b.started.localeCompare(a.started));
}

/** Whether a job's process is still running (a record can say running after the server restarted under it). */
export function jobAlive(job: Job): boolean {
  return job.state === "running" && alive(job.pid);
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

async function tailLine(logPath: string): Promise<string | null> {
  const text = await readLog(logPath, 4000);
  const lines = text.trimEnd().split("\n").filter(Boolean);
  return lines.length ? lines[lines.length - 1].slice(0, 200) : null;
}

/** The tail of a run's log. Conversions print steadily for hours, so only
 *  the end of the file is ever wanted. */
export async function readLog(logPath: string, bytes = 20_000): Promise<string> {
  try {
    const size = (await stat(logPath)).size;
    const buf = await readFile(logPath);
    return buf.subarray(Math.max(0, size - bytes)).toString("utf8");
  } catch {
    return "";
  }
}

/**
 * Segment one unit and wait for the answer: its segments, or the problems the
 * answer was refused for. Two model calls at most.
 */
export async function segmentOneUnit(
  bookMd: string,
  unit: string,
  model = "local",
): Promise<unknown> {
  // Through the flow in use: its Segment block decides how (the agent, a workflow), and the
  // segments are checked before the answer comes back; the answer is teachable.py's own.
  return pyJson("flow.py", ["exec", "segment", bookMd, "--unit", unit, "--set", `model=${model}`], 1_190_000);
}

/**
 * Convert a course's parts, in order, in one detached child.
 *
 * One child rather than one per PDF: nine decks are nine conversions, and
 * nine children racing for the same Kaggle quota is nine ways to fail
 * halfway. The runner skips a part that already has a `book.md`, so a run
 * that dies on lecture six costs five conversions and not nine, and it
 * stitches at the end whether or not every part made it -- `course.stitch`
 * reports what is missing rather than leaving a hole in a chapter.
 */
export async function startCourse(courseDir: string): Promise<Job> {
  const python = findPython();
  if (!python) throw new Error("No Python found. Create services/ingest/.venv.");
  return spawnRun(
    python,
    [path.join(INGEST, "pipeline", "course.py"), courseDir, "--convert"],
    // There is no single source PDF for a course: the job's subject is the
    // folder, and the parts are named in its `course.json`.
    path.join(courseDir, "course.json"),
    courseDir,
    "course",
  );
}

/**
 * Crawl a site, in one detached child.
 *
 * Detached because the crawl is deliberately slow — one request at a time
 * with a pause between them — so even a small site outlasts a web request.
 * The child writes `pages.json` after every page, so closing the page or
 * restarting the server costs nothing already fetched.
 *
 * `delay` is passed through but the Python takes the larger of it and
 * whatever the site's `Crawl-delay` asks for, because a crawl that gets
 * the address rate-limited is a crawl that does not finish.
 */
export async function startCrawl(
  url: string,
  outDir: string,
  maxPages = 500,
  maxDepth = 6,
  delay = 1,
  obeyRobots = true,
): Promise<Job> {
  const python = findPython();
  if (!python) throw new Error("No Python found. Create services/ingest/.venv.");
  return spawnRun(
    python,
    [
      path.join(INGEST, "pipeline", "crawl.py"),
      url,
      "--out", outDir,
      "--max-pages", String(maxPages),
      "--max-depth", String(maxDepth),
      "--delay", String(delay),
      ...(obeyRobots ? [] : ["--ignore-robots"]),
    ],
    // A site has no source file; the job's subject is the URL it started
    // from, which is also what the log should say it was doing.
    url,
    outDir,
    "crawl",
  );
}


/**
 * Read a repository, local or on GitHub.
 *
 * `codebase.py` takes "a local directory, or a github.com URL" and has
 * taken both for as long as it has existed. What was missing was a way
 * to say so from the page: the lane printed the command and offered no
 * field, so the only way in was a terminal. The script is unchanged;
 * this is the door it always deserved.
 */
export async function startCodebase(
  origin: string,
  slug: string,
  title?: string,
): Promise<Job> {
  const python = findPython();
  if (!python) throw new Error("No Python found. Create services/ingest/.venv.");
  const into = path.join(STATE, slug);
  return spawnRun(
    python,
    [
      path.join(INGEST, "pipeline", "codebase.py"),
      origin,
      "--into", into,
      "--slug", slug,
      ...(title ? ["--title", title] : []),
    ],
    // A repository has no source file: the job's subject is where it was
    // read from, which is what its log should say it was doing.
    origin,
    into,
    "fetch",
  );
}

/**
 * Fetch and transcribe a playlist.
 *
 * This one leaves the machine: transcription runs on a Kaggle GPU like
 * conversion does, so starting it is starting a remote job that takes
 * hours, and `--limit` exists because trying one video first is the
 * cheapest way to find out the URL was wrong.
 */
/** A playlist from its captions (`captions.py`): minutes, no GPU, registered in the tutor's state as a source. */
export async function startCaptions(url: string, slug: string, title?: string, limit = 0): Promise<Job> {
  const python = findPython();
  if (!python) throw new Error("No Python found. Create services/ingest/.venv.");
  const out = path.join(STATE, slug);
  return spawnRun(
    python,
    [
      path.join(INGEST, "pipeline", "captions.py"),
      url,
      "--slug", slug,
      ...(title ? ["--title", title] : []),
      ...(limit > 0 ? ["--limit", String(limit)] : []),
    ],
    url,
    out,
    "fetch",
  );
}

export async function startPlaylist(
  url: string,
  slug: string,
  limit = 0,
): Promise<Job> {
  const python = findPython();
  if (!python) throw new Error("No Python found. Create services/ingest/.venv.");
  const out = path.join(STATE, slug);
  return spawnRun(
    python,
    [
      path.join(INGEST, "transcribe", "run.py"),
      url,
      "--out", out,
      ...(limit > 0 ? ["--limit", String(limit)] : []),
    ],
    url,
    out,
    "fetch",
  );
}
