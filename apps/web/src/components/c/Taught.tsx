"use client";

/**
 * What was taught: every node a sitting kept (`lib/taught.ts`), each read in four layers, in the
 * order they were made. First the tutor's own words, beside the book's sentence they explain. Then
 * the mathematics, set by KaTeX, read in plain English. Then its form in homotopy type theory, in
 * the shape it was taught: the types with their levels, the declarations, the shape (composites,
 * squares, recursions), a drawing ELK places, and the laws as types, each with its sentence. Last,
 * its check, in Lean or Agda as the levels decide, with how each law was settled: proved, true by
 * definition, or admitted. Nodes kept before the HoTT form show their objects and morphisms.
 */
import { TeachLesson } from "@/components/b/TeachLesson";
import katex from "katex";
import { useEffect, useMemo, useRef, useState } from "react";

import { Seal } from "@/components/c/Atlas";
import { elkLayout, routePath, type ElkPlaced } from "@/lib/elklayout";
import { allNodes, checkOf, formDiagram, settledCounts, shapeDiagram, type TaughtNode, type TaughtRecord, filterNodes } from "@/lib/taughttypes";

type Node = ReturnType<typeof allNodes>[number];

/** Text with `$...$` and `$$...$$` set by KaTeX; what it cannot read stays as written. */
export function Maths({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\$\$[^$]+\$\$|\$[^$]+\$)/g).map((p, i) => {
        const display = /^\$\$[^$]+\$\$$/.test(p);
        if (display || /^\$[^$]+\$$/.test(p)) {
          const tex = display ? p.slice(2, -2) : p.slice(1, -1);
          return (
            <span
              key={i}
              className={display ? "tt-display" : undefined}
              dangerouslySetInnerHTML={{ __html: katex.renderToString(tex, { throwOnError: false, displayMode: display }) }}
            />
          );
        }
        return <span key={i}>{p}</span>;
      })}
    </>
  );
}

const FRAMING: Record<string, string> = {
  morphism: "one map",
  composite: "a composite of maps",
  commutative: "a square: two ways agree",
  recursive: "a recursion",
  functor: "a functor",
  "natural-transformation": "a natural transformation",
  monoidal: "a monoidal composite",
  markov: "a morphism in a Markov category",
  universal: "a universal construction",
  hott: "homotopy type theory",
  other: "another form",
};

const BOX_H = 34;

/** How wide a line is in the font the drawing sets it in (the page's sans or mono, at a size), so a
 *  box or a label is as wide as what it holds, and nothing is cut off; an estimate on the server. */
let measurer: CanvasRenderingContext2D | null = null;
function textW(s: string, size: number, face: "--font-sans" | "--font-mono", weight = 600): number {
  if (typeof document === "undefined") return Math.round(s.length * size * 0.62);
  measurer ??= document.createElement("canvas").getContext("2d");
  if (!measurer) return Math.round(s.length * size * 0.62);
  const family = getComputedStyle(document.body).getPropertyValue(face).trim() || (face === "--font-mono" ? "monospace" : "sans-serif");
  measurer.font = `${weight} ${size}px ${family}`;
  return Math.ceil(measurer.measureText(s).width);
}
const boxW = (s: string) => Math.max(70, textW(s, 13, "--font-sans") + 24);
const itemW = (s: string) => textW(s, 11.5, "--font-mono", 500) + 24;
const labelW = (s: string) => textW(s, 12, "--font-mono") + 12;
/** Wait for the faces, so what is measured is what is drawn. */
const fontsReady = () => (typeof document !== "undefined" && document.fonts ? document.fonts.ready.then(() => undefined) : Promise.resolve());

/** The objects and morphisms, laid out by ELK; a morphism from an object to itself is listed under it. */
function CategoryDrawing({ cat }: { cat: TaughtNode["categorical"] }) {
  const [elk, setElk] = useState<ElkPlaced | null>(null);
  const name = (o: { id: string; label?: string }) => o.label || o.id;
  const objects = cat.objects ?? [];
  const morphisms = cat.morphisms ?? [];
  const loops = morphisms.filter((m) => m.from === m.to);
  const arrows = morphisms.filter((m) => m.from !== m.to);
  const key = JSON.stringify([objects, morphisms]);
  // As wide as its name and every loop listed under it.
  const objW = (o: { id: string; label?: string }) =>
    Math.max(boxW(name(o)), ...loops.filter((l) => l.from === o.id).map((l) => itemW(`↻ ${l.label || l.id}`)));
  useEffect(() => {
    let live = true;
    fontsReady().then(() => elkLayout(
      objects.map((o) => ({ id: o.id, width: objW(o), height: BOX_H + (loops.some((l) => l.from === o.id) ? 18 * loops.filter((l) => l.from === o.id).length : 0) })),
      arrows.map((m) => ({ id: m.id, from: m.from, to: m.to, label: { width: labelW((m.label || m.id).replace(/\$/g, "")), height: 18 } })),
      { "elk.layered.spacing.nodeNodeBetweenLayers": "80", "elk.spacing.nodeNode": "30" },
    ))
      .then((r) => live && setElk(r))
      .catch(() => live && setElk(null));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!elk) return <div className="tt-wait">Drawing…</div>;
  return (
    <div className="tt-cat-wrap">
    <svg className="tt-cat" width={elk.width} height={elk.height} viewBox={`0 0 ${elk.width} ${elk.height}`} role="img" aria-label="The categorical form, drawn">
      <defs>
        <marker id="tt-head" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0,0 L8,4 L0,8 z" className="tt-arrowhead" />
        </marker>
      </defs>
      {arrows.map((m) => {
        const r = elk.edges.get(m.id);
        if (!r) return null;
        return (
          <g key={m.id}>
            <path d={routePath(r.points)} className="tt-mor" markerEnd="url(#tt-head)">
              <title>{m.meaning ?? m.label ?? m.id}</title>
            </path>
            {r.label && (
              <text x={r.label.x} y={r.label.y + 4} textAnchor="middle" className="tt-morlabel">
                {(m.label || m.id).replace(/\$/g, "")}
              </text>
            )}
          </g>
        );
      })}
      {objects.map((o) => {
        const p = elk.nodes.get(o.id);
        if (!p) return null;
        const own = loops.filter((l) => l.from === o.id);
        return (
          <g key={o.id} transform={`translate(${p.x},${p.y})`} className="tt-obj">
            <title>{o.meaning ?? name(o)}</title>
            <rect width={objW(o)} height={BOX_H + 18 * own.length} />
            <text x={10} y={21}>
              {name(o)}
            </text>
            {own.map((l, i) => (
              <text key={l.id} x={10} y={BOX_H + 13 + 18 * i} className="tt-loop">
                ↻ {l.label || l.id}
              </text>
            ))}
          </g>
        );
      })}
    </svg>
    </div>
  );
}

/** How much a node's Lean holds: what it defines, and what it states and proves. */
function leanCounts(lean: string) {
  const defs = (lean.match(/^\s*(?:noncomputable\s+)?(?:def|abbrev|structure|class|inductive)\s/gm) ?? []).length;
  const theorems = (lean.match(/^\s*(?:theorem|lemma)\s/gm) ?? []).length;
  return { defs, theorems };
}

/** The tutor's text, with its markdown emphasis and code kept, and its maths set. */
function Words({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`)/g).map((part, i) =>
        /^\*\*[^*]+\*\*$/.test(part) ? (
          <b key={i}>{part.slice(2, -2)}</b>
        ) : /^\*[^*]+\*$/.test(part) ? (
          <i key={i}>{part.slice(1, -1)}</i>
        ) : /^`[^`]+`$/.test(part) ? (
          <code key={i}>{part.slice(1, -1)}</code>
        ) : (
          <Maths key={i} text={part} />
        ),
      )}
    </>
  );
}

/** A form in dependent type theory, drawn: a box per type with its elements inside, an arrow per
 *  function, and a dashed arrow from a type family to each type it depends on. */
function FormDrawing({ cat }: { cat: TaughtNode["categorical"] }) {
  const { boxes, edges } = useMemo(() => formDiagram(cat), [cat]);
  // A shape is drawn top to bottom, a square's two routes side by side, so it fits the column.
  const shaped = useMemo(() => !!shapeDiagram(cat), [cat]);
  const [elk, setElk] = useState<ElkPlaced | null>(null);
  const key = JSON.stringify([boxes, edges]);
  const height = (b: (typeof boxes)[number]) => BOX_H + 18 * (b.items.length + edges.filter((e) => e.from === b.id && e.to === b.id).length);
  // Wide enough for the longest line it holds, not only its name.
  const width = (b: (typeof boxes)[number]) =>
    Math.max(
      boxW(b.label),
      ...b.items.map((it) => itemW(/^[≡=] /.test(it) ? it : `${it} : ${b.label}`)),
      ...edges.filter((e) => e.from === b.id && e.to === b.id).map((l) => itemW(`↻ ${l.label}`)),
    );
  useEffect(() => {
    let live = true;
    fontsReady().then(() => elkLayout(
      boxes.map((b) => ({ id: b.id, width: width(b), height: height(b) })),
      edges.filter((e) => e.from !== e.to).map((e) => ({ id: e.id, from: e.from, to: e.to, label: { width: labelW(e.label), height: 18 } })),
      shaped
        ? { "elk.direction": "DOWN", "elk.layered.spacing.nodeNodeBetweenLayers": "40", "elk.spacing.nodeNode": "60" }
        : { "elk.layered.spacing.nodeNodeBetweenLayers": "80", "elk.spacing.nodeNode": "30" },
    ))
      .then((r) => live && setElk(r))
      .catch(() => live && setElk(null));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!boxes.length) return null;
  if (!elk) return <div className="tt-wait">Drawing…</div>;
  return (
    <div className="tt-cat-wrap">
      <svg className="tt-cat" width={elk.width} height={elk.height} viewBox={`0 0 ${elk.width} ${elk.height}`} role="img" aria-label="The form, drawn">
        <defs>
          <marker id="tt-head2" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0,0 L8,4 L0,8 z" className="tt-arrowhead" />
          </marker>
        </defs>
        {edges.map((e) => {
          const r = elk.edges.get(e.id);
          if (!r) return null;
          return (
            <g key={e.id}>
              <path d={routePath(r.points)} className={`tt-mor${e.dashed ? " tt-over" : ""}`} markerEnd="url(#tt-head2)" />
              {r.label && (
                <text x={r.label.x} y={r.label.y + 4} textAnchor="middle" className="tt-morlabel">
                  {e.label}
                </text>
              )}
            </g>
          );
        })}
        {boxes.map((b) => {
          const p = elk.nodes.get(b.id);
          if (!p) return null;
          const loops = edges.filter((e) => e.from === b.id && e.to === b.id);
          return (
            <g key={b.id} transform={`translate(${p.x},${p.y})`} className="tt-obj">
              <rect width={width(b)} height={height(b)} />
              <text x={10} y={21}>
                {b.label}
              </text>
              {b.items.map((it, i) => (
                <text key={it} x={10} y={BOX_H + 13 + 18 * i} className="tt-loop">
                  {/^[≡=] /.test(it) ? it : `${it} : ${b.label}`}
                </text>
              ))}
              {loops.map((l, i) => (
                <text key={l.id} x={10} y={BOX_H + 13 + 18 * (b.items.length + i)} className="tt-loop">
                  ↻ {l.label}
                </text>
              ))}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

const CHECKER = { lean: "Lean", agda: "Agda" } as const;

const STRUCTURE: Record<string, string> = {
  decision: "a rule that chooses by a condition",
  order: "an order: one thing rises or falls with another",
  decomposition: "a decomposition: every one splits into given parts",
  correspondence: "a correspondence between two domains",
};

/** A check's seal: admitted when any proof is left open; proved when a law is; the book says when
 *  every law is reported; else defined. Earlier records, with no marks, go by their status. */
function sealOf(chk: NonNullable<TaughtNode["check"]>): "checked" | "defined" | "sorry" | "asserted" {
  const c = settledCounts(chk);
  if (!c) return chk.status !== "checked" ? "sorry" : chk.checker === "agda" || leanCounts(chk.code ?? "").theorems ? "checked" : "defined";
  if (c.admitted) return "sorry";
  if (c.proved) return "checked";
  if (c.said) return "asserted";
  return "defined";
}

/** "3 proved, 2 true by definition, 1 admitted", for the laws of a check. */
function settledLine(c: NonNullable<ReturnType<typeof settledCounts>>): string {
  const parts = [
    c.proved && `${c.proved} proved`,
    c.definition && `${c.definition} true by definition`,
    c.said && `${c.said} the book says`,
    c.admitted && `${c.admitted} admitted`,
    c.missing && `${c.missing} not stated`,
  ].filter(Boolean);
  return parts.join(", ");
}

function NodeCard({ n }: { n: Node }) {
  const cat = n.categorical;
  const mor = (id: string) => (cat.morphisms ?? []).find((m) => m.id === id)?.label || id;
  const typed = (cat.declarations ?? []).length > 0;
  const chk = checkOf(n);
  const by = chk ? CHECKER[chk.checker] : "Lean";
  return (
    <article className="tt-card">
      <header>
        <h2>{n.title}</h2>
        {n.kind === "structure" && (
          <p className="tt-kind">
            Structure: {STRUCTURE[n.structure ?? ""] ?? n.structure}
            {n.from_set_aside && <span className="fd-dim"> (first set aside as {n.from_set_aside.why.replace(/\.$/, "").toLowerCase()})</span>}
          </p>
        )}
        <p className="fd-dim">
          {n.unitTitle ?? n.unit}, {String(n.seq) === "0" ? "the whole unit" : `sitting ${n.seq}`}
        </p>
        <TeachLesson of={{ kind: "node", source: n.source, unit: n.unit, seq: String(n.seq), node: n.id }} className="sgo" />
      </header>

      <section className="tt-layer">
        <h3>What was taught</h3>
        <blockquote className="tt-tutor">
          <Words text={n.taught} />
        </blockquote>
        <p className="tt-book">
          {n.book_quote ? (
            <>
              <span className="fd-dim">explaining</span> &ldquo;<Maths text={n.book_quote} />&rdquo;
            </>
          ) : (
            <span className="fd-dim">Only the tutor says it; the book has no sentence of its own for it.</span>
          )}
        </p>
      </section>

      <section className="tt-layer">
        <h3>As mathematics</h3>
        <p className="tt-statement">
          <Maths text={n.math.statement ?? ""} />
        </p>
        <p>
          <Maths text={n.math.plain ?? ""} />
        </p>
        {(n.math.symbols ?? []).length > 0 && (
          <dl className="tt-symbols">
            {n.math.symbols.map((s) => (
              <div key={s.symbol}>
                <dt>
                  <Maths text={s.symbol.includes("$") ? s.symbol : `$${s.symbol}$`} />
                </dt>
                <dd>
                  <Maths text={s.meaning} />
                </dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      <section className="tt-layer">
        <h3>{typed ? "Its form, as taught" : "As it was framed"}: {FRAMING[cat.framing] ?? cat.framing}</h3>
        {cat.evidence && (
          <p className="tt-book">
            &ldquo;<Words text={cat.evidence} />&rdquo; {cat.why && <span className="fd-dim">{cat.why}</span>}
          </p>
        )}
        {!cat.holds ? (
          <p className="tt-bad">Its form does not hold together yet: {cat.problems.join("; ")}</p>
        ) : typed ? (
          <>
            {(cat.context ?? []).length > 0 && (
              <p className="tt-context">
                <span className="fd-dim">For </span>
                {(cat.context ?? []).map((c, i) => (
                  <code key={c.name}>
                    {i ? ", " : ""}
                    {c.name} : {c.type}
                    {c.level ? <span className="tt-level"> {c.level}</span> : null}
                  </code>
                ))}
              </p>
            )}
            <ul className="tt-decls">
              {(cat.declarations ?? []).map((d) => (
                <li key={d.name}>
                  <code>{d.signature}</code>
                  {d.level && <span className="tt-level"> {d.level}</span>}
                  <span className="fd-dim"> {d.kind}{d.meaning ? `: ${d.meaning}` : ""}</span>
                </li>
              ))}
            </ul>
            {((cat.shape?.composites ?? []).length > 0 || (cat.shape?.squares ?? []).length > 0 || (cat.shape?.recursions ?? []).length > 0) && (
              <>
                <h4 className="tt-sub">The shape it was taught in</h4>
                <ul className="tt-shape">
                  {(cat.shape?.composites ?? []).map((c) => (
                    <li key={`c${c.name}`}>
                      <code>
                        {c.name} = {[...c.chain].reverse().join(" ∘ ")}
                      </code>
                      <span className="fd-dim"> a composite, {c.chain.join(" then ")}</span>
                    </li>
                  ))}
                  {(cat.shape?.recursions ?? []).map((r) => (
                    <li key={`r${r.of}`}>
                      <code>{r.of}</code>
                      <span className="fd-dim">
                        {" "}
                        a recursion on {r.on}: base {r.base.join(", ")}; step {r.step.join(", ")}
                      </span>
                    </li>
                  ))}
                  {(cat.shape?.squares ?? []).map((q) => (
                    <li key={`q${q.law}`}>
                      <code>
                        {[...q.left].reverse().join(" ∘ ")} ≡ {[...q.right].reverse().join(" ∘ ")}
                      </code>
                      <span className="fd-dim"> a square: two ways that agree, by {q.law}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <FormDrawing cat={cat} />
            {cat.route && cat.checker && (
              <p className="fd-dim">
                Checked in {CHECKER[cat.checker]}: {cat.route}.
              </p>
            )}
            {(cat.taken_back ?? []).length > 0 && <p className="fd-dim">Taken back: {(cat.taken_back ?? []).join("; ")}.</p>}
          </>
        ) : (
          <CategoryDrawing cat={cat} />
        )}
        {((cat.laws ?? []).length > 0 || (cat.equations ?? []).length > 0) && (
          <>
            <h4 className="tt-sub">What was taught about it</h4>
            <ul className="tt-laws">
              {(cat.laws ?? []).map((l, i) => (
                <li key={`l${i}`}>
                  <span className="tt-law">
                    {typed ? (
                      <>
                        {l.tex ? <Maths text={l.tex} /> : null}
                        <code className="tt-type">
                          {l.name ? `${l.name} : ` : ""}
                          {l.statement}
                        </code>
                      </>
                    ) : (
                      <Maths text={l.statement} />
                    )}
                  </span>
                  {!typed && l.about && <span className="fd-dim"> about {mor(String(l.about))}</span>}
                  {l.name && chk?.laws?.[l.name] && (
                    <span className={`tt-settled tt-settled-${chk.laws[l.name].replace(/ /g, "-")}`}>{chk.laws[l.name] === "by definition" ? "true by definition" : chk.laws[l.name]}</span>
                  )}
                  {l.evidence && (
                    <span className="tt-said">
                      {l.evidence_id && <code>[{l.evidence_id}]</code>} &ldquo;<Words text={l.evidence} />&rdquo;
                    </span>
                  )}
                </li>
              ))}
              {(cat.equations ?? []).map((e, i) => (
                <li key={`e${i}`}>
                  <span className="tt-law">
                    <code>{e.lhs.map(mor).join(" ; ")}</code> = <code>{e.rhs.map(mor).join(" ; ")}</code>
                  </span>
                  {e.meaning && <span className="fd-dim"> {e.meaning}</span>}
                  {e.evidence && (
                    <span className="tt-said">
                      {e.evidence_id && <code>[{e.evidence_id}]</code>} &ldquo;<Maths text={e.evidence} />&rdquo;
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
        {(cat.also_fits ?? []).length > 0 && (
          <p className="fd-dim tt-also">
            It would also fit as {cat.also_fits.map((a) => `${FRAMING[a.framing] ?? a.framing}${a.note ? ` (${a.note})` : ""}`).join("; ")}; the
            book did not frame it so.
          </p>
        )}
      </section>

      <section className="tt-layer">
        <h3>{chk ? `In ${by}` : "Checked"}</h3>
        {!chk ? (
          <p className="fd-dim">Not drafted.</p>
        ) : chk.status === "checked" || chk.status === "admitted" ? (
          <>
            <p>
              {chk.checker === "lean" ? (
                <>
                  <Seal status={sealOf(chk)} />{" "}
                  {(() => {
                    const laws = settledCounts(chk);
                    if (laws) return `Lean accepts it. Its laws: ${settledLine(laws)}.`;
                    const c = leanCounts(chk.code ?? "");
                    const what = `${c.defs} definition${c.defs === 1 ? "" : "s"}, ${c.theorems} theorem${c.theorems === 1 ? "" : "s"}`;
                    if (chk.status === "admitted") return `Lean accepts the statements (${what}); some proofs are admitted.`;
                    return c.theorems ? `Lean accepts it: ${what}, every proof checked.` : `Lean accepts it: ${what}. It defines, and states nothing to prove.`;
                  })()}
                </>
              ) : (
                <>
                  <Seal status={sealOf(chk)} />{" "}
                  {settledCounts(chk)
                    ? `Agda accepts it. Its laws: ${settledLine(settledCounts(chk)!)}.`
                    : chk.status === "checked"
                      ? "Agda accepts it, every law proved."
                      : "Agda accepts the statements; the laws in its postulate block are admitted, not proved."}
                </>
              )}
              {chk.module && <code className="tt-mod"> {chk.module}</code>}
            </p>
            {chk.code && <pre className="tt-lean">{chk.code}</pre>}
          </>
        ) : chk.status === "refused" ? (
          <>
            <p className="tt-bad">{by} refused every draft.</p>
            <ul className="tt-problems">
              {(chk.problems ?? []).slice(0, 4).map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          </>
        ) : (
          <p className="fd-dim">Not attempted: {chk.why}</p>
        )}
      </section>
    </article>
  );
}

export function TaughtStage({ source, unit }: { source?: string; unit?: string } = {}) {
  const [records, setRecords] = useState<TaughtRecord[] | null>(null);
  const [at, setAt] = useState<string | null>(null);
  useEffect(() => {
    // One source's alone, on its own stage, asked of the server; every source's in Diagrams.
    fetch(source ? `/api/taught?source=${encodeURIComponent(source)}` : "/api/taught", { cache: "no-store" })
      .then((r) => r.json())
      .then((b: { records: TaughtRecord[] }) => setRecords(b.records))
      .catch(() => setRecords([]));
  }, [source]);
  const all = useMemo(() => allNodes(records ?? []), [records]);
  // In Diagrams, every source's nodes: narrowed to one source and to the words searched for.
  const [only, setOnly] = useState("");
  const [q, setQ] = useState("");
  const [titles, setTitles] = useState<Record<string, string>>({});
  useEffect(() => {
    if (source) return;
    fetch("/api/sources/list")
      .then((r) => r.json())
      .then((xs: { slug: string; title: string }[]) => Array.isArray(xs) && setTitles(Object.fromEntries(xs.map((x) => [x.slug, x.title]))))
      .catch(() => undefined);
  }, [source]);
  const sources = useMemo(() => {
    const count = new Map<string, number>();
    for (const n of all) count.set(n.source, (count.get(n.source) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => (titles[a[0]] ?? a[0]).localeCompare(titles[b[0]] ?? b[0]));
  }, [all, titles]);
  const nodes = useMemo(() => filterNodes(all, { source: only || undefined, q }), [all, only, q]);
  const groups = useMemo(() => {
    const m = new Map<string, Node[]>();
    for (const n of nodes) {
      const unit = n.unitTitle ? `${n.unit} ${n.unitTitle}` : n.unit;
      // Units of different sources share numbers: name the source unless one is chosen.
      const k = source || only ? unit : `${titles[n.source] ?? n.source} · ${unit}`;
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(n);
    }
    return [...m.entries()];
  }, [nodes]);
  useEffect(() => {
    // The first node shown, whenever the one picked is filtered out.
    if (nodes[0] && (!at || !nodes.some((n) => n.key === at))) setAt((nodes.find((n) => n.unit === unit) ?? nodes[0]).key);
  }, [nodes, at, unit]);
  const picked = nodes.find((n) => n.key === at) ?? null;
  const list = useListWidth();
  const skipped = (records ?? []).flatMap((r) => Object.values(r.sittings).flatMap((s) => s.not_math));

  if (!records) return <div className="tt-wait">Reading what was taught…</div>;
  if (!all.length) {
    return (
      <div className="tt-empty">
        <p>Nothing has been kept yet.</p>
        <p className="fd-dim">
          At the end of a sitting, press <b>Keep what was taught</b>. Each piece of mathematics the tutor taught becomes a node
          here, in the tutor&apos;s words, then as mathematics, then in homotopy type theory in the shape it was taught,
          checked in Lean or Agda.
        </p>
      </div>
    );
  }
  return (
    <div className="tt" ref={list.box} style={source ? undefined : list.style} onClick={(e) => e.stopPropagation()}>
      <nav className="tt-list" aria-label="What was taught">
        {!source && (
          <div className="tt-filter">
            <select value={only} onChange={(e) => setOnly(e.target.value)} aria-label="Source">
              <option value="">every source ({all.length})</option>
              {sources.map(([slug, n]) => (
                <option key={slug} value={slug} title={titles[slug] ?? slug}>
                  {(titles[slug] ?? slug).length > 60 ? `${(titles[slug] ?? slug).slice(0, 59)}…` : (titles[slug] ?? slug)} ({n})
                </option>
              ))}
            </select>
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="search: derivative, taylor, square…"
              aria-label="Search what was taught"
            />
            <small className="fd-dim">
              {nodes.length === all.length ? `${all.length} nodes` : `${nodes.length} of ${all.length} nodes`}
            </small>
          </div>
        )}
        {!nodes.length && <p className="fd-dim tt-none">No node matches. Try fewer words, or every source.</p>}
        {groups.map(([g, ns]) => (
          <div key={g}>
            <h3>{g}</h3>
            <ul>
              {ns.map((n) => (
                <li key={n.key}>
                  <button type="button" className={n.key === at ? "on" : ""} onClick={() => setAt(n.key)}>
                    <span>{n.title}</span>
                    <small>
                      {n.kind === "structure" ? `structure, ${n.structure}` : (FRAMING[n.categorical.framing] ?? n.categorical.framing)}
                      {(() => {
                        const c = checkOf(n);
                        if (!c) return "";
                        const laws = settledCounts(c);
                        if (laws && (c.status === "checked" || c.status === "admitted"))
                          return ` · ${CHECKER[c.checker]} ${[
                            laws.proved && `${laws.proved} proved`,
                            laws.definition && `${laws.definition} by def.`,
                            laws.said && `${laws.said} the book says`,
                            laws.admitted && `${laws.admitted} admitted`,
                          ]
                            .filter(Boolean)
                            .join(", ") || "nothing stated"}`;
                        const word =
                          c.status === "checked"
                            ? c.checker === "lean" && !leanCounts(c.code ?? "").theorems
                              ? "defines only"
                              : "proved"
                            : c.status;
                        return ` · ${CHECKER[c.checker]} ${word}`;
                      })()}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {skipped.length > 0 && (
          <details className="tt-skipped">
            <summary>{skipped.length} taught, not mathematics</summary>
            <ul>
              {skipped.map((s, i) => (
                <li key={i}>
                  {s.what} <span className="fd-dim">({s.why})</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </nav>
      {!source && (
        <div
          className={`tt-grip${list.dragging ? " on" : ""}`}
          role="separator"
          aria-orientation="vertical"
          aria-label="Drag to widen the list; double-click for its default"
          onPointerDown={list.grab}
          onDoubleClick={list.reset}
        />
      )}
      {picked && <NodeCard n={picked} />}
    </div>
  );
}

/**
 * The list's width in Diagrams: dragged by the grip at its right edge, remembered per browser, and
 * back to its default on a double click. The node takes the rest.
 */
function useListWidth() {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    try {
      const w = Number(localStorage.getItem("dg.list"));
      if (w >= 220) setWidth(w);
    } catch {
      /* The default, then. */
    }
  }, []);
  const save = (w: number | null) => {
    try {
      if (w) localStorage.setItem("dg.list", String(Math.round(w)));
      else localStorage.removeItem("dg.list");
    } catch {
      /* Not remembered. */
    }
  };
  const grab = (e: React.PointerEvent) => {
    e.preventDefault();
    const left = box.current?.getBoundingClientRect().left ?? 0;
    const room = box.current?.clientWidth ?? 1200;
    let last = width;
    setDragging(true);
    const move = (ev: PointerEvent) => {
      last = Math.min(Math.max(220, ev.clientX - left - 7), Math.max(260, room - 420));
      setWidth(last);
    };
    const up = () => {
      setDragging(false);
      save(last);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const reset = () => {
    setWidth(null);
    save(null);
  };
  const style = (width ? { "--dg-list": `${width}px` } : {}) as React.CSSProperties;
  return { box, style, grab, reset, dragging };
}
