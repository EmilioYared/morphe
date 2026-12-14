/**
 * The daily list on disk: one JSON file per day under `today/` at the repo root.
 *
 * Personal, so the folder is ignored by git. `KE_TODAY` points it elsewhere.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import { REPO } from "./library.ts";
import { DATE, points, type Day, type Size, type Task } from "./todaygame.ts";

export const TODAY_DIR = process.env.KE_TODAY ?? path.join(REPO, "today");

const MAX_TASKS = 60;
const MAX_TEXT = 200;

function file(date: string): string {
  if (!DATE.test(date)) throw new Error(`not a date: ${date}`);
  return path.join(TODAY_DIR, `${date}.json`);
}

export async function readDay(date: string): Promise<Task[]> {
  try {
    const raw = JSON.parse(await readFile(file(date), "utf8")) as { tasks?: Task[] };
    return Array.isArray(raw.tasks) ? raw.tasks : [];
  } catch {
    return [];
  }
}

async function writeDay(date: string, tasks: Task[]): Promise<void> {
  await mkdir(TODAY_DIR, { recursive: true });
  const to = file(date);
  const tmp = `${to}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify({ date, tasks }, null, 1), "utf8");
  await rename(tmp, to);
}

/** Every day on disk, in brief. */
export async function history(): Promise<Day[]> {
  const names = await readdir(TODAY_DIR).catch(() => [] as string[]);
  const out: Day[] = [];
  for (const name of names) {
    const date = name.replace(/\.json$/, "");
    if (!DATE.test(date) || !name.endsWith(".json")) continue;
    const tasks = await readDay(date);
    out.push({ date, done: tasks.filter((t) => t.done).length, total: tasks.length, points: points(tasks) });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** The latest earlier day that left something unfinished and not yet brought over. */
export async function unfinishedBefore(date: string): Promise<{ date: string; tasks: Task[] } | null> {
  const days = (await history()).filter((d) => d.date < date && d.done < d.total).reverse();
  for (const d of days) {
    const open = (await readDay(d.date)).filter((t) => !t.done && !t.from?.startsWith("moved:"));
    if (open.length) return { date: d.date, tasks: open };
  }
  return null;
}

export type Change =
  | { action: "add"; text: string; size: Size }
  | { action: "toggle"; id: string }
  | { action: "remove"; id: string }
  | { action: "rename"; id: string; text: string }
  | { action: "resize"; id: string; size: Size }
  | { action: "carry" };

const SIZES = new Set([1, 2, 3]);

/** Apply one change to a day, and return the day as it now is. */
export async function change(date: string, c: Change): Promise<Task[]> {
  const tasks = await readDay(date);
  const find = (id: string) => {
    const t = tasks.find((x) => x.id === id);
    if (!t) throw new Error("That task is not on this day.");
    return t;
  };
  const clean = (text: string) => {
    const t = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
    if (!t) throw new Error("A task needs some words.");
    return t;
  };

  if (c.action === "add") {
    if (tasks.length >= MAX_TASKS) throw new Error(`A day holds at most ${MAX_TASKS} tasks.`);
    if (!SIZES.has(c.size)) throw new Error("A task is small, medium or big.");
    tasks.push({ id: randomUUID(), text: clean(c.text), size: c.size, done: false });
  } else if (c.action === "toggle") {
    const t = find(c.id);
    t.done = !t.done;
    if (t.done) t.doneAt = new Date().toISOString();
    else delete t.doneAt;
  } else if (c.action === "remove") {
    find(c.id);
    tasks.splice(tasks.findIndex((t) => t.id === c.id), 1);
  } else if (c.action === "rename") {
    find(c.id).text = clean(c.text);
  } else if (c.action === "resize") {
    if (!SIZES.has(c.size)) throw new Error("A task is small, medium or big.");
    find(c.id).size = c.size;
  } else if (c.action === "carry") {
    const earlier = await unfinishedBefore(date);
    if (!earlier) throw new Error("Nothing is left over from an earlier day.");
    const room = MAX_TASKS - tasks.length;
    const moving = earlier.tasks.slice(0, room);
    for (const t of moving) {
      tasks.push({ id: randomUUID(), text: t.text, size: t.size, done: false, from: earlier.date });
    }
    // Marked on the earlier day, so it is not offered twice.
    const old = await readDay(earlier.date);
    for (const t of old) if (moving.some((m) => m.id === t.id)) t.from = `moved:${date}`;
    await writeDay(earlier.date, old);
  } else {
    throw new Error("unknown change");
  }
  await writeDay(date, tasks);
  return tasks;
}
