"use client";

/**
 * MORPHE from the keyboard. Everything a click does has a key:
 * - Ctrl+K or "/" opens the finder: a place, this source's channels, or an action, found by a
 *   few letters; arrows choose, Enter goes. The chosen page is fetched ahead. Sources are not in
 *   it: "f" finds those, in the guide's own list.
 * - "f" goes straight into the guide's find box; "g" and a letter goes to a place; "?" lists every key.
 * - Escape closes the topmost thing, one press at a time: a panel, then a text field, then the
 *   page itself, back to the guide.
 * - 1 to 9 go to the numbered channels along the top (sources, diagrams, sandbox, how...). On a
 *   source the digits are its dial's (convert, clean, partition...), and Shift with a digit goes
 *   to the top channels instead. The top channels are read from the bar, so one added there is
 *   numbered here too.
 */
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { FOCUS_FIND } from "@/components/b/Guide";

/** Asks Morphe, the mascot, to open its conversation; it listens for this, and opens from the address on a fresh page. */
export const OPEN_SINGULARITY = "b:singularity";

interface Item {
  name: string;
  kind: string;
  href?: string;
  act?: "talk" | "today" | "keys";
  g?: string;
  also?: string;
}

const PLACES: Item[] = [
  {
    name: "Sources",
    kind: "place",
    href: "/",
    g: "h",
    also: "home sources programme",
  },
  {
    name: "Diagrams",
    kind: "place",
    href: "/formal",
    g: "d",
    also: "taught nodes lean formal",
  },
  {
    name: "Discover",
    kind: "place",
    href: "/discover",
    g: "c",
    also: "correspondences discovery isomorphism duality lean",
  },
  {
    name: "Sandbox",
    kind: "place",
    href: "/sandbox",
    g: "s",
    also: "local model workflows",
  },
  {
    name: "How it works",
    kind: "place",
    href: "/how",
    g: "w",
    also: "help architecture",
  },
  { name: "Today", kind: "place", href: "/today", g: "t", also: "daily list" },
  {
    name: "Roadmap",
    kind: "place",
    href: "/roadmap",
    g: "m",
    also: "goal plan path applied research scientist resources milestones benchmark",
  },
  {
    name: "Settings",
    kind: "place",
    href: "/control",
    g: "p",
    also: "settings preferences brightness colour color fonts pixel font librarian model screen saver",
  },
  {
    name: "Cards due",
    kind: "place",
    href: "/cards",
    g: "r",
    also: "review cardfile",
  },
  {
    name: "Add a source",
    kind: "action",
    href: "/new",
    g: "n",
    also: "new tune it in upload book",
  },
  {
    name: "Talk to Morphe",
    kind: "action",
    act: "talk",
    g: "l",
    also: "morphe singularity librarian ask chat",
  },
  {
    name: "Write today's list",
    kind: "action",
    act: "today",
    also: "task add",
  },
  { name: "Every key", kind: "help", act: "keys", also: "keyboard shortcuts" },
];

/** The keys, as the "?" list shows them. */
const KEYS: [string, string][] = [
  [
    "f",
    "Find a source: straight into the guide's find box, filtering by name as you type.",
  ],
  [
    "Ctrl+K  or  /",
    "Find a place, this source's channels, or an action (sources are f's).",
  ],
  ["↑ ↓  Enter", "Choose in the finder, and go."],
  ...PLACES.filter((p) => p.g).map((p): [string, string] => [
    `g  ${p.g}`,
    p.name,
  ]),
  ["1 – 9", "Go to a channel along the top: 1 sources, 2 diagrams, 3 sandbox, 4 how."],
  ["1 – 9  on a source", "Change the source's channel (convert, clean, partition...)."],
  ["Shift + 1 – 9  on a source", "Go to a channel along the top."],
  ["Tab", "Move between links and buttons; a cyan ring shows where you are."],
  [
    "Escape",
    "Close the topmost thing; then leave a text field; then go back to the guide.",
  ],
  ["?", "This list."],
];

function score(q: string, text: string): number {
  if (!q) return 1;
  const t = text.toLowerCase();
  const at = t.indexOf(q);
  if (at >= 0) return 1000 - at - t.length * 0.01;
  let i = 0;
  let s = 0;
  let last = -1;
  for (const ch of q) {
    const j = t.indexOf(ch, i);
    if (j < 0) return 0;
    s += j === last + 1 ? 5 : 1;
    last = j;
    i = j + 1;
  }
  return s;
}

const typing = (t: EventTarget | null) =>
  t instanceof Element &&
  !!t.closest("input, textarea, select, [contenteditable='true']");

/** Panels above the page that close on Escape themselves. */
const LAYERS = ".k-veil, .fb-sing-panel, .fb-over, .c-modal, .cm-list";

export function Keys() {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState<"find" | "keys" | null>(null);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const [chord, setChord] = useState(false);
  // The panels a key opens (g's places, the finder, every key) are drawn in the app's root, not where
  // this component sits: it sits in the rail, and a folded rail hides what it holds.
  const [host, setHost] = useState<Element | null>(null);
  useEffect(() => setHost(document.querySelector(".fb.fn") ?? document.querySelector(".fb") ?? document.body), []);
  const [channels, setChannels] = useState<Item[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLOListElement>(null);

  // On a source, its channels are on the dial: read them as the page shows them.
  useEffect(() => {
    if (open !== "find") return;
    const found = [
      ...document.querySelectorAll<HTMLAnchorElement>(".fb-dial a.fb-dial-ch"),
    ].map((a) => ({
      name: `Stage: ${a.querySelector(".fb-dial-name")?.textContent ?? a.textContent ?? ""}`,
      kind: "channel",
      href: a.getAttribute("href") ?? undefined,
    }));
    setChannels(found);
  }, [open, pathname]);

  const all = useMemo<Item[]>(() => [...channels, ...PLACES], [channels]);
  const found = useMemo(() => {
    const k = q.trim().toLowerCase();
    return all
      .map((c, i) => ({
        c,
        i,
        s: Math.max(score(k, c.name), score(k, c.also ?? "") * 0.6),
      }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s || a.i - b.i)
      .map((x) => x.c);
  }, [all, q]);

  const go = (c: Item | undefined) => {
    if (!c) return;
    setOpen(null);
    if (c.act === "keys") return setOpen("keys");
    if (c.act === "talk") {
      // Morphe is on every page now: he opens where you are.
      window.dispatchEvent(new Event(OPEN_SINGULARITY));
      return;
    }
    if (c.act === "today") {
      const box = document.querySelector<HTMLInputElement>(
        "input[placeholder^='What do you want to get done']",
      );
      if (box) {
        box.scrollIntoView({ block: "center" });
        box.focus();
      } else router.push("/today");
      return;
    }
    if (c.href) router.push(c.href);
  };

  useEffect(() => {
    let wait = 0;
    let layered = false;
    // Looked at before anything acts, so the press that closes a panel does not also leave.
    const look = (e: KeyboardEvent) => {
      if (e.key === "Escape") layered = !!document.querySelector(LAYERS);
    };
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => (o === "find" ? null : "find"));
        return;
      }
      if (e.key === "Escape") {
        if (document.querySelector(".k-veil")) return setOpen(null);
        if (layered || e.defaultPrevented) return;
        const t = document.activeElement;
        if (t instanceof HTMLElement && typing(t)) return t.blur();
        if (window.location.pathname !== "/") router.push("/");
        return;
      }
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        typing(e.target) ||
        document.querySelector(".k-veil")
      )
        return;
      if (chord) {
        window.clearTimeout(wait);
        setChord(false);
        const c = PLACES.find((p) => p.g === e.key.toLowerCase());
        if (c) {
          e.preventDefault();
          go(c);
        }
        return;
      }
      // The top channels by number; a source's dial keeps the bare digits for its own.
      const digit = /^Digit([1-9])$/.exec(e.code);
      if (digit && (e.shiftKey || !document.querySelector(".fb-dial"))) {
        const top = document.querySelectorAll<HTMLAnchorElement>(".fb-nav a")[Number(digit[1]) - 1];
        const href = top?.getAttribute("href");
        if (href) {
          e.preventDefault();
          if (href !== window.location.pathname) router.push(href);
        }
        return;
      }
      if (e.key === "f") {
        e.preventDefault();
        if (window.location.pathname === "/") window.dispatchEvent(new Event(FOCUS_FIND));
        else router.push("/?find");
        return;
      }
      if (e.key === "/") {
        e.preventDefault();
        setOpen("find");
      } else if (e.key === "?") {
        e.preventDefault();
        setOpen("keys");
      } else if (e.key === "g") {
        setChord(true);
        wait = window.setTimeout(() => setChord(false), 1200);
      }
    };
    window.addEventListener("keydown", look, true);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", look, true);
      window.removeEventListener("keydown", key);
      window.clearTimeout(wait);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chord, router, pathname]);

  useEffect(() => {
    if (open !== "find") return;
    setQ("");
    setAt(0);
    input.current?.focus();
  }, [open]);
  useEffect(() => setAt(0), [q]);

  const here = found[at];
  useEffect(() => {
    if (open !== "find" || !here?.href) return;
    router.prefetch(here.href);
    list.current
      ?.querySelector(`[data-i="${at}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, here, at, router]);

  return (
    <>
      <button
        type="button"
        className="k-hint"
        onClick={() => setOpen("find")}
        title="Find anything (Ctrl+K or /). Every key: ?"
      >
        <kbd>ctrl</kbd>
        <kbd>k</kbd>
        <span>find</span>
      </button>
      {host &&
        createPortal(
          <>
      {chord && (
        <div className="k-chord" role="status">
          <b>g</b> then:
          {PLACES.filter((p) => p.g).map((p) => (
            <span key={p.name}>
              <kbd>{p.g}</kbd> {p.name.toLowerCase()}
            </span>
          ))}
        </div>
      )}
      {open && (
        <div
          className="k-veil"
          onPointerDown={(e) => e.target === e.currentTarget && setOpen(null)}
        >
          {open === "find" ? (
            <div className="k-box" role="dialog" aria-label="Find anything">
              <input
                ref={input}
                className="k-q"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Find a place, a stage or an action"
                aria-label="Find a place, a channel or an action"
                aria-controls="k-list"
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
                  }
                }}
              />
              <ol className="k-list" id="k-list" ref={list} role="listbox">
                {found.map((c, i) => (
                  <li
                    key={`${c.kind}:${c.name}:${c.href ?? c.act}`}
                    data-i={i}
                    role="option"
                    aria-selected={i === at}
                    className={i === at ? "on" : undefined}
                    onPointerMove={() => setAt(i)}
                    onClick={() => go(c)}
                  >
                    <span className="k-name">{c.name}</span>
                    {c.g && <kbd title={`g then ${c.g}`}>g {c.g}</kbd>}
                    <span className="k-kind">{c.kind}</span>
                  </li>
                ))}
                {found.length === 0 && (
                  <li className="k-none">
                    nothing by that name. try fewer letters.
                  </li>
                )}
              </ol>
              <p className="k-foot">
                <span>
                  <kbd>↑</kbd>
                  <kbd>↓</kbd> choose
                </span>
                <span>
                  <kbd>enter</kbd> go
                </span>
                <span>
                  <kbd>esc</kbd> close
                </span>
                <span>
                  <kbd>?</kbd> every key
                </span>
              </p>
            </div>
          ) : (
            <div className="k-box" role="dialog" aria-label="Every key">
              <h2 className="k-title">every key</h2>
              <table className="k-keys">
                <tbody>
                  {KEYS.map(([k, v]) => (
                    <tr key={k}>
                      <th>
                        <kbd>{k}</kbd>
                      </th>
                      <td>{v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="k-foot">
                <span>
                  <kbd>esc</kbd> close
                </span>
              </p>
            </div>
          )}
        </div>
      )}
          </>,
          host,
        )}
    </>
  );
}
