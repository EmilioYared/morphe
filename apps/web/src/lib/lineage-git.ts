/**
 * The lineage's history, from git (server only): when each workflow version was registered, and
 * every commit that touched the agent's harness. Git runs one call at a time over the checkout the
 * app runs from (`CODE_ROOT`), and what it answers is remembered until HEAD moves.
 */
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

import type { Born, HarnessCommit } from "./lineage.ts";
import { CODE_ROOT } from "./repo-view.ts";

const run = promisify(execFile);
const WORKFLOWS = "services/ingest/pipeline/workflows";

let queue: Promise<unknown> = Promise.resolve();
function git(...args: string[]): Promise<string> {
  const next = queue.then(async () => (await run("git", args, { cwd: CODE_ROOT, maxBuffer: 32 * 1024 * 1024 })).stdout);
  queue = next.catch(() => undefined);
  return next;
}

const MEMO = new Map<string, unknown>();
/** `make()`, remembered for as long as HEAD names the same commit. */
async function atHead<T>(key: string, make: () => Promise<T>): Promise<T> {
  const head = (await git("rev-parse", "HEAD")).trim();
  const k = `${key}@${head}`;
  if (!MEMO.has(k)) {
    for (const old of [...MEMO.keys()].filter((x) => x.startsWith(`${key}@`))) MEMO.delete(old);
    MEMO.set(k, await make());
  }
  return structuredClone(MEMO.get(k)) as T;
}

const MARK = "@@C";

/**
 * Each version's birth from `git log --reverse -p -U0` over the workflows: the first commit whose
 * added lines register it (`+@register("tutor", "v6", "about...`). Later commits that touch the line
 * again do not move it.
 */
export function parseBirths(text: string): Record<string, Record<string, Born & { about: string }>> {
  const out: Record<string, Record<string, Born & { about: string }>> = {};
  let at: Born | null = null;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith(`${MARK}\t`)) {
      const [, hash, date, ...subject] = line.split("\t");
      at = { hash: hash.slice(0, 7), date, subject: subject.join("\t") };
      continue;
    }
    const m = /^\+\s*@register\(\s*"([a-z_]+)"\s*,\s*"(v\d+)"\s*,\s*(?:"((?:[^"\\]|\\.)*)")?/.exec(line);
    if (!m || !at) continue;
    const [, task, version, about = ""] = m;
    out[task] ??= {};
    out[task][version] ??= { ...at, about: about.replace(/\\"/g, '"') };
  }
  return out;
}

export function workflowBirths(): Promise<Record<string, Record<string, Born & { about: string }>>> {
  return atHead("births", async () =>
    parseBirths(await git("log", "--reverse", `--format=${MARK}%x09%H%x09%aI%x09%s`, "-p", "-U0", "-G@register", "--", WORKFLOWS)),
  );
}

/** `git log --name-only` over the harness: each commit with the harness files it touched. */
export function parseHarnessLog(text: string): HarnessCommit[] {
  const out: HarnessCommit[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith(`${MARK}\t`)) {
      const [, hash, date, ...subject] = line.split("\t");
      out.push({ hash: hash.slice(0, 7), date, subject: subject.join("\t"), files: [] });
    } else if (line.trim() && out.length) out.at(-1)!.files.push(line.trim());
  }
  return out;
}

/** The harness's files as `.agent/harness.json` names them, and the component each is part of. */
export function harnessFiles(): { files: string[]; components: Record<string, string> } {
  const p = path.join(CODE_ROOT, ".agent", "harness.json");
  const components: Record<string, string> = { ".agent/harness.json": "the map" };
  if (existsSync(p)) {
    try {
      const map = JSON.parse(readFileSync(p, "utf8")) as { components?: { component: string; files?: string[] }[] };
      for (const c of map.components ?? []) for (const f of c.files ?? []) components[`.agent/${f}`] = c.component;
    } catch {
      // A harness map that does not parse names no files; its folders still count.
    }
  }
  return { files: Object.keys(components), components };
}

/** Every commit that touched the harness: the files the map names, its library and its skills. */
export function harnessHistory(): Promise<HarnessCommit[]> {
  const { files } = harnessFiles();
  const paths = [...new Set([...files, ".agent/library", ".agent/skills"])];
  return atHead(`harness:${paths.join(",")}`, async () =>
    parseHarnessLog(await git("log", `--format=${MARK}%x09%H%x09%aI%x09%s`, "--name-only", "--", ...paths)),
  );
}
