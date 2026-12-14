/**
 * The Librarian's side of the app: the brief it answers from, and the call.
 *
 * The brief is what the figure on the desktop can see of your work: each source
 * and how far it has gone, today's list, and how much of what was taught has been kept. Beside
 * it goes the architecture, from the same data Help draws, so it can say how the system works,
 * and the nodes a question is about, so it can say what the sittings taught.
 * Both are written here, in plain lines, so the pipeline script needs no knowledge
 * of the app.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { architectureBrief } from "@/lib/archbrief";
import { readTaught } from "@/lib/taught";
import { allNodes, checkOf, taughtBrief } from "@/lib/taughttypes";
import { daysSince, lastTended } from "@/lib/commons";
import { pyJson, STATE } from "@/lib/pipeline";
import { readShelf } from "@/lib/shelf";
import { history as dayHistory, readDay, unfinishedBefore } from "@/lib/today";
import { streak, type Day } from "@/lib/todaygame";

export const LIBRARIAN_MS = 620_000;
export const MAX_MESSAGE = 2000;
const DRAFT_ID = /^[a-z0-9-]{6,40}$/;

export interface Turn {
  role: "user" | "librarian";
  text: string;
}

export interface Reply {
  text: string;
  actions: { href: string; label: string }[];
  model?: string;
  cost_usd?: number;
  ms?: number;
}

export function isDraftId(id: unknown): id is string {
  return typeof id === "string" && DRAFT_ID.test(id);
}

export function draftFile(id: string): string {
  return path.join(STATE, "_librarian", `${id}.draft.txt`);
}

export async function readLibrarianDraft(id: string): Promise<string | null> {
  try {
    return await readFile(draftFile(id), "utf8");
  } catch {
    return null;
  }
}

/** What the Librarian can see, as plain lines. */
export async function brief(date: string): Promise<string> {
  const [shelf, tasks, days, earlier] = await Promise.all([
    readShelf(),
    readDay(date).catch(() => []),
    dayHistory().catch(() => [] as Day[]),
    unfinishedBefore(date).catch(() => null),
  ]);
  const lines: string[] = [`Today is ${date}.`, "", "Sources:"];
  for (const s of shelf.sources) {
    const tended = daysSince(await lastTended(s.slug));
    const finished = s.stations.filter((st) => st.done);
    const next = s.stations.filter((st) => !st.done && st.ready);
    const blocked = s.stations.filter((st) => !st.done && !st.ready);
    const list = (xs: typeof s.stations) => (xs.length ? xs.map((st) => `${st.id} (${st.detail})`).join(", ") : "none");
    lines.push(
      `- "${s.title}" [slug ${s.slug}, a ${s.kind}, ${s.size} ${s.part}]`,
      `  ${finished.length === s.stations.length ? "ALL STAGES FINISHED" : `NOT FINISHED: ${s.stations.length - finished.length} of ${s.stations.length} stages left`}`,
      `  finished: ${list(finished)}`,
      `  can be done next: ${list(next)}`,
      `  waiting on an earlier stage: ${list(blocked)}`,
      `  ${s.sittings} sittings; ${tended === null ? "never tended" : `last tended ${tended} days ago`}.`,
    );
  }
  if (!shelf.sources.length) lines.push("- none yet");

  const done = tasks.filter((t) => t.done).length;
  lines.push("", `Today's list: ${tasks.length} tasks, ${done} done.`);
  for (const t of tasks) lines.push(`- [${t.done ? "x" : " "}] ${t.text} (${["", "small", "medium", "big"][t.size]})`);
  if (earlier) lines.push(`Left unfinished from ${earlier.date}: ${earlier.tasks.length} tasks.`);
  lines.push(`Streak: ${streak(new Map(days.map((d) => [d.date, d])), date)} days.`);

  const kept = allNodes(await readTaught());
  if (kept.length) {
    const checked = kept.filter((n) => checkOf(n)?.status === "checked").length;
    const structure = kept.filter((n) => n.kind === "structure").length;
    lines.push(
      "",
      `What was taught, kept as nodes: ${kept.length}${structure ? ` (${structure} of them structure, not stated as mathematics)` : ""}, of which ${checked} checked in Lean or Agda.`,
    );
  }
  return lines.join("\n");
}

export async function askLibrarian(
  message: string,
  history: Turn[],
  date: string,
  model: string | undefined,
  draftId: string | null,
): Promise<Reply> {
  const dir = path.join(os.tmpdir(), "ke-librarian");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${randomUUID()}.json`);
  // The architecture in full where the question, or the one before it, points.
  const asked = [message, ...history.filter((h) => h.role === "user").slice(-1).map((h) => h.text)].join(" ");
  await writeFile(
    file,
    JSON.stringify({
      message,
      history: history.slice(-8),
      brief: await brief(date),
      architecture: architectureBrief(asked),
      knowledge: taughtBrief(asked, await readTaught()),
    }),
    "utf8",
  );
  const args = [file];
  if (model) args.push("--model", model);
  if (draftId) args.push("--draft", draftFile(draftId));
  try {
    const out = await pyJson<Reply & { error?: string }>("librarian.py", args, LIBRARIAN_MS);
    if (out.error) throw new Error(out.error);
    return out;
  } finally {
    await rm(file, { force: true });
  }
}
