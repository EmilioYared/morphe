/**
 * The agent's own harness (drafts/rsi/PLAN.md, step 6), after Harness² (arXiv 2610.14224): the
 * files in `.agent/` it is given with every change, mapped onto the paper's eight components by
 * `.agent/harness.json`, each with its history from git.
 *
 * Two recursions:
 * - task level: one change is proposed, measured (the Sandbox probe) and decided by the learner;
 * - harnessing level: every decision leaves a lesson (`reflect` in `change.ts`), kept in
 *   `.agent/library/` only when the learner keeps it, and the lessons nearest a new change are read
 *   with it. The harness the next change runs under is not the one the last ran under.
 */
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { CODE_ROOT } from "./repo-view.ts";

const run = promisify(execFile);
export const AGENT = path.join(CODE_ROOT, ".agent");
export const LIBRARY = path.join(AGENT, "library");

export type Verdict = "helped" | "hurt" | "no effect" | "confounded" | "unmeasured";

export interface Lesson {
  file: string;
  title: string;
  change: string;
  asked: string;
  files: string[];
  verdict: Verdict;
  decided: "accepted" | "reverted";
  date: string;
  text: string;
  /** How the change came from two candidates: "composed" from both, or "took a" / "took b". */
  from?: string;
}

export interface Version {
  /** How many commits have touched it: its version. */
  n: number;
  last: { hash: string; date: string; subject: string } | null;
}

export interface Component {
  component: string;
  files: { path: string; version: Version | null; exists: boolean }[];
  code?: string;
  line: string;
}

const read = (rel: string) => {
  const p = path.join(AGENT, rel);
  return existsSync(p) ? readFileSync(p, "utf8").replace(/\r\n/g, "\n").trim() : "";
};

// ------------------------------------------------------------------ the library

/** A lesson's file: front matter (`key: value` lines between `---`), then its words. */
export function parseLesson(file: string, text: string): Lesson | null {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text.replace(/\r\n/g, "\n"));
  if (!m) return null;
  const f: Record<string, string> = {};
  for (const l of m[1].split("\n")) {
    const i = l.indexOf(":");
    if (i > 0) f[l.slice(0, i).trim()] = l.slice(i + 1).trim();
  }
  return {
    file,
    title: f.title ?? file,
    change: f.change ?? "",
    asked: f.asked ?? "",
    files: (f.files ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    verdict: (f.verdict as Verdict) ?? "unmeasured",
    decided: f.decided === "reverted" ? "reverted" : "accepted",
    date: f.date ?? "",
    from: f.from || undefined,
    text: m[2].trim(),
  };
}

export function lessonText(l: Omit<Lesson, "file">): string {
  return [
    "---",
    `title: ${l.title.replace(/\n/g, " ")}`,
    `change: ${l.change}`,
    `asked: ${l.asked.replace(/\n/g, " ").slice(0, 200)}`,
    `files: ${l.files.join(", ")}`,
    `verdict: ${l.verdict}`,
    `decided: ${l.decided}`,
    `date: ${l.date}`,
    ...(l.from ? [`from: ${l.from.replace(/\n/g, " ")}`] : []),
    "---",
    l.text.trim(),
    "",
  ].join("\n");
}

export async function readLibrary(): Promise<Lesson[]> {
  const names = (await readdir(LIBRARY).catch(() => [])).filter((n) => n.endsWith(".md") && n !== "INDEX.md");
  const out: Lesson[] = [];
  for (const n of names) {
    const l = parseLesson(`library/${n}`, await readFile(path.join(LIBRARY, n), "utf8"));
    if (l) out.push(l);
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || b.file.localeCompare(a.file));
}

const words = (s: string) => new Set(s.toLowerCase().match(/[a-z]{4,}/g) ?? []);

/** The lessons nearest a new change: those about the same files first, then the same words. */
export function nearest(lessons: Lesson[], prompt: string, aim: string[], k = 5): Lesson[] {
  const w = words(prompt);
  const score = (l: Lesson) => {
    const files = l.files.filter((f) => aim.includes(f)).length;
    const lw = words(`${l.asked} ${l.title}`);
    const shared = [...lw].filter((x) => w.has(x)).length;
    return files * 3 + shared / Math.max(1, Math.min(w.size, lw.size));
  };
  return lessons
    .map((l) => ({ l, s: score(l) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || b.l.date.localeCompare(a.l.date))
    .slice(0, k)
    .map((x) => x.l);
}

// ------------------------------------------------------------------ assembling it for a change

const HARNESS_PROMPTS = /^packages\/tutor\/config\/harness\//;

/** What the agent is given with a change, and the names of what it read. */
export async function assemble(prompt: string, aim: string[]): Promise<{ text: string; reads: string[] }> {
  const parts: string[] = [];
  const reads: string[] = [];
  const add = (label: string, rel: string) => {
    const t = read(rel);
    if (!t) return;
    parts.push(t);
    reads.push(label);
  };
  add("system prompt", "system-prompt.md");
  add("guardrails", "guardrails.md");
  add("tool guidance", "tool-guidance.md");
  if (aim.some((a) => HARNESS_PROMPTS.test(a)) || /\b(prompt|tutor|turn|crux|gloss|opening)\b/i.test(prompt)) add("skill edit-a-prompt", "skills/edit-a-prompt.md");
  const near = nearest(await readLibrary(), prompt, aim);
  if (near.length) {
    parts.push(
      "Lessons from earlier changes the learner decided on (what was asked, what was done, how it went):\n\n" +
        near.map((l) => `- ${l.title} (${l.decided}, ${l.verdict}; asked: "${l.asked}")\n  ${l.text.replace(/\n/g, "\n  ")}`).join("\n"),
    );
    reads.push(`library: ${near.length} lesson${near.length === 1 ? "" : "s"}`);
  }
  return { text: parts.join("\n\n"), reads };
}

// ------------------------------------------------------------------ the harness, as the machine shows it

async function versionOf(rel: string): Promise<Version | null> {
  try {
    const { stdout } = await run("git", ["log", "--format=%h%x09%ad%x09%s", "--date=short", "--", path.join(".agent", rel)], { cwd: CODE_ROOT });
    const lines = stdout.split(/\r?\n/).filter(Boolean);
    if (!lines.length) return { n: 0, last: null };
    const [hash, date, subject] = lines[0].split("\t");
    return { n: lines.length, last: { hash, date, subject } };
  } catch {
    return null;
  }
}

export async function readHarness(): Promise<{ about: string; components: Component[]; library: Lesson[] }> {
  const map = JSON.parse(read("harness.json") || '{"about":"","components":[]}') as {
    about: string;
    components: { component: string; files: string[]; code?: string; line: string }[];
  };
  const components: Component[] = [];
  for (const c of map.components) {
    components.push({
      component: c.component,
      code: c.code,
      line: c.line,
      files: await Promise.all(c.files.map(async (f) => ({ path: `.agent/${f}`, exists: existsSync(path.join(AGENT, f)), version: await versionOf(f) }))),
    });
  }
  return { about: map.about, components, library: await readLibrary() };
}
