// The manual: the hand-written chapters of docs/manual/, then a reference generated from the
// system's own map of itself (src/lib/architecture.ts). `npm run manual` writes docs/MORPHE.md;
// `npm test` fails when that file is not what this would build today.
//
//   node --experimental-strip-types scripts/manual.ts           # write docs/MORPHE.md
//   node --experimental-strip-types scripts/manual.ts --check   # exit 1 when it is out of date

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { FLOWS, PARTS, WHERE, type Flow, type Stage } from "../src/lib/architecture.ts";

const REPO = path.resolve(import.meta.dirname, "..", "..", "..");
export const CHAPTERS = path.join(REPO, "docs", "manual");
export const OUT = path.join(REPO, "docs", "MORPHE.md");

/** Backticks and stars in the architecture's prose are already Markdown; only line breaks need care. */
const one = (s: string) => s.replace(/\s*\n\s*/g, " ").trim();

function stage(s: Stage<string>, n: number): string {
  const lines = [`## ${n}. ${s.name}`, "", one(s.line), ""];
  lines.push(`- **Reads:** ${one(s.reads)}`);
  lines.push(`- **Writes:** ${one(s.writes)}`);
  lines.push(`- **Runs:** ${WHERE[s.where as keyof typeof WHERE] ?? s.where}`);
  lines.push(`- **Costs:** ${one(s.cost)}`, "");
  if (s.steps.length) lines.push("What it does:", "", ...s.steps.map((x, k) => `${k + 1}. ${one(x)}`), "");
  if (s.rules.length) lines.push("Its rules:", "", ...s.rules.map((x) => `- ${one(x)}`), "");
  if (s.detail.length) lines.push(...s.detail.map((x) => one(x)), "");
  const files = s.files.filter(Boolean);
  if (files.length) lines.push(`Its files: ${files.map((f) => "`" + f + "`").join(", ")}.`, "");
  return lines.join("\n");
}

/** A pipeline or a part, a chapter of its own, so Partition cuts the reference into units named for what they teach. */
function flow(f: Flow<string>, what: string): string {
  const head = [`# Reference: ${f.title}`, "", `${what} From ${one(f.from)} to ${one(f.to)}.`, "", one(f.line), ""];
  return [...head, ...f.stages.map((s, k) => stage(s, k + 1))].join("\n");
}

/** The manual as it would be built now. */
export function build(): string {
  const chapters = existsSync(CHAPTERS)
    ? readdirSync(CHAPTERS).filter((f) => /^\d+.*\.md$/.test(f)).sort()
    : [];
  const parts = [
    "<!-- Built by apps/web/scripts/manual.ts from docs/manual/ and src/lib/architecture.ts. Edit those, then run `npm run manual`. -->",
    "",
    "# MORPHE: the manual",
    "",
    "Everything about the system and how to use it: first what it is and how to use it, then a",
    "reference to every stage and part, generated from the system's own map of itself.",
    "",
    ...chapters.map((f) => readFileSync(path.join(CHAPTERS, f), "utf8").replace(/\r\n/g, "\n").trim() + "\n"),
    ...FLOWS.map((f) => flow(f as Flow<string>, "A pipeline, stage by stage, as the code describes it.")),
    ...PARTS.map((f) => flow(f as Flow<string>, "A part of the system, piece by piece, as the code describes it.")),
  ];
  return parts.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

if (import.meta.filename === process.argv[1] || process.argv[1]?.endsWith("manual.ts")) {
  const text = build();
  if (process.argv.includes("--check")) {
    const now = existsSync(OUT) ? readFileSync(OUT, "utf8").replace(/\r\n/g, "\n") : "";
    if (now !== text) {
      console.error("docs/MORPHE.md is out of date: run `npm run manual` in apps/web.");
      process.exit(1);
    }
    console.log("docs/MORPHE.md is current.");
  } else {
    writeFileSync(OUT, text, "utf8");
    console.log(`wrote ${path.relative(REPO, OUT)}: ${text.split(/\s+/).length} words`);
  }
}
