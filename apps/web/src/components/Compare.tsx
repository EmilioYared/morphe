"use client";

/**
 * The printed page beside what the converter made of it.
 *
 * One screen, one question: did the structure survive? Everything here
 * serves reading the two documents against each other for a long stretch.
 *
 * The converted side is cut into the pages it came from, which is what
 * makes the two scroll together: the converter does no work across a page
 * turn, so a page boundary in the markdown is exactly where the paper
 * broke. Scrolling past one turns the PDF to match. A book converted
 * before pages were recorded falls back to one continuous column, and the
 * PDF then follows by chapter.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from "pdfjs-dist";

import { chapterAtPage } from "@/lib/pagechapter";
import type { Chapter, PageSection, Toc } from "@/lib/render";
import type { Partition, Unit } from "@/lib/partition";
import type { Stage } from "@/lib/stages";

import { SitePreview } from "./SitePreview";
import type { SitePage } from "./SitePreview";
import { Steps } from "./Steps";
import { HomeLink } from "@/components/HomeLink";
import { tone } from "@/lib/spectrum";

/** Characters a line holds at the measure in `globals.css`, times the line
 *  box, as a standing-in height. Replaced by the real thing on arrival. */
const PX_PER_CHAR = 26.7 / 78;

/** The paper's margin inside its pane, both sides, and its border. The page
 *  is drawn whole, so nothing scrolls and no scrollbar needs room. */
const PAPER_PAD = 24;

/** Whether the contents column is shown, kept between visits. */
const RAIL_KEY = "cv.rail";

/** The type sizes one Markdown page is tried at, largest first, before it
 *  is flowed into columns; and the size below which it is no longer read
 *  comfortably, which is only crossed when three columns still overflow. */
const FIT_MAX = 18;
const FIT_FLOOR = 12;
const FIT_LAST = 6;
/** The narrowest a column of a flowed page may be, and the gap between two:
 *  a pane too narrow for two of them keeps one column and smaller type. */
const COL_MIN = 150;
const COL_GAP = 24;

/** Below this width the room cannot spare a column for the contents, so
 *  shown, they lie over the panes instead of narrowing them. */
const RAIL_OVER = 900;

/** How a page of Markdown was set to fit its pane whole. */
export interface Fit {
  size: number;
  cols: number;
  /** Below the readable floor, because the most columns the pane holds still overflowed at it. */
  tight: boolean;
}

/** Where the divider between the scan and the Markdown was left, as the
 *  scan's share of the two, or "auto"; and how far either side may be
 *  squeezed. Auto gives the scan just the width its page needs at the pane's
 *  height, so the room a portrait page leaves goes to the Markdown. */
const SPLIT_KEY = "cv.split.2";
const SPLIT_MIN = 0.2;
const SPLIT_AUTO_MAX = 0.6;
const RAIL_W = 248;
const DIVIDER_W = 12;

/** A course is one PDF a chapter, each numbered from page one; a book is one
 *  PDF whose chapters start further and further in. Only a course has to
 *  open a new document when the chapter changes. */
function pdfPerChapter(chapters: Chapter[]): boolean {
  return chapters.filter((c) => c.startPage === 1).length > 1 || chapters.every((c) => !c.startPage);
}

interface Loaded {
  sections?: PageSection[];
  html?: string;
  mathErrors: number;
}

export function Compare({
  slug,
  toc,
  hasPdf,
  openUnit,
  stages,
  sitePages,
}: {
  slug: string;
  stages: Stage[];
  toc: Toc & { hasPages?: boolean; pagesStale?: boolean; partition?: Partition | null };
  hasPdf: boolean;
  /** A unit id from the partition view, to open aimed at. */
  openUnit?: string;
  /** A crawled site's pages. Absent for every other kind, which
   *  is how the preview stays out of a book's toolbar. */
  sitePages?: SitePage[];
}) {
  const [loaded, setLoaded] = useState<Record<number, Loaded>>({});
  const [chosen, setCurrent] = useState(1);
  const [page, setPage] = useState(toc.chapters[0]?.startPage ?? 1);
  // The page at the top of the converted side, kept whether or not Follow
  // turns the scan to it: the header names the unit from it.
  const [mdPage, setMdPage] = useState(page);
  // The page the scan has actually drawn. The counter shows this, so it never
  // names a page the picture has not reached yet.
  const [shown, setShown] = useState<number | null>(null);
  const [follow, setFollow] = useState(true);
  const [raw, setRaw] = useState(false);
  // Shown unless the reader hid it last time; arriving aimed at a unit, the
  // contents have done their job for this visit.
  const [rail, setRail] = useState(!openUnit);
  useEffect(() => {
    if (openUnit) return;
    try {
      if (localStorage.getItem(RAIL_KEY) === "0") setRail(false);
    } catch {
      /* no storage: shown */
    }
  }, [openUnit]);
  const toggleRail = useCallback(() => {
    setRail((r) => {
      try {
        localStorage.setItem(RAIL_KEY, r ? "0" : "1");
      } catch {
        /* no storage: it holds for this visit */
      }
      return !r;
    });
  }, []);
  // Null is auto: the scan as wide as its page, the Markdown the rest.
  const [split, setSplit] = useState<number | null>(null);
  useEffect(() => {
    try {
      const v = Number(localStorage.getItem(SPLIT_KEY) ?? "auto");
      if (v >= SPLIT_MIN && v <= 1 - SPLIT_MIN) setSplit(v);
    } catch {
      /* no storage: auto stands */
    }
  }, []);
  const [aspect, setAspect] = useState(0);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const scanPane = useRef<HTMLElement>(null);
  const mdPane = useRef<HTMLElement>(null);
  const [md, setMd] = useState(true);
  const [wide, setWide] = useState(false);
  // One page each side, turned together, each drawn whole: the default,
  // always, because this stage is for checking a conversion page by page.
  // The scrolling view stays a choice. It needs a page index and a scan.
  const [oneChosen, setOne] = useState(true);
  const one = oneChosen && Boolean(toc.hasPages) && !raw && hasPdf;
  // A page number being typed after `p`, waiting for Enter; null when not.
  const [typed, setTyped] = useState<string | null>(null);
  const typedNow = useRef<string | null>(null);
  const enterTyped = useCallback((v: string | null) => {
    typedNow.current = v;
    setTyped(v);
  }, []);
  const [fit, setFit] = useState<Fit | null>(null);
  // Turning a page in this mode can cross into the next chapter, and nothing
  // else would say so: the section for that page is only in that chapter.
  const current = one ? chapterAtPage(toc.chapters, page, chosen) : chosen;
  // Off by default: it embeds two documents and one of them is a
  // live request to the site, which is not something to do on
  // every visit to a source page.
  const [preview, setPreview] = useState(false);
  const [total, setTotal] = useState(0);
  const [mode, setMode] = useState<"chapters" | "units">(openUnit ? "units" : "chapters");
  const [picked, setPicked] = useState<Unit | null>(null);

  const sheet = useRef<HTMLDivElement>(null);
  /* One page at a time shows each page from its top: the pane kept the scroll of the long view,
   * which left a short page far above what could be seen. */
  useEffect(() => {
    if (one && sheet.current) sheet.current.scrollTop = 0;
  }, [one, page, current]);
  const body = useRef<HTMLDivElement>(null);
  /* The room the two panes share, for the auto split. The scan's own pane is
   * as tall as the body, now that no header sits over it. */
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const measure = () =>
      setRoom((r) =>
        r.w === el.clientWidth && r.h === el.clientHeight
          ? r
          : { w: el.clientWidth, h: el.clientHeight },
      );
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, []);
  const jumping = useRef(false);
  const want = useRef(new Set<number>());

  const paged = Boolean(toc.hasPages) && !raw;
  const perChapter = pdfPerChapter(toc.chapters);
  const chapter = toc.chapters.find((c) => c.i === current) ?? toc.chapters[0];

  // So the chapter crossed into is still the current one on leaving this mode.
  useEffect(() => {
    if (one) setCurrent(current);
  }, [one, current]);

  const fetchChapter = useCallback(
    async (i: number) => {
      if (want.current.has(i)) return;
      want.current.add(i);
      const q = raw ? "&raw=1" : paged ? "&paged=1" : "";
      const r = await fetch(`/api/books/${slug}/html?ch=${i}${q}`);
      if (!r.ok) {
        want.current.delete(i);
        return;
      }
      const data: Loaded = raw
        ? { html: await r.text(), mathErrors: 0 }
        : ((await r.json()) as Loaded);
      setLoaded((prev) => ({ ...prev, [i]: data }));
    },
    [slug, raw, paged],
  );

  // Switching view re-fetches what is on screen, so the two are never mixed.
  useEffect(() => {
    want.current.clear();
    setLoaded({});
  }, [raw]);

  /* Load what is near, in a generous band, so scrolling never waits. */
  useEffect(() => {
    const root = sheet.current;
    if (!root || !md) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const i = Number((e.target as HTMLElement).dataset.ch);
          if (i) void fetchChapter(i);
        }
      },
      { root, rootMargin: "1400px 0px" },
    );
    for (const el of root.querySelectorAll("[data-ch]")) io.observe(el);
    return () => io.disconnect();
  }, [fetchChapter, md, toc.chapters.length]);

  /* One page at a time renders one section and no chapter elements at all,
   * so the observer above has nothing to watch and would never fetch. Being
   * asked for a page is reason enough to fetch the chapter holding it -- and
   * its neighbours, so that turning past a boundary does not stop to load
   * what the next keypress was always going to need. */
  useEffect(() => {
    if (!one) return;
    const at = toc.chapters.findIndex((c) => c.i === current);
    for (const c of [toc.chapters[at], toc.chapters[at + 1], toc.chapters[at - 1]]) {
      if (c) void fetchChapter(c.i);
    }
  }, [one, current, toc.chapters, fetchChapter]);

  /* What is at the top of the pane. A thin band across the top rather than
   * the middle, because that is where a reader's eye is. */
  useEffect(() => {
    const root = sheet.current;
    // Nothing scrolls in one-page mode, and one rendered section reporting
    // its own number back would fight the buttons turning it.
    if (!root || !md || one) return;

    const band = { root, rootMargin: "0px 0px -82% 0px" };
    const top = (entries: IntersectionObserverEntry[]) =>
      entries
        .filter((e) => e.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];

    const chapters = new IntersectionObserver((entries) => {
      if (jumping.current) return;
      const i = Number((top(entries)?.target as HTMLElement | undefined)?.dataset.ch);
      if (i) setCurrent(i);
    }, band);
    for (const el of root.querySelectorAll("[data-ch]")) chapters.observe(el);

    // The page the reader is actually on. Only this moves the PDF: aiming it
    // once a chapter was coarse enough to be useless for comparing a figure.
    // Watched with Follow off too, so the header can still say what is shown.
    const pages = new IntersectionObserver((entries) => {
      if (jumping.current) return;
      const n = Number((top(entries)?.target as HTMLElement | undefined)?.dataset.page);
      if (!n) return;
      setMdPage(n);
      if (follow) setPage(n);
    }, band);
    for (const el of root.querySelectorAll("[data-page]")) pages.observe(el);

    return () => {
      chapters.disconnect();
      pages.disconnect();
    };
  }, [md, follow, one, loaded, toc.chapters.length]);

  /* Without pages, the PDF can only follow the chapter. */
  useEffect(() => {
    if (!follow || paged || one || !chapter?.startPage) return;
    setPage(chapter.startPage);
  }, [follow, paged, one, chapter?.startPage]);

  /* Every chapter of a course is its own PDF, so each is its own length.
   * Stepping back into one aims at its last page, which is not a number
   * anybody has until the document opens -- so it is clamped on arrival
   * rather than guessed at departure. */
  useEffect(() => {
    if (!total) return;
    setPage((p) => (p > total ? total : p));
  }, [total]);

  /* A jump has to be re-asserted while the book settles.
   *
   * Everything above the chapter jumped to is a placeholder of an estimated
   * height at the moment of the jump, and each one changes height as its
   * real content arrives -- which slides the target out from under the
   * reader. Clicking Transformers landed in the tail of Residual networks,
   * twenty pages short. So the target is kept and re-aimed on every arrival
   * until the reader takes the pane over or the loading stops.
   */
  const aim = useRef<number | null>(null);
  // A unit starts partway into a chapter, so a jump to one aims at the
  // page it opens on once that chapter has arrived.
  const aimPage = useRef<number | null>(null);
  const settle = useRef(0);

  const release = useCallback(() => {
    aim.current = null;
    aimPage.current = null;
    jumping.current = false;
    window.clearTimeout(settle.current);
  }, []);

  useEffect(() => {
    if (aim.current === null) return;
    const root = sheet.current;
    const target =
      (aimPage.current !== null &&
        root?.querySelector<HTMLElement>(`[data-page="${aimPage.current}"]`)) ||
      root?.querySelector<HTMLElement>(`[data-ch="${aim.current}"]`);
    target?.scrollIntoView({ block: "start" });
  }, [loaded]);

  /* The reader scrolling cancels it, so a re-aim never yanks a pane they
   * have taken over. */
  useEffect(() => {
    const root = sheet.current;
    if (!root) return;
    const hand = () => {
      if (aim.current !== null) release();
    };
    root.addEventListener("wheel", hand, { passive: true });
    root.addEventListener("touchstart", hand, { passive: true });
    root.addEventListener("keydown", hand);
    return () => {
      root.removeEventListener("wheel", hand);
      root.removeEventListener("touchstart", hand);
      root.removeEventListener("keydown", hand);
    };
  }, [release]);

  /* Where the reader is in the partition, by the page they are on.
   *
   * Two units share the page they meet on -- one ends there and the next
   * begins -- so a page alone cannot always say which you are in. A unit
   * chosen from the rail therefore holds until the reader leaves its
   * pages, and otherwise the later unit wins, because crossing a boundary
   * means arriving rather than lingering.
   */
  /* Judged by the converted side, not the scan: the header sits over the
   * Markdown, so it names what the Markdown shows even with Follow off. And
   * by chapter as well as page, because a course numbers every lecture from
   * page one, and page 3 alone named a unit eight lectures away. */
  const units = toc.partition?.units ?? [];
  const at = one ? page : mdPage;
  const inRange = (u: Unit) =>
    u.chapter === current && u.pages !== null && u.pages[0] <= at && at <= u.pages[1];
  let here: Unit | null = picked && inRange(picked) ? picked : null;
  if (!here) {
    for (const u of units) if (inRange(u)) here = u;
  }
  if (!here) {
    const own = units.filter((u) => u.chapter === current);
    if (own.length === 1) here = own[0];
  }

  const gotoUnit = useCallback(
    (u: Unit) => {
      setPicked(u);
      aim.current = u.chapter;
      aimPage.current = u.pages?.[0] ?? null;
      jumping.current = true;
      setCurrent(u.chapter);
      if (u.pages) {
        setPage(u.pages[0]);
        setMdPage(u.pages[0]);
      }
      // Picked, the contents fold away and the two documents take the room.
      setRail(false);
      const root = sheet.current;
      const target =
        (u.pages && root?.querySelector<HTMLElement>(`[data-page="${u.pages[0]}"]`)) ||
        root?.querySelector<HTMLElement>(`[data-ch="${u.chapter}"]`);
      target?.scrollIntoView({ block: "start" });
      window.clearTimeout(settle.current);
      settle.current = window.setTimeout(release, 1200);
    },
    [release],
  );

  const goto = useCallback(
    (c: Chapter) => {
      aim.current = c.i;
      aimPage.current = null;
      jumping.current = true;
      setCurrent(c.i);
      if (c.startPage) {
        setPage(c.startPage);
        setMdPage(c.startPage);
      }
      setRail(false);
      sheet.current
        ?.querySelector<HTMLElement>(`[data-ch="${c.i}"]`)
        ?.scrollIntoView({ block: "start" });
      window.clearTimeout(settle.current);
      settle.current = window.setTimeout(release, 1200);
    },
    [release],
  );

  /* Leaving one page mode mounts the whole book at its top, so the reader is
   * carried back to the page they were on, the way any other jump is. */
  const leaveOnePage = useCallback(() => {
    aim.current = current;
    aimPage.current = page;
    jumping.current = true;
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(release, 1200);
    setOne(false);
  }, [current, page, release]);

  useEffect(() => {
    if (one || aim.current === null) return;
    const root = sheet.current;
    const target =
      root?.querySelector<HTMLElement>(`[data-page="${aimPage.current}"]`) ||
      root?.querySelector<HTMLElement>(`[data-ch="${aim.current}"]`);
    target?.scrollIntoView({ block: "start" });
  }, [one]);

  /* Stable, or the viewer would reopen the document on every render. */
  const onTotal = useCallback((n: number) => setTotal(n), []);

  /* Turning the paper by hand. Follow is one-way -- the markdown drives the
   * PDF -- so this is how you look ahead without losing your place. */
  const step = useCallback(
    (d: number) => {
      // In one-page mode the end of a chapter is the end of its PDF, and
      // stopping there would make a long source unwalkable: you would have
      // to go back to the contents at every lecture boundary. So the step
      // carries on into the next chapter instead.
      if (one && total) {
        const at = toc.chapters.findIndex((c) => c.i === current);
        const over = page + d > total;
        const under = page + d < 1;
        const to = over || under ? toc.chapters[at + (d > 0 ? 1 : -1)] : null;
        if (to) {
          setCurrent(to.i);
          // Forwards opens on page one; backwards wants the last page, which
          // the clamp above supplies once the new document reports its size.
          setPage(d > 0 ? 1 : Number.MAX_SAFE_INTEGER);
          return;
        }
      }
      setPage((p) => Math.max(1, Math.min(total || Infinity, p + d)));
    },
    [one, total, page, current, toc.chapters],
  );

  /* The keyboard turns the pages, from the moment the stage opens: it listens
   * on the window, so nothing has to be clicked first. `c` shows or hides the
   * contents in either view. The page keys belong to one-page mode; in the
   * scrolling view they belong to the scroll. Nothing fires while typing in
   * a field, or when a control already used the key (the divider takes the
   * arrows while focused).
   *
   * The bare digits are the source's dial (stage 1 to 8) and Shift with one
   * the top channels, so a page number is asked for with `p` first: then the
   * digits are this stage's until Enter, Escape or a pause lets them go. */
  const lastKey = useRef({ key: "", at: 0 });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const prev = lastKey.current;
      lastKey.current = { key: e.key, at: e.timeStamp };
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.key === "c" || e.key === "C") {
        // `g c` is a chord of the global keys, not this.
        if (prev.key === "g" && e.timeStamp - prev.at < 1300) return;
        e.preventDefault();
        toggleRail();
        return;
      }
      if (!one) return;
      const typing = typedNow.current;
      if (e.key === "p" && typing === null && !(prev.key === "g" && e.timeStamp - prev.at < 1300)) {
        e.preventDefault();
        enterTyped("");
        return;
      }
      if (typing !== null && (e.key === "Backspace" || e.key === "Escape")) {
        e.preventDefault();
        enterTyped(e.key === "Escape" || !typing ? null : typing.slice(0, -1));
        return;
      }
      if (typing !== null && e.key === "Enter") {
        e.preventDefault();
        const n = Number(typing);
        enterTyped(null);
        if (n > 0) setPage(Math.min(total || n, n));
        return;
      }
      const d =
        e.key === "ArrowRight" || e.key === "PageDown"
          ? 1
          : e.key === "ArrowLeft" || e.key === "PageUp"
            ? -1
            : 0;
      if (d) {
        e.preventDefault();
        enterTyped(null);
        step(d);
      } else if (e.key === "Home" || e.key === "End") {
        e.preventDefault();
        enterTyped(null);
        setPage(e.key === "Home" ? 1 : total || 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [one, step, toggleRail, enterTyped, total]);

  /* While a page number is being typed the digits are this stage's: taken
   * before the dial, which listens on the window too, can see them. Read
   * from a ref, so a digit pressed straight after `p` is caught before React
   * has drawn the prompt. */
  useEffect(() => {
    const digit = (e: KeyboardEvent) => {
      const typing = typedNow.current;
      if (typing === null) return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || !/^[0-9]$/.test(e.key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      enterTyped((typing + e.key).replace(/^0+/, "").slice(0, 5));
    };
    window.addEventListener("keydown", digit, true);
    return () => window.removeEventListener("keydown", digit, true);
  }, [enterTyped]);

  /* A number half typed is let go after a pause, so it never waits to take
   * over a later Enter. */
  useEffect(() => {
    if (typed === null) return;
    const idle = window.setTimeout(() => enterTyped(null), 5000);
    return () => window.clearTimeout(idle);
  }, [typed, enterTyped]);

  /* Arriving from the partition view: aim at the unit once, and let the
   * re-aim above carry it as the chapters load underneath. */
  const landed = useRef(false);
  useEffect(() => {
    if (landed.current || !openUnit) return;
    const u = units.find((x) => x.id === openUnit);
    if (!u) return;
    landed.current = true;
    gotoUnit(u);
  }, [openUnit, units, gotoUnit]);

  const errors = Object.values(loaded).reduce((a, l) => a + l.mathErrors, 0);
  const over = room.w > 0 && room.w < RAIL_OVER;
  const both = room.w - (rail && !over ? RAIL_W : 0) - DIVIDER_W;
  const fitted =
    aspect > 0 && both > 0
      ? Math.min(
          SPLIT_AUTO_MAX,
          Math.max(SPLIT_MIN, (aspect * (room.h - PAPER_PAD) + PAPER_PAD + 2) / both),
        )
      : 0.5;
  const share = split ?? fitted;
  const pending = shown !== null && shown !== page;
  const where = here
    ? `${here.id} ${here.title} · ${here.words.toLocaleString()} words${here.pages ? ` · pages ${here.pages[0]}-${here.pages[1]}` : ""}`
    : `${chapter?.title ?? ""}${chapter?.pages ? ` · pages ${chapter.pages}` : ""}`;

  return (
    <div className={`desk convert-desk${one ? " cv-one" : ""}${hasPdf ? "" : " no-scan"}`}>
      {/* One bar for everything: the contents, the page, what is on screen,
          and how it is shown. The panes below take the rest of the window. */}
      <div className="bar cv-bar">
        <HomeLink />
        <span className="name" title={toc.title}>
          {toc.title}
        </span>
        <span className="sep" />
        <Steps stages={stages} at="convert" />

        <button
          className="tap cv-railbtn"
          aria-pressed={rail}
          aria-keyshortcuts="c"
          onClick={toggleRail}
          title={rail ? "Hide the contents and units (c)" : "Show the contents and units (c)"}
        >
          Contents <kbd className="cv-key">c</kbd>
        </button>

        {hasPdf && (
          <span
            className="cv-pager"
            title={
              one
                ? "← → or Page Up / Page Down turn both pages. Home and End go to the first and last. p, a number and Enter jump to that page."
                : "Turn the printed page"
            }
          >
            <button className="step" onClick={() => step(-1)} aria-label="Previous page">
              &lsaquo;
            </button>
            <span className="mono cv-count" aria-live="polite">
              {typed !== null ? (
                <span className="cv-typed">
                  go to p {typed}
                  <i aria-hidden="true">_</i>
                </span>
              ) : (
                <>
                  p {shown ?? "–"}
                  {total ? <span className="cv-of"> / {total}</span> : null}
                </>
              )}
            </span>
            <button className="step" onClick={() => step(1)} aria-label="Next page">
              &rsaquo;
            </button>
            {pending && typed === null && (
              <span className="cv-pending mono" title="The scan is drawing this page">
                to {total ? Math.min(page, total) : page}
              </span>
            )}
          </span>
        )}

        <span className="cv-shows" title={where}>
          {here ? (
            <>
              <b className="mono">{here.id}</b>
              <span className="cv-ttl">{here.title}</span>
              <span className="mono cv-n">{here.words.toLocaleString()} w</span>
            </>
          ) : (
            <>
              <span className="cv-ttl">{chapter?.title}</span>
              {chapter?.pages ? <span className="mono cv-n">pp {chapter.pages}</span> : null}
            </>
          )}
        </span>

        {one && md && fit && (
          <span
            className={`cv-fitnote mono${fit.tight ? " tight" : ""}`}
            title={
              fit.tight
                ? "This page only fits whole below the readable size. Hiding the contents (c) or widening the pane gives it more room."
                : "The Markdown page is set at this size to fit its pane whole"
            }
          >
            {fit.size}px{fit.cols > 1 ? ` · ${fit.cols} col` : ""}
          </span>
        )}
        {errors > 0 && (
          <span className="meta cv-warn" title="Expressions KaTeX refused">
            <b>{errors}</b> maths refused
          </span>
        )}
        {toc.pagesStale && (
          <span className="meta cv-warn">
            page index stale: re-run <code className="mono">--assemble</code>
          </span>
        )}

        <span className="right cv-toggles" role="group" aria-label="What the desk shows">
          <button
            className="tap"
            aria-pressed={md}
            onClick={() => setMd(!md)}
            title="Close the converted side and give the printed page the window"
          >
            Markdown
          </button>
          {paged && hasPdf && (
            <button
              className="tap"
              aria-pressed={one}
              onClick={() => (one ? leaveOnePage() : setOne(true))}
              title="One page each side, whole, turned together by the keyboard. Off, the Markdown scrolls as a book."
            >
              One page
            </button>
          )}
          {!one && (
            <button
              className="tap"
              aria-pressed={follow}
              onClick={() => setFollow(!follow)}
              title={
                paged
                  ? "Turn the PDF to the page you are reading"
                  : "No page index for this book, so the PDF follows the chapter"
              }
            >
              Follow
            </button>
          )}
          <button
            className="tap"
            aria-pressed={raw}
            onClick={() => setRaw(!raw)}
            title="Show the markdown as text instead of rendering it"
          >
            Source
          </button>
          {!one && (
            <button className="tap" aria-pressed={wide} onClick={() => setWide(!wide)}>
              Full width
            </button>
          )}
          {sitePages && sitePages.length > 0 && (
            <button
              className="tap"
              aria-pressed={preview}
              onClick={() => setPreview(!preview)}
              title="The saved page as it looks, beside the page as it is now"
            >
              Pages
            </button>
          )}
        </span>
      </div>

      {/* Above the two reading panes rather than beside them: a website has
          no printed page to check the markdown against, so the comparison
          that matters for this kind is the document it was fetched from
          against the one being served now. */}
      {preview && sitePages && sitePages.length > 0 && (
        <SitePreview slug={slug} pages={sitePages} />
      )}

      <div
        className={`body ${rail ? "" : "no-rail"} ${md ? "" : "no-md"}${over ? " cv-over" : ""}`}
        ref={body}
        style={{
          gridTemplateColumns: `${rail && !over ? `minmax(0, ${RAIL_W}px)` : "0px"} ${
            md
              ? `minmax(0, ${share}fr) ${DIVIDER_W}px minmax(0, ${1 - share}fr)`
              : "minmax(0, 1fr) 0 0"
          }`,
        }}
      >
        <nav className="rail" aria-label="Contents" hidden={!rail}>
          {toc.partition ? (
            <div className="rail-head pick">
              <button
                className={mode === "chapters" ? "on" : ""}
                aria-pressed={mode === "chapters"}
                onClick={() => setMode("chapters")}
              >
                Contents
              </button>
              <button
                className={mode === "units" ? "on" : ""}
                aria-pressed={mode === "units"}
                onClick={() => setMode("units")}
                title={`What the partition would hand a model: ${toc.partition.summary.units} units, median ${toc.partition.summary.median} words`}
              >
                Units
              </button>
            </div>
          ) : (
            <div className="rail-head">Contents</div>
          )}

          {mode === "units" && toc.partition && (
            <>
              <div className="rail-note">
                {toc.partition.summary.bodyUnits} body units from{" "}
                {toc.partition.summary.bodyChapters} chapters, median{" "}
                <b>{toc.partition.summary.median.toLocaleString()}</b> words. A chapter over{" "}
                {toc.partition.threshold.toLocaleString()} is cut on its own sub-chapters.
              </div>
              {units.map((u) => (
                <button
                  key={u.id}
                  className={`chapter unit ${u.role} ${here?.id === u.id ? "on" : ""}`}
                  style={tone(
                    toc.chapters.findIndex((c) => c.i === u.chapter),
                    toc.chapters.length,
                  )}
                  onClick={() => gotoUnit(u)}
                  title={`${u.id} ${u.title}`}
                >
                  <span className="t">
                    <span className="uid mono">{u.id}</span> {u.title}
                  </span>
                  <span className="p mono">{u.pages ? `${u.pages[0]}-${u.pages[1]}` : "—"}</span>
                  <span className="u-sub">
                    {u.parts > 1 ? `part ${u.part} of ${u.parts}` : "whole chapter"}
                    {u.role !== "body" ? ` · ${u.role} matter` : ""}
                    {u.flags.includes("oversized") ? " · oversized" : ""}
                  </span>
                  <span className="u-w mono">{u.words.toLocaleString()}w</span>
                </button>
              ))}
            </>
          )}

          {mode === "chapters" && toc.frontMatterPages > 0 && (
            <button className="gap" onClick={() => setPage(1)} title="Show these pages in the PDF">
              <span>
                Cover, title and printed contents — no markdown.
                <br />
                Not chapters in the table of contents, so the converter never saw them.
              </span>
              <span className="mono">1–{toc.frontMatterPages}</span>
            </button>
          )}

          {mode === "chapters" &&
            toc.chapters.map((c, i) => (
            <button
              key={c.i}
              className={`chapter ${c.i === current ? "on" : ""}`}
              style={tone(i, toc.chapters.length)}
              onClick={() => goto(c)}
              title={c.title}
            >
              <span className="t">{c.title}</span>
              <span className="p mono">{c.pages ?? "—"}</span>
            </button>
          ))}
        </nav>

        <section className="pane cv-scanpane" ref={scanPane} aria-label="Printed page">
          {hasPdf ? (
            <Paper
              slug={slug}
              page={page}
              chapter={perChapter ? current : 1}
              onTotal={onTotal}
              onShown={setShown}
              onAspect={setAspect}
            />
          ) : (
            <div className="sheet">
              <div className="pad">
                No PDF is recorded for this book, so there is nothing to compare against. Its path
                goes in <code className="mono">source.json</code>.
              </div>
            </div>
          )}
        </section>

        {md && (
          <Divider
            split={share}
            onSplit={setSplit}
            onReset={() => {
              setSplit(null);
              try {
                localStorage.setItem(SPLIT_KEY, "auto");
              } catch {
                /* no storage: it holds for this visit */
              }
            }}
            scan={scanPane}
            md={mdPane}
          />
        )}

        <section
          className="pane md-pane"
          ref={mdPane}
          aria-label={raw ? "Markdown source" : "Markdown"}
          title={where}
        >
          <div className={`sheet${one ? " one" : ""}`} ref={sheet}>
            {one ? (
              <OnePage loaded={loaded[current]} page={page} onFit={setFit} />
            ) : (
              toc.chapters.map((c) => (
                <ChapterBody
                  key={c.i}
                  chapter={c}
                  loaded={loaded[c.i]}
                  raw={raw}
                  wide={wide}
                  page={page}
                />
              ))
            )}
          </div>
        </section>
      </div>

      {!md && (
        <button className="tab" onClick={() => setMd(true)} title="Open the Markdown side">
          Markdown
        </button>
      )}
    </div>
  );
}

/** One page of converted prose, to sit beside that page of the PDF, whole.
 *
 * The scrolling view marks where each page began and lets you read straight
 * past it, which is right for reading and wrong for checking: to see whether
 * a page came out correctly you want that page and nothing else, all of it
 * at once, the way the scan beside it is. So the page is set to fit its
 * pane: the type shrinks a step at a time to a readable floor, and a page
 * that still overflows is flowed into two columns, then three, the way a
 * printed page would be. Nothing scrolls.
 *
 * A page with no section is a real and ordinary answer -- a plate of
 * figures, or a slide whose few words the converter folded into its
 * neighbour -- so it says that rather than appearing to have failed.
 */
function OnePage({
  loaded,
  page,
  onFit,
}: {
  loaded?: Loaded;
  page: number;
  onFit: (f: Fit | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const flow = useRef<HTMLElement>(null);
  const hit = loaded?.sections?.find((s) => s.n === page);
  const html = hit?.html ?? null;

  const refit = useCallback(() => {
    const el = flow.current;
    const b = box.current;
    if (!el || !b) return;
    // Whatever floats over the pane's foot (Morphe's button sits on its
    // corner) is kept clear of, so no line of the page is hidden under it.
    b.style.paddingBottom = "";
    const r = b.getBoundingClientRect();
    let under = 0;
    for (const o of document.querySelectorAll<HTMLElement>(".fb-morphe")) {
      const q = o.getBoundingClientRect();
      if (q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top) {
        under = Math.max(under, r.bottom - q.top);
      }
    }
    if (under > 0) {
      const base = Number.parseFloat(getComputedStyle(b).paddingBottom) || 0;
      b.style.paddingBottom = `${Math.max(base, under + 6)}px`;
    }
    el.style.zoom = "";
    const fits = () =>
      el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1;
    const set = (size: number, cols: number) => {
      el.style.fontSize = `${size}px`;
      el.style.columnCount = cols > 1 ? String(cols) : "";
      el.dataset.cols = String(cols);
    };
    const most = Math.max(1, Math.min(3, Math.floor((el.clientWidth + COL_GAP) / (COL_MIN + COL_GAP))));
    for (let cols = 1; cols <= most; cols++) {
      for (let s = FIT_MAX; s >= FIT_FLOOR; s -= 0.5) {
        set(s, cols);
        if (fits()) {
          onFit({ size: s, cols, tight: false });
          return;
        }
      }
    }
    for (let s = FIT_FLOOR - 0.5; s >= FIT_LAST; s -= 0.5) {
      set(s, most);
      if (fits()) {
        onFit({ size: s, cols: most, tight: true });
        return;
      }
    }
    // Still too big at the smallest type: something in it will not shrink
    // (a wide table, a long unbroken word). The whole page is zoomed out
    // inside a box that stays the pane's size, so it is still seen whole.
    let k = 1;
    for (k = 0.9; k > 0.2; k -= 0.05) {
      el.style.zoom = String(k);
      if (fits()) break;
    }
    onFit({ size: Math.round(FIT_LAST * k * 10) / 10, cols: most, tight: true });
  }, [onFit]);

  // Before paint, so a page is never seen at the wrong size.
  useLayoutEffect(() => {
    if (html === null) onFit(null);
    else refit();
  }, [html, refit, onFit]);

  /* Again whenever the room changes (the divider, the contents, the window),
   * when a picture arrives with its real height, and when the fonts load. */
  useEffect(() => {
    const b = box.current;
    const f = flow.current;
    if (!b || html === null) return;
    let raf = 0;
    const soon = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(refit);
    };
    const ro = new ResizeObserver(soon);
    ro.observe(b);
    f?.addEventListener("load", soon, true);
    void document.fonts?.ready.then(soon);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      f?.removeEventListener("load", soon, true);
    };
  }, [html, refit]);

  let note: React.ReactNode = null;
  if (!loaded) note = "Loading this chapter…";
  else if (!loaded.sections)
    note = "This chapter has no page index, so its prose cannot be cut into pages.";
  else if (!hit)
    note = (
      <>
        <p>Nothing was converted from page {page}.</p>
        <p>
          Usually a page of figures, or one whose few words the converter read as part of the page
          before it.
        </p>
      </>
    );

  return (
    <div className="cv-fit" ref={box}>
      {note ? (
        <div className="onep-note">{note}</div>
      ) : (
        <section
          className="book onep cv-flow"
          ref={flow}
          dangerouslySetInnerHTML={{ __html: html ?? "" }}
        />
      )}
    </div>
  );
}

function ChapterBody({
  chapter,
  loaded,
  raw,
  wide,
  page,
}: {
  chapter: Chapter;
  loaded: Loaded | undefined;
  raw: boolean;
  wide: boolean;
  page: number;
}) {
  const estimate = Math.max(220, Math.round(chapter.chars * PX_PER_CHAR));

  if (!loaded) {
    return (
      <section data-ch={chapter.i} style={{ minHeight: estimate }} className="pending">
        {chapter.title}
      </section>
    );
  }

  if (raw) {
    return (
      <section data-ch={chapter.i}>
        <pre className="raw">{loaded.html}</pre>
      </section>
    );
  }

  // Rendered and sanitized on the server, before KaTeX, so what arrives has
  // no scripts, no event handlers and no remote references.
  if (loaded.sections) {
    return (
      <section data-ch={chapter.i} className={`book ${wide ? "wide" : ""}`}>
        {loaded.sections.map((s, ix) => (
          <section key={s.n ?? `lead-${ix}`} data-page={s.n ?? undefined}>
            {s.n !== null && (
              <div className={`page-edge ${s.n === page ? "on" : ""}`}>
                page {s.printed ? `${s.printed} · pdf ${s.n}` : s.n}
              </div>
            )}
            <div dangerouslySetInnerHTML={{ __html: s.html }} />
          </section>
        ))}
      </section>
    );
  }

  return (
    <section
      data-ch={chapter.i}
      className={`book ${wide ? "wide" : ""}`}
      dangerouslySetInnerHTML={{ __html: loaded.html ?? "" }}
    />
  );
}

/**
 * The printed page, drawn.
 *
 * This was an `<iframe>` pointed at the PDF with `#page=N`, and it could
 * not be made to work. Chrome reads that fragment once, when the document
 * loads, and ignores it changing afterwards -- so re-aiming the paper means
 * mounting a fresh frame, a fresh frame is a reload of twenty-two
 * megabytes, and the frame's `load` event fires before the viewer has
 * painted, so there is no moment at which it is safe to reveal. Every page
 * turn flashed an empty pane.
 *
 * So the document is opened once and the page is rasterised here. A page
 * turn is then a few milliseconds of canvas work against a document
 * already in memory, with no request and nothing to wait for -- which is
 * what scrolling the two documents side by side needs it to be. The canvas
 * is only resized when the page size actually changes, because resizing a
 * canvas clears it, and a cleared canvas is the flash all over again.
 */
function Paper({
  slug,
  page,
  chapter,
  onTotal,
  onShown,
  onAspect,
}: {
  slug: string;
  page: number;
  /** Which chapter's PDF to open.
   *
   *  A book passes 1 and keeps its one document open. A course is nine
   *  of them, so the chapter decides which -- and the document is
   *  reloaded when it changes, because the two sides of this view are
   *  only worth putting side by side if they are the same lecture. */
  chapter: number;
  onTotal: (n: number) => void;
  /** The page now on the canvas, or null while none is. */
  onShown: (n: number | null) => void;
  /** The drawn page's width over its height. */
  onAspect: (a: number) => void;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const doc = useRef<PDFDocumentProxy | null>(null);
  // Closing the document is the loading task's job, not the proxy's.
  const open = useRef<PDFDocumentLoadingTask | null>(null);
  const job = useRef<RenderTask | null>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const [state, setState] = useState<"loading" | "ready" | "failed" | "none">("loading");
  const [why, setWhy] = useState("");
  // Bumped by "Try again", and once on its own after a first failure.
  const [attempt, setAttempt] = useState(0);
  // Bumped each time a document opens, so the page is drawn from the new
  // one: `state` alone stays "ready" across a reopen, and nothing was drawn.
  const [opened, setOpened] = useState(0);
  const [pages, setPages] = useState(0);
  const [drawn, setDrawn] = useState<number | null>(null);

  useEffect(() => {
    onShown(drawn);
  }, [drawn, onShown]);

  useEffect(() => {
    let dead = false;
    setState("loading");
    setDrawn(null);
    void (async () => {
      try {
        // A hybrid source's Markdown chapter has no PDF: the route says so, and there is no scan to wait for.
        const has = await fetch(`/api/books/${slug}/pdf?chapter=${chapter}`, { method: "HEAD" }).catch(() => null);
        if (dead) return;
        if (has?.status === 404) {
          setState("none");
          return;
        }
        const pdfjs = await import("pdfjs-dist");
        if (attempt > 0 && typeof Worker !== "undefined") {
          // pdf.js remembers a worker that failed to start for the life of
          // the page, so a retry brings one of its own.
          pdfjs.GlobalWorkerOptions.workerPort = new Worker("/pdf.worker.min.mjs", {
            type: "module",
          });
        } else {
          // Served from `public/`, copied out of `node_modules` by
          // `scripts/sync-pdf-worker.mjs` so the two are the same version.
          pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
        }
        // `wasmUrl` is not optional for these books. pdf.js decodes JPEG 2000
        // through openjpeg.wasm, and without a URL to fetch it from the decode
        // fails quietly -- the page renders its text and drops every figure.
        // This book is 210 JPX images out of 224, so unset it looks exactly
        // like a conversion that lost the artwork. Trailing slashes required:
        // pdf.js joins a filename onto each of these.
        const task = pdfjs.getDocument({
          url: `/api/books/${slug}/pdf?chapter=${chapter}`,
          wasmUrl: "/wasm/",
        });
        open.current = task;
        // A reader whose helper never starts (its worker file missing) waits for ever: give it a limit,
        // so the pane says the scan did not load rather than opening it for good.
        const d = await Promise.race([
          task.promise,
          new Promise<never>((_, fail) =>
            setTimeout(() => fail(new Error("The PDF reader's helper did not start within 30 seconds (is public/pdf.worker.min.mjs there?)")), 30_000),
          ),
        ]);
        if (dead) {
          void task.destroy();
          return;
        }
        doc.current = d;
        onTotal(d.numPages);
        setPages(d.numPages);
        setState("ready");
        setOpened((n) => n + 1);
      } catch (e) {
        if (dead) return;
        // Most failures here are a worker or a module that did not arrive in
        // time, and one quiet second try clears them.
        if (attempt === 0) {
          setAttempt(1);
          return;
        }
        setWhy(e instanceof Error ? e.message : String(e));
        setState("failed");
      }
    })();
    return () => {
      dead = true;
      void open.current?.destroy();
      open.current = null;
      doc.current = null;
    };
  }, [slug, chapter, onTotal, attempt]);

  /* The pane is resizable, and the page is drawn whole inside it: fitted to
   * its width or its height, whichever binds, so nothing ever scrolls. */
  useEffect(() => {
    const box = holder.current;
    if (!box) return;
    const measure = () =>
      setRoom((r) =>
        r.w === box.clientWidth && r.h === box.clientHeight
          ? r
          : { w: box.clientWidth, h: box.clientHeight },
      );
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    measure();
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const d = doc.current;
    const c = canvas.current;
    if (state !== "ready" || !d || !c || room.w <= PAPER_PAD || room.h <= PAPER_PAD) return;
    let dead = false;

    void (async () => {
      const n = Math.min(Math.max(1, Math.round(page)), d.numPages);
      const sheet = await d.getPage(n);
      if (dead) return;

      // Draw at device resolution: this is a book being read for the shape
      // of its letters, and a half-resolution page cannot be read at all.
      // Never below 1: `min(2, dpr)` alone makes the backing store smaller
      // than the box it is displayed in whenever the window is zoomed out,
      // where devicePixelRatio drops under one -- 0.625 at a step out, which
      // throws away a third of the resolution of something drawn to be read.
      const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
      const base = sheet.getViewport({ scale: 1 });
      onAspect(base.width / base.height);
      const fitTo = Math.min((room.w - PAPER_PAD) / base.width, (room.h - PAPER_PAD) / base.height);
      const vp = sheet.getViewport({ scale: fitTo * dpr });

      job.current?.cancel();
      if (c.width !== Math.ceil(vp.width) || c.height !== Math.ceil(vp.height)) {
        c.width = Math.ceil(vp.width);
        c.height = Math.ceil(vp.height);
      }
      c.style.width = `${Math.round(vp.width / dpr)}px`;
      c.style.height = `${Math.round(vp.height / dpr)}px`;

      const task = sheet.render({ canvas: c, viewport: vp });
      job.current = task;
      try {
        await task.promise;
        if (!dead) setDrawn(n);
      } catch {
        /* cancelled by the next page, which is already drawing */
      }
    })();

    return () => {
      dead = true;
    };
  }, [page, room, state, opened, onAspect]);

  const want = Math.max(1, Math.min(pages || Infinity, Math.round(page)));
  const busy = state === "loading" || (state === "ready" && drawn !== want);
  const workerFailed = /worker|dynamically imported module/i.test(why);

  return (
    <div className="cv-scan">
      <div className="paper" ref={holder}>
        <canvas
          ref={canvas}
          className={`${state === "ready" && drawn !== null ? "on" : ""} ${busy ? "stale" : ""}`}
          hidden={state === "failed" || state === "none"}
        />
      </div>
      {busy && (
        <div className="cv-busy" role="status">
          <span className="cv-busy-card">
            {state === "loading" ? "Opening the scan" : `Drawing page ${want}`}
            <i aria-hidden="true" />
          </span>
        </div>
      )}
      {state === "none" && (
        <div className="cv-alert">
          <strong>No scan for this chapter.</strong>
          <p>It came from a Markdown file, so its text is the original: there are no pages to show beside it.</p>
        </div>
      )}
      {state === "failed" && (
        <div className="cv-alert" role="alert">
          <strong>The scan did not load.</strong>
          <p>
            {workerFailed
              ? "The PDF reader's helper did not start, so no page could be drawn. It is usually a passing hiccup of the server."
              : "The PDF would not open, so no page could be drawn."}
          </p>
          <button className="tap" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
          <details>
            <summary>What the reader said</summary>
            <code className="mono">{why}</code>
          </details>
        </div>
      )}
    </div>
  );
}

/**
 * The divider between the scan and the Markdown, dragged, or moved with the
 * arrow keys once focused. It sets the scan's share of the two panes only --
 * the contents rail is outside the sum -- so it stays under the pointer
 * whatever the rail is doing. A double click puts it back in the middle. The
 * pointer is captured on the handle, so the drag owns every move from the
 * first one, across both panes.
 */
function Divider({
  split,
  onSplit,
  onReset,
  scan,
  md,
}: {
  split: number;
  onSplit: (v: number) => void;
  /** Back to auto: the scan as wide as its page. */
  onReset: () => void;
  scan: React.RefObject<HTMLElement | null>;
  md: React.RefObject<HTMLElement | null>;
}) {
  const [live, setLive] = useState(false);
  const dragging = useRef(false);
  const last = useRef(split);
  useEffect(() => {
    last.current = split;
  }, [split]);

  const keep = useCallback(
    (v: number) => {
      const x = Math.min(1 - SPLIT_MIN, Math.max(SPLIT_MIN, v));
      onSplit(x);
      try {
        localStorage.setItem(SPLIT_KEY, x.toFixed(3));
      } catch {
        /* no storage: it holds for this visit */
      }
    },
    [onSplit],
  );

  const place = useCallback(
    (clientX: number) => {
      const a = scan.current?.getBoundingClientRect();
      const b = md.current?.getBoundingClientRect();
      if (!a || !b) return;
      const both = a.width + b.width;
      if (both <= 0) return;
      const handle = b.left - a.right;
      const v = (clientX - a.left - handle / 2) / both;
      last.current = Math.min(1 - SPLIT_MIN, Math.max(SPLIT_MIN, v));
      onSplit(last.current);
    },
    [scan, md, onSplit],
  );

  return (
    <>
      <div
        className={`cv-split ${live ? "live" : ""}`}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          dragging.current = true;
          setLive(true);
        }}
        onPointerMove={(e) => {
          if (dragging.current) place(e.clientX);
        }}
        onPointerUp={(e) => {
          e.currentTarget.releasePointerCapture(e.pointerId);
          if (dragging.current) keep(last.current);
          dragging.current = false;
          setLive(false);
        }}
        onPointerCancel={() => {
          dragging.current = false;
          setLive(false);
        }}
        onDoubleClick={onReset}
        onKeyDown={(e) => {
          const d = e.key === "ArrowLeft" ? -0.05 : e.key === "ArrowRight" ? 0.05 : 0;
          if (d) {
            e.preventDefault();
            keep(split + d);
          } else if (e.key === "Home" || e.key === "Enter") {
            e.preventDefault();
            onReset();
          }
        }}
        role="separator"
        aria-orientation="vertical"
        aria-label="Width of the scan against the Markdown"
        aria-valuemin={Math.round(SPLIT_MIN * 100)}
        aria-valuemax={Math.round((1 - SPLIT_MIN) * 100)}
        aria-valuenow={Math.round(split * 100)}
        tabIndex={0}
        title="Drag to resize, or use the arrow keys. Double click to fit the scan to its page."
      >
        <span className="cv-grip" aria-hidden="true" />
      </div>
      {live && <div className="drag-shield" />}
    </>
  );
}
