"use client";

/**
 * A picture, enhanced: either its tubes (`lib/enhance.ts`) rendered with vgpu (`tubes.wgsl`),
 * turning slowly, or a scene of its own, a full-screen shader given the size, the time and the level
 * (the black hole, the sandbox's fractal). At the first level over the picture itself, a little larger; at the second large in the
 * middle of the screen; at the third closer and finer. A scan line sweeps it each time the level
 * rises. Drawn outside the page (a portal), so the page's zoom does not move it off its picture.
 * This module carries vgpu, so it is loaded only when something is first enhanced.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { effect, frameLoop, init, storage, surface } from "vgpu";
import type { FrameLoopHandle } from "vgpu";

import type { ShaderSource } from "@vgpu/wgsl";

import { project, type Shape } from "@/lib/enhance";

import tubesShader from "./tubes.wgsl";

const MAX_TUBES = 640;

interface Box {
  left: number;
  top: number;
  w: number;
  h: number;
}

/** Where the view goes: over the picture (a little larger, at least 220 wide) at the first level,
 *  large in the middle of the screen after; `aspect` is its width over its height. */
function placeOver(anchor: HTMLElement, level: number, aspect: number): Box {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (level >= 2) {
    const w = Math.round(Math.min(vw * 0.9, vh * 0.86 * aspect));
    const h = Math.round(w / aspect);
    return { left: Math.round((vw - w) / 2), top: Math.round((vh - h) / 2), w, h };
  }
  const r = anchor.getBoundingClientRect();
  const small = aspect === 1 ? Math.max(r.width, r.height) * 3 : r.width * 1.15;
  const w = Math.round(Math.min(Math.max(220, small), vw * 0.6, vh * 0.6 * aspect));
  const h = Math.round(w / aspect);
  const left = Math.max(6, Math.min(vw - w - 6, r.left + r.width / 2 - w / 2));
  const top = Math.max(6, Math.min(vh - h - 6, r.top + r.height / 2 - h / 2));
  return { left: Math.round(left), top: Math.round(top), w, h };
}

export default function EnhanceView({ anchor, level, shape, scene, aspect = 1, label, onClose }: {
  anchor: HTMLElement;
  level: number;
  /** Tubes to draw, or... */
  shape?: Shape;
  /** ...a scene of its own: a shader taking `params: { res, time, level }`. */
  scene?: ShaderSource;
  aspect?: number;
  label: string;
  onClose: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const levelRef = useRef(level);
  const shapeRef = useRef(shape);
  const [box, setBox] = useState(() => placeOver(anchor, level, aspect));
  const [failed, setFailed] = useState(false);
  levelRef.current = level;
  shapeRef.current = shape;

  useEffect(() => {
    const place = () => setBox(placeOver(anchor, levelRef.current, aspect));
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchor, level, aspect]);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    let gone = false;
    let loop: FrameLoopHandle | undefined;
    let gpu: Awaited<ReturnType<typeof init>> | undefined;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    void (async () => {
      try {
        gpu = await init();
      } catch {
        setFailed(true);
        return;
      }
      if (gone) return gpu.dispose();
      const screen = surface(gpu, c, { dpr: [1, 2] });
      const t0 = performance.now();
      const clockNow = () => (still ? 2 : (performance.now() - t0) / 1000);
      if (scene) {
        const draw = effect(gpu, scene, { label: "enhance-scene", set: { params: { res: [1, 1], time: 0, level: 1 } } });
        loop = frameLoop(gpu, (frame) => {
          const [W, H] = screen.size;
          draw.set({ params: { res: [W, H], time: clockNow(), level: levelRef.current } });
          frame.pass(screen, draw);
        });
        return;
      }
      const buf = storage(gpu, MAX_TUBES * 48, "read");
      const draw = effect(gpu, tubesShader, { label: "enhance", set: { params: { res: [1, 1], time: 0, count: 0 }, tubes: buf } });
      const packed = new Float32Array(MAX_TUBES * 12);
      loop = frameLoop(gpu, (frame) => {
        const t = clockNow();
        const lv = levelRef.current;
        const tubes = (shapeRef.current?.(t, lv) ?? []).slice(0, MAX_TUBES);
        const [W, H] = screen.size;
        const side = Math.min(W, H);
        // Each level nearer: in place, large, then close enough that it spills past the frame.
        project(tubes, { yaw: 0.5 + t * 0.4, pitch: 0.28, dist: 4, scale: side * [0.34, 0.34, 0.36, 0.62][lv] }, W, H, packed);
        buf.write(packed.subarray(0, tubes.length * 12));
        draw.set({ params: { res: [W, H], time: t, count: tubes.length } });
        frame.pass(screen, draw);
      });
    })();
    return () => {
      gone = true;
      loop?.stop();
      gpu?.dispose();
    };
  }, []);

  const big = level >= 2;
  // A portal still passes React events up the tree it was made in: a click on the view would reach
  // a source's link or Morphe's button behind it. They stop here.
  const stop = (e: { stopPropagation(): void }) => e.stopPropagation();
  return createPortal(
    <div onClick={stop} onPointerDown={stop} onPointerEnter={stop} onPointerLeave={stop}>
      {big && <div className="fb-enh-back" onClick={onClose} aria-hidden="true" />}
      <div
        className={`fb-enh${big ? " big" : ""}`}
        style={{ left: box.left, top: box.top, width: box.w, height: box.h, ["--h" as string]: `${box.h}px` }}
        role="img"
        aria-label={`${label}, enhanced`}
      >
        {failed ? <p className="fb-enh-fail">This browser cannot enhance it (it needs WebGPU).</p> : <canvas ref={canvas} />}
        <span key={level} className="fb-enh-sweep" aria-hidden="true" />
        <span className="fb-enh-tag">ENHANCE ×{level}</span>
        {big && (
          <button type="button" className="fb-enh-close" onClick={onClose}>
            <kbd>Esc</kbd>
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}
