/**
 * Stage four, running: the sitting and the bench, as the desk drives them.
 *
 * Same arrangement as `teach.ts`, and for the same reason — nothing here
 * runs a tutor. `services/ingest/pipeline/sitting.py` sends the turn,
 * writes the transcript and audits what came back; this spawns it and
 * renders the record. The audit in particular must not be reimplemented:
 * a check that says the escape line is missing when it is there would send
 * someone looking for a bug in the tutor.
 *
 * The timeouts here are long because the work is a model call. A turn has
 * taken thirteen to thirty-five seconds on haiku, and a bench of four arms
 * runs them concurrently and still needs a minute or two.
 */
import { pyJson, pyRead, tutorWatch } from "./pipeline.ts";
import { cut } from "./lesson.ts";
import { renderTurn } from "./render.ts";
import {
  cleanKnobs,
  isUnitId,
  type Bench,
  type Sitting,
  type Turn,
} from "./tutor.ts";

// Pure: shapes and the failed-check reader. See `tutor.ts` -- a client
// component importing either from here would pull `node:child_process`
// into the bundle and fail the route at build.
export { failed } from "./tutor.ts";
export type { Arm, Audit, Bench, Checks, Sitting, Turn } from "./tutor.ts";

/**
 * One tutor turn, rendered: prose through the sanitiser and KaTeX, figures
 * left as the JSON a component will draw from.
 *
 * `html` is kept alongside for anything that still wants the whole turn as
 * one string. It is the prose only -- a reader who got the figures as raw
 * JSON in the middle of a sentence would be worse off than one who got the
 * prose with a gap.
 */
async function render(
  text: string,
  assets: string,
): Promise<Pick<Turn, "html" | "parts">> {
  const pieces = cut(text);
  const parts: NonNullable<Turn["parts"]> = [];
  let html = "";
  for (const piece of pieces) {
    if (piece.kind === "viz") {
      parts.push({ kind: "viz", spec: piece.spec });
      continue;
    }
    const r = await renderTurn(piece.markdown, assets);
    parts.push({ kind: "prose", html: r.html });
    html += r.html;
  }
  return { html, parts };
}

/** One turn: 900s in the Python, and a little more here to let it say so. */
const TURN_MS = 960_000;
/** A bench runs its arms concurrently, but a slow one holds the result. */
const BENCH_MS = 1_200_000;

/**
 * Every tutor turn, rendered to HTML.
 *
 * Done here rather than in the Python because the markdown stack is here,
 * and done on the way out rather than at write time because the rendering
 * is derived: improve it and every sitting already on disk improves with
 * it. The raw text is kept beside it — when you are judging a tutor, a
 * table it wrote wrongly is a finding, and the rendered view hides it.
 */
async function rendered<T extends { turns: Turn[] }>(
  rec: T,
  assets: string,
): Promise<T> {
  const turns = await Promise.all(
    rec.turns.map(async (t) =>
      t.role === "tutor" && t.text
        ? { ...t, ...(await render(t.text, assets)) }
        : t,
    ),
  );
  return { ...rec, turns };
}

function unit(u: string): string {
  if (!isUnitId(u)) throw new Error(`not a unit id: ${u}`);
  return u;
}

/** Same discipline as `unit`: this becomes a subprocess argument. */
function seqArg(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 999)
    throw new Error(`not a sitting number: ${n}`);
  return String(n);
}

/**
 * The sitting so far, with its audits recomputed, or null if none was run.
 *
 * `seq` picks one of a unit's sittings; without it you get the latest,
 * which is the one being taught. An earlier one is read-only in practice —
 * a reply appends to the last sitting, never to the one you are looking at.
 */
/**
 * The turn being written right now, as far as it has got, or null.
 *
 * The sitting writes it while a local model streams and deletes it when the turn
 * ends, so a missing file is the normal case.
 */
/** End the unit at its latest sitting, or reopen it: an ended sitting takes no more replies. */
export async function endSitting(bookMd: string, u: string, assets: string, reopen = false): Promise<Sitting> {
  return rendered(
    await pyJson<Sitting>("sitting.py", [bookMd, "--unit", unit(u), reopen ? "--reopen" : "--end", "--json"], 60_000),
    assets,
  );
}

/** The units whose latest sitting was ended, for the tick beside them in the unit list. */
export async function endedUnits(bookMd: string): Promise<Set<string>> {
  const { readdir, readFile } = await import("node:fs/promises");
  const path = await import("node:path");
  const { bookSlug, stateDir } = await import("./state.ts");
  const dir = path.join(stateDir(await bookSlug(bookMd)), "sittings");
  const latest = new Map<string, { n: number; file: string }>();
  for (const f of await readdir(dir).catch(() => [] as string[])) {
    const m = /^(\d{3}-\d{2})(?:-(\d+))?\.json$/.exec(f);
    if (!m) continue;
    const n = Number(m[2] ?? 1);
    if ((latest.get(m[1])?.n ?? 0) < n) latest.set(m[1], { n, file: f });
  }
  const out = new Set<string>();
  await Promise.all(
    [...latest].map(async ([u, { file }]) => {
      try {
        if ((JSON.parse(await readFile(path.join(dir, file), "utf8")) as { ended?: string }).ended) out.add(u);
      } catch {
        /* unreadable: not ended */
      }
    }),
  );
  return out;
}

export async function readDraft(
  bookMd: string,
  u: string,
): Promise<string | null> {
  const { readFile } = await import("node:fs/promises");
  const path = await import("node:path");
  const { bookSlug, stateDir } = await import("./state.ts");
  try {
    return await readFile(
      path.join(
        stateDir(await bookSlug(bookMd)),
        "sittings",
        `${unit(u)}.draft.txt`,
      ),
      "utf8",
    );
  } catch {
    return null;
  }
}

export async function readSitting(
  bookMd: string,
  u: string,
  assets: string,
  seq?: number,
): Promise<Sitting | null> {
  const args = [bookMd, "--unit", unit(u), "--show", "--json"];
  if (seq !== undefined) args.push("--sitting", seqArg(seq));
  let d = await pyRead<Sitting | { sitting: null }>(
    "sitting.py",
    args,
    60_000,
    await tutorWatch(bookMd, "sittings", "segments", "partition.json"),
  );
  // "No sitting" is asked again rather than trusted from memory: a remembered empty answer once
  // hid sittings that were on disk, and asking again costs one short read.
  if ("sitting" in d && d.sitting === null)
    d = await pyJson<Sitting | { sitting: null }>("sitting.py", args, 60_000);
  if ("sitting" in d && d.sitting === null) return null;
  return rendered(d as Sitting, assets);
}

export async function startSitting(
  bookMd: string,
  u: string,
  assets: string,
  overrides: Record<string, string> = {},
  model?: string,
  /** A tutor workflow to open crux first through (`v6`); the sitting keeps its crux for every later turn. */
  teach?: string,
  /** The tutor the source's flow chose (`tutorWay` in lib/sourceflow.ts): the whole unit, its ideas, or crux first. */
  way?: "whole" | "ideas" | "crux" | "classroom",
): Promise<Sitting> {
  const { knobs } = cleanKnobs(overrides);
  const args = [bookMd, "--unit", unit(u), "--start", "--json"];
  for (const [k, v] of Object.entries(knobs)) args.push("--knob", `${k}=${v}`);
  if (model) args.push("--model", model);
  if (teach && /^(v\d+|crux)$/.test(teach)) args.push("--teach", teach);
  if (way) args.push("--way", way);
  return rendered(await pyJson<Sitting>("sitting.py", args, TURN_MS), assets);
}

/**
 * Open the next sitting of this unit, beside the one already there.
 *
 * For a unit that hit the round-trip cap. The cap exists so a long session
 * stops honestly instead of compressing the beats it has left into a
 * summary, and this is the way on from it — the earlier transcript stays
 * on disk, which before this it could not.
 *
 * No knobs, deliberately. A continuation inherits the configuration of the
 * sitting it follows, because the two files are one lesson in two parts;
 * sending the panel's current knobs would let a unit be taught half
 * `socratic` and half `direct` depending on what the panel happened to
 * show when you pressed the button.
 */
export async function continueSitting(
  bookMd: string,
  u: string,
  assets: string,
): Promise<Sitting> {
  return rendered(
    await pyJson<Sitting>(
      "sitting.py",
      [bookMd, "--unit", unit(u), "--again", "--json"],
      TURN_MS,
    ),
    assets,
  );
}

/**
 * Answer the tutor. The knobs are not passed: a sitting runs under the
 * settings it opened with, so the transcript is a record of one
 * configuration rather than of several.
 */
export async function saySitting(
  bookMd: string,
  u: string,
  text: string,
  assets: string,
): Promise<Sitting> {
  if (!text.trim()) throw new Error("an empty reply is not a turn");
  return rendered(
    await pyJson<Sitting>(
      "sitting.py",
      [bookMd, "--unit", unit(u), "--say", text, "--json"],
      TURN_MS,
    ),
    assets,
  );
}

/**
 * Make the turn after "Next" before it is pressed. It waits beside the record, not in it, so a
 * sitting's turns stay in order; the answer says whether one is ready.
 */
export async function aheadSitting(bookMd: string, u: string): Promise<{ ahead: boolean }> {
  return pyJson<{ ahead: boolean }>(
    "sitting.py",
    [bookMd, "--unit", unit(u), "--say", "Next.", "--ahead", "--json"],
    TURN_MS,
  );
}

/** Put the turn made ahead into the record, or null when there is none for the sitting as it stands. */
export async function takeSitting(
  bookMd: string,
  u: string,
  assets: string,
): Promise<Sitting | null> {
  const d = await pyJson<Sitting | { sitting: null }>(
    "sitting.py",
    [bookMd, "--unit", unit(u), "--take", "--json"],
    60_000,
  );
  if ("sitting" in d && d.sitting === null) return null;
  return rendered(d as Sitting, assets);
}

/**
 * Throw one sitting away — the latest, unless `seq` names another.
 *
 * The latest because that is the one on screen. A unit with two sittings
 * loses the second and keeps the first, so this stays the inverse of
 * continuing rather than a way to lose both by accident.
 */
export async function resetSitting(
  bookMd: string,
  u: string,
  seq?: number,
): Promise<{
  removed: boolean;
  turns: number;
  path: string;
  seq: number;
  remaining: number;
}> {
  const args = [bookMd, "--unit", unit(u), "--reset", "--json"];
  if (seq !== undefined) args.push("--sitting", seqArg(seq));
  return pyJson("sitting.py", args, 60_000);
}

/** Start a unit over: every sitting set aside in `sittings/_reset/`, never deleted; its plan stays. */
export async function resetUnit(bookMd: string, u: string): Promise<{ moved: number; to: string | null; turns: number }> {
  return pyJson("sitting.py", [bookMd, "--unit", unit(u), "--reset-unit", "--json"], 60_000);
}

/** A bench arm carries one turn, so it cannot go through `rendered`. */
async function renderedArms(b: Bench, assets: string): Promise<Bench> {
  const arms = await Promise.all(
    b.arms.map(async (a) =>
      a.turn?.text
        ? { ...a, turn: { ...a.turn, ...(await render(a.turn.text, assets)) } }
        : a,
    ),
  );
  return { ...b, arms };
}

/** The last bench for this unit, kept so a page load does not re-run one. */
export async function readBench(
  bookMd: string,
  u: string,
  assets: string,
): Promise<Bench | null> {
  const d = await pyJson<Bench | { bench: null }>(
    "sitting.py",
    [bookMd, "--unit", unit(u), "--show-bench", "--json"],
    60_000,
  );
  if ("bench" in d && d.bench === null) return null;
  return renderedArms(d as Bench, assets);
}

export async function resetBench(
  bookMd: string,
  u: string,
): Promise<{ removed: boolean; path: string }> {
  return pyJson(
    "sitting.py",
    [bookMd, "--unit", unit(u), "--reset-bench", "--json"],
    60_000,
  );
}

/**
 * The same opening turn under several settings.
 *
 * `arms` are `k=v,k=v` strings, each one a setting to compare; `model=` in
 * an arm swaps the model for that arm only. They are validated in the
 * Python against `Knobs.md`, which is the one copy of what a knob accepts.
 */
export async function runBench(
  bookMd: string,
  u: string,
  arms: string[],
  assets: string,
  times = 1,
): Promise<Bench> {
  if (!arms.length) throw new Error("a bench needs at least one setting");
  const args = [
    bookMd,
    "--unit",
    unit(u),
    "--json",
    "--jobs",
    String(Math.min(4, arms.length * times)),
  ];
  if (times > 1) args.push("--repeat", String(times));
  for (const a of arms) args.push("--bench", a);
  return renderedArms(
    await pyJson<Bench>("sitting.py", args, BENCH_MS),
    assets,
  );
}
