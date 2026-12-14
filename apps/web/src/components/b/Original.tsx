"use client";

/**
 * The original, always at hand while learning: whatever the tutor or a story says can be checked
 * against what the source itself says. A drawer at the right edge, opened with `o` or its tab, that
 * follows the unit being learned. It shows the unit as the source has it: a playlist's video from
 * the second the unit starts, a book's PDF at the unit's first page, and always the unit's own
 * text, word for word as Partition cut it. Nothing in it is written by a model.
 */
import { useCallback, useEffect, useState } from "react";

import { useFrontend } from "@/components/FrontendContext";
import { onCmd } from "@/components/philos/bus";

import type { Original as Orig } from "@/lib/original";

type View = "video" | "pages" | "text";
const OPEN_KEY = "ke.original.open";

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function unitInAddress(): string | null {
  try {
    return new URL(window.location.href).searchParams.get("unit");
  } catch {
    return null;
  }
}

export function Original({ slug, unit: first }: { slug: string; unit: string | null }) {
  const [open, setOpen] = useState(false);
  const [unit, setUnit] = useState<string | null>(first);
  const [orig, setOrig] = useState<Orig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("text");
  const [video, setVideo] = useState(0);

  // Open as it was left, on this machine.
  useEffect(() => {
    try {
      if (localStorage.getItem(OPEN_KEY) === "1") setOpen(true);
    } catch {}
  }, []);
  const toggle = useCallback(() => {
    setOpen((o) => {
      try {
        localStorage.setItem(OPEN_KEY, o ? "0" : "1");
      } catch {}
      return !o;
    });
  }, []);

  // The unit being learned: the page's, then whatever the tutor or a story moves to.
  useEffect(() => setUnit(first), [first]);
  useEffect(() => {
    const onUnit = (e: Event) => {
      const u = (e as CustomEvent<string>).detail ?? unitInAddress();
      if (u) setUnit(u);
    };
    const onPop = () => {
      const u = unitInAddress();
      if (u) setUnit(u);
    };
    window.addEventListener("ke-unit", onUnit);
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("ke-unit", onUnit);
      window.removeEventListener("popstate", onPop);
    };
  }, []);

  // Read when open, and again when the unit changes; the form it opens on is the source's own.
  useEffect(() => {
    if (!open || !unit) return;
    let gone = false;
    setError(null);
    void fetch(`/api/books/${slug}/original?unit=${encodeURIComponent(unit)}`)
      .then(async (r) => {
        const b = (await r.json()) as Orig & { error?: string };
        if (gone) return;
        if (!r.ok) {
          setOrig(null);
          setError(b.error ?? `It could not be read (${r.status}).`);
          return;
        }
        setOrig(b);
        setVideo(0);
        setView((v) => (v === "video" && b.videos.length) || (v === "pages" && b.pdf) ? v : b.videos.length ? "video" : b.pdf ? "pages" : "text");
      })
      .catch((e) => !gone && setError(String(e)));
    return () => {
      gone = true;
    };
  }, [open, unit, slug]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "o") {
        e.preventDefault();
        toggle();
      } else if (e.key === "Escape" && open) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, toggle]);

  // Philos opens it from its console ("original"), and draws no tab for it.
  useEffect(() => onCmd(({ name }) => name === "original" && toggle()), [toggle]);
  const philos = useFrontend() === "philos";

  const v = orig?.videos[video];
  const page = orig?.pdf?.pages?.[0];
  return (
    <>
      {!philos && (
        <button type="button" className={`fb-orig-tab${open ? " on" : ""}`} onClick={toggle} aria-expanded={open} aria-controls="fb-orig"
          title="The original: what the source itself says (o)">
          original <kbd>o</kbd>
        </button>
      )}
      {open && (
        <aside id="fb-orig" className="fb-orig" aria-label="The original source">
          <header className="fb-orig-head">
            <div>
              <p className="fb-kicker">the original{orig ? ` · ${orig.unit.id}` : ""}</p>
              <h2 className="fb-orig-title">{orig?.unit.title ?? (unit ? unit : "no unit")}</h2>
              {orig?.unit.chapter && orig.unit.chapter !== orig.unit.title && <p className="fb-dim">{orig.unit.chapter}</p>}
            </div>
            <button type="button" className="fb-key" onClick={toggle} aria-label="Close the original">
              close
            </button>
          </header>

          {error && <p className="fb-st-bad">{error}</p>}
          {!unit && <p className="fb-soft">choose a unit, and its original opens here.</p>}

          {orig && (
            <>
              <div className="fb-orig-views" role="tablist" aria-label="Which form of the original">
                {orig.videos.length > 0 && (
                  <button type="button" role="tab" aria-selected={view === "video"} className={view === "video" ? "on" : ""} onClick={() => setView("video")}>
                    the video
                  </button>
                )}
                {orig.pdf && (
                  <button type="button" role="tab" aria-selected={view === "pages"} className={view === "pages" ? "on" : ""} onClick={() => setView("pages")}>
                    the pages{orig.pdf.pages ? ` ${orig.pdf.pages[0]}–${orig.pdf.pages[1]}` : ""}
                  </button>
                )}
                <button type="button" role="tab" aria-selected={view === "text"} className={view === "text" ? "on" : ""} onClick={() => setView("text")}>
                  the text · {orig.words.toLocaleString()} words
                </button>
              </div>

              {view === "video" && v && (
                <div className="fb-orig-video">
                  {orig.videos.length > 1 && (
                    <ol className="fb-orig-vlist">
                      {orig.videos.map((x, i) => (
                        <li key={`${x.id}-${i}`}>
                          <button type="button" className={i === video ? "on" : ""} onClick={() => setVideo(i)}>
                            {x.title} <span className="fb-dim">from {clock(x.start)}</span>
                          </button>
                        </li>
                      ))}
                    </ol>
                  )}
                  <div className="fb-orig-frame">
                    <iframe
                      key={`${v.id}-${v.start}`}
                      src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(v.id)}?start=${Math.floor(v.start)}${v.end ? `&end=${Math.ceil(v.end)}` : ""}&rel=0`}
                      title={v.title}
                      allow="encrypted-media; picture-in-picture; fullscreen"
                      referrerPolicy="strict-origin-when-cross-origin"
                    />
                  </div>
                  <p className="fb-dim">
                    {v.title}: this unit is from {clock(v.start)}
                    {v.end ? ` to ${clock(v.end)}` : " to the end"}.{" "}
                    <a href={v.url} target="_blank" rel="noreferrer">
                      open on youtube ↗
                    </a>
                  </p>
                </div>
              )}

              {view === "pages" && orig.pdf && (
                <div className="fb-orig-pdf">
                  <iframe key={`${orig.unit.id}-${page}`} src={`${orig.pdf.href}#page=${page ?? 1}`} title={`The PDF of ${orig.unit.title}`} />
                  <p className="fb-dim">
                    {orig.pdf.pages ? `pdf pages ${orig.pdf.pages[0]} to ${orig.pdf.pages[1]}` : "the pdf; its pages for this unit were not recorded"}
                    {orig.pdf.printed ? `, printed ${orig.pdf.printed[0]} to ${orig.pdf.printed[1]}` : ""}.{" "}
                    <a href={`${orig.pdf.href}#page=${page ?? 1}`} target="_blank" rel="noreferrer">
                      open it alone ↗
                    </a>
                  </p>
                </div>
              )}

              {view === "text" && (
                <>
                  <p className="fb-dim fb-orig-note">the unit word for word, as the source has it{orig.videos.length ? " (its captions)" : ""}.</p>
                  <section className="book fb-orig-text" dangerouslySetInnerHTML={{ __html: orig.html }} />
                </>
              )}

              {orig.origin && (
                <p className="fb-dim fb-orig-note">
                  the whole source:{" "}
                  <a href={orig.origin} target="_blank" rel="noreferrer">
                    {orig.origin.length > 56 ? `${orig.origin.slice(0, 56)}…` : orig.origin}
                  </a>
                </p>
              )}
            </>
          )}
        </aside>
      )}
    </>
  );
}
