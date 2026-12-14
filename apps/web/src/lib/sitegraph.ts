/**
 * A crawled site's link graph: the types, and where each page sits.
 *
 * The graph itself is computed by `crawl.py --graph`, not here. Classifying
 * an edge as a menu link or a real one is a judgement with a threshold in
 * it, and a second implementation of that judgement in TypeScript would be
 * a second thing to keep in step — the way two copies of the glyph table
 * and three copies of the Typst prelude each drifted. `readSiteGraph`, in
 * `sitegraph.server.ts`, calls the one that exists.
 *
 * This file imports nothing from node, deliberately. The figure that uses
 * it is a client component, and when the reader lived here too it dragged
 * `pyJson` — and so `node:child_process` — into the browser bundle. The
 * page answered 500 with an empty body, three imports away from the cause.
 */

export interface SiteNode {
  id: string;
  title: string;
  host: string;
  path: string;
  depth: number;
  words: number;
  file: string;
  links_in: number;
  links_out: number;
  /** Inbound links that are not on nearly every page. */
  body_in: number;
}

export interface SiteEdge {
  from: string;
  to: string;
  /** On nearly every page, so a menu item rather than a relationship. */
  nav: boolean;
}

export interface SiteGraph {
  start: string;
  domain: string;
  nodes: SiteNode[];
  edges: SiteEdge[];
  summary: {
    pages: number;
    words: number;
    bytes: number;
    hosts: string[];
    depth: number;
    edges: number;
    nav_edges: number;
    body_edges: number;
    dangling: number;
    pending: number;
    skipped: number;
  };
}

/**
 * Where each page sits in the figure.
 *
 * A circle, because a site's link graph has no root to hang a tree from:
 * the entry page is not usually the most linked-to one, and a hierarchy
 * drawn from the crawl's own breadth-first order would be a picture of the
 * crawl rather than of the site. On a circle every page is equally placed
 * and the edges carry all of the meaning, which is the honest arrangement
 * when the data is a set of pages that reference each other.
 *
 * Ordered by host and then path, so pages on the same subdomain sit
 * together and an arc of the circle means something.
 */
export function ring(nodes: SiteNode[], r: number) {
  const sorted = [...nodes].sort(
    (a, b) => a.host.localeCompare(b.host) || a.path.localeCompare(b.path),
  );
  const n = sorted.length || 1;
  return sorted.map((node, i) => {
    // From the top, clockwise.
    const t = (i / n) * Math.PI * 2 - Math.PI / 2;
    return {
      node,
      i,
      x: Math.cos(t) * r,
      y: Math.sin(t) * r,
      /** Which side the label belongs on, so it never crosses the figure. */
      right: Math.cos(t) >= -0.01,
      deg: (t * 180) / Math.PI,
    };
  });
}

/** Above this many pages a ring is a smear, and the table is the figure. */
export const RING_MAX = 48;
