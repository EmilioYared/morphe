"use client";

/**
 * The second step: the book as structure, and the cut made over it.
 *
 * The units come first, as a table: every unit with its chapter, whether it is
 * taught, its pages and its words, each row opening that unit against the
 * printed page. Under it, the bars: one strip per chapter, scaled so every
 * chapter is comparable against every other and against the threshold,
 * divided into the units it became (labelled) and ruled at every sub-chapter
 * the author wrote. How the cut was made, and cutting it again, is folded
 * below, out of the way of reading what came out.
 */
import { CutButton } from "@/components/CutButton";
import { CutEdit } from "@/components/CutEdit";
import { Dendro } from "@/components/Dendro";
import { HeadingTree } from "@/components/c/HeadingTree";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import type { HeadingNode } from "@/lib/headingtree";
import type { ChaptersInside, Partition, Shape, Unit } from "@/lib/partition";
import type { Stage } from "@/lib/stages";

import { Steps } from "./Steps";
import { HomeLink } from "@/components/HomeLink";
import { tone } from "@/lib/spectrum";

/** What the model chosen for the last cut found, in a sentence. */
function ChaptersFound({ c }: { c: ChaptersInside }) {
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  if (c.asked === 0) {
    return (
      <p className="cut-found">
        <b>Last cut:</b> every chapter fit within the limit, so {c.model} had nothing to read.
      </p>
    );
  }
  const notes = [
    c.refused > 0 && `${n(c.refused, "heading it named was", "headings it named were")} refused as never a chapter`,
    c.unusable > 0 && `${n(c.unusable, "answer", "answers")} could not be used, and cut by the headings alone`,
  ].filter(Boolean);
  return (
    <p className="cut-found">
      <b>Last cut:</b> {c.model} read the headings of {n(c.asked, "long chapter", "long chapters")} and found{" "}
      {c.found === 0 ? "no chapters inside them" : `${n(c.found, "chapter", "chapters")} inside them, each starting a unit`}
      {notes.length > 0 ? `; ${notes.join("; ")}` : ""}
      {c.costUsd > 0 ? ` ($${c.costUsd.toFixed(2)})` : ""}. The picker below chooses for the next cut.
    </p>
  );
}

const dash = "–";

function pages(p: [number, number] | null): string {
  if (!p) return "—";
  return p[0] === p[1] ? `p ${p[0]}` : `pp ${p[0]}${dash}${p[1]}`;
}

type Kind = "all" | "taught" | "aside";
type SortKey = "order" | "words" | "pages";

/** A unit's own name: the first heading it holds when its title only repeats its chapter's. */
function unitName(u: Unit): string {
  if (u.parts > 1 && u.title === u.chapterTitle && u.headings[0]) return u.headings[0];
  return u.title;
}

function kindOf(u: Unit): "taught" | "front" | "back" {
  return u.role === "body" ? "taught" : u.role;
}

export function Structure({
  slug,
  title,
  partition,
  stages,
  tree,
}: {
  slug: string;
  title: string;
  partition: Partition;
  stages: Stage[];
  /** The book's headings, nested, with the units over them (`lib/headingtree.ts`). */
  tree?: HeadingNode[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState<number | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [view, setView] = useState<"chapters" | "tree">("chapters");
  const [kind, setKind] = useState<Kind>("all");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "order", desc: false });

  const byId = useMemo(() => {
    const m = new Map<string, Unit>();
    for (const u of partition.units) m.set(u.id, u);
    return m;
  }, [partition.units]);
  const chapterOf = useMemo(() => {
    const m = new Map<number, Shape>();
    for (const c of partition.chapters) m.set(c.index, c);
    return m;
  }, [partition.chapters]);

  // A course is one PDF a lecture, and each one's pages count from 1: more than
  // one chapter starting on page 1 says so without asking the server.
  const course = partition.chapters.filter((c) => c.pages?.[0] === 1).length > 1;
  const where = (p: [number, number] | null) => (course && p ? `${pages(p)} of its PDF` : pages(p));

  // Convert, at the unit: its text beside the printed page.
  const href = (id: string) => `/books/${slug}?ch=convert&unit=${id}`;

  // Every chapter is drawn against the same scale, or the drawing would
  // say nothing about size -- which is the one thing the rule turns on.
  const widest = Math.max(1, ...partition.chapters.map((c) => c.words));
  const s = partition.summary;
  const rule = (partition.threshold / widest) * 100;
  const rules = Math.floor(widest / partition.threshold);

  const taught = partition.units.filter((u) => u.role === "body").length;
  const front = partition.units.filter((u) => u.role === "front").length;
  const back = partition.units.filter((u) => u.role === "back").length;
  const aside = front + back;
  const largestUnit = Math.max(1, partition.threshold, ...partition.units.map((u) => u.words));

  const rows = useMemo(() => {
    const order = new Map(partition.units.map((u, i) => [u.id, i]));
    const kept = partition.units.filter((u) =>
      kind === "all" ? true : kind === "taught" ? u.role === "body" : u.role !== "body",
    );
    const sign = sort.desc ? -1 : 1;
    const by = (u: Unit) =>
      sort.key === "words" ? u.words : sort.key === "pages" ? (u.pages ? u.pages[1] - u.pages[0] + 1 : 0) : order.get(u.id)!;
    return [...kept].sort((a, b) => sign * (by(a) - by(b)) || order.get(a.id)! - order.get(b.id)!);
  }, [partition.units, kind, sort]);

  // In book order, a chapter's units sit together, so its cell spans them.
  const spans = useMemo(() => {
    const m = new Map<string, number>();
    if (sort.key !== "order" || sort.desc) return m;
    for (let i = 0; i < rows.length; ) {
      let j = i;
      while (j < rows.length && rows[j].chapter === rows[i].chapter) j++;
      m.set(rows[i].id, j - i);
      for (let k = i + 1; k < j; k++) m.set(rows[k].id, 0);
      i = j;
    }
    return m;
  }, [rows, sort]);

  const head = (key: SortKey, label: string, first: boolean) => {
    const on = sort.key === key;
    return (
      <button
        type="button"
        className={`pt-sort ${on ? "on" : ""}`}
        onClick={() => setSort(on ? { key, desc: !sort.desc } : { key, desc: !first })}
        title={`Sort by ${key === "order" ? "place in the book" : label.toLowerCase()}`}
      >
        {label}
        <span aria-hidden="true">{on ? (sort.desc ? " ▼" : " ▲") : " ↕"}</span>
      </button>
    );
  };
  const ariaSort = (key: SortKey) =>
    sort.key === key ? (sort.desc ? "descending" : "ascending") : undefined;

  const chapter = (c: Shape) => {
    const units = c.units.map((id) => byId.get(id)).filter(Boolean) as Unit[];
    const shown = open === c.index;
    const toggle = () => setOpen(shown ? null : c.index);

    return (
      <div
        key={c.index}
        className={`prow is-${c.role} ${shown ? "shown" : ""}`}
        style={tone(partition.chapters.indexOf(c), partition.chapters.length)}
      >
        <button className="pn mono" onClick={toggle} aria-label={`chapter ${c.index}`}>
          {String(c.index).padStart(2, "0")}
        </button>
        <button
          className="pname"
          onClick={toggle}
          title={shown ? "Close" : "Open to see its sub-chapters, and to cut it by hand"}
        >
          {c.title}
          {c.role === "body" && (
            <span className="pcut" aria-hidden="true">
              {shown ? "close" : "cut by hand"}
            </span>
          )}
        </button>

        <div className="ptrack">
          <div className="pstrip" style={{ width: `${(c.words / widest) * 100}%` }}>
            {units.map((u) => {
              const mine = c.sections.filter((x) => x.unit === u.id);
              return (
                <Link
                  key={u.id}
                  href={href(u.id)}
                  className={`pbox ${u.flags.includes("oversized") ? "over" : ""} ${
                    hover === u.id ? "lit" : ""
                  }`}
                  style={{ flex: `${Math.max(u.words, 1)} 1 0` }}
                  onMouseEnter={() => setHover(u.id)}
                  onMouseLeave={() => setHover(null)}
                  title={`${u.id}  ${unitName(u)} — ${u.words.toLocaleString()} words, ${where(u.pages)}`}
                >
                  {mine.map((x, i) => (
                    <span
                      key={i}
                      className="psec"
                      style={{ flex: `${Math.max(x.words, 1)} 1 0` }}
                    />
                  ))}
                  <span className="pt-tag mono">
                    <b>{u.id}</b> {u.words.toLocaleString()}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>

        <span className="pmeta mono">
          {c.words.toLocaleString()} words · {pages(c.pages)} ·{" "}
          {c.role !== "body" ? `${c.role} matter` : units.length > 1 ? `${units.length} units` : "whole"}
        </span>

        {shown && (
          <div className="pdetail">
            {/* Above the sub-chapter list, not below it: this is the thing
                somebody opened the chapter to do. Only a body chapter is
                ever cut -- front and back matter is recorded whole. */}
            {c.role === "body" && (
              <CutEdit
                slug={slug}
                chapter={c.index}
                sections={c.sections}
                threshold={partition.threshold}
              />
            )}
            <div className="pdhead mono">
              <span>sub-chapter</span>
              <span>words</span>
              <span>pages</span>
              <span>unit</span>
            </div>
            {c.sections.map((x, i) => (
              <div
                key={i}
                className={`psrow ${hover === x.unit ? "lit" : ""}`}
                onMouseEnter={() => setHover(x.unit)}
                onMouseLeave={() => setHover(null)}
              >
                <span className="pt">{x.title ?? <em>the chapter, unbroken</em>}</span>
                <span className="mono">{x.words.toLocaleString()}</span>
                <span className="mono">{pages(x.pages)}</span>
                <span className="mono pu">{x.unit ?? "—"}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="plan pt">
      <div className="bar">
        <HomeLink />
        <span className="name" title={title}>
          {title}
        </span>
        <span className="sep" />
        <span className="meta">
          <b>{s.chapters}</b> chapters · <b>{s.sections.toLocaleString()}</b> sub-chapters ·{" "}
          <b>{partition.units.length}</b> units
        </span>
        <Steps stages={stages} at="partition" />
      </div>

      <div className="plan-in">
        <header className="pt-head">
          <div className="pt-lede">
            <h1>The cut</h1>
            <p>
              <b>{partition.units.length} units</b> from {partition.chapters.length} {course ? "lectures" : "chapters"}:{" "}
              <b>{taught} taught</b>
              {aside > 0 && (
                <>
                  , <b>{aside} front or back matter</b> (
                  {[front > 0 && `${front} front`, back > 0 && `${back} back`].filter(Boolean).join(", ")}), kept whole and
                  not taught
                </>
              )}
              . A unit is at most <b>{partition.threshold.toLocaleString()} words</b>. Click a unit to read it against the
              page.
            </p>
          </div>
          <dl className="pt-stats">
            <div>
              <dt>taught units</dt>
              <dd>{s.bodyUnits}</dd>
              <dd className="from">from {s.bodyChapters} chapters</dd>
            </div>
            <div>
              <dt>median</dt>
              <dd>{s.median.toLocaleString()}</dd>
              <dd className="from">words</dd>
            </div>
            <div>
              <dt>spread</dt>
              <dd>
                {s.smallest.toLocaleString()}
                {dash}
                {s.largest.toLocaleString()}
              </dd>
              <dd className="from">words</dd>
            </div>
            <div>
              <dt>kept whole</dt>
              <dd>{s.wholeChapters}</dd>
              <dd className="from">of {s.bodyChapters} chapters</dd>
            </div>
          </dl>
        </header>

        <section className="pt-units" aria-label="Units">
          <div className="pt-tools">
            <div className="pt-group" role="group" aria-label="Show">
              {(
                [
                  ["all", `All ${partition.units.length}`],
                  ["taught", `Taught ${taught}`],
                  ["aside", `Front and back ${aside}`],
                ] as [Kind, string][]
              ).map(([k, label]) =>
                k === "aside" && aside === 0 ? null : (
                  <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>
                    {label}
                  </button>
                ),
              )}
            </div>
            <span className="pt-hint">
              Sort by #, Pages or Words.{course ? " Each lecture is its own PDF, so its pages count from 1." : ""}
            </span>
          </div>

          <div className="pt-scroll">
            <table className="pt-table">
              <thead>
                <tr>
                  <th className="n" aria-sort={ariaSort("order")}>
                    {head("order", "#", true)}
                  </th>
                  <th>Unit</th>
                  <th>{course ? "Lecture" : "Chapter"}</th>
                  <th>Kind</th>
                  <th className="num" aria-sort={ariaSort("pages")}>
                    {head("pages", "Pages", false)}
                  </th>
                  <th className="num" aria-sort={ariaSort("words")}>
                    {head("words", "Words", false)}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => {
                  const k = kindOf(u);
                  const span = spans.get(u.id);
                  const ch = chapterOf.get(u.chapter);
                  const over = u.flags.includes("oversized");
                  return (
                    <tr
                      key={u.id}
                      className={`is-${k} ${hover === u.id ? "lit" : ""}`}
                      onMouseEnter={() => setHover(u.id)}
                      onMouseLeave={() => setHover(null)}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest("a")) return;
                        router.push(href(u.id));
                      }}
                    >
                      <td className="n mono">{u.id}</td>
                      <td className="t">
                        <Link href={href(u.id)} title="Read it against the page">
                          {unitName(u)}
                        </Link>
                        {u.parts > 1 && (
                          <span className="pt-part mono">
                            part {u.part} of {u.parts}
                          </span>
                        )}
                      </td>
                      {span !== 0 && (
                        <td className="c" rowSpan={span ?? 1}>
                          <span className="mono">{String(u.chapter).padStart(2, "0")}</span> {ch?.title ?? u.chapterTitle}
                        </td>
                      )}
                      <td>
                        <span className={`pt-kind k-${k}`}>{k}</span>
                      </td>
                      <td className="num mono">{where(u.pages)}</td>
                      <td className="num w">
                        <span className="mono">
                          {over && <span className="pt-over" title="Over the limit, with no heading to cut it on">over </span>}
                          {u.words.toLocaleString()}
                        </span>
                        <span className="pt-meter" aria-hidden="true">
                          <i style={{ width: `${(u.words / largestUnit) * 100}%` }} />
                          <s style={{ left: `${(partition.threshold / largestUnit) * 100}%` }} />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="pt-bars" aria-label="Chapters and cuts">
          <div className="pt-bars-head">
            <h2>Chapter by chapter</h2>
            {tree && tree.length > 0 && (
              <div className="pt-group" role="tablist" aria-label="View">
                <button role="tab" aria-selected={view === "chapters"} onClick={() => setView("chapters")}>
                  Chapters and cuts
                </button>
                <button role="tab" aria-selected={view === "tree"} onClick={() => setView("tree")}>
                  Heading tree
                </button>
              </div>
            )}
          </div>

          {view === "tree" && tree ? (
            <HeadingTree slug={slug} roots={tree} threshold={partition.threshold} />
          ) : (
            <>
              <p className="pt-legend">
                Each strip is a chapter, all to one scale; each box in it is a unit, with its number and words. A heavy
                edge is where the partition cut; a hairline inside a box is a sub-chapter it kept together; the dotted
                lines fall every {partition.threshold.toLocaleString()} words. Hatched is front or back matter. Click a
                chapter&apos;s name to see its sub-chapters and cut it by hand; click a box to read the unit.
              </p>
              <div className="pt-rows" style={{ "--rule": `${rule}%` } as React.CSSProperties}>
                <div className="prow pt-scale-row">
                  <span />
                  <span />
                  <div className="pscale mono">
                    {Array.from({ length: rules }, (_, i) => (
                      <span key={i} style={{ left: `${rule * (i + 1)}%` }}>
                        {((i + 1) * partition.threshold).toLocaleString()}
                      </span>
                    ))}
                  </div>
                  <span />
                </div>
                {partition.chapters.map(chapter)}
              </div>
            </>
          )}
        </section>

        <details className="pt-how">
          <summary>
            <span>How it was cut, and cutting it again</span>
          </summary>
          <div className="pt-how-in">
            <p>
              A chapter is a unit. A chapter over <b>{partition.threshold.toLocaleString()} words</b> is cut on its own
              sub-chapters until the pieces fit, so every boundary is one the author wrote. Front and back matter is
              recorded whole and never cut or taught.
            </p>
            {partition.chaptersInside && <ChaptersFound c={partition.chaptersInside} />}
            <figure className="pt-tree">
              <Dendro
                chapters={partition.chapters.map((c) => ({
                  index: c.index,
                  title: c.title,
                  words: c.words,
                  role: c.role,
                  units: c.units,
                  sections: c.sections,
                }))}
              />
              <figcaption>
                The cut as a tree: the book, its chapters (numbered under it), and the units each became; a
                unit&apos;s stem is as long as its words. A chapter with a bar across its stems was cut.
              </figcaption>
            </figure>
            <CutButton slug={slug} again />
          </div>
        </details>
      </div>
    </div>
  );
}
