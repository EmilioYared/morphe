"use client";

/**
 * The book's headings as a directory tree, with the cut laid over it.
 *
 * The strips say how big each chapter is and where it was cut; this says what the cut was made
 * over. Each heading is a row, nested as the book nests it (`lib/headingtree.ts`), with the
 * words beneath it against the unit limit. Rows share a band of shade while they belong to one
 * unit, and a unit's first heading carries a cut line and the unit's name, so a unit that
 * straddles two chapters is seen as one band running across both.
 */
import Link from "next/link";
import { useMemo, useState } from "react";

import { walk, type HeadingNode } from "@/lib/headingtree";

export function HeadingTree({ slug, roots, threshold }: { slug: string; roots: HeadingNode[]; threshold: number }) {
  const rows = useMemo(() => walk(roots), [roots]);
  // Which unit each row is in, counted in order, so neighbouring units alternate shade.
  const band = useMemo(() => {
    const order = new Map<string, number>();
    for (const { node } of rows) if (node.unit && !order.has(node.unit)) order.set(node.unit, order.size);
    return order;
  }, [rows]);

  const keyOf = (n: HeadingNode) => n.line;
  const firstLevel = () => new Set(roots.map(keyOf));
  const [open, setOpen] = useState<Set<number>>(firstLevel);

  const toggle = (n: HeadingNode) =>
    setOpen((s) => {
      const t = new Set(s);
      if (t.has(keyOf(n))) t.delete(keyOf(n));
      else t.add(keyOf(n));
      return t;
    });
  const all = () => setOpen(new Set(rows.filter((r) => r.node.children.length).map((r) => keyOf(r.node))));
  // Open exactly what leads to a heading where a unit begins.
  const cuts = () =>
    setOpen(new Set(rows.filter((r) => r.node.cutsInside > 0).map((r) => keyOf(r.node))));

  // A row shows when every ancestor is open.
  const shown: { node: HeadingNode; depth: number }[] = [];
  const hiddenBelow: number[] = [];
  for (const r of rows) {
    while (hiddenBelow.length && hiddenBelow[hiddenBelow.length - 1] >= r.depth) hiddenBelow.pop();
    if (hiddenBelow.length) continue;
    shown.push(r);
    if (r.node.children.length && !open.has(keyOf(r.node))) hiddenBelow.push(r.depth);
  }

  const total = rows.length;
  const begins = rows.reduce((a, r) => a + r.node.starts.length, 0);

  return (
    <section className="ht" aria-label="Heading tree">
      <div className="ht-tools">
        <button className="c-btn" onClick={cuts}>
          Show where units begin
        </button>
        <button className="c-btn" onClick={all}>
          Expand all
        </button>
        <button className="c-btn" onClick={() => setOpen(firstLevel())}>
          Collapse all
        </button>
        <span className="ht-count">
          {total.toLocaleString()} headings, {begins} units
        </span>
      </div>

      <div className="ht-head" aria-hidden="true">
        <span>Heading</span>
        <span>Words<span className="ht-wide"> beneath it</span></span>
        <span>Unit</span>
      </div>

      <ul className="ht-list" role="tree">
        {shown.map(({ node, depth }) => {
          const kids = node.children.length > 0;
          const isOpen = open.has(keyOf(node));
          const over = node.words > threshold;
          const shade = node.unit ? (band.get(node.unit) ?? 0) % 2 : 0;
          return (
            <li
              key={node.line}
              role="treeitem"
              aria-level={depth + 1}
              aria-expanded={kids ? isOpen : undefined}
              className={`ht-row ht-s${shade} ${node.starts.length ? "ht-begins" : ""} ${node.role && node.role !== "body" ? "ht-matter" : ""}`}
            >
              <span className="ht-name" style={{ paddingLeft: depth * 18 }}>
                {kids ? (
                  <button
                    className="ht-box"
                    onClick={() => toggle(node)}
                    aria-label={`${isOpen ? "Collapse" : "Expand"} ${node.title}`}
                  >
                    {isOpen ? "−" : "+"}
                  </button>
                ) : (
                  <span className="ht-leaf" aria-hidden="true" />
                )}
                <span className="ht-title" title={`line ${node.line}`}>
                  {node.title || <em>untitled</em>}
                </span>
                {kids && !isOpen && node.cutsInside > 0 && (
                  <span className="ht-inside">
                    {node.cutsInside === 1 ? "a unit begins inside" : `${node.cutsInside} units begin inside`}
                  </span>
                )}
              </span>

              <span className="ht-words" title={over ? `over the ${threshold.toLocaleString()}-word unit limit` : undefined}>
                <span className="ht-bar" aria-hidden="true">
                  <span
                    className={over ? "ht-fill ht-over" : "ht-fill"}
                    style={{ width: `${Math.min(100, (node.words / threshold) * 100)}%` }}
                  />
                </span>
                <span className="ht-n">{node.words.toLocaleString()}</span>
              </span>

              <span className="ht-unit">
                {node.starts.length > 0 ? (
                  node.starts.map((id) => (
                    <Link key={id} href={`/books/${slug}?unit=${id}`} className="ht-tag">
                      {id}<span className="ht-wide"> begins</span>
                    </Link>
                  ))
                ) : (
                  <span className="ht-in">{node.unit ?? ""}</span>
                )}
              </span>
            </li>
          );
        })}
      </ul>

      <p className="ht-foot">
        Depth is the heading&rsquo;s level in the converted book, and in a book that numbers its
        sections, its number: &ldquo;4.2&rdquo; sits inside &ldquo;4&rdquo;, and an unnumbered
        heading inside the numbered one above it. The bar is the words beneath a heading against the{" "}
        {threshold.toLocaleString()}-word unit limit. Rows sharing a shade are one unit.
      </p>
    </section>
  );
}
