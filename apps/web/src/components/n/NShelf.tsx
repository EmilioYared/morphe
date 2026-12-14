"use client";

/**
 * Every source as an index card, with its stages as a strip of tickets.
 *
 * A ticket is punched (solid ink) when its stage is done, coloured when it can be run now, and
 * blank while it waits on an earlier one, so a card says how far its source has gone and what to do
 * next without being opened. Typing filters, a kind's chip narrows to that kind, Enter opens the
 * first card. The cards come a page at a time, as many as the sheet shows without scrolling; the
 * find box and the chips narrow the list first, and the page is kept in the address (?p=).
 */
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";

import { FOCUS_FIND } from "@/components/b/Guide";
import { Icon } from "@/components/c/Icon";
import type { KindChoice } from "@/components/c/NewSource";
import type { ShelfSource } from "@/lib/shelf";

/** A kind's name on the shelf, where its name in the code is not the word for it. */
// A paper, several PDFs and a document are one kind to the learner now: hybrid (`hybridsource.py`).
const SAY: Record<string, string> = { custom: "hybrid", course: "hybrid", paper: "hybrid" };
const group = (k: string) => SAY[k] ?? k;

const NewSource = dynamic(() => import("@/components/c/NewSource").then((m) => m.NewSource), {
  ssr: false,
  loading: () => <p className="fn-soft">Opening the form…</p>,
});

/** A source's kind, as the icon that stands for it. */
const ICON: Record<string, string> = {
  book: "book",
  paper: "course",
  course: "course",
  playlist: "playlist",
  codebase: "codebase",
  site: "files",
  custom: "course",
};

/** What a card says to do next: the first stage not done, and whether it can be run. */
function next(s: ShelfSource): { label: string; name: string } {
  const st = s.stations.find((x) => !x.done);
  if (!st) return { label: "Every stage is done", name: "" };
  return st.ready ? { label: "Next", name: st.name } : { label: "Waiting on", name: st.name };
}

/** Is the person typing, so a key is theirs and not the pager's? */
export function typing(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);
}

/** A page number kept in the address under `param`, read once on mount and written back with
 *  replaceState, so a reload keeps it and the history gets no entry a page. */
export function useUrlPage(param: string, initial = 1): [number, (n: number) => void] {
  const [page, setPage] = useState(initial);
  const [read, setRead] = useState(false);
  useEffect(() => {
    const v = parseInt(new URLSearchParams(window.location.search).get(param) ?? "", 10);
    if (v > 0) setPage(v);
    setRead(true);
  }, [param]);
  useEffect(() => {
    if (!read) return;
    const u = new URL(window.location.href);
    if (page > 1) u.searchParams.set(param, String(page));
    else u.searchParams.delete(param);
    if (u.href !== window.location.href) window.history.replaceState(window.history.state, "", u);
  }, [page, param, read]);
  return [page, setPage];
}

/** The nearest box that scrolls this one: the sheet, or none (the window). */
function scroller(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p;
  }
  return null;
}

/** How many rows of a list fit between its top and the bottom of what scrolls it, keeping room for
 *  the pager after it (its own height when it is there, `below` pixels until it is). Rows are a
 *  fixed height: the grid's auto rows, or `rowPx`. `on` re-measures when it changes. */
export function useRowsThatFit(
  list: RefObject<HTMLElement | null>,
  { below, min, rowPx, on }: { below: number; min: number; rowPx?: number; on: unknown },
): { cols: number; rows: number } | null {
  const [fit, setFit] = useState<{ cols: number; rows: number } | null>(null);
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const box = scroller(el);
    const pager = el.nextElementSibling instanceof HTMLElement && el.nextElementSibling.classList.contains("fn-pager")
      ? el.nextElementSibling
      : null;
    const measure = () => {
      const room = pager ? pager.offsetHeight + (parseFloat(getComputedStyle(pager).marginTop) || 0) + 16 : below;
      const cs = getComputedStyle(el);
      const grid = cs.display === "grid";
      const cols = grid ? cs.gridTemplateColumns.split(" ").filter(Boolean).length || 1 : 1;
      const gap = grid ? parseFloat(cs.rowGap) || 0 : 0;
      const row = rowPx ?? (parseFloat(cs.gridAutoRows) || 160);
      // The room can be drawn scaled (the machine shows it smaller): rects are scaled, CSS is not.
      const b = box?.getBoundingClientRect();
      const scale = box && b && box.offsetHeight ? b.height / box.offsetHeight || 1 : 1;
      const top = box && b
        ? (el.getBoundingClientRect().top - b.top) / scale - box.clientTop + box.scrollTop
        : el.getBoundingClientRect().top + window.scrollY;
      const height = box ? box.clientHeight : window.innerHeight;
      const rows = Math.max(min, Math.floor((height - top - room + gap) / (row + gap)));
      setFit((f) => (f && f.cols === cols && f.rows === rows ? f : { cols, rows }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (box) ro.observe(box);
    if (pager) ro.observe(pager);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [list, below, min, rowPx, on]);
  return fit;
}

/** The page numbers to show: all of them up to seven, else the ends and the pages beside this one. */
function numbers(page: number, pages: number): (number | "gap")[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const keep = new Set([1, pages, page - 1, page, page + 1]);
  if (page <= 3) [2, 3, 4].forEach((n) => keep.add(n));
  if (page >= pages - 2) [pages - 3, pages - 2, pages - 1].forEach((n) => keep.add(n));
  const out: (number | "gap")[] = [];
  let last = 0;
  for (const n of [...keep].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b)) {
    if (n - last > 1) out.push("gap");
    out.push(n);
    last = n;
  }
  return out;
}

/** Previous, the pages, Next, and which of how many are shown. `what` names the items. */
export function Pager({
  page,
  pages,
  first,
  last,
  total,
  what,
  go,
}: {
  page: number;
  pages: number;
  first: number;
  last: number;
  total: number;
  what: string;
  go: (n: number) => void;
}) {
  if (pages <= 1) return null;
  return (
    <nav className="fn-pager" aria-label={`Pages of ${what}`}>
      <button
        type="button"
        className="fn-pg fn-pg-step"
        disabled={page <= 1}
        onClick={() => go(page - 1)}
        title="Previous page (, or Page Up)"
      >
        ‹ Previous
      </button>
      <span className="fn-pg-nums">
        {numbers(page, pages).map((n, i) =>
          n === "gap" ? (
            <span key={`g${i}`} className="fn-pg-gap" aria-hidden="true">
              …
            </span>
          ) : (
            <button
              key={n}
              type="button"
              className="fn-pg fn-pg-n"
              aria-current={n === page ? "page" : undefined}
              aria-label={`Page ${n}`}
              onClick={() => go(n)}
            >
              {n}
            </button>
          ),
        )}
      </span>
      <button
        type="button"
        className="fn-pg fn-pg-step"
        disabled={page >= pages}
        onClick={() => go(page + 1)}
        title="Next page (. or Page Down)"
      >
        Next ›
      </button>
      <span className="fn-pg-of" aria-live="polite" title={`${first}–${last} of ${total} ${what}`}>
        page <b>{page}</b> of {pages}
        <span className="fn-pg-range"> · {first}–{last} of {total}</span>
      </span>
    </nav>
  );
}

/** , and . turn the page, and Page Up and Page Down where `pageKeys`, unless the person is typing
 *  or holds a modifier. */
export function pageKey(e: KeyboardEvent, pageKeys: boolean): -1 | 1 | 0 {
  if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return 0;
  if (e.key === "," || (pageKeys && e.key === "PageUp")) return -1;
  if (e.key === "." || (pageKeys && e.key === "PageDown")) return 1;
  return 0;
}

/** Room kept under the cards for the pager and the sheet's bottom edge. */
const PAGER_ROOM = 64;

export function NShelf({
  sources,
  kinds,
  page: initialPage = 1,
}: {
  sources: ShelfSource[];
  kinds: KindChoice[];
  page?: number;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const find = useRef<HTMLInputElement>(null);
  const shelf = useRef<HTMLElement>(null);
  const grid = useRef<HTMLOListElement>(null);
  const [page, setPage] = useUrlPage("p", initialPage);

  // The "f" key, here or from another page (/?find): into the box, ready to type.
  useEffect(() => {
    const go = () => {
      find.current?.focus();
      find.current?.select();
    };
    window.addEventListener(FOCUS_FIND, go);
    if (new URLSearchParams(window.location.search).has("find")) go();
    return () => window.removeEventListener(FOCUS_FIND, go);
  }, []);

  useEffect(() => {
    if (!adding) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAdding(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [adding]);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of sources) m.set(group(s.kind), (m.get(group(s.kind)) ?? 0) + 1);
    return [...m.entries()];
  }, [sources]);

  const found = useMemo(() => {
    const k = q.trim().toLowerCase();
    return sources.filter(
      (s) => (!kind || group(s.kind) === kind) && (!k || `${s.title} ${s.slug} ${s.kind} ${SAY[s.kind] ?? ""}`.toLowerCase().includes(k)),
    );
  }, [q, kind, sources]);

  // Measured again when the list appears and when the pager comes or goes.
  const [hasPager, setHasPager] = useState(false);
  const fit = useRowsThatFit(grid, { below: PAGER_ROOM, min: 1, on: `${found.length > 0} ${hasPager}` });
  const per = fit ? fit.cols * fit.rows : 6;
  const pages = Math.max(1, Math.ceil(found.length / per));
  useEffect(() => setHasPager(pages > 1), [pages]);
  const cur = Math.min(Math.max(1, page), pages);
  const shown = found.slice((cur - 1) * per, cur * per);

  // When the count a page holds changes, stay on the page that holds the first card shown.
  const lastPer = useRef(per);
  useEffect(() => {
    if (lastPer.current === per) return;
    const firstShown = (cur - 1) * lastPer.current;
    lastPer.current = per;
    setPage(Math.floor(firstShown / per) + 1);
  }, [per, cur, setPage]);

  // A page past the end (fewer sources, or a stale address) is the last one.
  useEffect(() => {
    if (fit && found.length && page !== cur) setPage(cur);
  }, [fit, page, cur, found.length, setPage]);

  const go = useCallback((n: number) => setPage(Math.min(Math.max(1, n), pages)), [pages, setPage]);

  // , and . turn the page from anywhere that is neither typing nor inside another panel; Page Up
  // and Page Down too while the focus is on the shelf.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (adding) return;
      const t = e.target;
      const inShelf = t instanceof Node && !!shelf.current?.contains(t);
      const loose =
        t === document.body ||
        t === document.documentElement ||
        (t instanceof HTMLElement && t.classList.contains("fn-sheet"));
      if (!inShelf && !loose) return;
      const d = pageKey(e, inShelf);
      if (!d) return;
      e.preventDefault();
      go(cur + d);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [adding, cur, go]);

  return (
    <section className="fn-shelf" aria-label="Your sources" ref={shelf}>
      <div className="fn-shelf-bar">
        <label className="fn-find">
          <span>Find</span>
          <input
            type="search"
            value={q}
            ref={find}
            placeholder="a title or a kind (press f)"
            aria-label="Find a source by its title or kind (press f)"
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && found[0]) router.push(`/books/${found[0].slug}`);
            }}
          />
        </label>
        <div className="fn-chips" role="group" aria-label="Show one kind">
          <button type="button" className="fn-chip" aria-pressed={kind === null} onClick={() => {
              setKind(null);
              setPage(1);
            }}
          >
            All {sources.length}
          </button>
          {counts.map(([k, n]) => (
            <button
              key={k}
              type="button"
              className="fn-chip"
              aria-pressed={kind === k}
              onClick={() => {
                setKind(kind === k ? null : k);
                setPage(1);
              }}
            >
              {SAY[k] ?? k} {n}
            </button>
          ))}
        </div>
        <button type="button" className="fn-btn fn-btn-main" onClick={() => setAdding(true)}>
          Add a source
        </button>
      </div>

      {found.length === 0 ? (
        <p className="fn-empty">
          {sources.length === 0
            ? "Nothing here yet. Add a book, several PDFs, a playlist or a repository, and it becomes lessons."
            : "No source matches that. Clear the box or pick another kind."}
        </p>
      ) : (
        <>
          <ol className="fn-cards fn-cards-paged" ref={grid}>
            {shown.map((s) => {
              const n = next(s);
              return (
                <li key={s.slug}>
                  <Link href={`/books/${s.slug}`} className="fn-card" title={s.title}>
                    <span className="fn-card-top">
                      <span className="fn-card-kind">
                        <Icon name={ICON[s.kind] ?? "group"} size={18} />
                        {SAY[s.kind] ?? s.kind}
                      </span>
                      <span className="fn-card-size">
                        {s.size.toLocaleString()} {s.part}
                      </span>
                    </span>
                    <h3>{s.title}</h3>
                    <span className="fn-tickets" title={`${s.done} of ${s.stations.length} stages done`}>
                      {s.stations.map((st, i) => (
                        <i key={st.id} className={st.done ? "done" : st.ready ? "ready" : ""} title={st.name}>
                          {i + 1}
                        </i>
                      ))}
                    </span>
                    <span className="fn-card-foot">
                      <span className="fn-card-next">
                        {n.label}
                        {n.name && <b>{n.name}</b>}
                      </span>
                      {s.sittings > 0 && (
                        <span className="fn-card-sit">
                          {s.sittings} {s.sittings === 1 ? "sitting" : "sittings"}
                        </span>
                      )}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
          <Pager
            page={cur}
            pages={pages}
            first={(cur - 1) * per + 1}
            last={Math.min(cur * per, found.length)}
            total={found.length}
            what={found.length === 1 ? "source" : "sources"}
            go={go}
          />
        </>
      )}

      {adding && (
        <div className="fb-over fn-over" onClick={(e) => e.target === e.currentTarget && setAdding(false)}>
          <div className="fb-c fb-over-box fn-over-box" role="dialog" aria-label="Add a source">
            <NewSource kinds={kinds} />
          </div>
        </div>
      )}
    </section>
  );
}
