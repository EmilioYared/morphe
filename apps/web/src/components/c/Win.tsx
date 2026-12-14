"use client";

/**
 * A window, as Dreamware 3.1 draws one: a system-menu box, a title bar that is
 * navy when it has focus, minimise and maximise arrows, an optional menu bar,
 * the body, and a status bar.
 *
 * Maximised it fills the desktop; restored it floats, can be dragged by its
 * title and resized by its right edge, bottom edge or corner. Which one, where
 * and how big are remembered per window. Minimise and the system box's
 * Close both go where `away` says, the desktop by default, because a window
 * here is a page and minimising a page means going back to where it came from.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

export function Win({
  id,
  title,
  menu,
  status,
  away = "/",
  maximised = true,
  size = { w: 720, h: 520 },
  className = "",
  dialog,
  children,
}: {
  /** Remembers this window's maximised state and position. */
  id: string;
  title: string;
  menu?: ReactNode;
  status?: ReactNode;
  away?: string;
  maximised?: boolean;
  size?: { w: number; h: number };
  className?: string;
  /** A dialog box: no minimise or maximise, and the system box closes it. */
  dialog?: () => void;
  children: ReactNode;
}) {
  const router = useRouter();
  const [max, setMax] = useState(maximised);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const [sys, setSys] = useState(false);
  const [dim, setDim] = useState<{ w: number; h: number } | null>(null);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const resize = useRef<{ edge: "e" | "s" | "se"; x0: number; y0: number; w0: number; h0: number; left: number; top: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const now = useRef({ max, at, dim });
  now.current = { max, at, dim };
  // A message box sizes to what it says; every other window can be resized.
  const resizable = !max && (!dialog || className.includes("cw-acc"));

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(`cw.${id}`) ?? "null");
      if (saved && typeof saved.max === "boolean") setMax(saved.max);
      if (saved?.at) setAt(saved.at);
      if (saved?.dim) setDim(saved.dim);
    } catch {
      /* Defaults, then. */
    }
  }, [id]);

  const keep = (patch: Partial<{ max: boolean; at: { x: number; y: number } | null; dim: { w: number; h: number } | null }>) => {
    try {
      localStorage.setItem(`cw.${id}`, JSON.stringify({ ...now.current, ...patch }));
    } catch {
      /* Not remembered. */
    }
  };

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const rs = resize.current;
      if (rs) {
        const w = rs.edge === "s" ? rs.w0 : Math.max(300, Math.min(window.innerWidth - rs.left - 6, rs.w0 + e.clientX - rs.x0));
        const h = rs.edge === "e" ? rs.h0 : Math.max(180, Math.min(window.innerHeight - rs.top - 6, rs.h0 + e.clientY - rs.y0));
        const next = { w: Math.round(w), h: Math.round(h) };
        now.current.dim = next;
        setDim(next);
        return;
      }
      if (!drag.current) return;
      const x = Math.max(0, Math.min(window.innerWidth - 120, e.clientX - drag.current.dx));
      const y = Math.max(0, Math.min(window.innerHeight - 60, e.clientY - drag.current.dy));
      now.current.at = { x, y };
      setAt({ x, y });
    };
    const up = () => {
      if (resize.current) {
        resize.current = null;
        document.body.classList.remove("c-resizing");
        keep({ max: false });
        return;
      }
      if (!drag.current) return;
      drag.current = null;
      keep({ max: false });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    // `keep` only writes storage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!sys) return;
    const close = (e: PointerEvent) => {
      if (!(e.target as Element).closest(".cw-sysmenu, .cw-sys")) setSys(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setSys(false);
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [sys]);

  const toggle = () => {
    const next = !max;
    setMax(next);
    keep({ max: next });
  };

  const grab = (edge: "e" | "s" | "se") => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const r = box.current!.getBoundingClientRect();
    // Pin the window where it is, so growing it does not move it.
    const pinned = { x: Math.round(r.left), y: Math.round(r.top) };
    now.current.at = pinned;
    setAt(pinned);
    resize.current = { edge, x0: e.clientX, y0: e.clientY, w0: r.width, h0: r.height, left: r.left, top: r.top };
    document.body.classList.add("c-resizing");
  };

  const style: CSSProperties | undefined = max
    ? undefined
    : {
        left: at?.x ?? `max(12px, calc(50% - ${size.w / 2}px))`,
        top: at?.y ?? 28,
        width: dim ? dim.w : `min(${size.w}px, calc(100% - 24px))`,
        height: dim ? dim.h : `min(${size.h}px, calc(100% - 40px))`,
      };

  return (
    <section
      ref={box}
      className={`cw${max ? " max" : ""}${dialog ? " cw-dialog" : ""} ${className}`}
      style={style}
      aria-label={title}
    >
      <header
        className="cw-title"
        onDoubleClick={dialog ? undefined : toggle}
        onPointerDown={(e) => {
          if (max || (e.target as Element).closest("button")) return;
          const r = box.current!.getBoundingClientRect();
          drag.current = { dx: e.clientX - r.left, dy: e.clientY - r.top };
        }}
      >
        <button
          type="button"
          className="cw-sys"
          aria-label={dialog ? "Close" : "Window menu"}
          aria-expanded={dialog ? undefined : sys}
          onClick={() => (dialog ? dialog() : setSys((o) => !o))}
        >
          <i />
        </button>
        <h1 className="cw-name">{title}</h1>
        {!dialog && (
          <>
            <button type="button" className="cw-btn" aria-label="Minimise" onClick={() => router.push(away)}>
              <i className="down" />
            </button>
            <button
              type="button"
              className="cw-btn"
              aria-label={max ? "Restore" : "Maximise"}
              onClick={toggle}
            >
              <i className={max ? "both" : "up"} />
            </button>
          </>
        )}
        {sys && !dialog && (
          <div className="cw-sysmenu" role="menu">
            <button type="button" role="menuitem" onClick={() => { setSys(false); if (max) toggle(); }} disabled={!max}>
              <u>R</u>estore
            </button>
            <button type="button" role="menuitem" onClick={() => router.push(away)}>
              Mi<u>n</u>imise
            </button>
            <button type="button" role="menuitem" onClick={() => { setSys(false); if (!max) toggle(); }} disabled={max}>
              Ma<u>x</u>imise
            </button>
            <hr />
            <Link href={away} role="menuitem" onClick={() => setSys(false)}>
              <u>C</u>lose
            </Link>
          </div>
        )}
      </header>
      {menu && <nav className="cw-menu">{menu}</nav>}
      <div className="cw-body">{children}</div>
      {status && <footer className="cw-status">{status}</footer>}
      {resizable && (
        <>
          <span className="cw-grip e" aria-hidden="true" onPointerDown={grab("e")} />
          <span className="cw-grip s" aria-hidden="true" onPointerDown={grab("s")} />
          <span className="cw-grip se" aria-hidden="true" onPointerDown={grab("se")} title="Drag to resize" />
        </>
      )}
    </section>
  );
}

/** A dialog box's body: an icon, what it says, and its buttons. */
export function Dialog({
  icon = "i",
  children,
  buttons,
}: {
  icon?: "i" | "!" | "?";
  children: ReactNode;
  buttons?: ReactNode;
}) {
  return (
    <div className="cd">
      <div className="cd-row">
        <span className={`cd-icon cd-${icon === "!" ? "warn" : icon === "?" ? "ask" : "info"}`} aria-hidden="true">
          {icon}
        </span>
        <div className="cd-say">{children}</div>
      </div>
      {buttons && <div className="cd-buttons">{buttons}</div>}
    </div>
  );
}
