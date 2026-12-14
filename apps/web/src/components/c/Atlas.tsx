"use client";

/**
 * The Lean library as a card catalogue: each book in its own cabinet, a card per Lean file, and
 * what belongs to no book in the aisle between them; and the guide to reading Diagrams.
 *
 * Status is printed as a 1-bit seal, as a monochrome screen would: solid for proved, an outline
 * for defined, a checker for admitted, hatching for what the book asserts.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { modulesView, type FormalGraph, type FormalStatus } from "@/lib/formal";

const clean = (t: string | null | undefined) => (t ?? "").replace(/\*/g, "").replace(/, as an olog$/, "");

/** The seal a status is printed with. */
export function Seal({ status, title }: { status: FormalStatus | "asserted"; title?: string }) {
  const label =
    status === "checked"
      ? "proved"
      : status === "defined"
        ? "defined"
        : status === "sorry"
          ? "admitted with sorry"
          : status === "rests"
            ? "rests on a sorry"
            : "asserted by the book";
  return <span className={`at-seal at-${status}`} role="img" aria-label={title ?? label} title={title ?? label} />;
}

/** The legend of seals, once, where the status bar can show it. */
export function SealLegend() {
  return (
    <span className="at-legend">
      <Seal status="checked" /> proved <Seal status="defined" /> defined <Seal status="sorry" /> sorry{" "}
      <Seal status="asserted" /> the book says
    </span>
  );
}

/** A book's name, from where the app keeps it, or its slug. */
export function bookName(graph: FormalGraph, source: string): string {
  const href = graph.modules.find((m) => m.source === source && m.href)?.href;
  const folder = href?.match(/\/books\/([^/?#]+)/)?.[1];
  if (folder) {
    // Folder names run words together and end in a version stamp ("UnderstandingDeepLearning
    // 02 09 26 C"); the book's name is the words, spaced, without the stamp.
    const words = decodeURIComponent(folder).replace(/([a-z])([A-Z])/g, "$1 $2").split(/\s+/);
    while (words.length > 1 && /^(\d+|[A-Z])$/.test(words[words.length - 1])) words.pop();
    return words.join(" ");
  }
  // No shelf to ask: the slug, read as words.
  return source.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

// ------------------------------------------------------------------ the catalogue

const BOOK_W = 250;
const AISLE_W = 214;
const GAP = 58;
/** Room left of the first cabinet and right of the last, for threads along their outer edges. */
const EDGE = 124;
const CART_H = 56;
const ROW_GAP = 30;

interface Placed {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function CatalogueStage({
  graph,
  modIndex,
  enter,
}: {
  graph: FormalGraph;
  modIndex: Map<string, number>;
  enter: (m: string) => void;
}) {
  const { arrows } = useMemo(() => modulesView(graph), [graph]);
  const books = useMemo(() => [...new Set(graph.modules.map((m) => m.source).filter((s): s is string => !!s))], [graph]);
  const aisle = graph.modules.filter((m) => !m.source);
  const two = books.length === 2;

  const { at, width, height, heads } = useMemo(() => {
    const at = new Map<string, Placed>();
    const heads: { x: number; book: string }[] = [];
    const colX = (i: number) => (two ? (i === 0 ? EDGE : EDGE + BOOK_W + GAP + AISLE_W + GAP) : EDGE + i * (BOOK_W + GAP));
    const aisleX = two ? EDGE + BOOK_W + GAP : EDGE + books.length * (BOOK_W + GAP);
    let bottom = 0;
    books.forEach((book, i) => {
      const x = colX(i);
      heads.push({ x, book });
      const mods = graph.modules.filter((m) => m.source === book);
      const units = [...new Set(mods.map((m) => m.unit).filter((u): u is string => !!u))].sort();
      let y = 96;
      for (const u of units) {
        const lean = mods.find((m) => m.unit === u);
        if (lean) {
          at.set(lean.id, { x, y, w: BOOK_W, h: CART_H });
          y += CART_H;
        }
        y += ROW_GAP;
      }
      const byHand = mods.filter((m) => !m.unit);
      if (byHand.length) y += 18;
      for (const m of byHand) {
        at.set(m.id, { x: x + 22, y, w: BOOK_W - 22, h: CART_H });
        y += CART_H + 12;
      }
      bottom = Math.max(bottom, y);
    });
    const bands: number[] = [];
    // An aisle card stands level with what it joins, as near as the others allow.
    const want = aisle
      .map((m) => {
        const ys = arrows.filter(([f]) => f === m.id).map(([, t]) => at.get(t)).filter(Boolean) as Placed[];
        return { m, y: ys.length ? ys.reduce((s, p) => s + p.y + p.h / 2, 0) / ys.length - CART_H / 2 : 96 };
      })
      .sort((a, b) => a.y - b.y);
    let floor = 96;
    for (const { m, y } of want) {
      let top = Math.max(y, floor);
      for (const b of [...bands].sort((x, z) => x - z)) if (top < b + 14 && top + CART_H > b - 14) top = b + 16;
      at.set(m.id, { x: aisleX, y: top, w: AISLE_W, h: CART_H });
      floor = top + CART_H + 10;
    }
    bottom = Math.max(bottom, floor);
    return { at, width: aisleX + AISLE_W + (two ? GAP + BOOK_W : 0) + EDGE, height: bottom + 60, heads };
  }, [graph, books, aisle, arrows, two]);

  const bookOf = (id: string) => graph.modules.find((m) => m.id === id)?.source ?? null;
  const left = (id: string) => (two ? bookOf(id) === books[0] : true);
  const threads: ReactNode[] = [];
  const plates: ReactNode[] = [];

  // What Lean files build on.
  for (const [from, to, n] of arrows) {
    const a = at.get(from);
    const b = at.get(to);
    if (!a || !b || from.startsWith("Knowledge.") || to.startsWith("Knowledge.")) continue;
    if (!bookOf(from)) {
      // A bridge, from the aisle to what it joins.
      const fromLeft = b.x < a.x;
      const x1 = fromLeft ? a.x : a.x + a.w;
      const x2 = fromLeft ? b.x + b.w : b.x;
      const y1 = a.y + a.h / 2;
      const y2 = b.y + b.h / 2;
      threads.push(
        <path
          key={`b-${from}-${to}`}
          className="at-bridge"
          d={`M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}`}
        />,
      );
    } else if (bookOf(from) === bookOf(to)) {
      const onLeft = left(from);
      const x = onLeft ? a.x + 22 : a.x + a.w;
      const off = (onLeft ? -1 : 1) * 14;
      threads.push(
        <path
          key={`u-${from}-${to}`}
          className="at-uses"
          d={`M${x},${a.y + a.h / 2} C${x + off},${a.y + a.h / 2} ${x + off},${b.y + b.h / 2} ${x},${b.y + b.h / 2}`}
        >
          <title>{`${n} ${n === 1 ? "use" : "uses"}`}</title>
        </path>,
      );
    }
  }

  const leanCount = (m: string, s: FormalStatus) => graph.nodes.filter((x) => x.module === m && x.status === s).length;

  return (
    <div className="at-cat" style={{ width, height }}>
      <svg className="at-svg" width={width} height={height} aria-hidden>
        {threads}
      </svg>
      {heads.map((h) => (
        <h2 key={h.book} className="at-book" style={{ left: h.x, width: BOOK_W }}>
          {bookName(graph, h.book)}
        </h2>
      ))}
      {aisle.length > 0 && (
        <h2
          className="at-book aisle"
          style={{ left: two ? EDGE + BOOK_W + GAP : EDGE + books.length * (BOOK_W + GAP), width: AISLE_W }}
        >
          Between the books
        </h2>
      )}
      {plates}
      {graph.modules.map((m) => {
        const p = at.get(m.id);
        if (!p) return null;
        const proved = leanCount(m.id, "checked");
        const open = leanCount(m.id, "sorry");
        const bridge = !m.source;
        return (
          <button
            key={m.id}
            type="button"
            className={`at-cart${bridge ? " bridge" : ""}${m.unit ? "" : bridge ? "" : " byhand"}`}
            style={{ left: p.x, top: p.y, width: p.w, height: p.h }}
            onClick={(e) => {
              e.stopPropagation();
              enter(m.id);
            }}
          >
            <span className="at-cart-name">
              {bridge
                ? m.id
                    .replace(/^Formal\.Auto\.(Bridge|Transfer)\./, (_, k) => (k === "Transfer" ? "carried: " : ""))
                    .replace(/^Relate_/, "relates ")
                    .replace(/__/g, " ~ ")
                : m.unit
                  ? `${m.file.split("/").pop()}`
                  : clean(m.title) || m.id.replace(/^Formal\./, "")}
            </span>
            <span className="at-cart-n">
              <Seal status="checked" /> {proved}
              {open > 0 && (
                <>
                  {" "}
                  <Seal status="sorry" /> {open}
                </>
              )}
              <em>{bridge ? "in Lean, joining two units" : m.unit ? "its Lean" : "written by hand"}</em>
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ the guide

/**
 * How to read Diagrams, in five pages, as 3.1's own tutorial taught the mouse: each page shows
 * the real piece it explains, drawn with the same classes the views use, so what you learn here
 * is exactly what you will see. Diagrams is what was taught, and nothing older.
 */
const PAGES: { title: string; body: ReactNode; picture: ReactNode }[] = [
  {
    title: "What was taught",
    body: (
      <>
        <p>
          Diagrams opens on <b>what was taught</b>. At the end of a sitting, <b>Keep what was taught</b> keeps each piece
          of mathematics the tutor taught as a <b>node</b>, in the tutor&apos;s own words, beside the sentence of the book
          they explain.
        </p>
        <p>The nodes are listed by source and unit. Pick one to read it.</p>
      </>
    ),
    picture: (
      <blockquote className="tt-tutor gd-tutor">
        Before the ReLU, each unit computes a line in the input, and the network&apos;s output is a weighted sum of the
        units.
      </blockquote>
    ),
  },
  {
    title: "Four layers",
    body: (
      <>
        <p>A node is read four ways, in the order they were made:</p>
        <ol className="tt-steps">
          <li>
            <b>What was taught</b>, in the tutor&apos;s words.
          </li>
          <li>
            <b>As mathematics</b>, in notation, read in plain English, each symbol said.
          </li>
          <li>
            <b>Its form, as taught</b>: in homotopy type theory, in the shape the book used.
          </li>
          <li>
            <b>In Lean or Agda</b>: that form checked, each law marked.
          </li>
        </ol>
      </>
    ),
    picture: (
      <ol className="gd-layers">
        <li>the tutor&apos;s words</li>
        <li>mathematics</li>
        <li>its form, as taught</li>
        <li>Lean or Agda</li>
      </ol>
    ),
  },
  {
    title: "Its form, as taught",
    body: (
      <>
        <p>
          Every node is written in <b>homotopy type theory</b>: its types, each with a level (a proposition, a set, or
          higher), the maps and elements taught, and its laws written as types, each with the sentence that states it.
        </p>
        <p>
          The same idea can be put together many ways; the node keeps <b>the way the book used</b>, as structure: a
          composite of maps in order, a <b>square</b> where two ways are said to agree, a <b>recursion</b> with its base and
          step. Types are boxes in the drawing and maps arrows; a family hangs over what it depends on by a dashed arrow.
        </p>
      </>
    ),
    picture: (
      <div className="gd-chain">
        <span className="gd-box">ℝ</span>
        <span className="gd-mor">ℓ</span>
        <span className="gd-box">ℝⁿ</span>
        <span className="gd-mor">ReLU</span>
        <span className="gd-box">ℝⁿ</span>
        <span className="gd-mor">Σ</span>
        <span className="gd-box">ℝ</span>
      </div>
    ),
  },
  {
    title: "In Lean or Agda",
    body: (
      <>
        <p>
          Lean&apos;s equality is a proposition, so a form goes to Lean only when every type is a set or a proposition; one
          with something higher stays in homotopy type theory and Cubical Agda checks it. The card says which, and why.
        </p>
        <p>
          Each law is marked: <b>proved</b>; <b>true by definition</b>, when its proof only unfolds what was defined (right
          for a definition, empty for a claim); or <b>admitted</b>, stated with its proof left open. A law that is only
          reported, a finding or a rule of thumb, is stated and never proved, and marked <b>the book says</b>. When every
          draft is refused, the node says so, with the checker&apos;s words.
        </p>
      </>
    ),
    picture: (
      <div className="gd-sealrow">
        <Seal status="checked" />
        <Seal status="sorry" />
      </div>
    ),
  },
  {
    title: "Not mathematics",
    body: (
      <>
        <p>
          A sitting also teaches what mathematics cannot state: advice, history, an analogy, a question put to you. Those
          make no node. They are listed under <b>taught, not mathematics</b>, each with why.
        </p>
        <p>
          Between the two is a <b>structure</b> node: not stated as mathematics, but with a shape, such as a rule that
          chooses by a condition or one thing rising with another.
        </p>
        <p>Nodes do not connect to one another yet.</p>
      </>
    ),
    picture: <p className="gd-note">Checkpoint questions: they state no definition or result.</p>,
  },
];

export function DiagramsGuide({ onClose }: { onClose: () => void }) {
  const [i, setI] = useState(0);
  const page = PAGES[i];
  const last = i === PAGES.length - 1;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight" && !last) setI((x) => x + 1);
      if (e.key === "ArrowLeft" && i > 0) setI((x) => x - 1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [i, last, onClose]);
  return (
    <div
      className="c-modal"
      role="dialog"
      aria-modal="true"
      aria-label="How to read Diagrams"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="gd">
        <div className="gd-title">How to read Diagrams</div>
        <div className="gd-body">
          <div className="gd-picture" aria-hidden>
            {page.picture}
          </div>
          <div className="gd-text">
            <h2>{page.title}</h2>
            {page.body}
          </div>
        </div>
        <div className="gd-foot">
          <span className="gd-page">
            Page {i + 1} of {PAGES.length}
          </span>
          <button type="button" className="c-btn" disabled={i === 0} onClick={() => setI(i - 1)}>
            Back
          </button>
          {last ? (
            <button type="button" className="c-btn c-default" autoFocus onClick={onClose}>
              Start exploring
            </button>
          ) : (
            <button type="button" className="c-btn c-default" autoFocus onClick={() => setI(i + 1)}>
              Next
            </button>
          )}
          <button type="button" className="c-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
