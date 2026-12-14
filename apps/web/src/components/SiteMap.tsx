"use client";

/**
 * A crawled site, drawn as what links to what.
 *
 * The figure separates two kinds of edge, because on most sites one of
 * them swamps the other. A link that appears on nearly every page is a
 * menu item; a link that appears on one page is that page saying
 * something about another. `42exam.net` is the pure case: six pages, each
 * linking to all five others, thirty edges and every one of them the same
 * nav bar. Drawn without the distinction it looks like a densely
 * interlinked site, and it is a hub with six leaves.
 *
 * So menu edges are drawn faintly and can be turned off, and when turning
 * them off empties the figure the page says so rather than showing a ring
 * of unconnected dots and letting the reader conclude the crawl failed.
 */
import { useState } from "react";

import type { SiteEdge, SiteGraph, SiteNode } from "@/lib/sitegraph";
import { RING_MAX, ring } from "@/lib/sitegraph";

const R = 210;
const PAD = 190;

export function SiteMap({ slug, graph }: { slug: string; graph: SiteGraph }) {
  const [showNav, setShowNav] = useState(true);
  const [pick, setPick] = useState<string | null>(null);

  const s = graph.summary;
  const placed = ring(graph.nodes, R);
  const at = new Map(placed.map((p) => [p.node.id, p]));
  const shown: SiteEdge[] = graph.edges.filter((e) => showNav || !e.nav);
  const chosen: SiteNode | null =
    graph.nodes.find((n) => n.id === pick) ?? null;

  const touching = (id: string) =>
    shown.some((e) => e.from === id || e.to === id);

  const box = R + PAD;
  const everythingIsMenu = s.edges > 0 && s.body_edges === 0;

  return (
    <section className="smap">
      <dl className="tally">
        <div>
          <dt>pages</dt>
          <dd>
            {s.pages} <span className="from">saved</span>
          </dd>
        </div>
        <div>
          <dt>hosts</dt>
          <dd>
            {s.hosts.length} <span className="from">under {graph.domain}</span>
          </dd>
        </div>
        <div>
          <dt>links</dt>
          <dd>
            {s.body_edges} <span className="from">of {s.edges} not menu links</span>
          </dd>
        </div>
        <div>
          <dt>words</dt>
          <dd>
            {s.words.toLocaleString()} <span className="from">extracted</span>
          </dd>
        </div>
      </dl>

      {everythingIsMenu && (
        <p className="note">
          Every link between these pages appears on nearly all of them, so
          all {s.edges} are menu links and none is one page referring to
          another. The graph is complete — which is a fact about the
          navigation, not evidence of a richly connected site. Hide the
          menu links below and the figure empties, correctly.
        </p>
      )}

      <div className="smap-controls">
        <label>
          <input
            type="checkbox"
            checked={showNav}
            onChange={(e) => setShowNav(e.target.checked)}
          />{" "}
          Show menu links ({s.nav_edges})
        </label>
        {s.dangling > 0 && (
          <span className="ar-io">
            {s.dangling} link{s.dangling === 1 ? "" : "s"} point at pages the
            crawl did not reach, so {s.dangling === 1 ? "it is" : "they are"} not
            drawn.
          </span>
        )}
      </div>

      {graph.nodes.length <= RING_MAX ? (
        <svg
          className="smap-fig"
          viewBox={`${-box} ${-box} ${box * 2} ${box * 2}`}
          role="img"
          aria-label={`${s.pages} pages and the links between them`}
        >
          <g className="smap-edges">
            {shown.map((e, i) => {
              const a = at.get(e.from);
              const b = at.get(e.to);
              if (!a || !b) return null;
              const lit = pick === e.from || pick === e.to;
              return (
                <path
                  key={i}
                  className={`smap-edge ${e.nav ? "nav" : "body"} ${lit ? "lit" : ""}`}
                  // Curved through the middle, so two pages that link both
                  // ways are two arcs rather than one line drawn twice.
                  d={`M ${a.x} ${a.y} Q 0 0 ${b.x} ${b.y}`}
                />
              );
            })}
          </g>

          {placed.map(({ node, x, y, right, deg }) => {
            const alone = !touching(node.id);
            return (
              <g
                key={node.id}
                className={`smap-node ${pick === node.id ? "on" : ""} ${alone ? "alone" : ""}`}
                transform={`translate(${x} ${y})`}
                onClick={() => setPick(pick === node.id ? null : node.id)}
              >
                {/* Area by words, so a stub and a long page differ at a
                    glance; a floor keeps an empty page clickable. */}
                <circle r={Math.max(4, Math.sqrt(Math.max(node.words, 1)) / 1.6)} />
                <text
                  x={right ? 14 : -14}
                  y={4}
                  textAnchor={right ? "start" : "end"}
                  transform={`rotate(${right ? deg : deg + 180}) ${
                    right ? "" : "scale(1,1)"
                  }`}
                >
                  {label(node)}
                </text>
              </g>
            );
          })}
        </svg>
      ) : (
        <p className="note">
          {graph.nodes.length} pages is too many for a ring to be read — the
          labels collide and the chords become a smear. The table below is
          the figure at this size, sorted by how many pages link in.
        </p>
      )}

      {chosen && (
        <div className="smap-detail">
          <h3>{chosen.title}</h3>
          <p className="mono smap-url">
            <a href={chosen.id} target="_blank" rel="noreferrer noopener">
              {chosen.id}
            </a>
          </p>
          <p className="ar-io">
            {chosen.words.toLocaleString()} words · depth {chosen.depth} ·{" "}
            {chosen.links_in} link{chosen.links_in === 1 ? "" : "s"} in (
            {chosen.body_in} not menu) · {chosen.links_out} out ·{" "}
            <a href={`/api/books/${slug}/page?file=${encodeURIComponent(chosen.file)}`}>
              the HTML as saved
            </a>
          </p>
        </div>
      )}

      <table className="smap-table">
        <thead>
          <tr>
            <th>page</th>
            <th>host</th>
            <th>in</th>
            <th>not menu</th>
            <th>out</th>
            <th>words</th>
          </tr>
        </thead>
        <tbody>
          {[...graph.nodes]
            .sort((a, b) => b.links_in - a.links_in || b.words - a.words)
            .map((n) => (
              <tr
                key={n.id}
                className={pick === n.id ? "on" : ""}
                onClick={() => setPick(pick === n.id ? null : n.id)}
              >
                <td>{n.title || n.path}</td>
                <td className="mono">{n.host}</td>
                <td className="mono">{n.links_in}</td>
                <td className="mono">{n.body_in}</td>
                <td className="mono">{n.links_out}</td>
                <td className="mono">{n.words.toLocaleString()}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </section>
  );
}

/** A short name for a node: the path, or the host when it is the root. */
function label(n: SiteNode): string {
  const p = n.path.replace(/^\//, "");
  const short = p || n.host.replace(/^www\./, "");
  return short.length > 22 ? `${short.slice(0, 21)}…` : short;
}
