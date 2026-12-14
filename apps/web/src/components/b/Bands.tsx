"use client";

/**
 * A broken signal's bands: red, green and blue lines side by side, as a display lays its subpixels,
 * warped by a slow distortion and bent round a centre as light is round a black hole. They are
 * added as light adds, so where two cross they make the colour neither is (red and green, yellow;
 * green and blue, cyan; blue and red, magenta) and where all three meet, white.
 */
import { useEffect, useRef } from "react";

const CHANNELS = ["rgb(255,30,52)", "rgb(30,255,80)", "rgb(40,72,255)"];

/** Morphe's forms as how far the lens reaches at each angle round the centre, 1 for a circle. */
const REACH: ((a: number) => number)[] = [
  () => 1,
  (a) => 0.55 + 0.75 * Math.abs(Math.cos(a)),
  (a) => 0.7 + 0.5 * Math.cos(3 * a),
  (a) => 0.85 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))),
  (a) => 1 + 0.28 * Math.sin(5 * a),
];
const HOLD = 5;
const MORPH = 2.5;

/** The lens's reach at angle `a` and time `t`: each form held a while, then eased into the next. */
function reach(a: number, t: number): number {
  const step = HOLD + MORPH;
  const n = Math.floor(t / step);
  const f = (t % step) - HOLD;
  const x = f <= 0 ? 0 : Math.min(1, f / MORPH);
  const k = x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
  const from = REACH[n % REACH.length](a);
  const to = REACH[(n + 1) % REACH.length](a);
  return Math.max(0.35, from + (to - from) * k);
}

export function Bands({
  className = "",
  lens = true,
  gap = 15,
  morph = false,
  frozen = false,
}: {
  className?: string;
  lens?: boolean;
  gap?: number;
  /** The lens takes MORPHE's forms in turn (a hidden Morphe): the space round the centre swells
   *  as a circle, a figure-eight, a three-petalled rose, a rounded square, a wave. */
  morph?: boolean;
  /** Drawn once and held: the bands as a picture, not a film. */
  frozen?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const box = canvas.parentElement!;
    const ctx = canvas.getContext("2d")!;
    let w = 0;
    let h = 0;
    let dpr = 1;
    const size = () => {
      dpr = Math.max(1, Math.min(1.5, window.devicePixelRatio || 1));
      w = box.clientWidth;
      h = box.clientHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    };
    size();

    const still = frozen || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let t = still ? 4 : 0;
    let last = performance.now();
    let raf = 0;
    let visible = true;

    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";
      // a little wider than a third of a band, so each channel overlaps the next and they mix
      ctx.lineWidth = gap * 0.42;
      const cx = w / 2;
      const cy = h / 2;
      const step = 8;
      for (let c = 0; c < 3; c++) {
        ctx.strokeStyle = CHANNELS[c];
        // each channel a third of a band over, and a little late, so they drift in and out of step
        const lag = c * 0.55;
        for (let y0 = -gap * 4 + (c * gap) / 3; y0 < h + gap * 4; y0 += gap) {
          ctx.beginPath();
          for (let x = -step; x <= w + step; x += step) {
            const u = x / w;
            const v = y0 / h;
            let y =
              y0 +
              h *
                0.07 *
                Math.sin(
                  6.0 * u +
                    2.2 * Math.sin(3.1 * v + 0.35 * (t - lag)) +
                    0.25 * (t - lag),
                ) +
              h * 0.035 * Math.sin(11.0 * v - 7.0 * u - 0.45 * (t - lag));
            if (lens) {
              // pushed out round the centre, as the light behind a black hole is
              const dx = x - cx;
              const dy = y - cy;
              let r2 = dx * dx + dy * dy * 2.2;
              if (morph) {
                const f = reach(Math.atan2(dy * 1.48, dx), t);
                r2 /= f * f;
              }
              const k = (h * h * 0.018) / (r2 + h * h * 0.01);
              y += dy * k;
            }
            if (x === -step) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
      }
    };

    let acc = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      if (!visible) return;
      acc += dt;
      if (acc < 1 / 30) return; // thirty frames a second is smooth for a slow warp
      t += acc;
      acc = 0;
      draw();
    };
    const seen = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting && !document.hidden;
    });
    seen.observe(canvas);
    const ro = new ResizeObserver(() => {
      size();
      draw();
    });
    ro.observe(box);
    draw();
    if (!still) raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      seen.disconnect();
      ro.disconnect();
    };
  }, [gap, lens, morph, frozen]);

  return (
    <canvas ref={ref} className={`fb-bands ${className}`} aria-hidden="true" />
  );
}
