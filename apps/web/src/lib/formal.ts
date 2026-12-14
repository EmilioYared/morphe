/**
 * The formal graph: what the Lean library in `services/formal/` defines and proves,
 * and what each piece rests on. Written by `formalgraph.py`; every edge is one Lean
 * found in an elaborated term.
 *
 * This module is the shape of that file and the diagram's layout, with no file
 * access, so the tests and the browser can both use it.
 */

/** How far a declaration is proved. */
export type FormalStatus = "checked" | "defined" | "sorry" | "rests" | "asserted";

/**
 * Which layer a node is in. `formal` is what Lean proves; an `interpretation` is a
 * functor from an olog into it. The rest is asserted: an `olog` and its `concept`s,
 * `relation`s and `fact`s, and the `claim`s a source makes about them, which Lean only
 * checks are well formed.
 */
export type FormalLayer = "formal" | "interpretation" | "olog" | "concept" | "relation" | "fact" | "claim";

export const ASSERTED: ReadonlySet<FormalLayer> = new Set(["olog", "concept", "relation", "fact", "claim"]);

export interface FormalNode {
  id: string;
  short: string;
  module: string;
  kind: "theorem" | "def" | "structure" | "inductive" | "axiom" | "opaque" | "other";
  status: FormalStatus;
  /** The whole type, binders and all. */
  type: string;
  /** Its explicit hypotheses, `name : type`, as the infoview lists them. */
  hyps?: string[];
  /** What is to be shown, or for a definition what it gives. */
  goal?: string;
  doc: string | null;
  line: number | null;
  source: string;
  fields: string[];
  mathlib: string[];
  layer?: FormalLayer;
  /** A concept's noun phrase, a relationship's verb phrase, a claim's plain words. */
  label?: string | null;
  /** The sentence it quotes from its source. */
  quote?: string | null;
  /** A claim's kind of evidence: empirical, definitional, procedural, normative. */
  evidence?: string | null;
  /** A relationship's ends: the concepts it goes from, and to. */
  from?: string[];
  to?: string[];
  /** What a relationship gives when it goes to no concept: `ℝ`, `Bool`. */
  codomain?: string;
  /** An interpretation's map: each olog field, and what it is sent to. */
  interprets?: { of: string; map: { field: string; targets: string[]; mathlib: string[]; value: string }[] };
  /** The theorems proving a claim in a model. */
  holds_in?: string[];
  /** For a relationship: whether it is an aspect (functional) or a relation (not). */
  functional?: boolean;
  /** For a fact: its two sides, each a path of aspects in order, as the olog states them. */
  paths?: { lhs: string[]; rhs: string[] };
}

export interface FormalModule {
  id: string;
  file: string;
  /** The pipeline's slug for the source it formalizes. */
  source: string | null;
  reads: string | null;
  title: string | null;
  /** `autoformal.py, <model>, <date>` when a model drafted it. */
  drafted?: string | null;
  /** The unit a drafted module came from. */
  unit?: string | null;
  model?: string | null;
  rounds?: number | null;
  /** What the model judged it could not formalize, each with its quote. */
  informal?: { quote: string; why: string; placed: [number, number] | null }[];
  /** Where the source opens in the app, added when the graph is read. */
  href?: string | null;
}

export interface FormalError {
  file: string;
  line: number;
  message: string;
}

export interface FormalGraph {
  built: string;
  lean: string;
  stale: boolean;
  errors: FormalError[];
  modules: FormalModule[];
  nodes: FormalNode[];
  /** `[a, b]`: `a` uses `b`. */
  edges: [string, string][];
  summary: { nodes: number; edges: number; checked: number; defined: number; sorry: number; rests: number };
}

/** A unit reference and a name, `<source>/<unit>.<Name>`, as a graph id. */
export function knowledgeId(ref: string): string {
  const slash = ref.indexOf("/");
  return slash < 0 ? ref : `Knowledge.${ref.slice(0, slash)}.${ref.slice(slash + 1)}`;
}

export const STATUS_LABEL: Record<FormalStatus, string> = {
  checked: "proved",
  defined: "defined",
  sorry: "sorry",
  rests: "rests on a sorry",
  asserted: "asserted by the source",
};

/** Short forms of a claim's evidence, for a label. */
export const EVIDENCE: Record<string, string> = {
  empirical: "emp",
  definitional: "def",
  procedural: "proc",
  normative: "norm",
};

/** Where Mathlib documents a declaration. */
export function mathlibDoc(name: string): string {
  return `https://leanprover-community.github.io/mathlib4_docs/find/?pattern=${encodeURIComponent(name)}#doc`;
}

export interface Placed {
  id: string;
  /** Column: how many steps of "uses" lie beneath it. Foundations are column 0. */
  col: number;
  /** Row within its column. */
  row: number;
}

/**
 * A layered layout, as a commuting diagram is drawn: what everything rests on at
 * the left, what rests on the most at the right, and every arrow pointing right.
 *
 * A node's column is one more than the deepest thing it uses. Within a column,
 * nodes keep to their module, then are ordered by the mean row of their
 * neighbours, a few sweeps each way, so arrows cross as little as they can.
 */
export function layout(nodes: Pick<FormalNode, "id" | "module" | "line">[], edges: [string, string][]): Placed[] {
  const ids = new Set(nodes.map((n) => n.id));
  const uses = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  const usedBy = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  for (const [a, b] of edges) {
    if (!ids.has(a) || !ids.has(b) || a === b) continue;
    uses.get(a)!.push(b);
    usedBy.get(b)!.push(a);
  }

  const col = new Map<string, number>();
  const visiting = new Set<string>();
  const depth = (id: string): number => {
    const known = col.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return 0; // Lean has no cycles; a bad file must not hang the page.
    visiting.add(id);
    const d = Math.max(-1, ...uses.get(id)!.map(depth)) + 1;
    visiting.delete(id);
    col.set(id, d);
    return d;
  };
  nodes.forEach((n) => depth(n.id));

  const modOrder = [...new Set(nodes.map((n) => n.module))];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const columns: string[][] = [];
  for (const n of nodes) (columns[col.get(n.id)!] ??= []).push(n.id);
  for (const c of columns) {
    c?.sort((a, b) => {
      const ma = modOrder.indexOf(byId.get(a)!.module);
      const mb = modOrder.indexOf(byId.get(b)!.module);
      return ma - mb || (byId.get(a)!.line ?? 0) - (byId.get(b)!.line ?? 0);
    });
  }

  const rowOf = new Map<string, number>();
  const index = () => columns.forEach((c) => c?.forEach((id, i) => rowOf.set(id, i)));
  index();
  const mean = (xs: string[]) => (xs.length ? xs.reduce((s, x) => s + rowOf.get(x)!, 0) / xs.length : null);
  for (let sweep = 0; sweep < 4; sweep++) {
    const order = sweep % 2 === 0 ? columns.keys() : [...columns.keys()].reverse();
    for (const k of order) {
      const c = columns[k];
      if (!c) continue;
      const key = new Map(
        c.map((id, i) => {
          const m = mean(sweep % 2 === 0 ? uses.get(id)! : usedBy.get(id)!);
          // Module first, so a file's declarations stay together.
          return [id, modOrder.indexOf(byId.get(id)!.module) * 1000 + (m ?? i)];
        }),
      );
      c.sort((a, b) => key.get(a)! - key.get(b)!);
      index();
    }
  }

  return nodes.map((n) => ({ id: n.id, col: col.get(n.id)!, row: rowOf.get(n.id)! }));
}

/** Everything a node rests on, at any depth. */
export function beneath(id: string, edges: [string, string][]): Set<string> {
  const out = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const x = stack.pop()!;
    for (const [a, b] of edges) {
      if (a === x && !out.has(b)) {
        out.add(b);
        stack.push(b);
      }
    }
  }
  return out;
}

// --------------------------------------------------------------- as a category

/** A statement's outermost relation, outside every bracket: `↔`, `⇒`, `∧`, `=`, `≤`, ... */
export function relationOf(goal: string): string | null {
  // Loosest first: in `a = b ∧ c ≤ d` the statement is a conjunction.
  const ranks: [string, string][] = [
    ["↔", "↔"],
    ["→", "⇒"],
    ["∨", "∨"],
    ["∧", "∧"],
    ["≠", "≠"],
    ["≤", "≤"],
    ["≥", "≥"],
    ["∈", "∈"],
    ["<", "<"],
    [">", ">"],
    ["=", "="],
  ];
  const top = new Set<number>();
  let depth = 0;
  for (let i = 0; i < goal.length; i++) {
    const c = goal[i];
    if ("([{⟨".includes(c)) depth++;
    else if (")]}⟩".includes(c)) depth = Math.max(0, depth - 1);
    else if (depth === 0) top.add(i);
  }
  // A top-level binder's body runs to the end: `∀ x, ...` hides what follows it.
  let cut = -1;
  for (const m of goal.matchAll(/\bfun\b|[∀∃λ]/g)) {
    if (top.has(m.index)) {
      cut = m.index;
      break;
    }
  }
  for (const [sym, shown] of ranks) {
    for (let i = goal.indexOf(sym); i !== -1; i = goal.indexOf(sym, i + 1)) {
      if (!top.has(i) || (cut !== -1 && i > cut)) continue;
      const before = goal[i - 1] ?? " ";
      const after = goal[i + 1] ?? " ";
      // `=>`, `:=`, `<|`, `|>`, `->` are syntax, not relations.
      if (sym === "=" && (after === ">" || before === ":" || before === "=" || after === "=")) continue;
      if ((sym === "<" || sym === ">") && (after === "|" || before === "|" || before === "-" || after === "=" || before === "=")) continue;
      return shown;
    }
  }
  return null;
}

const tail = (id: string) => id.slice(id.lastIndexOf(".") + 1);
/** Where `name` first stands as a whole name in `text`, or -1. */
function nameAt(text: string, name: string): number {
  const safe = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // A dot may come before: `Formal.gameValue`, and `(g.comp f)` in dot notation.
  const m = new RegExp(`(^|[^\\w'])(${safe})(?![\\w'])`).exec(text);
  return m ? m.index + m[1].length : -1;
}

export interface ModuleObject {
  id: string;
  module: string;
  objects: number;
  morphisms: number;
  open: number;
  /** Concepts, relationships and claims the file asserts. */
  asserted: number;
}

/** The library as a category of modules: an arrow `[from, to, n]` means `to` uses `from` n times. */
export function modulesView(g: Pick<FormalGraph, "modules" | "nodes" | "edges">): {
  modules: ModuleObject[];
  arrows: [string, string, number][];
} {
  const modOf = new Map(g.nodes.map((n) => [n.id, n.module]));
  const modules = g.modules.map((m) => {
    const own = g.nodes.filter((n) => n.module === m.id);
    return {
      id: m.id,
      module: m.id,
      objects: own.filter((n) => n.kind !== "theorem" && !ASSERTED.has(n.layer ?? "formal")).length,
      morphisms: own.filter((n) => n.kind === "theorem").length,
      open: own.filter((n) => n.status === "sorry").length,
      asserted: own.filter((n) => n.layer === "concept" || n.layer === "relation" || n.layer === "claim").length,
    };
  });
  const count = new Map<string, number>();
  for (const [a, b] of g.edges) {
    const ma = modOf.get(a);
    const mb = modOf.get(b);
    if (!ma || !mb || ma === mb) continue;
    const k = `${mb}\u0000${ma}`;
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  const arrows = [...count].map(([k, n]) => {
    const [from, to] = k.split("\u0000");
    return [from, to, n] as [string, string, number];
  });
  return { modules, arrows };
}

export interface Morphism {
  /** The theorem, relationship or claim. */
  id: string;
  /** A theorem is proved; a relationship or a claim is asserted. */
  layer: "proved" | "asserted";
  /** The object it is read from, and the object it is read to; `to` is null for a property of one. */
  from: string;
  to: string | null;
  rel: string | null;
  /** Further objects the statement mentions, past the first two. */
  also: string[];
}

export interface CategoryView {
  /** Definitions and structures: this module's own, and others' it relates to (`ghost`). */
  objects: { id: string; ghost: boolean }[];
  morphisms: Morphism[];
  /** Theorems that mention no object: facts the module needs on the way. */
  facts: string[];
  /** `[from, to]`: definition `to` is built from `from`. */
  built: [string, string][];
  /** `[a, b]`: theorem `a`'s proof uses theorem `b`, as morphisms compose. */
  composes: [string, string][];
  /** Functors from an olog into the formal layer: each concept, and what it is sent to. */
  functors: { id: string; maps: { from: string; to: string | null; value: string }[] }[];
}

/** A value a relationship gives that is no concept, `ℝ` or `Bool`, drawn as a small object. */
export const VALUE = "value:";

/**
 * One module read as a category: its definitions are the objects, and each theorem is a
 * morphism between the definitions its statement mentions, in the order it mentions them.
 * A theorem about one definition is a property of it, drawn as a loop.
 *
 * Which definitions a theorem relates is what its statement uses; the direction is only
 * the order they appear in. It is a way to read the module, and the exact statement is
 * always beside it.
 */
export function categoryView(g: Pick<FormalGraph, "nodes" | "edges">, module: string): CategoryView {
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const uses = new Map<string, string[]>();
  for (const [a, b] of g.edges) (uses.get(a) ?? uses.set(a, []).get(a)!).push(b);
  const layer = (id: string) => byId.get(id)?.layer ?? "formal";
  // Objects: definitions and concepts. Not theorems, relationships, claims, ologs or functors.
  const isObject = (id: string) =>
    byId.get(id)?.kind !== "theorem" && (layer(id) === "formal" || layer(id) === "concept");
  const own = g.nodes.filter((n) => n.module === module);

  const objects = new Map<string, boolean>();
  for (const n of own) if (isObject(n.id)) objects.set(n.id, false);
  const touch = (id: string) => {
    if (!objects.has(id)) objects.set(id, byId.get(id)?.module !== module);
  };

  const morphisms: Morphism[] = [];
  const facts: string[] = [];
  const composes: [string, string][] = [];
  for (const t of own.filter((n) => n.kind === "theorem")) {
    const said = t.goal ?? t.type;
    const statement = [said, ...(t.hyps ?? [])].join("\n");
    const used = (uses.get(t.id) ?? []).filter((u) => byId.has(u));
    for (const u of used) if (!isObject(u)) composes.push([t.id, u]);
    const rel = used
      .filter((u) => isObject(u) && nameAt(statement, tail(u)) !== -1)
      .map((u) => ({ u, at: nameAt(said, tail(u)) }))
      .sort((a, b) => (a.at < 0 ? 1e9 : a.at) - (b.at < 0 ? 1e9 : b.at))
      .map((x) => x.u);
    if (!rel.length) {
      facts.push(t.id);
      continue;
    }
    rel.forEach(touch);
    morphisms.push({ id: t.id, layer: "proved", from: rel[0], to: rel[1] ?? null, rel: relationOf(said), also: rel.slice(2) });
  }

  // A relationship goes from the concepts it takes to the concept it gives, or to the
  // value it gives when that is no concept.
  for (const r of own.filter((n) => n.layer === "relation")) {
    const from = (r.from ?? []).filter((x) => byId.has(x));
    const to = (r.to ?? []).filter((x) => byId.has(x));
    const end = to[0] ?? (r.codomain ? VALUE + r.codomain.replace(/^self\./, "") : null);
    const start = from[0] ?? end;
    if (!start) continue;
    [...from, ...to].forEach(touch);
    if (end?.startsWith(VALUE) && !objects.has(end)) objects.set(end, false);
    morphisms.push({ id: r.id, layer: "asserted", from: start, to: end === start ? null : end, rel: null, also: from.slice(1) });
  }

  // A claim, or a fact the olog states, relates the concepts it mentions, directly or
  // through the relationships it mentions.
  for (const c of own.filter((n) => n.layer === "claim" || n.layer === "fact")) {
    const seen: string[] = [];
    for (const u of uses.get(c.id) ?? []) {
      const n = byId.get(u);
      if (!n) continue;
      const ends = n.layer === "concept" ? [u] : n.layer === "relation" ? [...(n.from ?? []), ...(n.to ?? [])] : [];
      for (const e of ends) if (byId.has(e) && !seen.includes(e)) seen.push(e);
    }
    for (const u of uses.get(c.id) ?? []) if (byId.get(u)?.layer === "relation") composes.push([c.id, u]);
    if (!seen.length) {
      facts.push(c.id);
      continue;
    }
    seen.forEach(touch);
    morphisms.push({ id: c.id, layer: "asserted", from: seen[0], to: seen[1] ?? null, rel: null, also: seen.slice(2) });
  }

  // An interpretation sends each concept somewhere in the formal layer.
  const functors: CategoryView["functors"] = [];
  for (const i of own.filter((n) => n.layer === "interpretation" && n.interprets)) {
    const maps = i.interprets!.map
      .filter((m) => byId.get(m.field)?.layer === "concept")
      .map((m) => {
        const to = m.targets.find((t) => isObject(t)) ?? null;
        if (to) touch(to);
        touch(m.field);
        return { from: m.field, to, value: m.value };
      });
    functors.push({ id: i.id, maps });
  }

  const built: [string, string][] = [];
  for (const [id, ghost] of [...objects]) {
    if (ghost) continue;
    if (id.startsWith(VALUE) || layer(id) === "concept") continue;
    for (const u of uses.get(id) ?? []) {
      if (!isObject(u) || u === id || !byId.has(u)) continue;
      touch(u);
      built.push([u, id]);
    }
  }
  return { objects: [...objects].map(([id, ghost]) => ({ id, ghost })), morphisms, facts, built, composes, functors };
}

// --------------------------------------------------------------- the knowledge base

/** The module a unit's olog is drawn as. */
export function knowledgeModule(source: string, unit: string): string {
  return `Knowledge.${source}.${unit}`;
}

