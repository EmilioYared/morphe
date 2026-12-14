"use client";

/**
 * The binder: everything N draws sits on one sheet of paper, on a desk.
 *
 * - The desk is flooded with the colour of the area you are in (sources yellow, today orange...),
 *   so the colour says where you are; a screen is black ink, paper and that one colour.
 * - The areas are a binder's folder tabs down the left edge. The tab you are on is paper-coloured
 *   and joined to the sheet; the rest are white, each with a swatch of its own colour.
 * - Nothing animates by itself. A thing you can press lifts when pointed at and sinks into its
 *   shadow when pressed.
 * - The rail folds away (its button, or the [ key) so a page being read or compared has the whole
 *   width; a slim edge stays to bring it back. Folded or not is remembered in this browser.
 * - The rail's foot opens the machine around the room (`components/machine`) and its Inspect, and
 *   turns the stationery dark or light (`n.theme`, else the browser's choice; set before paint by
 *   the root layout).
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Keys } from "@/components/b/Keys";
import { KNOT } from "@/components/b/Logo";
import { Singularity } from "@/components/b/Singularity";
import { INSPECT } from "@/components/machine/events";
import { STATE, TOGGLE } from "@/components/machine/Machine";
import { THEME, setTheme } from "@/lib/theme";

const FOLD_KEY = "n.rail.folded";

/** The areas, in the order a learner goes to them; `area` names the colour (`n.css`, `data-area`). */
export const AREAS = [
  { href: "/", label: "Sources", area: "sources", line: "what you are learning from" },
  { href: "/today", label: "Today", area: "today", line: "the day's list" },
  { href: "/cards", label: "Cards", area: "cards", line: "what is due for review" },
  { href: "/formal", label: "Diagrams", area: "diagrams", line: "what was kept" },
  { href: "/roadmap", label: "Roadmap", area: "roadmap", line: "where this is going" },
  { href: "/discover", label: "Discover", area: "discover", line: "links between fields" },
] as const;

/** MORPHE's trefoil knot, one closed line, in ink. */
function Knot() {
  return (
    <svg className="fn-knot" viewBox="0 0 32 32" width="34" height="34" aria-hidden="true">
      <path fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" d={KNOT} />
    </svg>
  );
}

export function NShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  const [folded, setFolded] = useState(false);
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const on = () => setDark(document.documentElement.dataset.theme === "dark");
    on();
    window.addEventListener(THEME, on);
    return () => window.removeEventListener(THEME, on);
  }, []);
  const theme = (d: boolean) => setTheme(d ? "dark" : "light");

  useEffect(() => {
    try {
      setFolded(localStorage.getItem(FOLD_KEY) === "1");
    } catch {
      /* Shown. */
    }
  }, []);
  const fold = (f: boolean) => {
    setFolded(f);
    try {
      localStorage.setItem(FOLD_KEY, f ? "1" : "0");
    } catch {
      /* For this visit. */
    }
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "[" || e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable='true']")) return;
      e.preventDefault();
      setFolded((f) => {
        try {
          localStorage.setItem(FOLD_KEY, f ? "0" : "1");
        } catch {
          /* For this visit. */
        }
        return !f;
      });
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  // While the machine is open the room is narrow: its rail folds, and comes back as it was when the
  // machine closes. Not remembered: the learner's own choice stays theirs.
  const before = useRef<boolean | null>(null);
  const foldedNow = useRef(folded);
  foldedNow.current = folded;
  useEffect(() => {
    const machine = (e: Event) => {
      const open = (e as CustomEvent<boolean>).detail;
      if (open && before.current === null) {
        before.current = foldedNow.current;
        setFolded(true);
      } else if (!open && before.current !== null) {
        const was = before.current;
        before.current = null;
        setFolded(was);
      }
    };
    window.addEventListener(STATE, machine);
    return () => window.removeEventListener(STATE, machine);
  }, []);

  const here =
    AREAS.find((n) => (n.href === "/" ? pathname === "/" : pathname.startsWith(n.href))) ??
    // adding a source and a source's own room belong to the sources
    (["/new", "/books"].some((p) => pathname.startsWith(p)) ? AREAS[0] : undefined);
  const area = here?.area ?? (pathname.startsWith("/control") ? "control" : pathname.startsWith("/sandbox") ? "sandbox" : "sources");

  // The desk's colour is the area's, on the root, so a window over the page takes it too.
  useEffect(() => {
    for (const el of document.querySelectorAll<HTMLElement>(".fn")) el.dataset.area = area;
  }, [area]);

  // A sandbox frame is the picture alone, for a headless browser to photograph.
  if (pathname.startsWith("/sandbox/frame")) return <div className="fb-frame-only">{children}</div>;

  return (
    <div className={folded ? "fn-desk folded" : "fn-desk"}>
      {folded && (
        <button type="button" className="fn-unfold" onClick={() => fold(false)} title="Show the areas ([)" aria-label="Show the areas">
          <Knot />
        </button>
      )}
      <aside className="fn-rail" data-app-bar hidden={folded}>
        <Link href="/" className="fn-brand" title="MORPHE: every source">
          <Knot />
          <span>MORPHE</span>
        </Link>
        <nav className="fb-nav fn-tabs" aria-label="Areas">
          {AREAS.map((n, i) => (
            <Link
              key={n.href}
              href={n.href}
              data-area={n.area}
              aria-current={here === n ? "page" : undefined}
              title={`${n.line} (Shift+${i + 1})`}
            >
              <i aria-hidden="true" />
              <span>{n.label}</span>
            </Link>
          ))}
        </nav>
        {/* On a narrow window the rail's foot is hidden: Settings stays in reach at the end of the top row. */}
        <Link href="/control" className="fn-rail-btn fn-narrow-settings" aria-current={area === "control" ? "page" : undefined} title="Settings: the frontend, fonts, and Setup">
          <span aria-hidden="true">⚙</span> Settings
        </Link>
        <div className="fn-rail-foot">
          <Keys />
          <Link href="/control" className="fn-rail-btn fn-settings" aria-current={area === "control" ? "page" : undefined}
            title="Settings: the frontend (stationery or Philos), fonts, and Setup (local model, Kaggle)">
            <span aria-hidden="true">⚙</span> Settings
          </Link>
          <span className="fn-rail-row">
            <button type="button" className="fn-rail-btn" onClick={() => fold(true)} title="Hide the areas for more room to read ([)">
              « Hide <span className="key">[</span>
            </button>
            <button type="button" className="fn-rail-btn fn-machine" onClick={() => window.dispatchEvent(new Event(TOGGLE))} title="Open the machine behind the app: its code and what is running (`)">
              <span aria-hidden="true"><i className="pc" /><i className="pp" /><i className="pd" /><i className="px" /></span>
              Machine <span className="key">`</span>
            </button>
            <button type="button" className="fn-rail-btn fn-theme" onClick={() => theme(!dark)} title={dark ? "Paper: dark ink on a light sheet" : "Night: light ink on a dark sheet"} aria-pressed={dark}>
              {dark ? "Light" : "Dark"}
            </button>
            <button type="button" className="fn-rail-btn" onClick={() => window.dispatchEvent(new Event(INSPECT))} title="Point at any part of the page to see what made it (Alt+I)">
              Inspect <span className="key">Alt I</span>
            </button>
          </span>
        </div>
      </aside>

      <div className="fb-screen fn-sheet">{children}</div>

      <Singularity />
    </div>
  );
}
