"use client";

/**
 * A correspondence as two bodies in four dimensions (`lib/polytopes.ts`): the run's structure in the
 * hot phosphor, the other in the choosing one, turning slowly in four dimensions while their
 * shadows close as far as Lean let them. Proved, they are one body (or meet as their kind says);
 * stated, the other flickers, as what is admitted rather than shown; refused, both are dashed; an
 * analogy is drawn loose and never closes.
 *
 * The large one turns while it is on screen; the small ones in the list are one still frame each.
 * A few dozen lines a frame on a 2D canvas: no worker is needed. Reduced motion shows a still frame.
 */
import { useEffect, useRef } from "react";

import { pairFor, shadow, type PairKind, type Placed } from "@/lib/polytopes";

type Status = "proved" | "stated" | "refused" | "analogy";

function draw(
  c: CanvasRenderingContext2D,
  w: number,
  h: number,
  pair: [Placed, Placed],
  t: number,
  status: Status,
  colours: [string, string],
  scale: number,
  big: boolean,
) {
  c.globalCompositeOperation = "source-over";
  c.clearRect(0, 0, w, h);
  c.globalCompositeOperation = "lighter";
  const loose = status === "refused" || status === "analogy";
  pair.forEach((p, i) => {
    const pts = shadow(p, t).map(([x, y, near]) => [w / 2 + x * scale, h / 2 + y * scale, near] as const);
    // What is only stated flickers, as the static does: there, but not shown.
    const flick = i === 1 && status === "stated" ? 0.55 + 0.35 * Math.abs(Math.sin(t * 7.3) * Math.sin(t * 2.9)) : 1;
    const dim = status === "analogy" ? 0.6 : 1;
    c.strokeStyle = colours[i];
    c.fillStyle = colours[i];
    c.setLineDash(loose ? (big ? [6, 5] : [2, 2]) : []);
    for (const pass of big ? [0, 1] : [1]) {
      c.lineWidth = pass === 0 ? 4 : big ? 1.3 : 0.9;
      for (const [a, b] of p.body.edges) {
        const [x1, y1, n1] = pts[a];
        const [x2, y2, n2] = pts[b];
        // Nearer edges are brighter: the depth reads without shading.
        c.globalAlpha = (pass === 0 ? 0.14 : 0.35 + 0.6 * ((n1 + n2) / 2)) * flick * dim;
        c.beginPath();
        c.moveTo(x1, y1);
        c.lineTo(x2, y2);
        c.stroke();
      }
    }
    if (big) {
      c.setLineDash([]);
      for (const [x, y, n] of pts) {
        c.globalAlpha = (0.4 + 0.6 * n) * flick * dim;
        c.beginPath();
        c.arc(x, y, Math.max(0.5, 1.6 + 1.4 * n), 0, Math.PI * 2);
        c.fill();
      }
    }
  });
  c.globalAlpha = 1;
}

/** How large to draw so both bodies fit at every angle and every reach, found once by sampling. */
function fit(kind: PairKind, w: number, h: number): number {
  let mx = 0.1;
  let my = 0.1;
  for (const r of [0, 0.5, 1])
    for (let t = 0; t < 40; t += 1.7)
      for (const p of pairFor(kind, r))
        for (const [x, y] of shadow(p, t)) {
          mx = Math.max(mx, Math.abs(x));
          my = Math.max(my, Math.abs(y));
        }
  return Math.min((w * 0.46) / mx, (h * 0.44) / my);
}

export function Shadows({
  kind,
  status,
  reach,
  big = false,
  label,
}: {
  kind: PairKind;
  status: Status;
  reach: number;
  big?: boolean;
  label?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const w = big ? 420 : 64;
  const h = big ? 240 : 34;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const c = canvas.getContext("2d");
    if (!c) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const css = getComputedStyle(canvas);
    const colours: [string, string] = [
      css.getPropertyValue("--p-hot").trim() || "#ffe83c",
      css.getPropertyValue("--p-choose").trim() || "#32f0ff",
    ];
    const scale = fit(kind, w, h);
    const still = !big || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still) {
      draw(c, w, h, pairFor(kind, reach), 2.2, status, colours, scale, big);
      return;
    }
    // The bodies close over the first second, then keep turning; nothing is drawn off screen.
    let raf = 0;
    let shown = true;
    const t0 = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (!shown || document.hidden) return;
      const s = (now - t0) / 1000;
      const k = Math.min(1, s / 1.1);
      const r = reach * (1 - (1 - k) ** 3);
      draw(c, w, h, pairFor(kind, r), 2.2 + s * 0.6, status, colours, scale, big);
    };
    raf = requestAnimationFrame(tick);
    const seen = new IntersectionObserver(([e]) => (shown = e.isIntersecting));
    seen.observe(canvas);
    return () => {
      cancelAnimationFrame(raf);
      seen.disconnect();
    };
  }, [kind, status, reach, big, w, h]);

  return (
    <canvas
      ref={ref}
      className={`fb-cr-pair fb-cr-shadows is-${status}${big ? " is-big" : ""}`}
      style={{ width: w, height: h }}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}
