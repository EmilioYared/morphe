"use client";

/**
 * Every source, however many: search by name, filter by kind and by how far a source has come, sort,
 * and move through the list. Only the rows on screen are drawn, and rows are asked of the server a
 * hundred at a time as they come into view, so a hundred thousand sources cost what a hundred do.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { SearchResult, Sort, StageFilter } from "@/lib/sourcesearch";

import { STAGE_COLOUR } from "./colours";

type Item = SearchResult["items"][number];
export interface BrowseQuery {
  q: string;
  kind: string;
  stage: StageFilter;
  sort: Sort | "";
}

const ROW = 40;
const PAGE = 100;
const STAGE_CHIPS: { id: StageFilter; label: string }[] = [
  { id: "", label: "any stage" },
  { id: "new", label: "not started" },
  { id: "started", label: "in progress" },
  { id: "notes", label: "has notes" },
  { id: "prepare", label: "cut into units" },
];
const SORTS: { id: Sort | ""; label: string }[] = [
  { id: "", label: "best first" },
  { id: "recent", label: "last sat" },
  { id: "name", label: "name" },
  { id: "progress", label: "furthest along" },
];

const ago = (ms: number) => {
  if (!ms) return "never sat";
  const d = Math.floor((Date.now() - ms) / 86_400_000);
  return d <= 0 ? "sat today" : d === 1 ? "sat yesterday" : d < 30 ? `sat ${d} days ago` : `sat ${Math.floor(d / 30)} mo ago`;
};

export function SourceBrowser({ initial, first }: { initial: BrowseQuery; first: SearchResult & { all: number } }) {
  const router = useRouter();
  const [query, setQuery] = useState<BrowseQuery>(initial);
  const [total, setTotal] = useState(first.total);
  const [all, setAll] = useState(first.all);
  const [kinds, setKinds] = useState(first.kinds);
  const [pages, setPages] = useState<Map<number, Item[]>>(() => new Map([[0, first.items]]));
  const [ms, setMs] = useState<number | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const [view, setView] = useState({ top: 0, height: 600 });
  const box = useRef<HTMLDivElement>(null);
  const asking = useRef(new Set<number>());
  const gen = useRef(0);

  const ask = useCallback(
    async (page: number, q: BrowseQuery, g: number) => {
      if (asking.current.has(page)) return;
      asking.current.add(page);
      const p = new URLSearchParams({ q: q.q, kind: q.kind, stage: q.stage, sort: q.sort, offset: String(page * PAGE), limit: String(PAGE) });
      const t = performance.now();
      try {
        const r = await fetch(`/api/philos/search?${p}`);
        // A failed answer is said in the list, never thrown: the rows already shown stay.
        if (!r.ok) throw new Error(`the search answered ${r.status}`);
        const d = (await r.json()) as SearchResult & { all: number };
        if (g !== gen.current) return;
        setFailed(null);
        setPages((m) => new Map(m).set(page, d.items));
        setTotal(d.total);
        setKinds(d.kinds);
        setAll(d.all);
        if (page === 0) setMs(Math.round(performance.now() - t));
      } catch (e) {
        if (g === gen.current) setFailed(e instanceof Error ? e.message : String(e));
      } finally {
        asking.current.delete(page);
      }
    },
    [],
  );

  // A new query starts the list again from its top, a moment after typing stops.
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const g = ++gen.current;
    asking.current.clear();
    const wait = window.setTimeout(() => {
      setPages(new Map());
      setAt(0);
      box.current?.scrollTo({ top: 0 });
      void ask(0, query, g);
    }, query.q ? 90 : 0);
    // The address keeps the query, so a link or the back button returns to the same list.
    const url = new URL(window.location.href);
    for (const k of ["q", "kind", "stage", "sort"] as const) {
      if (query[k]) url.searchParams.set(k, query[k]);
      else url.searchParams.delete(k);
    }
    window.history.replaceState(null, "", url);
    return () => window.clearTimeout(wait);
  }, [query, ask]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const on = () => setView({ top: el.scrollTop, height: el.clientHeight });
    on();
    el.addEventListener("scroll", on, { passive: true });
    const ro = new ResizeObserver(on);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", on);
      ro.disconnect();
    };
  }, []);

  // The rows in view, a screen's worth either side, and the pages that hold them.
  const from = Math.max(0, Math.floor(view.top / ROW) - 20);
  const to = Math.min(total, Math.ceil((view.top + view.height) / ROW) + 20);
  useEffect(() => {
    for (let p = Math.floor(from / PAGE); p <= Math.floor(Math.max(from, to - 1) / PAGE); p++) if (!pages.has(p)) void ask(p, query, gen.current);
  }, [from, to, pages, ask, query]);

  const row = (i: number): Item | undefined => pages.get(Math.floor(i / PAGE))?.[i % PAGE];
  const open = (it: Item | undefined) => it && router.push(`/books/${it.slug}`);
  const kindList = useMemo(() => Object.entries(kinds).sort((a, b) => b[1] - a[1]), [kinds]);
  const shown = Object.values(kinds).reduce((n, k) => n + k, 0);
  const set = (patch: Partial<BrowseQuery>) => setQuery((q) => ({ ...q, ...patch }));

  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const n = Math.max(0, Math.min(total - 1, at + (e.key === "ArrowDown" ? 1 : -1)));
      setAt(n);
      const el = box.current;
      if (el && (n * ROW < el.scrollTop || (n + 1) * ROW > el.scrollTop + el.clientHeight)) el.scrollTop = n * ROW - el.clientHeight / 2;
    } else if (e.key === "Enter") open(row(at));
  };

  return (
    <main className="ph-browse" onKeyDown={keys}>
      <div className="ph-browse-top">
        <input
          className="ph-browse-q"
          autoFocus
          value={query.q}
          onChange={(e) => set({ q: e.target.value })}
          placeholder="search by name; a kind as a word filters (paper quantum), stage:notes too"
          aria-label="Search sources"
          spellCheck={false}
        />
        <select value={query.sort} onChange={(e) => set({ sort: e.target.value as Sort | "" })} aria-label="Sort">
          {SORTS.map((s) => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
        <span className="ph-browse-count">
          <b>{total.toLocaleString()}</b> of {all.toLocaleString()}
          {ms !== null && <small> · {ms} ms</small>}
        </span>
      </div>
      <div className="ph-browse-filters">
        <button className={!query.kind ? "on" : ""} onClick={() => set({ kind: "" })}>
          every kind <small>{shown.toLocaleString()}</small>
        </button>
        {kindList.map(([k, n]) => (
          <button key={k} className={query.kind === k ? "on" : ""} onClick={() => set({ kind: query.kind === k ? "" : k })}>
            {k} <small>{n.toLocaleString()}</small>
          </button>
        ))}
        <span className="ph-browse-sep" />
        {STAGE_CHIPS.map((c) => (
          <button key={c.id || "any"} className={query.stage === c.id ? "on" : ""} onClick={() => set({ stage: c.id })}>
            {c.label}
          </button>
        ))}
      </div>
      <div className="ph-browse-list" ref={box} role="listbox" aria-label="Sources" tabIndex={0}>
        <div style={{ height: total * ROW, position: "relative" }}>
          {Array.from({ length: Math.max(0, to - from) }, (_, k) => {
            const i = from + k;
            const it = row(i);
            return (
              <div key={i} className={`ph-brow${i === at ? " on" : ""}`} style={{ top: i * ROW, height: ROW }} role="option" aria-selected={i === at} onMouseEnter={() => setAt(i)}>
                {it ? (
                  <>
                    <span className="ph-pips" aria-label="convert, prepare, tutor, notes">
                      {it.stages.map((on, j) => <i key={j} style={on ? { background: STAGE_COLOUR[j] } : undefined} />)}
                    </span>
                    <Link href={`/books/${it.slug}`} className="ph-brow-title">{it.title}</Link>
                    <span className="ph-brow-kind">{it.kind}</span>
                    <span className="ph-brow-last">{ago(it.last)}</span>
                    <Link href={`/books/${it.slug}?ch=${it.last ? "tutor" : it.stages[1] ? "tutor" : "prepare"}`} className="ph-brow-go">
                      {it.last ? "continue" : it.stages[1] ? "start" : "prepare"}
                    </Link>
                  </>
                ) : (
                  <span className="ph-brow-wait" />
                )}
              </div>
            );
          })}
        </div>
        {failed ? (
          <p className="ph-browse-none ph-browse-failed">
            The list could not be read ({failed}).{" "}
            <button type="button" onClick={() => { setFailed(null); setPages(new Map()); void ask(0, query, gen.current); }}>Try again</button>
          </p>
        ) : (
          total === 0 && <p className="ph-browse-none">No source matches. Try fewer words, or another kind.</p>
        )}
      </div>
    </main>
  );
}
