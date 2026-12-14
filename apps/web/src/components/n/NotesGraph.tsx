"use client";

/**
 * Notes as a tree on a canvas. A note's height is its level: the longest path from it, along "builds
 * on", to a note that builds on nothing. Foundations sit at the bottom; what needs the most stands on
 * top. Drag to move, scroll to zoom, search a note, filter by course; picking a note shows only what it
 * builds on and what builds on it (or the whole chain), fitted to the screen.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { Note, NotesRecord, NotesSource } from "@/lib/notes";

const W = 190;
const H = 58;
const GX = 26;
const GY = 92;
/** Notes with no link at all wrap into rows of this many along the bottom. */
const LOOSE_ROW = 10;

const KIND_COLOUR: Record<string, string> = {
  concept: "var(--n-yellow)",
  method: "var(--n-green)",
  fact: "var(--n-blue)",
  term: "var(--n-lavender)",
  example: "var(--n-orange)",
  caution: "var(--n-coral)",
  question: "var(--n-pink)",
};

interface N extends Note {
  source: string;
  unit: string;
  unitTitle: string;
  level: number;
  x: number;
  y: number;
}

interface View {
  s: number;
  x: number;
  y: number;
}

/** Levels: a note that builds on nothing is 0; any other is one more than the highest it builds on. */
function levels(notes: Note[]): Map<string, number> {
  const by = new Map(notes.map((n) => [n.id, n]));
  const memo = new Map<string, number>();
  const visiting = new Set<string>();
  const lv = (id: string): number => {
    if (memo.has(id)) return memo.get(id)!;
    if (visiting.has(id)) return 0; // arrows only point back, so no cycle; still, never loop
    visiting.add(id);
    const deps = (by.get(id)?.builds_on ?? []).filter((d) => by.has(d));
    const v = deps.length ? 1 + Math.max(...deps.map(lv)) : 0;
    visiting.delete(id);
    memo.set(id, v);
    return v;
  };
  for (const n of notes) lv(n.id);
  return memo;
}

function prepare(records: NotesRecord[]): N[] {
  return records.flatMap((r) => r.notes.map((n) => ({ ...n, source: r.source, unit: r.unit, unitTitle: r.title, level: 0, x: 0, y: 0 })));
}

/** Place notes: levels bottom to top, each level wrapped into rows of at most `per` so the tree keeps a
 *  screen's shape; linked notes ordered to cross less; notes linked to nothing below the tree. */
function layout(input: N[]): { nodes: N[]; width: number; height: number; rule: number } {
  const ids = new Set(input.map((n) => n.id));
  const all: N[] = input.map((n) => ({ ...n, builds_on: n.builds_on.filter((d) => ids.has(d)) }));
  const lv = levels(all);
  const dependents = new Map<string, string[]>();
  for (const n of all) for (const d of n.builds_on) dependents.set(d, [...(dependents.get(d) ?? []), n.id]);
  for (const n of all) n.level = lv.get(n.id) ?? 0;

  const linked = all.filter((n) => n.builds_on.length || dependents.has(n.id));
  const loose = all.filter((n) => !n.builds_on.length && !dependents.has(n.id));
  const top = Math.max(0, ...linked.map((n) => n.level));
  const rows: N[][] = Array.from({ length: top + 1 }, () => []);
  for (const n of linked) rows[n.level].push(n);
  const key = (n: N) => `${n.source}|${n.unit}|${n.id}`;
  for (const r of rows) r.sort((a, b) => key(a).localeCompare(key(b)));

  // Barycentre passes: each note moves toward the mean position of the notes it is linked to.
  const pos = new Map<string, number>();
  rows.forEach((r) => r.forEach((n, i) => pos.set(n.id, i - r.length / 2)));
  const neighbours = (n: N) => [...n.builds_on, ...(dependents.get(n.id) ?? [])];
  for (let pass = 0; pass < 6; pass++) {
    const order = pass % 2 ? [...rows.keys()].reverse() : [...rows.keys()];
    for (const k of order) {
      const r = rows[k];
      const bary = new Map(
        r.map((n) => {
          const ns = neighbours(n).map((m) => pos.get(m)).filter((v): v is number => v !== undefined);
          return [n.id, ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : pos.get(n.id)!] as const;
        }),
      );
      r.sort((a, b) => bary.get(a.id)! - bary.get(b.id)!);
      r.forEach((n, i) => pos.set(n.id, i - r.length / 2));
    }
  }

  // How many to a row: about a screen's shape for the whole, never fewer than the loose rows hold.
  const per = Math.max(4, Math.min(LOOSE_ROW, Math.ceil(Math.sqrt(linked.length) * 1.7)));
  const width = Math.max(1, Math.min(per, Math.max(1, ...rows.map((r) => r.length), Math.min(LOOSE_ROW, loose.length)))) * (W + GX) - GX;
  let y = 0;
  for (let k = top; k >= 0; k--) {
    const r = rows[k];
    for (let start = 0; start < r.length; start += per) {
      const line = r.slice(start, start + per);
      const off = (width - (line.length * (W + GX) - GX)) / 2;
      line.forEach((n, i) => {
        n.x = off + i * (W + GX);
        n.y = y;
      });
      y += H + (start + per < r.length ? 22 : GY);
    }
  }
  // Loose notes, linked to nothing: below the tree, wrapped, grouped by course and unit.
  loose.sort((a, b) => key(a).localeCompare(key(b)));
  const looseTop = linked.length ? y + 10 : 0;
  loose.forEach((n, i) => {
    const row = Math.floor(i / LOOSE_ROW);
    const inRow = Math.min(LOOSE_ROW, loose.length - row * LOOSE_ROW);
    const off = (width - (inRow * (W + GX) - GX)) / 2;
    n.x = off + (i % LOOSE_ROW) * (W + GX);
    n.y = looseTop + row * (H + 26);
  });
  const height = loose.length ? looseTop + Math.ceil(loose.length / LOOSE_ROW) * (H + 26) - 26 : Math.max(H, y - GY);
  return { nodes: [...linked, ...loose], width, height, rule: linked.length && loose.length ? looseTop - 46 : -1 };
}

function shortTitle(t: string, n = 52): string {
  return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : t;
}

/** With `source`, one course's notes (inside its room); without, every course's, filterable. */
export function NotesGraph({ source }: { source?: string } = {}) {
  const [sources, setSources] = useState<NotesSource[]>([]);
  const [records, setRecords] = useState<NotesRecord[] | null>(null);
  const [course, setCourse] = useState<string>(source ?? "all");
  const [picked, setPicked] = useState<string | null>(null);
  const [chain, setChain] = useState(false);
  /** The picked note read full-screen; closing it leaves its neighbourhood on the canvas. */
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>({ s: 1, x: 0, y: 0 });
  const box = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(null);

  useEffect(() => {
    const url = source ? `/api/notes?source=${encodeURIComponent(source)}` : "/api/notes?all=1";
    fetch(url)
      .then((r) => r.json())
      .then((d) => {
        setRecords(d.records ?? []);
        if (d.sources) setSources(d.sources);
      });
  }, [source]);

  const shownRecords = useMemo(() => (records ?? []).filter((r) => course === "all" || r.source === course), [records, course]);
  const base = useMemo(() => prepare(shownRecords), [shownRecords]);
  const whole = useMemo(() => layout(base), [base]);
  const byId = useMemo(() => new Map(whole.nodes.map((n) => [n.id, n])), [whole]);
  const dependents = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const n of whole.nodes) for (const d of n.builds_on) m.set(d, [...(m.get(d) ?? []), n.id]);
    return m;
  }, [whole]);

  // What is visible: everything, or the picked note with what it builds on and what builds on it.
  const visible = useMemo(() => {
    if (!picked || !byId.has(picked)) return null;
    const s = new Set<string>([picked]);
    if (!chain) {
      byId.get(picked)!.builds_on.forEach((d) => s.add(d));
      (dependents.get(picked) ?? []).forEach((d) => s.add(d));
      return s;
    }
    const walk = (id: string, next: (id: string) => string[]) => {
      for (const m of next(id))
        if (!s.has(m)) {
          s.add(m);
          walk(m, next);
        }
    };
    walk(picked, (id) => byId.get(id)?.builds_on ?? []);
    walk(picked, (id) => dependents.get(id) ?? []);
    return s;
  }, [picked, chain, byId, dependents]);

  // A picked note and its neighbours get a tree of their own, so they fill the screen readably.
  const shown = useMemo(() => (visible ? layout(base.filter((n) => visible.has(n.id))) : whole), [visible, base, whole]);
  const { nodes, width, height, rule } = shown;
  const at = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  /** Fit what is shown into the canvas. */
  const fit = useCallback(
    (ids?: Set<string> | null) => {
      const el = box.current;
      if (!el) return;
      const ns = nodes;
      if (!ns.length) return;
      const x0 = Math.min(...ns.map((n) => n.x)) - 40;
      const y0 = Math.min(...ns.map((n) => n.y)) - 70;
      const x1 = Math.max(...ns.map((n) => n.x + W)) + 40;
      const y1 = Math.max(...ns.map((n) => n.y + H)) + 50;
      const room = 0;
      const s = Math.min(1.5, (el.clientWidth - room) / (x1 - x0), el.clientHeight / (y1 - y0));
      setView({ s, x: (el.clientWidth - room - (x1 - x0) * s) / 2 - x0 * s, y: (el.clientHeight - (y1 - y0) * s) / 2 - y0 * s });
    },
    [nodes],
  );

  useEffect(() => {
    fit(visible);
  }, [fit, visible, nodes]);

  // Scroll zooms about the pointer.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      // What floats over the canvas (the search's results, the controls) scrolls as itself.
      if ((e.target as HTMLElement).closest(".fn-tree-ui")) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const px = e.clientX - r.left;
      const py = e.clientY - r.top;
      setView((v) => {
        const s = Math.min(3, Math.max(0.1, v.s * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
        return { s, x: px - ((px - v.x) * s) / v.s, y: py - ((py - v.y) * s) / v.s };
      });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  // Dragging the empty canvas moves it; a click on it lets go of the picked note.
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest(".fn-tn, .fn-tree-ui")) return;
    drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 3) d.moved = true;
    setView((v) => ({ ...v, x: d.vx + e.clientX - d.x, y: d.vy + e.clientY - d.y }));
  };
  const up = () => {
    if (drag.current && !drag.current.moved) setPicked(null);
    drag.current = null;
  };

  const hits = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return nodes
      .filter((n) => `${n.title} ${n.idea} ${n.unitTitle}`.toLowerCase().includes(q))
      .sort((a, b) => Number(!a.title.toLowerCase().includes(q)) - Number(!b.title.toLowerCase().includes(q)))
      .slice(0, 8);
  }, [query, nodes]);
  const choose = (id: string) => {
    setPicked(id);
    setOpen(true);
    setQuery("");
  };

  // Escape closes the open note; pressed again, it lets go of the neighbourhood and shows everything.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || (e.target as HTMLElement | null)?.closest?.("input, textarea, select")) return;
      if (open) setOpen(false);
      else if (picked) setPicked(null);
      else return;
      e.preventDefault();
    };
    // In the capture phase, before the app's own Escape (which goes home unless a press was handled).
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [open, picked]);

  // While a note is open, the page under it does not scroll.
  useEffect(() => {
    if (!open) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = before;
    };
  }, [open]);

  const sel = picked ? byId.get(picked) : null;
  const courseTitle = (slug: string) => sources.find((s) => s.slug === slug)?.title ?? slug;
  const edges = useMemo(
    () => nodes.flatMap((n) => n.builds_on.map((d) => ({ from: n, to: at.get(d) })).filter((e): e is { from: N; to: N } => Boolean(e.to))),
    [nodes, at],
  );

  if (records && !records.length) {
    return (
      <section className="fn-notes-empty">
        <p className="fb-soft">
          No notes {source ? "for this source " : ""}yet. After a sitting, its notes are written by <code>notes.py</code>: the main
          ideas and how they were explained, each linked to what it builds on.
        </p>
      </section>
    );
  }

  return (
    <div className={`fn-tree${source ? " in-room" : ""}`}>
      <div className="fn-tree-canvas" ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={up}>
        <div className="fn-tree-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})`, width, height }}>
          <svg className="fn-tree-edges" width={width} height={height}>
            <defs>
              <marker id="fn-tree-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill="currentColor" />
              </marker>
            </defs>
            {rule >= 0 && !visible && (
              <>
                <line x1={0} x2={width} y1={rule} y2={rule} className="fn-tree-rule" />
                <text x={0} y={rule + 22} className="fn-tree-rule-label">linked to nothing yet</text>
              </>
            )}
            {edges.map((e, i) => {
              if (visible && !(visible.has(e.from.id) && visible.has(e.to.id))) return null;
              const x1 = e.from.x + W / 2;
              const y1 = e.from.y + H;
              const x2 = e.to.x + W / 2;
              const y2 = e.to.y;
              const my = (y1 + y2) / 2;
              return (
                <path key={i} d={`M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2 - 2}`}
                  className={`fn-tree-edge${picked && (e.from.id === picked || e.to.id === picked) ? " lit" : ""}`} markerEnd="url(#fn-tree-arrow)" />
              );
            })}
          </svg>
          {nodes.map((n) => {
            if (visible && !visible.has(n.id)) return null;
            return (
              <button key={n.id} type="button" className={`fn-tn${picked === n.id ? " sel" : ""}`}
                style={{ left: n.x, top: n.y, width: W, height: H, ["--kind" as string]: KIND_COLOUR[n.kind] ?? "var(--n-grey)" }}
                onClick={() => { setPicked(n.id); setOpen(true); }} title={n.idea}>
                <span className="fn-tn-title">{shortTitle(n.title)}</span>
                <span className="fn-tn-meta">
                  {course === "all" && !source ? `${shortTitle(courseTitle(n.source), 20)} · ` : ""}
                  {n.unit} · L{n.level}
                </span>
              </button>
            );
          })}
        </div>

        <div className="fn-tree-ui fn-tree-top">
          <div className="fn-tree-search">
            <input type="search" value={query} placeholder="search a note…" aria-label="Search a note" onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && hits[0]) choose(hits[0].id);
                if (e.key === "Escape") setQuery("");
              }} />
            {hits.length > 0 && (
              <ul>
                {hits.map((h) => (
                  <li key={h.id}>
                    <button type="button" onClick={() => choose(h.id)}>
                      <b>{h.title}</b>
                      <span>{h.unit} · {h.unitTitle}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {!source && (
            <select value={course} onChange={(e) => { setCourse(e.target.value); setPicked(null); }} aria-label="Course">
              <option value="all">every course</option>
              {sources.map((s) => (
                <option key={s.slug} value={s.slug}>{s.title}</option>
              ))}
            </select>
          )}
          <button type="button" onClick={() => fit(visible)}>fit</button>
          {picked && (
            <>
              <label className="fn-tree-chain">
                <input type="checkbox" checked={chain} onChange={(e) => setChain(e.target.checked)} /> whole chain
              </label>
              <button type="button" onClick={() => setPicked(null)}>show all</button>
            </>
          )}
          <span className="fn-tree-count">{visible ? `${visible.size} of ${whole.nodes.length} notes` : `${nodes.length} notes · ${edges.length} links`}</span>
        </div>

        <div className="fn-tree-ui fn-tree-legend">
          <span>higher = builds on more · arrow points to what a note builds on</span>
          <span className="fn-tree-kinds">
            {Object.entries(KIND_COLOUR).map(([k, c]) => (
              <i key={k} style={{ background: c }}>{k}</i>
            ))}
          </span>
        </div>

      </div>
      {open && sel && typeof document !== "undefined" &&
        // Drawn in the app's root, as its other panels are: MORPHE's colours are defined there, not on the body.
        createPortal(
          <div className="fn-note-full" role="dialog" aria-modal="true" aria-label={sel.title}
            onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
            <article className="fn-note-full-page">
              <header>
                <p className="fb-kicker">{sel.kind} · level {sel.level} · {sel.unit} · {sel.id}</p>
                <button type="button" className="fn-note-full-close" onClick={() => setOpen(false)}>
                  close <kbd>Esc</kbd>
                </button>
              </header>
              <h1>{sel.title}</h1>
              <p className="fn-note-full-src">{courseTitle(sel.source)} · {sel.unitTitle}</p>
              <p className="fn-note-full-idea">{sel.idea}</p>
              <p className="fn-note-full-text">{sel.explanation}</p>
              <blockquote>
                <span>from the lesson</span>
                {sel.quote.replace(/\*\*|__|`/g, "")}
              </blockquote>
              <div className="fn-note-full-links">
                <section>
                  <h3>builds on</h3>
                  {sel.builds_on.length ? (
                    <ul>
                      {sel.builds_on.map((d) => (
                        <li key={d}><button type="button" onClick={() => setPicked(d)}><b>{byId.get(d)?.title ?? d}</b><span>{byId.get(d)?.idea}</span></button></li>
                      ))}
                    </ul>
                  ) : <p className="fb-dim">nothing: it stands on its own</p>}
                </section>
                <section>
                  <h3>built on by</h3>
                  {(dependents.get(sel.id) ?? []).length ? (
                    <ul>
                      {dependents.get(sel.id)!.map((d) => (
                        <li key={d}><button type="button" onClick={() => setPicked(d)}><b>{byId.get(d)?.title ?? d}</b><span>{byId.get(d)?.idea}</span></button></li>
                      ))}
                    </ul>
                  ) : <p className="fb-dim">nothing yet</p>}
                </section>
              </div>
            </article>
          </div>,
          document.querySelector(".fb.fn") ?? document.querySelector(".fb") ?? document.body,
        )}
    </div>
  );
}
