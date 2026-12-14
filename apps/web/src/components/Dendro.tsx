"use client";

import { useEffect, useRef, useState } from "react";

import { dendrogram, type Limb } from "@/lib/dendro";

/**
 * The cut, drawn as a tree that draws itself once.
 *
 * One reveal on arrival and then stillness. The bars below it are the
 * measurements; this is the shape, and a shape that keeps moving while you
 * read the measurements is competing with them.
 *
 * Sub-chapters appear as ticks along a chapter's limb rather than as
 * branches of their own -- 651 of them in three hundred pixels is a smear.
 * The density is the same thing the bars say, which is why it reads as the
 * same picture seen from the side.
 *
 * The accent is spent on one thing: a chapter that had to be cut carries the
 * split's own red and blue, displaced a pixel either way, exactly as the
 * field bands its cells. Front and back matter is drawn in ink.
 */
export function Dendro({
  chapters,
  height = 150,
}: {
  chapters: {
    /** The chapter's number, written under its branch. */
    index?: number;
    title: string;
    words: number;
    role: "front" | "body" | "back";
    units: string[];
    sections: { title: string | null }[];
  }[];
  height?: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [w, setW] = useState(0);
  const still = useRef(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const c = canvas.current;
    if (!c || w <= 0) return;

    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Never below 1: `min(2, dpr)` alone makes the backing store smaller
    // than the box it is displayed in whenever the window is zoomed out,
    // where devicePixelRatio drops under one -- 0.625 at a step out, which
    // throws away a third of the resolution of something drawn to be read.
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    c.width = Math.ceil(w * dpr);
    c.height = Math.ceil(height * dpr);
    c.style.width = `${w}px`;
    c.style.height = `${height}px`;

    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    const tree = dendrogram(chapters, w, height);
    const ink = getComputedStyle(c).getPropertyValue("--text-2").trim() || "#a6a49e";
    const dim = getComputedStyle(c).getPropertyValue("--text-3").trim() || "#8e8d88";
    // Where a limb stands along the book, in hard steps.
    const stops = ["orange", "rose", "violet", "blue", "cyan", "green"].map((n) =>
      getComputedStyle(c).getPropertyValue(`--d-${n}`).trim(),
    );
    const tint = (x: number) =>
      stops[Math.min(stops.length - 1, Math.floor((x / Math.max(w, 1)) * stops.length))];

    const limb = (l: Limb, show: number) => {
      // Each limb grows from its own start, and only once the reveal has
      // reached it. `at` is staggered by generation, so the tree extends
      // outward rather than every line thickening at once.
      const t = Math.max(0, Math.min(1, (show - l.at) / 0.22));
      if (t <= 0) return;
      const x1 = l.x0 + (l.x1 - l.x0) * t;
      const y1 = l.y0 + (l.y1 - l.y0) * t;

      ctx.lineWidth = l.depth === 0 ? 1.5 : 1;
      // Front and back matter is recorded whole and never taught from, so it
      // is drawn as the aside it is rather than as part of the argument.
      ctx.globalAlpha = l.aside ? 0.35 : 1;
      ctx.strokeStyle = l.depth === 0 ? ink : l.aside ? dim : tint(l.x0);

      ctx.beginPath();
      ctx.moveTo(l.x0, l.y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();

      // Sub-chapter ticks, across a chapter's bar. Only where there is room:
      // a tick every half pixel is a solid line that says nothing.
      if (l.depth === 1 && l.y0 === l.y1 && l.sections > 1) {
        const width = l.x1 - l.x0;
        const gap = width / l.sections;
        if (gap >= 2.5) {
          const run = x1 - l.x0;
          ctx.globalAlpha = 0.4;
          ctx.beginPath();
          for (let s = 1; s < l.sections; s++) {
            const x = l.x0 + gap * s;
            if (x > l.x0 + run) break;
            ctx.moveTo(x, l.y0 - 2);
            ctx.lineTo(x, l.y0 + 2);
          }
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    };

    const frame = (show: number) => {
      ctx.clearRect(0, 0, w, height);
      for (const l of tree.limbs) limb(l, show);
    };

    if (calm || still.current) {
      frame(1);
      return;
    }

    // 1100ms, once. Long enough to read as growth, short enough that nobody
    // waits for it before reading the numbers underneath.
    const SPAN = 1100;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / SPAN);
      // Eased out: a branch arriving at constant speed reads as a wipe.
      frame(1 - (1 - p) ** 3);
      if (p < 1) raf = requestAnimationFrame(tick);
      else still.current = true;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [chapters, w, height]);

  // The branches are spaced by how many units each chapter became (`lib/dendro.ts`), so a row of
  // labels weighted the same way sits under its own branch.
  const live = chapters.filter((c) => c.units.length > 0);
  return (
    <div className="dendro" ref={box}>
      <canvas ref={canvas} aria-hidden="true" />
      <div className="dendro-labels" aria-hidden="true">
        {live.map((c, i) => (
          <span
            key={i}
            className={c.role !== "body" ? "dl-aside" : c.units.length > 1 ? "dl-split" : ""}
            style={{ flex: `${c.units.length} 1 0` }}
            title={`${c.title}: ${c.units.length} ${c.units.length === 1 ? "unit" : "units"}, ${c.words.toLocaleString()} words`}
          >
            {c.index ?? i + 1}
          </span>
        ))}
      </div>
    </div>
  );
}
