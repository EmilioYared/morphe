"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

/**
 * The references channel of a paper: what it cites, parsed from its own bibliography, and which
 * sources in this library cite it, each with the sentence that does. Nothing is looked up on the
 * network: matching is against what is on this disk, so a reference not held here is only its entry.
 */

interface Ref {
  raw?: string;
  authors?: string;
  first_author?: string;
  year?: string;
  title?: string;
  venue?: string;
}

interface Record_ {
  title: string;
  first_author: string;
  references: Ref[];
  references_found: number;
  links_out: { reference: string; slug: string; kind: string }[];
  cited_by: { slug: string; kind: string; evidence: string[] }[];
  why?: string;
  error?: string;
}

const EMPTY = { title: "", first_author: "", references: [], references_found: 0, links_out: [], cited_by: [] };

export function References({ slug, titles }: { slug: string; titles: Record<string, { title: string; slug: string }> }) {
  const [r, setR] = useState<Record_ | null>(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    let dead = false;
    void (async () => {
      try {
        const res = await fetch(`/api/books/${slug}/references`);
        const b = (await res.json()) as Record_;
        if (!dead) setR(res.ok ? b : { ...EMPTY, ...b, references: [], links_out: [], cited_by: [] });
      } catch (e) {
        if (!dead) setR({ ...EMPTY, error: String(e) });
      }
    })();
    return () => {
      dead = true;
    };
  }, [slug]);

  if (!r) {
    return (
      <div className="fb-hush">
        <p className="fb-soft">reading its bibliography, and the library for anything that cites it…</p>
      </div>
    );
  }

  const held = new Map(r.links_out.map((l) => [l.reference, l.slug]));
  const needle = q.trim().toLowerCase();
  const shown = r.references.map((x, i) => ({ x, i })).filter(({ x }) => !needle || JSON.stringify(x).toLowerCase().includes(needle));
  const name = (s: string) => titles[s]?.title ?? decodeURIComponent(s);
  const href = (s: string) => (titles[s] ? `/books/${titles[s].slug}` : null);

  return (
    <div className="fb-rf">
      {r.error && <p className="fb-st-bad">{r.error}</p>}
      <section className="fb-rf-by">
        <h2 className="fb-h">cited by, in this library</h2>
        {r.cited_by.length ? (
          <ul>
            {r.cited_by.map((c) => {
              const to = href(c.slug);
              return (
                <li key={c.slug}>
                  {to ? <Link href={to}>{name(c.slug)}</Link> : <b>{name(c.slug)}</b>} <small className="fb-dim">{c.kind}</small>
                  {c.evidence.map((e, k) => (
                    <blockquote key={k}>…{e}…</blockquote>
                  ))}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="fb-soft">nothing else here names it, as far as its title and first author can be found in their text.</p>
        )}
      </section>

      <section className="fb-rf-out">
        <header className="fb-rf-head">
          <h2 className="fb-h">what it cites: {r.references_found}</h2>
          {r.references.length > 8 && <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="find a reference" aria-label="Find a reference" />}
        </header>
        {r.why && <p className="fb-soft">its references could not be read: {r.why}.</p>}
        {!r.references.length && !r.why && <p className="fb-soft">no references section was found in its outline, so there is nothing to parse.</p>}
        {r.links_out.length > 0 && <p className="fb-dim">{r.links_out.length} of them are held here and marked.</p>}
        <ol className="fb-rf-list">
          {shown.map(({ x, i }) => {
            const mine = x.title ? held.get(x.title) : undefined;
            const to = mine ? href(mine) : null;
            return (
              <li key={i} value={i + 1} className={mine ? "held" : undefined}>
                {x.title ? (
                  <>
                    {to ? (
                      <Link href={to}>
                        <b>{x.title}</b>
                      </Link>
                    ) : (
                      <b>{x.title}</b>
                    )}
                    <br />
                    <small className="fb-dim">{[x.authors ?? x.first_author, x.venue, x.year].filter(Boolean).join(", ")}</small>
                  </>
                ) : (
                  <span>{x.raw}</span>
                )}
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
