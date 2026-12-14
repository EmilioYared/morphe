"use client";

/**
 * A stage played live (`stagelab.py`): the page the model wrote, in a sandboxed frame (it may run
 * its own script, and nothing of the app's), scaled to fit, while each step's voice plays. When a
 * step's voice ends the next step is shown and its voice starts; the sentence being said is lit
 * from the voice's own timings. → and ← move between steps, space plays and pauses. Nothing is
 * recorded: the stage is code, so it is kept as code (tens of kilobytes) and its voice as Opus.
 */
import { useCallback, useEffect, useRef, useState } from "react";

export interface StageStep {
  title: string;
  narration: string[];
  audio: { file: string; seconds: number; sentences: { sentence: number; start: number; end: number }[] } | null;
}

export function StagePlayer({ page, steps, media, title }: { page: string; steps: StageStep[]; media: (f: string) => string; title?: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const voice = useRef<HTMLAudioElement>(null);
  const [at, setAt] = useState(0);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const [k, setK] = useState(1);

  // The page is 1280x720; it is scaled to the width it is given.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setK(el.clientWidth / 1280);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.source === frame.current?.contentWindow && (e.data as { stageReady?: boolean })?.stageReady) setReady(true);
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  // Show the step on the stage whenever it changes (and once the page is ready).
  useEffect(() => {
    if (ready) frame.current?.contentWindow?.postMessage({ stage: at }, "*");
  }, [at, ready]);

  const go = useCallback((i: number, play = playing) => {
    const n = Math.max(0, Math.min(steps.length - 1, i));
    setAt(n);
    setT(0);
    setPlaying(play);
  }, [steps.length, playing]);

  // A new step's voice starts on its own while playing.
  useEffect(() => {
    const v = voice.current;
    if (!v) return;
    if (playing) void v.play().catch(() => setPlaying(false));
    else v.pause();
  }, [at, playing]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "ArrowRight") go(at + 1);
      else if (e.key === "ArrowLeft") go(at - 1);
      else if (e.key === " ") setPlaying((p) => !p);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [at, go]);

  const s = steps[at];
  const lit = (s?.audio?.sentences ?? []).findIndex((x) => t >= x.start && t < x.end + 0.35);
  if (!s) return null;
  return (
    <section className="sp" aria-label={title ?? "Stage"}>
      <div className="sp-screen" ref={box} style={{ height: 720 * k }}>
        <iframe ref={frame} src={page} title={title ?? "stage"} sandbox="allow-scripts" className="sp-frame"
          style={{ transform: `scale(${k})` }} onLoad={() => setReady(true)} />
      </div>
      {s.audio && (
        <audio key={s.audio.file} ref={voice} src={media(s.audio.file)} preload="auto"
          onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
          onEnded={() => (at < steps.length - 1 ? go(at + 1, true) : setPlaying(false))} />
      )}
      <div className="sp-bar">
        <button type="button" className="fb-key" onClick={() => go(at - 1)} disabled={at === 0}>←</button>
        <button type="button" className="fb-key" onClick={() => setPlaying((p) => !p)}>{playing ? "pause" : "play"}</button>
        <button type="button" className="fb-key" onClick={() => go(at + 1)} disabled={at === steps.length - 1}>→</button>
        <span className="fb-dim">step {at + 1} of {steps.length} · {s.title}</span>
      </div>
      <ol className="sp-said">
        {s.narration.map((n, i) => (
          <li key={i} className={i === lit ? "now" : lit >= 0 && i < lit ? "past" : undefined}>{n}</li>
        ))}
      </ol>
    </section>
  );
}
