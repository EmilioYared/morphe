/**
 * The tutor's vocabulary: what a prompt, a plan, a turn and a bench are.
 *
 * Everything here is pure — no `node:` import, directly or through one.
 * `teach.ts` and `sitting.ts` both spawn Python, so a client component
 * that imports a type or a helper from either drags `node:child_process`
 * into the browser bundle, and Turbopack fails the whole route with
 * "the chunking context does not support external modules". That is the
 * entire reason this file exists; keep it free of imports.
 *
 * The shapes mirror what `sitting.py` and `teach.py` emit. They are not a
 * second source of truth: nothing here recomputes a check or rebuilds a
 * prompt, because the version that is wrong would be the one nobody runs.
 */

/**
 * The frontend the desk teaches on, as `Interaction.md` registers it.
 *
 * Named here rather than taken from the file's active `channel:` — that
 * one is the terminal skill's, and flipping it so the desk reads right
 * would leave the terminal told it has affordances it does not have.
 * `sitting.py` carries the same constant for the same reason.
 */
export const CHANNEL = "web-desk";

/** The eight knobs stage four reads, and their values, from `Knobs.md`. */
export const KNOBS: Record<string, string[]> = {
  pace: ["slow", "normal", "fast"],
  explanation_mode: ["direct", "socratic", "laddered", "analogy_first"],
  practice_mode: ["checkpoints", "tiered", "blooms", "recall_then_compare", "key_terms"],
  hint_floor: ["1", "2", "3"],
  tone: ["probing", "neutral", "supportive"],
  verification: ["off", "flagged_only", "all_claims"],
  source_trust: ["strict", "normal", "lenient"],
  questions: ["inline", "on_request", "off"],
};

/** A unit id and nothing else: this becomes an argument to a subprocess. */
export function isUnitId(s: string): boolean {
  return /^[0-9]{3}-[0-9]{2}$/.test(s);
}

/**
 * Knob overrides, filtered against what `Knobs.md` actually declares.
 *
 * The values reach a command line, so nothing unrecognised is forwarded
 * and the caller is told which ones were dropped rather than quietly
 * getting a prompt built from defaults.
 */
export function cleanKnobs(raw: Record<string, string | undefined>): {
  knobs: Record<string, string>;
  refused: string[];
} {
  const knobs: Record<string, string> = {};
  const refused: string[] = [];
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined || v === "") continue;
    if (!KNOBS[k] || !KNOBS[k].includes(v)) refused.push(`${k}=${v}`);
    else knobs[k] = v;
  }
  return { knobs, refused };
}

// ------------------------------------------------------------- the prompt

/** One beat of a sitting, which is one segment of the unit. */
export interface Beat {
  n: number;
  firstSentence: number;
  lastSentence: number;
  words: number;
  opening: string;
}

export interface Plan {
  unit: string;
  title: string;
  chapter: number;
  chapterTitle: string;
  pages: [number, number] | null;
  words: number;
  knobs: Record<string, string>;
  profile: { confidence: string; bands: Record<string, unknown>; source: string | null };
  beats: Beat[];
  nextSitting: Beat[];
}

export interface Prompt {
  plan: Plan;
  brief: string;
  lesson: string;
}

// ------------------------------------------------------------ the sitting

/**
 * One turn's contract checks. `null` is "does not apply to this turn" and
 * is never a failure — a reply three turns in is not failing to cover beat
 * one, and scoring it as such makes every later turn look broken.
 */
export interface Checks {
  escape_line: boolean | null;
  open_prose: boolean | null;
  worked_numbers: boolean | null;
  taught_what_was_due: boolean | null;
  said_uncalibrated: boolean | null;
}

export interface Audit {
  chars: number;
  words: number;
  questions: number;
  escapes: number;
  options: number;
  option_lines: string[];
  numbers: number;
  /** Figures mentioned, by `![` or by name. */
  figures: number;
  /** Figures actually embedded. Mentioning one is not showing it. */
  embeds: number;
  seen: string[];
  due: string[];
  due_missed: string[];
  coverage: number | null;
  defer_phrases: string[];
  asks_first_at: number | null;
  checks: Checks;
  unchecked: string[];
  channel: string;
}

export interface Turn {
  role: "tutor" | "learner";
  at: string;
  text: string;
  /**
   * The turn cut into what renders as prose and what renders as a figure.
   *
   * A ```viz block is an interactive figure with sliders on it, so it has
   * to be a React component, and a component cannot be spliced into a
   * string of HTML after the fact. The split happens before the markdown
   * pass rather than after it, so the figure's JSON never goes through a
   * parser that would smart-quote it into something that no longer
   * parses.
   *
   * Tutor turns only, like `html`, and derived rather than stored.
   */
  parts?: ({ kind: "prose"; html: string } | { kind: "viz"; spec: string })[];
  /**
   * The turn rendered, added on the way out of `sitting.ts`.
   *
   * Tutor turns only. A learner turn is what the person typed, and running
   * their prose through a markdown parser can only mangle it. Derived from
   * `text` and never stored, so a change to the renderer applies to every
   * sitting already on disk.
   */
  html?: string;
  ms?: number;
  model?: string;
  input_tokens?: number;
  cached_tokens?: number;
  output_tokens?: number;
  cost_usd?: number | null;
  audit?: Audit;
  /** Taught by a plan of ideas: which idea of the plan this turn teaches, from 1, and its title. */
  idea?: number;
  title?: string;
}

/** A unit's plan of ideas, as a sitting taught by ideas shows it (`sitting.by_plan`). */
export interface IdeaPlan {
  ideas: { title: string; crux: string; words: number }[];
  /** The ideas, by index, each sitting teaches. */
  groups: number[][];
  /** Sentences the plan left out that code gave to the idea beside them. */
  attached: number[];
}

/**
 * What a continuation carries from the sitting before it.
 *
 * The tail, not the transcript. A sitting that stops at the round-trip cap
 * is told to name what is still owed, so the close is the useful part and
 * the rest stays on disk — see `sitting.handoff` in the Python for why the
 * remaining beats are not inferred instead.
 */
export interface Handoff {
  /** The sitting this one follows. */
  seq: number;
  round_trips: number;
  /** Turns too far back to carry. On disk, not lost. */
  dropped: number;
  chars: number;
  tail: { role: "tutor" | "learner"; text: string }[];
}

export interface Sitting {
  unit: string;
  book: string;
  /**
   * Which sitting of this unit, from 1. Absent on records written before
   * sittings were sequenced, which are the first by definition.
   */
  seq?: number;
  title: string;
  started: string;
  channel: string;
  model: string;
  knobs: Record<string, string>;
  profile: string;
  beats: string[][];
  brief_chars: number;
  lesson_chars: number;
  /** Set when this sitting continues another; `null` when it opens one. */
  handoff?: Handoff | null;
  /** Round trips used, and the cap from `Interaction.md`. Both derived on
   *  read, so a cap that moves applies to sittings already on disk. */
  trips?: number;
  cap?: number;
  /** The cap is reached. Not enforcement — `say` still works past it — but
   *  it is what puts the continue button on the desk. */
  full?: boolean;
  /** Segments no sitting so far was planned to reach; while any are left the next sitting is offered. */
  left?: number;
  /** Every sitting this unit has, so an earlier one can be opened. */
  seqs?: number[];
  /** The tutor workflow version that taught it (crux first: `v6`...), absent when taught the older way. */
  teach?: string;
  /** Taught by a plan of ideas (crux first, no questions): the ideas, by index, this sitting teaches. */
  ideas?: number[];
  /** The unit's plan, derived on read for a sitting taught by ideas. */
  plan?: IdeaPlan;
  /** This sitting has taught every idea of its group. */
  done?: boolean;
  /** When the learner ended the unit here: it takes no more replies until reopened. */
  ended?: string;
  /** Taught whole: every part written at once. A classroom (unit@v5) also holds its scenes, for the player. */
  whole?: { workflow?: string; covered?: boolean; cost_usd?: number; scenes?: ClassroomScene[] };
  turns: Turn[];
}

/** A part of a classroom's slide (`workflows/classroom.py`): what the narration reveals and lights. */
export interface ScenePart {
  id: string;
  type: "text" | "bullets" | "math" | "table" | "svg" | "figure" | "code";
  text?: string;
  items?: string[];
  latex?: string;
  header?: string[];
  rows?: string[][];
  svg?: string;
  alt?: string;
  src?: string;
  caption?: string;
  code?: string;
  hidden?: boolean;
  side?: "left" | "right";
}

/** One scene of a classroom: a slide with its script, or a quiz. */
export interface ClassroomScene {
  kind: "slide" | "quiz";
  title: string;
  parts?: ScenePart[];
  script?: { do: "reveal" | "spotlight" | "say"; id?: string; text?: string }[];
  intro?: string;
  questions?: { q: string; options: string[]; answer: number; why?: string }[];
}

export interface Arm {
  label: string;
  knobs: Record<string, string>;
  model: string;
  beats?: string[][];
  next_sitting?: number;
  brief_chars?: number;
  lesson_chars?: number;
  turn?: Turn;
  audit?: Audit;
  error?: string;
}

export interface Bench {
  unit: string;
  book: string;
  at: string;
  channel: string;
  arms: Arm[];
}

/** The checks that failed. `null` is not applicable and never a failure. */
export function failed(a: Audit | undefined): string[] {
  if (!a) return [];
  return Object.entries(a.checks)
    .filter(([, v]) => v === false)
    .map(([k]) => k);
}
