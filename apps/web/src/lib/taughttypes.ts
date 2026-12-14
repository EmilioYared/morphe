/**
 * What sittings taught, as the browser reads it: the record's shape and the pure helpers. The
 * reader that opens the files is `taught.ts`, on the server.
 */
export interface TaughtNode {
  id: string;
  title: string;
  /** Mathematics as the book states it, or structure: not stated as mathematics, but with its shape. */
  kind?: "mathematics" | "structure";
  /** A structure's shape: a rule choosing by a condition, an order, a decomposition, a correspondence. */
  structure?: "decision" | "order" | "decomposition" | "correspondence";
  /** What it was set aside as, when a second reading kept it as structure. */
  from_set_aside?: { what: string; why: string } | null;
  taught: string;
  book_quote: string;
  math: { statement: string; plain: string; symbols: { symbol: string; meaning: string }[]; problems: string[] };
  /** Its form. Nodes kept since 2026-11-14 hold a form in dependent type theory (`context`,
   *  `declarations`, `laws` as types, `needs`, `checker`); earlier ones, objects and morphisms. */
  categorical: {
    framing: string;
    /** The sentence that shows the framing, and its number ([B12] the book's, [T5] the tutor's). */
    evidence: string;
    evidence_id?: string;
    why: string;
    context?: { name: string; type: string; level?: string; meaning?: string }[];
    declarations?: { name: string; kind: string; signature: string; level?: string; meaning?: string }[];
    /** The shape it was taught in: maps composed in order, and squares (two composites joined by a law). */
    shape?: {
      composites: { name: string; chain: string[] }[];
      squares: { law: string; left: string[]; right: string[] }[];
      recursions?: { of: string; on: string; base: string[]; step: string[] }[];
    };
    needs?: string[];
    checker?: "lean" | "agda";
    /** Why it was checked where it was. */
    route?: string;
    /** What it claimed about levels and needs that no law showed, taken back by code. */
    taken_back?: string[];
    objects?: { id: string; label?: string; meaning?: string }[];
    morphisms?: { id: string; label?: string; from: string; to: string; meaning?: string }[];
    equations?: { lhs: string[]; rhs: string[]; meaning?: string; evidence?: string; evidence_id?: string | null }[];
    /** What was taught about it, each with the sentence stating it. */
    laws?: { name?: string; about?: string | string[]; statement: string; tex?: string; evidence: string; evidence_id: string | null }[];
    also_fits: { framing: string; note?: string }[];
    problems: string[];
    holds: boolean;
  };
  /** How it was checked: in Lean or in Agda. */
  check?: {
    checker: "lean" | "agda";
    status: "checked" | "admitted" | "refused" | "not attempted";
    why?: string;
    code?: string;
    module?: string;
    problems?: string[];
    rounds?: number;
    /** How each law was settled: proved, true by definition (its proof only unfolds what was defined), admitted, missing. */
    laws?: Record<string, "proved" | "by definition" | "the book says" | "admitted" | "missing">;
  };
  /** Before Agda: the Lean check alone. */
  lean?: { status: "checked" | "admitted" | "refused" | "not attempted"; why?: string; lean?: string; module?: string; problems?: string[]; rounds?: number };
}

/** A node's check, from either shape of record. */
export function checkOf(n: Pick<TaughtNode, "check" | "lean">): TaughtNode["check"] | undefined {
  if (n.check) return n.check;
  if (!n.lean) return undefined;
  return { ...n.lean, checker: "lean", code: n.lean.lean };
}

export interface TaughtSitting {
  made: string;
  model: string;
  lean_model: string | null;
  cost_usd: number;
  nodes: TaughtNode[];
  not_math: { what: string; why: string }[];
  dropped: { title: string; why: string }[];
}

export interface TaughtRecord {
  source: string;
  unit: string;
  title: string | null;
  sittings: Record<string, TaughtSitting>;
}

/** Every node, newest sitting first within a unit, with where it came from. */
export function allNodes(records: TaughtRecord[]) {
  return records.flatMap((r) =>
    Object.entries(r.sittings)
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .flatMap(([seq, s]) => s.nodes.map((n) => ({ ...n, source: r.source, unit: r.unit, unitTitle: r.title, seq: Number(seq), key: `${r.source}/${r.unit}/${n.id}` }))),
  );
}

/** The nodes one source holds (all with none named) whose words hold every word of the query: its
 *  title, the tutor's words, the mathematics in plain English, its unit's title, how it was framed
 *  or what structure it has. A word matches inside a longer one ("deriv" finds "derivative"). */
export function filterNodes<N extends ReturnType<typeof allNodes>[number]>(nodes: N[], f: { source?: string; q?: string }): N[] {
  const want = (f.q ?? "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return nodes.filter((n) => {
    if (f.source && n.source !== f.source) return false;
    if (!want.length) return true;
    const hay = [n.title, n.taught, n.math?.plain ?? "", n.unitTitle ?? "", n.unit, n.categorical?.framing ?? "", n.structure ?? ""].join(" ").toLowerCase();
    return want.every((w) => hay.includes(w));
  });
}

const words = (t: string) => new Set((t.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length > 2));

/** The nodes a question is most about, written for the Librarian: the tutor's words, the
 *  mathematics, how it was framed or what structure it has, and how its check settled each law. */
export function taughtBrief(question: string, records: TaughtRecord[], limit = 6): string {
  const q = words(question);
  const scored = allNodes(records)
    .map((n) => ({ n, hit: [...words([n.title, n.taught, n.math?.plain ?? "", n.categorical?.framing ?? ""].join(" "))].filter((w) => q.has(w)).length }))
    .filter((x) => x.hit > 0)
    .sort((a, b) => b.hit - a.hit)
    .slice(0, limit);
  if (!scored.length) return "";
  const lines = ["What the learner's sittings taught, kept as nodes, most relevant first:"];
  for (const { n } of scored) {
    lines.push(`- ${n.title} (${n.unitTitle ?? n.unit}, ${n.source}, sitting ${n.seq})${n.kind === "structure" ? `, structure: ${n.structure}` : ""}; open /formal`);
    lines.push(`    the tutor taught: "${n.taught.slice(0, 400)}"`);
    if (n.math?.statement) lines.push(`    as mathematics: ${n.math.statement.slice(0, 300)}`);
    if (n.math?.plain) lines.push(`    in plain words: ${n.math.plain.slice(0, 300)}`);
    if (n.categorical?.framing) lines.push(`    framed by the book as: ${n.categorical.framing}${n.categorical.why ? ` (${n.categorical.why})` : ""}`);
    const chk = checkOf(n);
    if (chk) {
      const laws = settledCounts(chk);
      const how = laws
        ? [laws.proved && `${laws.proved} proved`, laws.definition && `${laws.definition} true by definition`, laws.said && `${laws.said} the book says`, laws.admitted && `${laws.admitted} admitted`]
            .filter(Boolean)
            .join(", ")
        : chk.status;
      lines.push(`    checked in ${chk.checker === "agda" ? "Agda" : "Lean"}: ${how}${chk.why ? `, ${chk.why}` : ""}`);
    }
  }
  return lines.join("\n");
}

/** A node's form in dependent type theory (`taught.py` step 2). */
export interface Form {
  framing: string;
  evidence: string;
  evidence_id?: string;
  why: string;
  context?: { name: string; type: string; meaning?: string }[];
  declarations?: { name: string; kind: string; signature: string; meaning?: string }[];
  laws?: { name?: string; statement: string; tex?: string; about?: string[] | string; evidence: string; evidence_id: string | null }[];
  needs?: string[];
  checker?: "lean" | "agda";
  also_fits: { framing: string; note?: string }[];
  problems: string[];
  holds: boolean;
}

/** Split a type at its top-level arrows: `(x : A) → B x → Type` is three parts. */
export function arrows(type: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of type) {
    if ("([{".includes(ch)) depth += 1;
    if (")]}".includes(ch)) depth -= 1;
    if ((ch === "→") && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  out.push(cur.trim());
  return out.filter(Boolean);
}

/** A binder `(x y : A)` or a plain type, as the type it ranges over. */
const over = (part: string) => {
  const m = /^\(\s*[^:]+:\s*(.+)\)$/.exec(part.trim());
  return (m ? m[1] : part).trim();
};

/** What to draw of a form: a box per type, with the elements of it listed inside; an arrow per
 *  function, from its domain to its codomain; and for a type family, a dashed arrow to each type
 *  it depends on, which is how a family sits over its context. */
export function formDiagram(form: Pick<Form, "declarations"> & { shape?: TaughtNode["categorical"]["shape"] }) {
  const shaped = shapeDiagram(form);
  if (shaped) return shaped;
  const boxes = new Map<string, { id: string; label: string; items: string[] }>();
  const box = (label: string) => {
    if (!boxes.has(label)) boxes.set(label, { id: `b${boxes.size}`, label, items: [] });
    return boxes.get(label)!;
  };
  const edges: { id: string; from: string; to: string; label: string; dashed: boolean }[] = [];
  // A type that applies a family (`Id x x`) is drawn as the family's own box.
  const families = new Set((form.declarations ?? []).filter((d) => d.kind === "family").map((d) => d.name));
  const typeBox = (label: string) => {
    const head = label.trim().split(/\s+/)[0];
    return box(families.has(head) ? head : label);
  };
  const edge = (from: string, to: string, label: string, dashed: boolean) => {
    const same = edges.find((e) => e.from === from && e.to === to && e.dashed === dashed && e.label.split(" ×")[0] === label);
    if (same) {
      const n = Number(/ ×(\d+)$/.exec(same.label)?.[1] ?? 1) + 1;
      same.label = `${label} ×${n}`;
    } else edges.push({ id: `e${edges.length}`, from, to, label, dashed });
  };
  for (const d of form.declarations ?? []) {
    const colon = d.signature.indexOf(":");
    if (colon < 0) continue;
    const type = d.signature.slice(colon + 1).trim();
    const parts = arrows(type);
    if (d.kind === "type" || d.kind === "structure") {
      box(d.name);
    } else if (d.kind === "family") {
      const family = box(d.name);
      for (const p of parts.slice(0, -1)) edge(family.id, typeBox(over(p)).id, "over", true);
    } else if (d.kind === "function" && parts.length >= 2) {
      const from = typeBox(parts.slice(0, -1).map(over).join(" × "));
      const to = typeBox(parts[parts.length - 1]);
      edge(from.id, to.id, d.name, false);
    } else {
      typeBox(type).items.push(d.name);
    }
  }
  return { boxes: [...boxes.values()], edges };
}

/** The shape a form was taught in, drawn as it was put together: a composite as a path of its maps,
 *  a square as two paths from one corner to the other, each corner a box named by its type. Maps
 *  from a type to itself (ℝ → ℝ) would all fold onto one box in a drawing by type, so a shape is
 *  drawn by position. Null when the form was taught in neither. */
export function shapeDiagram(form: Pick<Form, "declarations"> & { shape?: TaughtNode["categorical"]["shape"] }) {
  const squares = form.shape?.squares ?? [];
  const sides = squares.flatMap((q) => [q.left, q.right].map((c) => (c ?? []).join(" ")));
  const composites = (form.shape?.composites ?? []).filter((c) => !sides.includes((c.chain ?? []).join(" ")));
  if (!squares.length && !composites.length) return null;
  const ends = new Map<string, [string, string]>();
  for (const d of form.declarations ?? []) {
    const colon = d.signature.indexOf(":");
    const parts = colon < 0 ? [] : arrows(d.signature.slice(colon + 1).trim());
    if (parts.length >= 2) ends.set(d.name, [parts.slice(0, -1).map(over).join(" × "), parts[parts.length - 1]]);
  }
  const boxes: { id: string; label: string; items: string[] }[] = [];
  const edges: { id: string; from: string; to: string; label: string; dashed: boolean }[] = [];
  const corner = (label: string) => {
    const b = { id: `b${boxes.length}`, label, items: [] as string[] };
    boxes.push(b);
    return b.id;
  };
  // A path of maps from `from` to `to`, a fresh corner between each two.
  const path = (chain: string[], from: string, to: string) => {
    let at = from;
    chain.forEach((f, i) => {
      const next = i === chain.length - 1 ? to : corner(ends.get(f)?.[1] ?? "?");
      edges.push({ id: `e${edges.length}`, from: at, to: next, label: f, dashed: false });
      at = next;
    });
  };
  for (const q of squares) {
    const first = q.left?.[0] ?? q.right?.[0];
    const last = q.left?.[q.left.length - 1] ?? q.right?.[q.right.length - 1];
    const start = corner(ends.get(first ?? "")?.[0] ?? "?");
    const end = corner(ends.get(last ?? "")?.[1] ?? "?");
    path(q.left ?? [], start, end);
    path(q.right ?? [], start, end);
    boxes.find((b) => b.id === end)!.items.push(`≡ by ${q.law}`);
  }
  for (const c of composites) {
    const chain = c.chain ?? [];
    if (!chain.length) continue;
    const start = corner(ends.get(chain[0])?.[0] ?? "?");
    const end = corner(ends.get(chain[chain.length - 1])?.[1] ?? "?");
    path(chain, start, end);
    boxes.find((b) => b.id === end)!.items.push(`= ${c.name}`);
  }
  return { boxes, edges };
}

/** A check's laws counted by how they were settled, for a line such as "3 proved, 2 by definition". */
export function settledCounts(
  check: TaughtNode["check"] | undefined,
): { proved: number; definition: number; said: number; admitted: number; missing: number } | null {
  const laws = check?.laws;
  if (!laws || !Object.keys(laws).length) return null;
  const v = Object.values(laws);
  return {
    proved: v.filter((x) => x === "proved").length,
    definition: v.filter((x) => x === "by definition").length,
    said: v.filter((x) => x === "the book says").length,
    admitted: v.filter((x) => x === "admitted").length,
    missing: v.filter((x) => x === "missing").length,
  };
}
