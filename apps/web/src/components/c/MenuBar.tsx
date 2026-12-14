"use client";

/**
 * A 3.1 menu bar: a word opens a list beneath it. Clicking elsewhere or Escape
 * closes it; with one open, pointing at another word opens that one instead.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

export interface MenuItem {
  label: string;
  href?: string;
  /** For a link that leaves frontend C. */
  external?: boolean;
  onPick?: () => void;
  disabled?: boolean;
  sep?: boolean;
}

export function MenuBar({ menus }: { menus: { label: string; items: MenuItem[] }[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open === null) return;
    const away = (e: PointerEvent) => {
      if (!bar.current?.contains(e.target as Node)) setOpen(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div className="cm" ref={bar} role="menubar">
      {menus.map((m, i) => (
        <div key={m.label} className="cm-top">
          <button
            type="button"
            role="menuitem"
            aria-haspopup="true"
            aria-expanded={open === i}
            className="cm-word"
            onClick={() => setOpen(open === i ? null : i)}
            onPointerEnter={() => open !== null && setOpen(i)}
          >
            <u>{m.label[0]}</u>
            {m.label.slice(1)}
          </button>
          {open === i && (
            <div className="cm-list" role="menu">
              {m.items.map((it, j) =>
                it.sep ? (
                  <hr key={j} />
                ) : it.href && !it.disabled ? (
                  it.external ? (
                    <a key={j} href={it.href} role="menuitem" data-a="" onClick={() => setOpen(null)}>
                      {it.label}
                    </a>
                  ) : (
                    <Link key={j} href={it.href} role="menuitem" onClick={() => setOpen(null)}>
                      {it.label}
                    </Link>
                  )
                ) : (
                  <button
                    key={j}
                    type="button"
                    role="menuitem"
                    disabled={it.disabled}
                    onClick={() => {
                      setOpen(null);
                      it.onPick?.();
                    }}
                  >
                    {it.label}
                  </button>
                ),
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
