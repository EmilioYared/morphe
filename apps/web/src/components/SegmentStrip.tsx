"use client";

/**
 * The unit's segments, above the lesson, in one line: a block for each, as wide as its words, in
 * the order the book has them, in the colours the unit panel gave them. Pressed, a segment opens
 * beneath the line to read; pressed again, or Esc, it closes. The whole unit, as the source has it,
 * is the Original's drawer (o). It replaces the panel that kept the unit beside the lesson, so the
 * lesson has the width.
 */
import { useEffect, useState, type CSSProperties } from "react";

import { renderParts } from "@/lib/renderparts";
import { tone } from "@/lib/spectrum";

interface Part {
  words: number;
  text: string;
}

export function SegmentStrip({ slug, unit }: { slug: string; unit: string }) {
  const [parts, setParts] = useState<Part[] | null>(null);
  const [html, setHtml] = useState<string[] | null>(null);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    let dead = false;
    setParts(null);
    setHtml(null);
    setOpen(null);
    setError(null);
    void (async () => {
      try {
        const r = await fetch(`/api/books/${slug}/segments/${unit}`);
        const d = (await r.json()) as { segments?: Part[]; stale?: boolean; error?: string };
        if (!d.segments) throw new Error(d.error ?? "This unit is not cut into segments yet.");
        if (dead) return;
        setParts(d.segments);
        setStale(Boolean(d.stale));
        const rendered = await renderParts(slug, d.segments.map((s) => s.text));
        if (!dead) setHtml(rendered);
      } catch (e) {
        if (!dead) setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      dead = true;
    };
  }, [slug, unit]);

  useEffect(() => {
    if (open === null) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(null);
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [open]);

  if (error) return <p className="seg-strip-note">{error}</p>;
  if (!parts) return <p className="seg-strip-note">Reading the unit's segments…</p>;
  const total = parts.reduce((n, p) => n + p.words, 0) || 1;
  return (
    <div className="seg-strip">
      <div className="seg-strip-head">
        <span>
          {parts.length} segment{parts.length === 1 ? "" : "s"}, {total.toLocaleString()} words
        </span>
        <span className="seg-strip-hint">
          press one to read it · the whole unit: <kbd>o</kbd>
        </span>
      </div>
      <ol className="seg-strip-line" aria-label="The unit's segments">
        {parts.map((p, i) => (
          <li key={i} style={{ flexGrow: Math.max(1, p.words), ...(tone(i, parts.length) as CSSProperties) }}>
            <button
              type="button"
              className={open === i ? "on" : undefined}
              aria-expanded={open === i}
              title={`Segment ${i + 1}, ${p.words} words`}
              onClick={() => setOpen(open === i ? null : i)}
            >
              {i + 1}
            </button>
          </li>
        ))}
      </ol>
      {stale && <p className="seg-strip-note">The text changed after these segments were cut, so they may not line up.</p>}
      {open !== null && (
        <article className="seg-strip-open" style={tone(open, parts.length) as CSSProperties} aria-label={`Segment ${open + 1}`}>
          <header>
            <b>Segment {open + 1}</b> <span>{parts[open].words} words</span>
            <button type="button" onClick={() => setOpen(null)} aria-label="Close the segment">
              ×
            </button>
          </header>
          {html ? <div className="ub-md" dangerouslySetInnerHTML={{ __html: html[open] }} /> : <p className="seg-strip-note">Reading…</p>}
        </article>
      )}
    </div>
  );
}
