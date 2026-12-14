"use client";

/**
 * The manual, read in the machine: its chapters down the side, the chosen one beside them set as the
 * reader sets a book (`.book`). A stage card in the circuit opens it at that stage (`at`).
 */
import { useEffect, useRef, useState } from "react";

import type { ManualChapter } from "@/app/api/machine/manual/route";

export interface ManualAt {
  /** A chapter's title, and optionally one of its sections' titles. */
  chapter: string;
  section?: string;
}

export function ManualReader({ at }: { at: ManualAt | null }) {
  const [chapters, setChapters] = useState<ManualChapter[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ci, setCi] = useState(0);
  const [aim, setAim] = useState<string | null>(null);
  const pane = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLElement>(null);

  useEffect(() => {
    fetch("/api/machine/manual")
      .then((r) => r.json())
      .then((d: { chapters?: ManualChapter[]; error?: string }) => (d.chapters ? setChapters(d.chapters) : setError(d.error ?? "the manual could not be read")))
      .catch((e) => setError(String(e)));
  }, []);

  // Opened at a stage: its chapter, then its section.
  useEffect(() => {
    if (!at || !chapters) return;
    const i = chapters.findIndex((c) => c.title === at.chapter);
    if (i < 0) return;
    setCi(i);
    setAim(chapters[i].sections.find((s) => s.title === at.section)?.id ?? null);
  }, [at, chapters]);

  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    const target = aim ? el.querySelector<HTMLElement>(`#${aim}`) : null;
    if (target) el.scrollTo({ top: target.offsetTop - 16 });
    else el.scrollTo({ top: 0 });
    // The contents follow: the section (or chapter) read, in sight.
    const marks = rail.current?.querySelectorAll<HTMLElement>('[aria-current="true"]');
    marks?.[marks.length - 1]?.scrollIntoView({ block: "nearest" });
  }, [ci, aim, chapters]);

  if (error) return <p className="mc-manual-note">{error}</p>;
  if (!chapters) return <p className="mc-manual-note">Reading the manual…</p>;
  const ch = chapters[ci];
  const go = (i: number, id: string | null = null) => {
    setCi(i);
    setAim(id);
  };
  return (
    <div className="mc-manual">
      <nav className="mc-manual-rail" aria-label="The manual's contents" ref={rail}>
        <p className="mc-manual-k">Contents</p>
        <ol>
          {chapters.map((c, i) => (
            <li key={c.title}>
              <button type="button" aria-current={i === ci ? "true" : undefined} onClick={() => go(i)}>
                {c.title}
              </button>
              {i === ci && c.sections.length > 0 && (
                <ol>
                  {c.sections.map((s) => (
                    <li key={s.id}>
                      <button type="button" aria-current={s.id === aim ? "true" : undefined} onClick={() => go(i, s.id)}>
                        {s.title}
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <div className="mc-manual-pane" ref={pane}>
        <article className="book" dangerouslySetInnerHTML={{ __html: ch.html }} />
        <p className="mc-manual-next">
          {ci > 0 && (
            <button type="button" className="mc-btn" onClick={() => go(ci - 1)}>
              Back: {chapters[ci - 1].title}
            </button>
          )}
          {ci < chapters.length - 1 && (
            <button type="button" className="mc-btn" onClick={() => go(ci + 1)}>
              Next: {chapters[ci + 1].title}
            </button>
          )}
        </p>
      </div>
    </div>
  );
}
