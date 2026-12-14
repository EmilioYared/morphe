/**
 * Which files wrote a tutor's turn, from what the sitting records: its teaching version (`teach`),
 * the turn's place, and whether the sitting asks questions.
 *
 * The prompts are the tutor's harness (`packages/tutor/config/harness/tutor/`, one file each); the
 * code is the workflow that assembles them (`services/ingest/pipeline/workflows/tutor.py`, which
 * picks the opening by version) and the modules that read them. This mirrors that choice; the test
 * checks every file named here exists, so a renamed prompt fails loudly rather than misleading.
 */

export interface Maker {
  /** From the repository root. */
  file: string;
  why: string;
  carries: "prompt" | "code";
}

const H = "packages/tutor/config/harness/tutor/";
const P = "services/ingest/pipeline/";

/** How each crux-first version kept opens: its opening prompt and its picture rules. A turn from a
 *  version since removed is shown by the files every turn goes through. */
const OPENING: Record<string, { open: string; pictures: string[] }> = {
  v5: { open: "open-term.md", pictures: ["pictures.md"] },
  v6: { open: "open-gloss.md", pictures: ["pictures.md"] },
};

/** The files behind a turn taught by an idea of the unit's plan (it carries `idea` and `title`): unit v3's, not the opening's. */
function ideaMakers(): Maker[] {
  return [
    { file: `${P}unitplan.py`, why: "the plan of ideas: v3's rules and message (PLAN_V3), the coverage check (COVER) and what it adds (ADD)", carries: "code" },
    { file: `${P}workflows/unit.py`, why: "the workflow unit v3: plans the unit, then teaches an idea a turn", carries: "code" },
    { file: `${P}sitting.py`, why: "plans the unit once, keeps the plan, and teaches its next idea", carries: "code" },
    { file: `${P}hybrid.py`, why: "the picture rules and the check of the picture", carries: "code" },
    { file: `${H}repair.md`, why: "sent back with the problems a check found", carries: "prompt" },
  ];
}

/** The files behind one turn; empty for a learner's turn. `idea`: the turn was taught by an idea of a plan. */
export function turnMakers(teach: string, index: number, questions: string, role: "tutor" | "learner", idea = false): Maker[] {
  if (role === "learner") return [];
  if (idea) return ideaMakers();
  const asks = questions !== "off";
  const o = OPENING[teach];
  if (!o) {
    // Taught the older way: the brief Control Panel's knobs build, and teach.py.
    return [
      { file: `${P}teach.py`, why: "teaches the sitting: the brief from the knobs, the lesson, the turn", carries: "code" },
      { file: `${P}sitting.py`, why: "keeps the sitting and its turns", carries: "code" },
      { file: "packages/tutor/config/Knobs.md", why: "the knobs the brief is built from", carries: "prompt" },
    ];
  }
  if (index === 0) {
    return [
      { file: `${H}crux.md`, why: "finds the unit's crux before it is taught", carries: "prompt" },
      { file: `${H}opening.md`, why: "the opening turn's template", carries: "prompt" },
      { file: `${H}${o.open}`, why: `how the opening opens (tutor ${teach})`, carries: "prompt" },
      { file: `${H}${asks ? "say-back.md" : "no-say-back.md"}`, why: asks ? "the close: say the crux back" : "the close, asking nothing back", carries: "prompt" },
      ...o.pictures.map((p) => ({ file: `${H}${p}`, why: "the rules for its pictures", carries: "prompt" as const })),
      { file: `${H}repair.md`, why: "sent back with the problems a check found", carries: "prompt" },
      { file: `${P}workflows/tutor.py`, why: `the workflow ${teach}: asks, checks and repairs`, carries: "code" },
      { file: `${P}hybrid.py`, why: "joins the prompts and checks the turn", carries: "code" },
    ];
  }
  return [
    { file: `${H}${asks ? "later.md" : "later-read.md"}`, why: asks ? "a later turn of a crux-first sitting" : "a later turn, read straight through", carries: "prompt" },
    ...o.pictures.slice(0, 1).map((p) => ({ file: `${H}${p}`, why: "the rules for its pictures", carries: "prompt" as const })),
    { file: `${P}hybrid.py`, why: "joins the prompts and checks the turn", carries: "code" },
    { file: `${P}sitting.py`, why: "keeps the sitting and its turns", carries: "code" },
  ];
}
