/**
 * Setup: what a machine needs before every stage runs, checked and done from the app.
 *
 * 1. A local model. Ollama runs it; Setup lists Qwen3.5 by size, pulls the one chosen through
 *    Ollama's own API (progress kept here, so leaving the page does not stop it), and makes it
 *    what `local` means (`morphe.local.json`).
 * 2. Kaggle, for conversion: PDFs and audio are converted on Kaggle's free GPUs. Connecting is
 *    `kaggle auth login`, a sign-in in the browser: no key is copied anywhere.
 * 3. Claude Code, optional. Without it, a step written for Claude runs on the local model.
 *
 * The pull and the sign-in outlive the request that started them, held on `globalThis` so a
 * reload of this module in development keeps them.
 */
import { spawn, execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

import { OLLAMA, claudeFallback, hasMachineFile, localModel, readMachine } from "./machine.ts";
import { INGEST, claudeReady, findPython, kaggleReady } from "./pipeline.ts";

/** Qwen3.5 as Ollama offers it, smallest first. Sizes are Ollama's downloads (4-bit unless said). */
export const QWEN = [
  { tag: "qwen3.5:0.8b", params: "0.8B", gb: 1.0, fits: "any machine; CPU is enough", note: "Fast and rough. Cuts and short answers; weak at teaching." },
  { tag: "qwen3.5:2b", params: "2B", gb: 2.7, fits: "4 GB of RAM or a small GPU", note: "Light. Fine for segmenting; thin explanations." },
  { tag: "qwen3.5:4b", params: "4B", gb: 3.3, fits: "a 4 GB GPU, whole", note: "What MORPHE is tuned on. The default.", recommended: true },
  { tag: "qwen3.5:9b", params: "9B", gb: 6.6, fits: "an 8 GB GPU, or RAM, slower", note: "Clearly better lessons; about half the speed of 4B." },
  { tag: "qwen3.5:27b", params: "27B", gb: 17, fits: "a 24 GB GPU", note: "Close to a hosted model on most stages." },
  { tag: "qwen3.5:35b-a3b", params: "35B-A3B", gb: 22, fits: "24 GB of GPU, or 32 GB of RAM", note: "A mixture of experts, 3B active: a large model's knowledge, small model's speed once loaded." },
] as const;

export type QwenTag = (typeof QWEN)[number]["tag"];

export function isQwenTag(t: unknown): t is QwenTag {
  return typeof t === "string" && QWEN.some((q) => q.tag === t);
}

/* ------------------------------------------------------------------ pulls */

export interface Pull {
  tag: string;
  status: string;
  completed: number;
  total: number;
  done: boolean;
  error?: string;
  started: number;
}

const G = globalThis as unknown as { __kePulls?: Map<string, Pull>; __keKaggle?: KaggleLogin };
const PULLS = (G.__kePulls ??= new Map<string, Pull>());

export function pulls(): Pull[] {
  return [...PULLS.values()];
}

/** Start pulling `tag` through Ollama, unless it is already being pulled. */
export function startPull(tag: string): Pull {
  const going = PULLS.get(tag);
  if (going && !going.done) return going;
  const p: Pull = { tag, status: "starting", completed: 0, total: 0, done: false, started: Date.now() };
  PULLS.set(tag, p);
  void (async () => {
    try {
      const r = await fetch(`${OLLAMA}/api/pull`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: tag, stream: true }),
      });
      if (!r.ok || !r.body) throw new Error(`Ollama answered ${r.status}: ${await r.text().catch(() => "")}`);
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const m = JSON.parse(line) as { status?: string; completed?: number; total?: number; error?: string };
          if (m.error) throw new Error(m.error);
          if (m.status) p.status = m.status;
          // Ollama reports each layer on its own; the big one is the model, and it is what is shown.
          if (m.total && m.total >= p.total) {
            p.total = m.total;
            p.completed = m.completed ?? 0;
          }
        }
      }
      if (p.status !== "success") throw new Error(`the pull stopped at "${p.status}"`);
      p.completed = p.total;
    } catch (e) {
      p.error = e instanceof Error ? e.message : String(e);
    } finally {
      p.done = true;
    }
  })();
  return p;
}

/* ------------------------------------------------------------------ kaggle */

export interface KaggleLogin {
  running: boolean;
  url?: string;
  output: string;
  ok?: boolean;
  user?: string;
}

function kaggleExe(): string | null {
  const c = [path.join(INGEST, ".venv", "Scripts", "kaggle.exe"), path.join(INGEST, ".venv", "bin", "kaggle")];
  return c.find((p) => existsSync(p)) ?? null;
}

function kg(args: string[], timeoutMs = 20000): Promise<string> {
  const exe = kaggleExe();
  if (!exe) return Promise.resolve("");
  return new Promise((resolve) =>
    execFile(exe, ["-W", ...args], { timeout: timeoutMs, env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" } },
      (_e, out, err) => resolve(`${out ?? ""}${err ?? ""}`)),
  );
}

export function kaggleLogin(): KaggleLogin | null {
  return G.__keKaggle ?? null;
}

/**
 * Sign in to Kaggle in the browser: `kaggle auth login` opens Kaggle's page and waits on this
 * machine for the answer, then keeps the session where the pipeline's client finds it.
 */
export function startKaggleLogin(): KaggleLogin {
  const going = G.__keKaggle;
  if (going?.running) return going;
  const exe = kaggleExe();
  const s: KaggleLogin = { running: true, output: "" };
  G.__keKaggle = s;
  if (!exe) {
    s.running = false;
    s.ok = false;
    s.output = "The pipeline's Python environment is missing, so the Kaggle client is too. Run the setup script first.";
    return s;
  }
  // No `-W` here: with it, kaggle 2.2 asks for a login before it will start one, and exits.
  // Unbuffered, so the sign-in link reaches this page while the client waits for the answer.
  const child = spawn(exe, ["auth", "login"], {
    env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1", PYTHONUNBUFFERED: "1" },
    windowsHide: true,
  });
  const take = (d: Buffer) => {
    s.output += d.toString();
    s.url ??= s.output.match(/https:\/\/\S*kaggle\.com\/api\/v1\/oauth2\/authorize\S+/)?.[0];
    const who = s.output.match(/logged[- ]in (?:to Kaggle )?as \[([^\]]+)\]/i);
    if (who) s.user = who[1];
  };
  child.stdout.on("data", take);
  child.stderr.on("data", take);
  // Nobody signs in after ten minutes; the waiting client is let go.
  const stop = setTimeout(() => child.kill(), 10 * 60 * 1000);
  child.on("close", () => {
    clearTimeout(stop);
    s.running = false;
    s.ok = Boolean(s.user) || kaggleReady();
  });
  child.on("error", (e) => {
    s.running = false;
    s.ok = false;
    s.output += String(e);
  });
  return s;
}

/* ------------------------------------------------------------------ status */

export interface SetupStatus {
  python: { ok: boolean; path: string | null };
  ollama: { running: boolean; version: string | null; installed: { tag: string; gb: number }[]; host: string };
  model: { chosen: string; ready: boolean };
  pulls: Pull[];
  kaggle: { ok: boolean; user: string | null; gpu: string | null; login: KaggleLogin | null };
  claude: { ok: boolean; fallback: boolean };
  setupDone: boolean;
  /** Whether this machine has been set up before: a settings file, or sources already on the shelf. */
  configured: boolean;
}

async function ollamaState(): Promise<SetupStatus["ollama"]> {
  try {
    const [v, t] = await Promise.all([
      fetch(`${OLLAMA}/api/version`, { signal: AbortSignal.timeout(3000) }).then((r) => r.json() as Promise<{ version?: string }>),
      fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(3000) }).then((r) => r.json() as Promise<{ models?: { name: string; size: number }[] }>),
    ]);
    return {
      running: true,
      version: v.version ?? null,
      installed: (t.models ?? []).map((m) => ({ tag: m.name, gb: Math.round((m.size / 1e9) * 10) / 10 })),
      host: OLLAMA,
    };
  } catch {
    return { running: false, version: null, installed: [], host: OLLAMA };
  }
}

/** Kaggle's account and GPU hours left this week, read with the pipeline's own client. */
async function kaggleState(): Promise<{ user: string | null; gpu: string | null }> {
  if (!kaggleReady()) return { user: null, gpu: null };
  const [conf, quota] = await Promise.all([kg(["config", "view"]), kg(["quota"])]);
  const user = conf.match(/- username:\s*(\S+)/)?.[1] ?? null;
  const row = quota.split(/\r?\n/).find((l) => /^GPU\s/.test(l))?.trim().split(/\s+/);
  return { user: user && user !== "None" ? user : null, gpu: row && row.length >= 4 ? `${row[2]} of ${row[3]} left this week` : null };
}

export async function setupStatus(hasSources: boolean): Promise<SetupStatus> {
  const [ollama, kaggle] = await Promise.all([ollamaState(), kaggleState()]);
  const chosen = localModel();
  const python = findPython();
  return {
    python: { ok: Boolean(python), path: python },
    ollama,
    model: { chosen, ready: ollama.installed.some((m) => m.tag === chosen) },
    pulls: pulls(),
    kaggle: { ok: kaggleReady() && Boolean(kaggle.user), user: kaggle.user, gpu: kaggle.gpu, login: kaggleLogin() },
    claude: { ok: Boolean(claudeReady()), fallback: claudeFallback() },
    setupDone: readMachine().setupDone === true,
    configured: hasMachineFile() || hasSources,
  };
}
