"use client";

/**
 * The console: one line at the foot of the window, and the only navigation Philos has. It says where
 * you are (each part a link back) and takes what you type: a place, a source, a stage or step, a unit,
 * or a command for the view on screen (next, plan, redo...). Ctrl K, / or : put the cursor in it;
 * Shift+1–5 still jump to the areas.
 */
import { switchFrontend } from "@/lib/frontends";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { OPEN_SINGULARITY } from "@/components/b/Keys";
import { INSPECT } from "@/components/machine/events";
import { TOGGLE } from "@/components/machine/Machine";
import type { SearchResult } from "@/lib/sourcesearch";

import { ROOM, runCmd, type RoomInfo } from "./bus";

interface Item {
  label: string;
  kind: "command" | "stage" | "unit" | "source" | "place";
  hint?: string;
  words?: string;
  href?: string;
  act?: () => void;
  /** The unit on screen, marked in the list. */
  current?: boolean;
  /** Acting on it keeps the console open (moving the units' window). */
  keep?: boolean;
}

/** How many units the console shows around the one on screen, when nothing is typed. */
const WINDOW = 12;

export const AREAS = [
  { href: "/", label: "Home", words: "start sources" },
  { href: "/today", label: "Today", words: "day list tasks" },
  { href: "/graph", label: "Graph", words: "notes tree" },
  { href: "/cards", label: "Cards", words: "review due" },
  { href: "/roadmap", label: "Roadmap", words: "north star" },
];
const PLACES = [
  ...AREAS,
  { href: "/sources", label: "Every source", words: "all sources list library browse search filter" },
  { href: "/graph?view=diagrams", label: "Diagrams", words: "formal lean nodes" },
  { href: "/graph?view=correspondences", label: "Correspondences", words: "discover dual" },
  { href: "/new", label: "Add a source", words: "new book paper playlist repository document" },
  { href: "/control", label: "Settings", words: "fonts" },
  { href: "/sandbox", label: "Sandbox", words: "workflows measure local model" },
  { href: "/how", label: "How it works", words: "help architecture" },
];

/** What the tutor and the sitting answer to, while a sitting is on screen. */
const TUTOR_CMDS: [string, string, string][] = [
  ["next", "the next unit", "forward"],
  ["prev", "the unit before", "previous back"],
  ["sitting", "the lesson itself", "lesson"],
  ["check", "check first: what you already know", "quiz"],
  ["plan", "the plan of the unit's beats", "beats"],
  ["compare", "compare tutor settings side by side", "bench"],
  ["settings", "the tutor's seven settings", "knobs"],
  ["prompt", "the system prompt the tutor is sent", "brief"],
  ["message", "the message the tutor is sent", "lesson text"],
  ["redo", "start this unit over (nothing is deleted)", "start over restart"],
  ["reset", "reset this sitting", ""],
  ["raw", "show the turns as raw markdown", "markdown"],
  ["original", "the unit as the source has it, beside the lesson", "source book pdf"],
  ["scenes", "show or hide the classroom's scenes beside the slide", "slides list"],
];

const score = (q: string, it: Item) => {
  if (!q) return 1;
  const hay = `${it.label} ${it.words ?? ""} ${it.hint ?? ""}`.toLowerCase();
  const label = it.label.toLowerCase();
  const toks = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!toks.every((t) => hay.includes(t))) return 0;
  return (label.startsWith(toks[0]) ? 4 : 0) + (label.includes(q.toLowerCase()) ? 2 : 0) + 1 / (1 + label.length / 40);
};

export function Console() {
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const params = useSearchParams();
  const [q, setQ] = useState("");
  const [focus, setFocus] = useState(false);
  const [at, setAt] = useState(0);
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [unit, setUnit] = useState<string | null>(null);
  const [found_, setFound] = useState<SearchResult | null>(null);
  // Where the units' window is centred; null is on the unit on screen.
  const [center, setCenter] = useState<number | null>(null);
  useEffect(() => setCenter(null), [focus, unit]);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setRoom(window.__phRoom ?? null);
    const on = (e: Event) => setRoom((e as CustomEvent<RoomInfo | null>).detail);
    window.addEventListener(ROOM, on);
    return () => window.removeEventListener(ROOM, on);
  }, []);
  useEffect(() => setUnit(params.get("unit")), [params]);
  useEffect(() => {
    const on = (e: Event) => setUnit((e as CustomEvent<string>).detail);
    window.addEventListener("ke-unit", on);
    return () => window.removeEventListener("ke-unit", on);
  }, []);
  // Sources come from the server's index a page at a time, never the whole list: asked a moment
  // after typing stops, and a newer question cancels the one before it.
  useEffect(() => {
    if (!focus) return;
    const ask = new AbortController();
    const wait = window.setTimeout(() => {
      fetch(`/api/philos/search?q=${encodeURIComponent(q.trim())}&limit=8`, { signal: ask.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: SearchResult | null) => setFound(d))
        // Places, stages, units and commands still answer; only the sources are missing.
        .catch(() => {});
    }, q.trim() ? 70 : 0);
    return () => {
      window.clearTimeout(wait);
      ask.abort();
    };
  }, [q, focus]);

  const inRoom = pathname.startsWith("/books/") && room;
  const teaching = inRoom && (room.step === "tutor" || room.step === "segments");

  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    if (teaching) for (const [c, hint, words] of TUTOR_CMDS) out.push({ label: c, kind: "command", hint, words, act: () => runCmd(c) });
    if (inRoom) {
      // A unit opens in the step on screen when that step shows units (the reader); else in the sitting.
      const here = room.steps.find((s) => s.id === room.step && s.id === "convert");
      const unitHref = `${here?.href ?? `/books/${room.slug}?ch=tutor`}&unit=`;
      if (here && unit) {
        const i = room.units.findIndex((u) => u.id === unit);
        const nb = (d: number) => room.units[i + d];
        if (nb(1)) out.push({ label: "next", kind: "command", hint: nb(1).title, href: `${unitHref}${encodeURIComponent(nb(1).id)}` });
        if (i > 0) out.push({ label: "prev", kind: "command", hint: nb(-1).title, href: `${unitHref}${encodeURIComponent(nb(-1).id)}` });
      }
      if (room.step === "convert") out.push({ label: "original", kind: "command", hint: "the unit as the source has it", act: () => runCmd("original") });
      out.push({ label: "overview", kind: "stage", hint: "the whole source at a glance", href: `/books/${room.slug}` });
      for (const s of room.steps) if (s.ready) out.push({ label: s.name.toLowerCase(), kind: "stage", hint: s.stage, words: s.stage, href: s.href });
      const n = room.units.length;
      room.units.forEach((u, k) =>
        out.push({
          label: `${u.id} ${u.title}`,
          kind: "unit",
          hint: `${(k + 1).toLocaleString()} of ${n.toLocaleString()}${u.id === unit ? " · you are here" : ""}`,
          current: u.id === unit,
          act: teaching ? () => runCmd("unit", u.id) : undefined,
          href: teaching ? undefined : `${unitHref}${encodeURIComponent(u.id)}`,
        }),
      );
    }
    const k = q.trim();
    for (const s of found_?.items ?? []) out.push({ label: s.title, kind: "source", hint: s.kind, words: k, href: `/books/${s.slug}` });
    if (found_ && found_.total > (found_.items.length ?? 0))
      out.push({ label: `every match: ${found_.total.toLocaleString()} sources`, kind: "source", hint: "open the list, with filters", words: k, href: `/sources${k ? `?q=${encodeURIComponent(k)}` : ""}` });
    for (const p of PLACES) out.push({ label: p.label, kind: "place", words: p.words, href: p.href });
    out.push(
      { label: "ask morphe", kind: "command", hint: "the assistant, about what is on screen", words: "assistant chat librarian", act: () => window.dispatchEvent(new Event(OPEN_SINGULARITY)) },
      { label: "machine", kind: "command", hint: "the code and what is running", words: "code agent change", act: () => window.dispatchEvent(new Event(TOGGLE)) },
      { label: "inspect", kind: "command", hint: "point at a part of the page to see what made it", act: () => window.dispatchEvent(new Event(INSPECT)) },
      { label: "stationery", kind: "command", hint: "switch to MORPHE's paper frontend", words: "frontend switch look theme morphe paper light neobrutalism", act: () => void switchFrontend("stationery") },
    );
    return out;
  }, [teaching, inRoom, room, found_, unit, q]);

  const units = useMemo(() => items.filter((it) => it.kind === "unit"), [items]);
  const found = useMemo(() => {
    const k = q.trim();
    // Nothing typed, inside a source: its units in order, a window around the one on screen (however
    // many it has, only a dozen are drawn), then what can be done here.
    if (!k && inRoom && units.length) {
      const n = units.length;
      const c = center ?? Math.max(0, units.findIndex((u) => u.current));
      const to = Math.min(n, Math.max(0, c - Math.floor(WINDOW / 2)) + WINDOW);
      const from = Math.max(0, to - WINDOW);
      const list: Item[] = [];
      if (from > 0) list.push({ label: `↑ ${from.toLocaleString()} earlier`, kind: "unit", hint: "PageUp", keep: true, act: () => setCenter(Math.max(0, c - 10)) });
      list.push(...units.slice(from, to));
      if (to < n) list.push({ label: `↓ ${(n - to).toLocaleString()} later`, kind: "unit", hint: "PageDown", keep: true, act: () => setCenter(Math.min(n - 1, c + 10)) });
      return [...list, ...items.filter((it) => it.kind !== "unit").slice(0, 16)];
    }
    const scored = items.map((it, i) => ({ it, i, s: score(k, it) })).filter((x) => x.s > 0);
    if (k) scored.sort((a, b) => b.s - a.s || a.i - b.i);
    return scored.slice(0, k ? 12 : 14).map((x) => x.it);
  }, [items, units, q, inRoom, center]);
  // Opened with nothing typed, the unit on screen is the one chosen, so up and down step from it.
  useEffect(() => {
    const j = q.trim() ? -1 : found.findIndex((it) => it.current);
    setAt(Math.max(0, j));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, focus, unit]);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    list.current?.querySelector("li.on")?.scrollIntoView({ block: "nearest" });
  }, [at, found]);
  const shift = (d: number) => {
    const c = center ?? Math.max(0, units.findIndex((u) => u.current));
    setCenter(Math.max(0, Math.min(units.length - 1, c + d)));
  };

  const go = (it: Item | undefined) => {
    if (!it) return;
    if (it.keep) return it.act?.();
    setQ("");
    input.current?.blur();
    if (it.act) it.act();
    else if (it.href) router.push(it.href);
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable='true']");
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "/" || e.key === ":") {
        e.preventDefault();
        input.current?.focus();
        return;
      }
      const digit = /^Digit([1-5])$/.exec(e.code);
      if (digit && e.shiftKey) {
        e.preventDefault();
        router.push(AREAS[Number(digit[1]) - 1].href);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [router]);

  // Where you are, each part a way back.
  const area = PLACES.find((p) => (p.href === "/" ? pathname === "/" : pathname.startsWith(p.href.split("?")[0]))) ?? null;
  const crumbs: { label: string; href?: string }[] = [{ label: "philos", href: "/" }];
  if (pathname.startsWith("/books/") && room) {
    crumbs.push({ label: "sources", href: "/sources" }, { label: room.title, href: `/books/${room.slug}` });
    const st = room.steps.find((s) => s.id === room.step);
    if (st) {
      crumbs.push({ label: st.stage.toLowerCase() });
      if (st.name.toLowerCase() !== st.stage.toLowerCase()) crumbs.push({ label: st.name.toLowerCase(), href: st.href });
    } else crumbs.push({ label: "overview" });
    if (unit && st && (room.step === "tutor" || room.step === "convert" || room.step === "segments")) crumbs.push({ label: unit });
  } else if (area && area.href !== "/") crumbs.push({ label: area.label.toLowerCase() });
  else if (pathname === "/") crumbs.push({ label: "home" });

  const open = focus;
  return (
    <div className={`ph-console${open ? " open" : ""}`} data-app-bar>
      {open && (
        <ol className="ph-console-list" role="listbox" aria-label="Where to go, what to do" ref={list}>
          {found.map((it, i) => (
            <li
              key={`${it.kind}-${it.label}-${i}`}
              role="option"
              aria-selected={i === at}
              className={`${i === at ? "on" : ""}${it.current ? " here" : ""}${it.keep ? " more" : ""}`}
              onMouseDown={(e) => {
                e.preventDefault();
                go(it);
              }}
              onMouseEnter={() => setAt(i)}
            >
              <span className={`ph-k ph-k-${it.kind}`}>{it.kind}</span>
              <b>{it.label}</b>
              {it.hint && <span className="ph-console-hint">{it.hint}</span>}
            </li>
          ))}
          {!found.length && <li className="ph-console-none">nothing matches “{q}”</li>}
        </ol>
      )}
      <nav className="ph-crumbs" aria-label="Where you are">
        {crumbs.map((c, i) => (
          <span key={i}>
            {i > 0 && <i aria-hidden>/</i>}
            {c.href && i < crumbs.length - 1 ? <Link href={c.href}>{c.label}</Link> : <span className={i === crumbs.length - 1 ? "here" : ""}>{c.label}</span>}
          </span>
        ))}
      </nav>
      <label className="ph-prompt">
        <span aria-hidden>›</span>
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setAt((a) => Math.min(found.length - 1, a + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setAt((a) => Math.max(0, a - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              go(found[at]);
            } else if (e.key === "Escape") {
              e.preventDefault();
              setQ("");
              input.current?.blur();
            } else if ((e.key === "PageUp" || e.key === "PageDown") && !q.trim() && units.length) {
              e.preventDefault();
              shift(e.key === "PageUp" ? -10 : 10);
            } else if (e.key === "Tab" && found[at]) {
              e.preventDefault();
              setQ(found[at].label);
            }
          }}
          placeholder={teaching ? "next, plan, check, redo, a unit, a source…" : inRoom ? "a stage, a unit, a source, a place…" : "a source, a place, a command…"}
          aria-label="Console: where to go or what to do"
          spellCheck={false}
          autoComplete="off"
        />
      </label>
      <span className="ph-console-keys">
        <kbd>/</kbd> type · <kbd>shift 1–5</kbd> areas
      </span>
    </div>
  );
}
