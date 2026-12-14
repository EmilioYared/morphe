"use client";

/**
 * Inspect: from any part of the running app to what made it, the way a browser's DevTools picks an
 * element.
 *
 * While it is on, the part under the pointer is outlined in the code pipe's yellow and labelled with
 * the component that drew it and its file. A click pins a card listing everything that made that
 * part, innermost first: the components (React keeps their names on what they drew, under the dev
 * server; `lib/inspect.ts` finds where each is declared) and, on a tutor's turn, the prompts and
 * workflow that wrote it (`lib/turnmade.ts`). A line of the card opens its file in the machine.
 * Alt+I, or the Inspect buttons, turn it on and off; Esc turns it off. Only the room is inspected.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import { AIM, SHOW_CIRCUIT } from "@/components/machine/events";
import { turnMakers, type Maker } from "@/lib/turnmade";

import { INSPECT } from "@/components/machine/events";

interface Declared {
  file: string;
  line: number;
}
interface Found {
  name: string;
  at: Declared[];
}
interface Pick {
  box: DOMRect;
  components: Found[];
  makers: Maker[];
  /** React gave no names: a production build. */
  nameless: boolean;
}

/** The names of the components that drew `el`, innermost first, as React keeps them. */
function namesOf(el: Element): string[] {
  // Text set as HTML (a turn's markdown, a highlighted file) has no record of its own: climb to the
  // nearest element React drew.
  let at: Element | null = el;
  let key: string | undefined;
  while (at && !(key = Object.keys(at).find((k) => k.startsWith("__reactFiber$")))) at = at.parentElement;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let f: any = at && key ? (at as any)[key] : null;
  const out: string[] = [];
  while (f) {
    const t = f.type;
    const n =
      typeof t === "function"
        ? t.displayName || t.name
        : t && typeof t === "object"
          ? t.displayName || t.render?.name || t.type?.name
          : null;
    if (n) out.push(n);
    for (const d of f._debugInfo ?? []) if (d && typeof d.name === "string") out.push(d.name);
    f = f.return;
  }
  return out;
}

export function Inspect({ onOpen }: { onOpen: (path: string, line?: number) => void }) {
  const [on, setOn] = useState(false);
  const [hover, setHover] = useState<Pick | null>(null);
  const [pinned, setPinned] = useState<Pick | null>(null);
  const index = useRef<Record<string, Declared[]> | null>(null);

  const read = useCallback((el: Element): Pick => {
    const idx = index.current ?? {};
    const names = namesOf(el);
    const seen = new Set<string>();
    const components: Found[] = [];
    for (const n of names) {
      if (seen.has(n) || !idx[n]) continue;
      seen.add(n);
      components.push({ name: n, at: idx[n] });
    }
    const turn = el.closest<HTMLElement>("[data-made='turn']");
    const makers = turn
      ? turnMakers(turn.dataset.teach ?? "", Number(turn.dataset.turn ?? 0), turn.dataset.questions ?? "", turn.classList.contains("learner") ? "learner" : "tutor", !!turn.dataset.idea)
      : [];
    return { box: el.getBoundingClientRect(), components: components.slice(0, 6), makers, nameless: names.length === 0 };
  }, []);

  const stop = useCallback(() => {
    setOn(false);
    setHover(null);
    setPinned(null);
  }, []);

  useEffect(() => {
    const flip = () => setOn((o) => !o);
    const key = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === "i" || e.key === "I" || e.code === "KeyI")) {
        e.preventDefault();
        flip();
      } else if (e.key === "Escape") stop();
    };
    window.addEventListener(INSPECT, flip);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener(INSPECT, flip);
      window.removeEventListener("keydown", key);
    };
  }, [stop]);

  useEffect(() => {
    if (!on) return;
    if (!index.current) {
      void fetch("/api/machine/components", { cache: "no-store" })
        .then((r) => r.json())
        .then((d: { components?: Record<string, Declared[]> }) => {
          index.current = d.components ?? {};
        })
        .catch(() => {
          index.current = {};
        });
    }
    const inRoom = (t: EventTarget | null) => (t instanceof Element && t.closest(".mc-room") && !t.closest(".mc-inspect") ? t : null);
    const move = (e: PointerEvent) => {
      if (pinned) return;
      const el = inRoom(e.target);
      setHover(el ? read(el) : null);
    };
    const click = (e: MouseEvent) => {
      if ((e.target as Element | null)?.closest?.(".mc-inspect")) return;
      const el = inRoom(e.target);
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      setPinned(read(el));
    };
    document.addEventListener("pointermove", move, true);
    document.addEventListener("click", click, true);
    document.documentElement.classList.add("mc-inspecting");
    return () => {
      document.removeEventListener("pointermove", move, true);
      document.removeEventListener("click", click, true);
      document.documentElement.classList.remove("mc-inspecting");
    };
  }, [on, pinned, read]);

  if (!on) return null;
  const shown = pinned ?? hover;
  const open = (file: string, line?: number) => {
    onOpen(file, line);
    stop();
  };

  return (
    <div className="mc-inspect">
      <div className="mc-insp-bar">
        <b>Inspect</b> {pinned ? "everything that made this part; open one, or Esc" : "point at any part of the page; click to see what made it"}
        <button type="button" onClick={stop}>
          Done <span className="key">Esc</span>
        </button>
      </div>
      {shown && (
        <div
          className={pinned ? "mc-insp-box pinned" : "mc-insp-box"}
          style={{ left: shown.box.left, top: shown.box.top, width: shown.box.width, height: shown.box.height }}
        />
      )}
      {hover && !pinned && (
        <div className="mc-insp-tag" style={{ left: Math.max(4, hover.box.left), top: hover.box.top > 30 ? hover.box.top - 26 : hover.box.bottom + 4 }}>
          {hover.components[0] ? (
            <>
              <b>{hover.components[0].name}</b> {hover.components[0].at[0].file.replace(/^apps\/web\/src\//, "")}
            </>
          ) : hover.nameless ? (
            "names are kept only by the dev server"
          ) : (
            "drawn by the framework"
          )}
          {hover.makers.length > 0 && <i> · and {hover.makers.filter((m) => m.carries === "prompt").length} prompts</i>}
        </div>
      )}
      {pinned && (
        <div className="mc-insp-card" style={{ left: Math.min(window.innerWidth - 440, Math.max(8, pinned.box.left)), top: pinned.box.bottom + 8 + window.innerHeight * 0.6 < window.innerHeight ? pinned.box.bottom + 8 : Math.max(8, Math.min(pinned.box.top, window.innerHeight * 0.4) - 8) }}>
          {pinned.makers.length > 0 && (
            <>
              <h3>Written by</h3>
              <ul>
                {pinned.makers.map((m) => (
                  <li key={m.file}>
                    <button type="button" onClick={() => open(m.file)}>
                      <i className={m.carries === "prompt" ? "pp" : "pc"} />
                      <b>{m.file.split("/").pop()}</b>
                      <span>{m.why}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <button
            type="button"
            className="aim"
            onClick={() => {
              const files = [...pinned.makers.filter((m) => m.carries === "prompt").map((m) => m.file), ...pinned.components.slice(0, 2).map((c) => c.at[0].file)];
              window.dispatchEvent(new CustomEvent(AIM, { detail: files }));
              stop();
            }}
          >
            Aim a change here
          </button>
          <h3>Drawn by</h3>
          {pinned.components.length === 0 ? (
            <p>{pinned.nameless ? "React keeps component names only under the dev server (npm run dev)." : "No component of the app's own: the framework drew this."}</p>
          ) : (
            <ul>
              {pinned.components.map((c) => (
                <li key={c.name} className="with-circ">
                  <button
                    type="button"
                    className="circ"
                    title="Show in the circuit: what it depends on and what depends on it"
                    onClick={() => {
                      window.dispatchEvent(new CustomEvent(SHOW_CIRCUIT, { detail: c.at[0].file }));
                      stop();
                    }}
                  >
                    circuit
                  </button>
                  <button type="button" onClick={() => open(c.at[0].file, c.at[0].line)}>
                    <i className="pc" />
                    <b>{c.name}</b>
                    <span>
                      {c.at[0].file.replace(/^apps\/web\/src\//, "")}:{c.at[0].line}
                      {c.at.length > 1 ? ` and ${c.at.length - 1} more` : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
