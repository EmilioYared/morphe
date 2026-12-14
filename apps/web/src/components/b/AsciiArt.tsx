"use client";

/**
 * A piece of ascii-magic-art (https://github.com/kailashsr38/ascii-magic-art, MIT; the pieces
 * used are copied in `src/vendor/ascii-magic-art` with their licence), played in MORPHE's own
 * light: the piece's letters only, white where red, green and blue meet, with the tube's red and
 * blue fringe. It plays at the piece's own frame rate while on screen, and holds a still frame
 * when motion is reduced.
 */
import { useEffect, useRef } from "react";

type Draw = (t: number) => string | { text: string; color: string };

export interface Piece {
  meta: {
    slug: string;
    name: string;
    cols: number;
    rows: number;
    fps: number;
    palette?: Record<string, string>;
  };
  create: () => Draw;
}

export function AsciiArt({
  piece,
  size = 10,
  label,
  className = "",
  colour = false,
}: {
  piece: Piece;
  /** Font size of a cell, in pixels. */
  size?: number;
  /** What it shows, for those who cannot see it. */
  label: string;
  className?: string;
  /** In the piece's own colours, for a piece whose shape is in its colours; else one light. */
  colour?: boolean;
}) {
  const pre = useRef<HTMLPreElement>(null);

  useEffect(() => {
    const el = pre.current;
    if (!el) return;
    const draw = piece.create();
    const pal = piece.meta.palette ?? {};
    const esc = (c: string) =>
      c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === "&" ? "&amp;" : c;
    /** A frame drawn into the element: its letters, and with `colour` each run in its colour. */
    const show = (t: number) => {
      const f = draw(t);
      if (typeof f === "string" || !colour) {
        el.textContent = typeof f === "string" ? f : f.text;
        return;
      }
      const lines = f.text.split("\n");
      const keys = f.color.split("\n");
      let html = "";
      lines.forEach((line, y) => {
        const row = keys[y] ?? "";
        let run = "";
        let key = row[0] ?? " ";
        const flush = () => {
          if (!run) return;
          const hex = key !== " " ? pal[key] : undefined;
          html += hex ? `<span style="color:${hex}">${run}</span>` : run;
          run = "";
        };
        for (let x = 0; x < line.length; x++) {
          const k = row[x] ?? " ";
          if (k !== key) {
            flush();
            key = k;
          }
          run += esc(line[x]);
        }
        flush();
        if (y < lines.length - 1) html += "\n";
      });
      el.innerHTML = html;
    };
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still) {
      show(2);
      return;
    }
    let visible = true;
    let raf = 0;
    let last = 0;
    const t0 = performance.now();
    const step = 1000 / piece.meta.fps;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (!visible || document.hidden || now - last < step) return;
      last = now;
      show((now - t0) / 1000);
    };
    show(0);
    raf = requestAnimationFrame(tick);
    const seen = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
    });
    seen.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      seen.disconnect();
    };
  }, [piece, colour]);

  return (
    <pre
      ref={pre}
      className={`fb-ascii${colour ? " colour" : ""} ${className}`}
      role="img"
      aria-label={label}
      style={{
        fontSize: size,
        width: `${piece.meta.cols}ch`,
        height: `${piece.meta.rows * 1.15}em`,
      }}
    />
  );
}
