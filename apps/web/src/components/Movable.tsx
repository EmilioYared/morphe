"use client";

/**
 * A panel that sits in its place until you drag it somewhere else.
 *
 * Drag the header to move it, drag the corner to resize it, and "Put back"
 * returns it to its place. Where it was left is remembered in this browser. The
 * arrow keys on the grip do the same as dragging, with Shift to resize. On a
 * narrow screen there is nowhere to move it to, so it stays in the column.
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { clamp, parsePlaced, type Placed } from "@/lib/movable";

const KEY_STEP = 24;
const DRAG_FROM = 4;
/** The last panel touched sits on top of the other. */
let topmost = 30;

export function Movable({
  id,
  title,
  className = "",
  actions,
  children,
  docked = false,
}: {
  /** Kept in its place, never floating (inside Morphe's panel): a position remembered from an
   *  old drag would put it outside the panel, out of sight. */
  docked?: boolean;
  /** Where its position is remembered. */
  id: string;
  title: string;
  className?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const box = useRef<HTMLElement>(null);
  const [placed, setPlaced] = useState<Placed | null>(null);
  const [wide, setWide] = useState(false);
  const storeKey = `ke.panel.${id}`;

  /**
   * The window in the panel's own pixels. A page drawn larger with CSS zoom measures the pointer
   * and the screen in the screen's pixels but places the panel in its own, so both are divided by
   * the zoom; and an app's bar (`data-app-bar`) is kept clear, so the header can always be grabbed.
   */
  const view = useCallback(() => {
    const z =
      (box.current as (HTMLElement & { currentCSSZoom?: number }) | null)
        ?.currentCSSZoom || 1;
    const bar =
      document.querySelector("[data-app-bar]")?.getBoundingClientRect()
        .bottom ?? 0;
    return {
      z,
      w: window.innerWidth / z,
      h: window.innerHeight / z,
      top: bar / z,
    };
  }, []);

  const place = useCallback(
    (next: Placed | null) => {
      const v = view();
      const fitted = next && clamp(next, v.w, v.h, v.top);
      setPlaced(fitted);
      try {
        if (fitted) localStorage.setItem(storeKey, JSON.stringify(fitted));
        else localStorage.removeItem(storeKey);
      } catch {
        /* Not remembered, then. It still moves. */
      }
    },
    [storeKey, view],
  );

  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(storeKey);
    } catch {
      /* It starts in its place. */
    }
    const found = parsePlaced(stored);
    if (found) {
      const v = view();
      setPlaced(clamp(found, v.w, v.h, v.top));
    }

    const media = window.matchMedia("(min-width: 900px)");
    const read = () => setWide(media.matches);
    read();
    media.addEventListener("change", read);
    return () => media.removeEventListener("change", read);
  }, [storeKey, view]);

  // A smaller window must not strand a panel off its edge.
  useEffect(() => {
    const refit = () => {
      const v = view();
      setPlaced((p) => p && clamp(p, v.w, v.h, v.top));
    };
    window.addEventListener("resize", refit);
    return () => window.removeEventListener("resize", refit);
  }, [view]);

  /** Where it is now, whether or not it has been moved yet. */
  const here = (): Placed | null => {
    if (placed) return placed;
    const r = box.current?.getBoundingClientRect();
    const { z } = view();
    return r ? { x: r.left / z, y: r.top / z, w: r.width / z, h: null } : null;
  };

  /** Follow the pointer until it lets go. */
  const follow = (
    e: React.PointerEvent,
    apply: (start: Placed, dx: number, dy: number) => Placed,
  ) => {
    const start = here();
    if (!start || !wide) return;
    if (box.current) box.current.style.zIndex = String(++topmost);
    const { clientX: fromX, clientY: fromY } = e;
    let moving = false;
    const move = (m: PointerEvent) => {
      const { z } = view();
      const dx = (m.clientX - fromX) / z;
      const dy = (m.clientY - fromY) / z;
      if (!moving && Math.hypot(dx, dy) < DRAG_FROM) return;
      moving = true;
      place(apply(start, dx, dy));
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  };

  const floating = !docked && wide && placed !== null;

  return (
    <section
      ref={box}
      aria-label={title}
      className={`mv ${className}${floating ? " floating" : ""}`}
      style={
        floating
          ? {
              left: placed.x,
              top: placed.y,
              width: placed.w,
              height: placed.h ?? undefined,
            }
          : undefined
      }
    >
      <header
        className="mv-head"
        onPointerDown={(e) => {
          if ((e.target as Element).closest("select, a, input, .mv-do")) return;
          follow(e, (s, dx, dy) => ({ ...s, x: s.x + dx, y: s.y + dy }));
        }}
      >
        {wide && (
          <button
            type="button"
            className="mv-grip"
            aria-label={`Move ${title}. Arrow keys move it, Shift and arrow keys resize it.`}
            title="Drag to move"
            onKeyDown={(e) => {
              const d = {
                ArrowLeft: [-1, 0],
                ArrowRight: [1, 0],
                ArrowUp: [0, -1],
                ArrowDown: [0, 1],
              }[e.key];
              const s = here();
              const height = box.current?.getBoundingClientRect().height ?? 0;
              if (!d || !s) return;
              e.preventDefault();
              place(
                e.shiftKey
                  ? {
                      ...s,
                      w: s.w + d[0] * KEY_STEP,
                      h: (s.h ?? height) + d[1] * KEY_STEP,
                    }
                  : {
                      ...s,
                      x: s.x + d[0] * KEY_STEP,
                      y: s.y + d[1] * KEY_STEP,
                    },
              );
            }}
          />
        )}
        <h3>{title}</h3>
        <span className="mv-actions">
          {actions}
          {floating && (
            <button
              type="button"
              className="tap mv-do"
              onClick={() => place(null)}
            >
              Put back
            </button>
          )}
        </span>
      </header>
      <div className="mv-body">{children}</div>
      {floating && (
        <span
          className="mv-grow"
          aria-hidden="true"
          title="Drag to resize"
          onPointerDown={(e) => {
            const height = box.current?.getBoundingClientRect().height ?? 0;
            follow(e, (s, dx, dy) => ({
              ...s,
              w: s.w + dx,
              h: (s.h ?? height) + dy,
            }));
          }}
        />
      )}
    </section>
  );
}
