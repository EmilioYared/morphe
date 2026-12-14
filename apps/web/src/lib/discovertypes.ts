/**
 * Discovering correspondences (`services/ingest/pipeline/discover.py`), as the browser reads it: a
 * run's record and the pure helpers. The reader that opens the files is `discover.ts`, on the server.
 */
export type Kind = "isomorphism" | "equivalence" | "duality" | "adjunction" | "shared structure" | "representation" | "analogy";
export type Status = "proved" | "stated" | "refused" | "analogy";

export interface Hypothesis {
  kind: Kind;
  title: string;
  other: string;
  other_from: "mathlib" | "kept" | "new";
  mapping: string;
  assumptions: string[];
  preserves: string[];
  why: string;
  lean: string;
  status: Status;
  errors: string[];
  problems: string[];
  rounds: number;
  /** What `corr`'s type showed, against the kind claimed (runs since 2026-11-18). */
  obligation?: {
    types: Record<string, string>;
    earned: boolean;
    why: string;
    axioms: string[];
    /** The Mathlib declaration `corr` simply is, when it builds nothing of its own. */
    direct: string | null;
    /** `corr` only unpacks or repacks what it was given: no lemma, no tactic that does work. */
    restatement?: boolean;
    /** The Mathlib lemma that closes `corr`'s statement by itself (`exact?`), when one does. */
    mathlib?: string | null;
  } | null;
  /** Further results the correspondence states, in theorems named `claim_<what>`. */
  claims?: Claim[];
  /** Which round found it: 1, or a later round of the loop that looks past the best so far. */
  round?: number;
  /** What it is worth: proved, its kind shown, new, and what it carried across. */
  score?: number;
  /** Partner theorems derived on the structure's side through `corr`, each decided by Lean. */
  transported?: { name: string; statement: string; status: "proved" | "refused"; through_corr: boolean }[];
}

export interface Claim {
  name: string;
  type: string | null;
  axioms: string[];
  status: "proved" | "stated";
  restatement: boolean;
  direct: string | null;
  mathlib: string | null;
}

/** The Mathlib lemma a statement already is, found by its proof or by Lean's library search. */
export function inMathlib(o: { direct?: string | null; mathlib?: string | null } | null | undefined): string | null {
  return o ? o.direct || o.mathlib || null : null;
}

export interface Transfer {
  name: string;
  statement?: string;
  status?: "proved" | "refused";
  fails: boolean;
}

export interface Analogy {
  part: string;
  lead: string;
  field: string;
  theorems?: { name: string; type: string }[];
  held?: Transfer[];
  broke?: Transfer[];
  unsettled?: Transfer[];
  strength?: number;
}

export interface Discovery {
  id: string;
  title: string;
  from: string;
  input: string;
  /** What the run was asked to relate, when it was told. */
  question?: string;
  model: string;
  started: string;
  finished?: string;
  /** The structure as Lean states it: each declaration, a definition's equation. Runs since 2026-11-18. */
  statements?: { name: string; statement: string }[];
  queries: string[];
  /** What LeanSearch was asked, in plain mathematical English. */
  informal?: string[];
  /** A search that was skipped, and why. */
  notes?: string[];
  /** Candidates, each with the searches that found it: words, meaning (LeanSearch), shape. */
  mathlib: { name: string; kind?: string; type: string; doc: string; by?: ("words" | "meaning" | "shape")[] }[];
  kept: { key: string; title: string; statement: string }[];
  hypotheses: Hypothesis[];
  /** What the structure's parts were shown to do, before anyone said what it is. */
  properties?: { name: string; statement: string }[];
  /** Mathlib concepts that behave like each part, matched on those properties with names ignored. */
  profiles?: Record<string, { name: string; score?: number }[]>;
  /** Leads from different fields, each tested by restating its own theorems for the structure. */
  analogies?: Analogy[];
  cost_usd: number;
  problems: string[];
}

/** A run as the list shows it. A run still going has no record yet, only its input. */
export interface DiscoveryHead {
  id: string;
  title: string;
  started: string;
  running: boolean;
  /** Where its structure came from: `pasted`, or `node:<source>/<unit>/<seq>/<node>`. */
  from?: string;
  /** How many of each status; absent while running. */
  counts?: Record<Status, number>;
  problems?: number;
  cost_usd?: number;
  /** The kinds its claims are, and each claim's title and partner: what a search reads. */
  kinds?: Kind[];
  claims?: string[];
}

export interface RunFilter {
  q?: string;
  kind?: Kind | "";
  /** Only runs with at least one claim of this status. */
  status?: Status | "";
}

/** The runs a search keeps: every word of the query found in the run's title, its claims' titles or
 *  their partners' names; of the kind and with a claim of the status asked for, if any. */
export function filterRuns<R extends DiscoveryHead>(runs: R[], f: RunFilter): R[] {
  const want = (f.q ?? "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return runs.filter((r) => {
    if (f.kind && !(r.kinds ?? []).includes(f.kind)) return false;
    if (f.status && !(r.counts?.[f.status] ?? 0)) return false;
    if (!want.length) return true;
    const hay = [r.title, ...(r.claims ?? []), ...(r.kinds ?? [])].join(" ").toLowerCase();
    return want.every((w) => hay.includes(w));
  });
}

/** One page of a list, and how many pages there are; a page past the end is the last. */
export function pageOf<T>(xs: T[], page: number, size: number): { items: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(xs.length / size));
  const at = Math.min(Math.max(0, page), pages - 1);
  return { items: xs.slice(at * size, at * size + size), page: at, pages };
}

/** A kept node that can be a run's starting structure: its Lean was checked. */
export interface Startable {
  key: string;
  title: string;
  source: string;
  unit: string;
  status: string;
  code: string;
}

/** How far each status lets the two bodies merge: all the way only for what Lean proves. */
export const REACH: Record<Status, number> = { proved: 1, stated: 0.72, refused: 0.3, analogy: 0.12 };

export const STATUS_WORDS: Record<Status, string> = {
  proved: "Lean proves it",
  stated: "Lean accepts the statement; its proof is admitted",
  refused: "Lean refuses it",
  analogy: "A likeness only: nothing stated, nothing checked",
};

export const ORIGIN_WORDS: Record<Hypothesis["other_from"], string> = {
  mathlib: "in Mathlib",
  kept: "kept from a sitting",
  new: "defined for this claim",
};

/** Whether a claim showed the kind it claims: true or false, or unknown for a run before obligations. */
export function earnedOf(h: Pick<Hypothesis, "obligation">): boolean | null {
  return h.obligation ? h.obligation.earned : null;
}

/** How far the two bodies merge: a proof of something other than the kind claimed merges less. */
export function reachOf(h: Pick<Hypothesis, "status" | "obligation">): number {
  const e = earnedOf(h);
  // A restatement is true and earned, and says nothing new: the bodies stop short of one.
  // So is one Mathlib already states: found, not made.
  if (e && (h.obligation?.restatement || inMathlib(h.obligation))) return h.status === "proved" ? 0.6 : 0.5;
  if (e === false && (h.status === "proved" || h.status === "stated")) return h.status === "proved" ? 0.5 : 0.4;
  return REACH[h.status];
}

/** The verdict in words, saying when Lean proved something other than the kind claimed. */
export function verdictOf(h: Pick<Hypothesis, "status" | "obligation" | "kind">): string {
  const e = earnedOf(h);
  if (e === false && h.status === "proved") return `Lean proves it, but not as ${article(h.kind)}`;
  if (e === false && h.status === "stated") return `Stated, and not as ${article(h.kind)}`;
  return STATUS_WORDS[h.status];
}

const article = (k: string) => (/^[aeiou]/.test(k) ? `an ${k}` : `a ${k}`);

export function countsOf(hs: Pick<Hypothesis, "status">[]): Record<Status, number> {
  const c: Record<Status, number> = { proved: 0, stated: 0, refused: 0, analogy: 0 };
  for (const h of hs) c[h.status] = (c[h.status] ?? 0) + 1;
  return c;
}

/** The strongest first: proved, then stated, then refused, then analogies; the model's order within. */
export function ranked<T extends Pick<Hypothesis, "status"> & { obligation?: Hypothesis["obligation"] }>(hs: T[]): T[] {
  const order: Status[] = ["proved", "stated", "refused", "analogy"];
  // Within a status, a claim that showed its kind before one that did not.
  const shown = (h: T) => (h.obligation && h.obligation.earned === false ? 2 : h.obligation?.restatement || inMathlib(h.obligation) ? 1 : 0);
  return hs
    .map((h, i) => ({ h, i }))
    .sort((a, b) => order.indexOf(a.h.status) - order.indexOf(b.h.status) || shown(a.h) - shown(b.h) || a.i - b.i)
    .map((x) => x.h);
}
