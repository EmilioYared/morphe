"use client";

/**
 * A long-form video played live (`videolab.py`): nothing is recorded. The map of sections opens it,
 * comes back before each section with that section lit, and closes it; in between, each scene's own
 * page runs in a sandboxed frame (its script only, nothing of the app's) and is stepped as each
 * step's voice plays. Sections are listed with where they start, like a video's chapters; → and ←
 * move a step, space plays and pauses.
 */
import { useEffect, useMemo, useRef, useState } from "react";

import { RATES, keepRate, rateLabel, readRate, stepRate } from "@/lib/speed";

interface Audio { file: string; seconds: number; sentences: { sentence: number; start: number; end: number }[] }
interface Step { narration: string[]; change?: string; audio: Audio | null; pause?: number }
/** A scene: a live page stepped as each step's voice plays, or (`video-manim`) one voiced Manim video. */
interface Scene { kind: string; title: string; sub?: string; page?: string; video?: string | null; frame?: string | null; audio?: Audio | null; steps: Step[]; pending?: boolean }
export interface VideoManifest {
  /** `manim`: every scene and map moment is a voiced video; otherwise live pages. */
  medium?: "manim";
  title: string;
  question: string;
  overview?: string;
  /** In Manim, the map's moments: before each section, then the close. */
  map?: { video: string | null; frame: string | null; audio: Audio; lines: string[] }[];
  /** The map's narration: the question, each later section's opening problem, then the answer. */
  map_voice?: Audio[];
  map_lines?: string[][];
  sections: { title: string; goal?: string; scenes: Scene[] }[];
  /** Still being made: scenes not yet made are `pending`; `ready` of `of` are. */
  making?: boolean;
  ready?: number;
  of?: number;
  seconds: number;
  words: number;
  kinds: string[];
}

/** One moment of the video: a page at a step, held for its voice (or, the map, for a few seconds). */
interface Item {
  page?: string; video?: string | null; frame?: string | null; step: number; audio: Audio | null; hold: number; pause: number;
  title: string; narration: string[]; section: number; map: boolean; pending?: boolean;
}

const MAP_HOLD = 3.5;

function timeline(v: VideoManifest): Item[] {
  if (v.medium === "manim") return manimTimeline(v);
  const out: Item[] = [];
  v.sections.forEach((sec, si) => {
    const mv = v.map_voice?.[si] ?? null;
    out.push({ page: v.overview, step: si, audio: mv, hold: mv ? mv.seconds + 0.6 : MAP_HOLD, pause: 0, title: `the map · ${String(si + 1).padStart(2, "0")} ${sec.title}`,
      narration: v.map_lines?.[si] ?? [], section: si, map: true });
    for (const sc of sec.scenes)
      sc.steps.forEach((st, k) =>
        out.push({ page: sc.page, step: k, audio: st.audio, hold: (st.audio?.seconds ?? 3) + 0.4 + (st.pause ?? 0), pause: st.pause ?? 0,
          title: sc.sub ? `${sc.title} · ${sc.sub}` : sc.title, narration: st.narration, section: si, map: false }));
  });
  const last = v.map_voice?.[v.sections.length] ?? null;
  out.push({ page: v.overview, step: v.sections.length, audio: last, hold: last ? last.seconds + 1 : MAP_HOLD + 1, pause: 0, title: "the map · the whole picture",
    narration: v.map_lines?.[v.sections.length] ?? [], section: v.sections.length - 1, map: true });
  return out;
}

/** In Manim each scene is one voiced video, and so is each moment of the map. */
function manimTimeline(v: VideoManifest): Item[] {
  const out: Item[] = [];
  const mapAt = (m: number, si: number, title: string) => {
    const mv = v.map?.[m];
    if (mv) out.push({ video: mv.video, frame: mv.frame, step: 0, audio: mv.audio, hold: mv.audio.seconds + 0.6, pause: 0, title, narration: mv.lines, section: si, map: true });
  };
  v.sections.forEach((sec, si) => {
    mapAt(si, si, `the map · ${String(si + 1).padStart(2, "0")} ${sec.title}`);
    for (const sc of sec.scenes)
      out.push({ video: sc.video, frame: sc.frame, step: 0, audio: sc.audio ?? null, hold: (sc.audio?.seconds ?? 3) + 0.6, pause: 0,
        title: sc.sub ? `${sc.title} · ${sc.sub}` : sc.title, narration: sc.steps.flatMap((st) => st.narration), section: si, map: false,
        pending: sc.pending });
  });
  mapAt(v.sections.length, v.sections.length - 1, "the map · the whole picture");
  return out;
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function VideoPlayer({ video, media, onDone }: { video: VideoManifest; media: (f: string) => string; onDone?: () => void }) {
  const items = useMemo(() => timeline(video), [video]);
  const starts = useMemo(() => items.reduce<number[]>((a, it, i) => [...a, i ? a[i - 1] + items[i - 1].hold : 0], []), [items]);
  const total = starts.length ? starts[starts.length - 1] + items[items.length - 1].hold : 0;
  const frame = useRef<HTMLIFrameElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // The voice, or in Manim the voiced video: either way the element whose time drives the words.
  const voice = useRef<HTMLMediaElement | null>(null);
  const [at, setAt] = useState(0);
  const [ready, setReady] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const [k, setK] = useState(1);
  // How fast it plays: the learner's, on this machine. A silent hold is shortened with it; the time
  // given to think before a quiz's answer is not.
  const [rate, setRate] = useState(1);
  useEffect(() => setRate(readRate()), []);
  const speed = (r: number) => {
    setRate(r);
    keepRate(r);
  };
  const it = items[at];
  useEffect(() => {
    if (voice.current) voice.current.playbackRate = rate;
  }, [rate, at, it?.video]);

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
      if (e.source === frame.current?.contentWindow && (e.data as { stageReady?: boolean })?.stageReady) setReady(it.page ?? null);
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [it.page]);

  // The step is shown once its page is ready (a new scene loads a new page).
  useEffect(() => {
    if (ready === it.page) frame.current?.contentWindow?.postMessage({ stage: it.step }, "*");
  }, [at, ready, it.page, it.step]);

  const go = (i: number) => {
    setAt(Math.max(0, Math.min(items.length - 1, i)));
    setT(0);
  };
  // A line pressed in the script: its scene, from the moment that line is said.
  const seekAt = useRef<number | null>(null);
  const seek = (i: number, line: number) => {
    const start = items[i]?.audio?.sentences?.[line]?.start ?? 0;
    if (i === at && voice.current) {
      voice.current.currentTime = start;
      setT(start);
      return;
    }
    seekAt.current = start;
    go(i);
  };
  const ready2 = (el: HTMLMediaElement) => {
    el.playbackRate = rate;
    if (seekAt.current !== null) {
      el.currentTime = seekAt.current;
      setT(seekAt.current);
      seekAt.current = null;
    }
  };
  // The last step played through is the video watched: said once, to whoever asked.
  const next = () => {
    if (at < items.length - 1) return go(at + 1);
    setPlaying(false);
    onDone?.();
  };
  const [thinking, setThinking] = useState(false);
  const ended = () => {
    if (!it.pause) return next();
    setThinking(true);
    setTimeout(() => {
      setThinking(false);
      next();
    }, it.pause * 1000);
  };

  // A voice plays its step; the map is held silently for a few seconds.
  useEffect(() => {
    if (!playing) {
      voice.current?.pause();
      return;
    }
    // A scene still being made is waited for: it plays as soon as it is ready.
    if (it.pending) return;
    if (it.audio) {
      void voice.current?.play().catch(() => setPlaying(false));
      return;
    }
    const h = setTimeout(next, (it.hold * 1000) / rate);
    return () => clearTimeout(h);
  }, [at, playing, it.pending, it.video]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "ArrowRight") go(at + 1);
      else if (e.key === "ArrowLeft") go(at - 1);
      else if (e.key === " ") setPlaying((p) => !p);
      else if (e.key === ">") speed(stepRate(rate, 1));
      else if (e.key === "<") speed(stepRate(rate, -1));
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const lit = (it.audio?.sentences ?? []).findIndex((x) => t >= x.start && t < x.end + 0.35);
  const script = useRef<HTMLDivElement>(null);
  const heldUntil = useRef(0);
  const held = () => (heldUntil.current = Date.now() + 5000);
  useEffect(() => {
    const box = script.current;
    if (!box || Date.now() < heldUntil.current) return;
    const el = box.querySelector<HTMLElement>(".vp-line.now") ?? box.querySelector<HTMLElement>(".vp-scene.on");
    if (!el) return;
    const top = el.offsetTop - box.offsetTop - box.clientHeight * 0.3;
    box.scrollTo({ top, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [at, lit]);
  const sectionStart = video.sections.map((_, si) => starts[items.findIndex((x) => x.section === si)]);
  return (
    <section className="vp" aria-label={video.title}>
      <div className="vp-main">
        <div className="sp-screen" ref={box} style={{ height: 720 * k }}>
          {it.pending ? (
            <div className="vp-pending" role="status">
              <span className="fb-st-pulse" aria-hidden="true" />
              <p>this scene is still being made{video.ready !== undefined ? ` (${video.ready} of ${video.of} ready)` : ""}.</p>
              <p className="fb-dim">{playing ? "it plays as soon as it is ready." : "press play and it starts as soon as it is ready."}</p>
            </div>
          ) : it.video ? (
            <video key={it.video} ref={(el) => { voice.current = el; }} src={media(it.video)} poster={it.frame ? media(it.frame) : undefined}
              className="vp-video" playsInline preload="auto" onLoadedMetadata={(e) => ready2(e.currentTarget)}
              onTimeUpdate={(e) => setT(e.currentTarget.currentTime)} onEnded={ended} />
          ) : it.page ? (
            <iframe key={it.page} ref={frame} src={media(it.page)} title={it.title} sandbox="allow-scripts" className="sp-frame"
              style={{ transform: `scale(${k})` }} onLoad={() => setReady(it.page ?? null)} />
          ) : it.frame ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={media(it.frame)} alt={it.title} className="vp-video" />
          ) : (
            <p className="fb-soft">this scene would not draw; its words and voice are here.</p>
          )}
        </div>
        {it.audio && !it.video && (
          <audio key={`${at}-${it.audio.file}`} ref={(el) => { voice.current = el; }} src={media(it.audio.file)} preload="auto"
            onLoadedMetadata={(e) => ready2(e.currentTarget)}
            onTimeUpdate={(e) => setT(e.currentTarget.currentTime)} onEnded={ended} />
        )}
        <div className="sp-bar">
          <button type="button" className="fb-key" onClick={() => go(at - 1)} disabled={at === 0}>←</button>
          <button type="button" className="fb-key" onClick={() => setPlaying((p) => !p)}>{playing ? "Pause" : "Play"}</button>
          <button type="button" className="fb-key" onClick={() => go(at + 1)} disabled={at === items.length - 1}>→</button>
          <span className="vp-speed" role="group" aria-label="Speed">
            {RATES.map((r) => (
              <button key={r} type="button" className={r === rate ? "on" : undefined} aria-pressed={r === rate} onClick={() => speed(r)}
                title={`Play at ${rateLabel(r)} (< and > step it)`}>
                {rateLabel(r)}
              </button>
            ))}
          </span>
          <span className="fb-dim">{clock(starts[at] + t)} / {clock(total)} · {it.title}{thinking ? " · think…" : ""}</span>
        </div>
        <div className="vp-track" aria-hidden="true"><i style={{ width: `${((starts[at] + t) / total) * 100}%` }} /></div>
      </div>
      <aside className="vp-script" aria-label="The script">
        <div className="vp-script-in">
          <p className="fb-kicker">{video.title}</p>
          <div className="vp-script-scroll" ref={script} onWheel={held} onTouchMove={held}>
            {video.sections.map((sec, si) => (
              <section key={si} className="vp-sec">
                <h4>
                  <button type="button" className={it.section === si ? "on" : undefined} onClick={() => go(items.findIndex((x) => x.section === si))}>
                    <span className="fb-dim">{clock(sectionStart[si] ?? 0)}</span> {sec.title}
                  </button>
                </h4>
                {items.map((x, i) =>
                  x.section !== si || !x.narration.length ? null : (
                    <div key={i} className={`vp-scene${i === at ? " on" : ""}${x.map ? " map" : ""}`}>
                      <button type="button" className="vp-scene-t" onClick={() => go(i)}>
                        {x.map ? "the map" : x.title}
                      </button>
                      {x.narration.map((n, j) => (
                        <p
                          key={j}
                          className={`vp-line${i === at && j === lit ? " now" : ""}${i < at || (i === at && lit >= 0 && j < lit) ? " past" : ""}`}
                          onClick={() => seek(i, j)}
                        >
                          {n}
                        </p>
                      ))}
                    </div>
                  ),
                )}
              </section>
            ))}
          </div>
          <p className="fb-dim vp-script-foot">
            {clock(total)} · {video.words.toLocaleString()} words · {video.sections.reduce((n, sc) => n + sc.scenes.length, 0)} scenes. press a line to hear it.
          </p>
        </div>
      </aside>
    </section>
  );
}
