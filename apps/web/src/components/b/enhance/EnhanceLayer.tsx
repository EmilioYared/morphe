"use client";

/**
 * The ENHANCE layer, once for the whole site: it reads ENHANCE from the keys, finds the enhanceable
 * thing under the pointer (`data-enhance`) and tells it its next level. Keys are read by where they
 * are on the keyboard (`KeyE`...), so the word types the same on any layout and in either case; and
 * while the pointer is over something enhanceable, letters go to the word and to nothing else, so
 * no page's one-letter shortcut fires. Typed over nothing enhanceable, the word says so. While it
 * is being typed, the letters show by the pointer, as on a terminal. Esc puts everything back; so does moving well away from a picture enhanced in place. Each different thing
 * enhanced is counted, in this browser only (`fb.enhance.found`); How it works mentions the count
 * once there is one.
 */
import { useEffect, useRef, useState } from "react";

import { ENHANCE_EVENT, ENHANCE_STALE } from "@/components/b/enhance/Enhanceable";
import { MAX_LEVEL, typeKey, WORD, type Typed } from "@/lib/enhance";

export const FOUND_KEY = "fb.enhance.found";

const typing = (e: KeyboardEvent) => Boolean((e.target instanceof Element ? e.target : null)?.closest("input, textarea, select, [contenteditable='true']"));

function tell(el: Element, level: number) {
  el.setAttribute("data-enhance-level", String(level));
  el.dispatchEvent(new CustomEvent(ENHANCE_EVENT, { detail: level }));
}

export function EnhanceLayer() {
  const pointer = useRef({ x: -1, y: -1 });
  const typed = useRef<Typed>({ text: "", at: 0 });
  const [echo, setEcho] = useState<{ text: string; x: number; y: number; note?: string } | null>(null);

  useEffect(() => {
    const move = (e: PointerEvent) => {
      pointer.current = { x: e.clientX, y: e.clientY };
      // Moving well away from a picture enhanced in place puts it back (not one that renders itself,
      // such as the prism, marked sticky: it stays until Esc or a press).
      for (const el of document.querySelectorAll("[data-enhance-level='1']:not([data-enhance-sticky])")) {
        const r = el.getBoundingClientRect();
        const far = 140;
        if (e.clientX < r.left - far || e.clientX > r.right + far || e.clientY < r.top - far || e.clientY > r.bottom + far) tell(el, 0);
      }
    };
    const open = () => document.querySelector("[data-enhance-level]:not([data-enhance-level='0'])");
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        const shown = document.querySelectorAll("[data-enhance-level]:not([data-enhance-level='0'])");
        typed.current = { text: "", at: 0 };
        setEcho(null);
        if (!shown.length) return;
        for (const el of shown) tell(el, 0);
        // This Esc closed the enhancement and is spent: the site's own Esc (back to the first
        // channel) must not act on it too.
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const letter = /^Key([A-Z])$/.exec(e.code)?.[1];
      if (!letter) return;
      const { x, y } = pointer.current;
      const over = (x >= 0 ? document.elementFromPoint(x, y)?.closest("[data-enhance]") : null) ?? (open() ? open() : null);
      const inBox = typing(e);
      // In a text box, a word typed is the box's, unless the pointer is on a picture: then the
      // letters still reach the box, and the word still enhances the picture.
      if (inBox && !over) return;
      const { typed: next, done } = typeKey(typed.current, letter, performance.now());
      typed.current = next;
      // Over a picture, and not in a box, a letter that carries the word on is the word's alone, so
      // no page shortcut fires on it; any other letter (f, g, /...) reaches the page as always.
      if (over && !inBox && (done || next.text.length > 0)) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (!done) {
        setEcho(next.text.length > (over ? 0 : 2) ? { text: next.text, x, y } : null);
        return;
      }
      if (!over) {
        setEcho({ text: "", x, y, note: "point at a picture, then type it" });
        return;
      }
      setEcho(null);
      const level = Math.min(MAX_LEVEL, Number(over.getAttribute("data-enhance-level") ?? 0) + 1);
      tell(over, level);
      try {
        const found = new Set<string>(JSON.parse(localStorage.getItem(FOUND_KEY) ?? "[]"));
        found.add(over.getAttribute("data-enhance") ?? "");
        localStorage.setItem(FOUND_KEY, JSON.stringify([...found]));
      } catch {
        /* Not counted. */
      }
    };
    const stale = () => setEcho({ text: "", x: pointer.current.x, y: pointer.current.y, note: "MORPHE was updated: reload the page to enhance" });
    window.addEventListener(ENHANCE_STALE, stale);
    window.addEventListener("pointermove", move, { passive: true });
    // Captured, before the page's own shortcuts see the letter.
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener(ENHANCE_STALE, stale);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("keydown", key, true);
    };
  }, []);

  useEffect(() => {
    if (!echo) return;
    const t = window.setTimeout(() => setEcho(null), 2000);
    return () => window.clearTimeout(t);
  }, [echo]);

  if (!echo || echo.x < 0) return null;
  return (
    <div className="fb-enh-echo" style={{ left: echo.x + 14, top: echo.y + 16 }} aria-hidden="true">
      {echo.note ? (
        <>
          {WORD} <span>{echo.note}</span>
        </>
      ) : (
        <>
          {echo.text}
          <span>{WORD.slice(echo.text.length).replace(/./g, "_")}</span>
        </>
      )}
    </div>
  );
}
