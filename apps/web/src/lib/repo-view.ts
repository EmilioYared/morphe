/**
 * The repository as the machine shows it: its folders and files, read and never written.
 *
 * Every path is resolved against the checkout the running app was built from (`CODE_ROOT`, two
 * folders above `apps/web`) and refused if it leaves it. That is the code that is running, even when
 * `KE_ROOT` points the app's data at another checkout. Folders that hold no source of the app are left out: build
 * output, dependencies, git's own, the source material in `library/` and the learner's state, which
 * are content rather than how the app works.
 */
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

/** The checkout the running app was built from: its code, which is what the machine shows. */
export const CODE_ROOT = path.resolve(process.cwd(), "..", "..");

/** Folders the explorer does not list, by name anywhere or by path from the root. */
const SKIP_NAMES = new Set([".git", "node_modules", ".next", ".next-prod", ".venv", "__pycache__", ".pytest_cache", ".cache", ".tikz-cache", ".lake", "target", ".verify", "dist"]);
const SKIP_PATHS = new Set(["library", "packages/tutor/state", "today", "knowledge", "discoveries", "services/ingest/work", "services/ingest/sandbox/runs"]);
/** Larger than this is not shown: it is data, not something to read. */
const MAX_BYTES = 600_000;

/** What a file carries, for the pipe colour it is drawn in. */
export type Carries = "code" | "prompt" | "data" | "other";

export interface Entry {
  name: string;
  /** From the repository root, with forward slashes. */
  path: string;
  dir: boolean;
  carries: Carries;
}

export interface RepoFile {
  path: string;
  carries: Carries;
  bytes: number;
  lines: number;
  text: string | null;
  why?: string;
}

/** The absolute path of `rel` inside the repository, or null if it would leave it or is skipped. */
export function inside(rel: string): string | null {
  const clean = rel.replace(/\\/g, "/").replace(/^\/+/, "");
  if (clean.split("/").some((p) => p === ".." || p === ".")) return null;
  const abs = path.resolve(CODE_ROOT, clean);
  const back = path.relative(CODE_ROOT, abs);
  if (back.startsWith("..") || path.isAbsolute(back)) return null;
  const parts = back.split(path.sep).filter(Boolean);
  if (parts.some((p) => SKIP_NAMES.has(p))) return null;
  const joined = parts.join("/");
  if ([...SKIP_PATHS].some((s) => joined === s || joined.startsWith(`${s}/`))) return null;
  return abs;
}

export function carries(rel: string): Carries {
  const p = rel.replace(/\\/g, "/");
  if (/^packages\/tutor\/config\/harness\//.test(p) || /^\.agent\//.test(p) || /(^|\/)(prompts?|briefs?)\//.test(p)) return "prompt";
  if (/\.(ts|tsx|js|mjs|cjs|py|css|lean|agda|rs|sh|cmd|ps1)$/.test(p)) return "code";
  if (/\.(json|jsonl|csv|tsv|yaml|yml|toml)$/.test(p)) return "data";
  if (/^packages\/tutor\/config\/.*\.md$/.test(p)) return "prompt";
  return "other";
}

/** A folder's entries, folders first, each sorted by name. */
export async function listDir(rel: string): Promise<Entry[] | null> {
  const abs = rel ? inside(rel) : CODE_ROOT;
  if (!abs) return null;
  const names = await readdir(abs, { withFileTypes: true }).catch(() => null);
  if (!names) return null;
  const base = rel.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  return names
    .map((d) => ({ name: d.name, path: base ? `${base}/${d.name}` : d.name, dir: d.isDirectory() }))
    .filter((e) => inside(e.path) !== null)
    .map((e) => ({ ...e, carries: e.dir ? ("other" as Carries) : carries(e.path) }))
    .sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
}

/** One file: its text, for the machine's editor (Monaco colours it in the browser). */
export async function readRepoFile(rel: string): Promise<RepoFile | null> {
  const abs = inside(rel);
  if (!abs) return null;
  const st = await stat(abs).catch(() => null);
  if (!st || !st.isFile()) return null;
  const clean = rel.replace(/\\/g, "/").replace(/^\/+/, "");
  const base = { path: clean, carries: carries(clean), bytes: st.size };
  if (st.size > MAX_BYTES) return { ...base, lines: 0, text: null, why: `${Math.round(st.size / 1000)} kB: too large to show` };
  const buf = await readFile(abs);
  if (buf.subarray(0, 8000).includes(0)) return { ...base, lines: 0, text: null, why: "not text" };
  const text = buf.toString("utf8").replace(/\r\n/g, "\n");
  return { ...base, lines: text.split("\n").length, text };
}
