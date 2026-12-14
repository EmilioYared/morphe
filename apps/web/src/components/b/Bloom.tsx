"use client";

/**
 * The bloom when keeping ends: reaction-diffusion (`grayScott`) grown over the panel from one seed
 * for each node kept, for about two seconds, then gone. Once, when the keeping finishes, never on
 * a page's opening; reduced motion shows nothing.
 */
import { useEffect, useRef } from "react";

import { bloomSeeds, grayScott } from "@/lib/generative";

const CELL = 4;
const GROW = 1.9;
const FADE = 0.6;

export function Bloom({ seeds, seed, onDone }: { seeds: number; seed: string; onDone: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      onDone();
      return;
    }
    // A cell every four pixels of the panel, so it is coral and not blocks; bounded for speed.
    const W = Math.max(40, Math.min(220, Math.round(canvas.clientWidth / CELL)));
    const H = Math.max(20, Math.min(180, Math.round(canvas.clientHeight / CELL)));
    canvas.width = W;
    canvas.height = H;
    const c = canvas.getContext("2d");
    if (!c) return onDone();
    const hot = getComputedStyle(canvas).getPropertyValue("--p-hot").trim() || "#ffe83c";
    const probe = document.createElement("canvas").getContext("2d")!;
    probe.fillStyle = hot;
    const [r, g, b] = (probe.fillStyle.match(/[0-9a-f]{2}/gi) ?? ["ff", "e8", "3c"]).map((h) => parseInt(h, 16));
    const grid = bloomSeeds(W, H, seeds, seed);
    const img = c.createImageData(W, H);
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const s = (now - t0) / 1000;
      if (s > GROW + FADE) return onDone();
      raf = requestAnimationFrame(tick);
      if (s < GROW) for (let k = 0; k < 26; k++) grayScott(grid.a, grid.b, W, H);
      const fade = s < GROW ? 1 : 1 - (s - GROW) / FADE;
      for (let i = 0; i < W * H; i++) {
        const v = Math.min(1, grid.b[i] * 3.2);
        img.data[i * 4] = r;
        img.data[i * 4 + 1] = g;
        img.data[i * 4 + 2] = b;
        img.data[i * 4 + 3] = Math.round(v * 110 * fade);
      }
      c.putImageData(img, 0, 0);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <canvas ref={ref} className="fb-bloom" aria-hidden="true" />;
}
