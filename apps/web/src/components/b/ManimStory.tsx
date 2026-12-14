"use client";

/**
 * Something told in Manim (`story.py` or `explain.py`, `--mode manim`): each beat a video animated in
 * Manim with its narration spoken in it (Kokoro), paced so the picture changes as each sentence is
 * said. The sentence being said is lit as the video plays, from the voice's own timings. → and ←
 * move between beats, space plays and pauses, and "play through" goes on to the next beat at the end
 * of one. A beat that would not render keeps its words and its voice. `ManimPlayer` plays any such
 * telling from where its media are served; `ManimStory` is a unit's, leading on to the tutor.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { Maths } from "@/components/b/Maths";
import { RATES, keepRate, rateLabel, readRate, stepRate } from "@/lib/speed";
import type { ManimScene, Story } from "@/lib/storytypes";

export function ManimPlayer({ title, question, scenes, media, onWatched, tools, after }: {
  title: string;
  question: string;
  scenes: ManimScene[];
  /** Where a beat's file (video, frame, voice) is served from. */
  media: (file: string) => string;
  /** The end of the last beat was reached. */
  onWatched?: () => void;
  /** Beside "play through" in the header. */
  tools?: ReactNode;
  /** Below the beats, under the words. */
  after?: ReactNode;
}) {
  const [at, setAt] = useState(0);
  const [t, setT] = useState(0);
  const [through, setThrough] = useState(true);
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const s = scenes[at];
  const [rate, setRate] = useState(1);
  useEffect(() => setRate(readRate()), []);
  const speed = (r: number) => {
    setRate(r);
    keepRate(r);
  };
  useEffect(() => {
    const p = video.current ?? audio.current;
    if (p) p.playbackRate = rate;
  }, [rate, at]);

  const go = useCallback((i: number) => {
    setAt(Math.max(0, Math.min(scenes.length - 1, i)));
    setT(0);
  }, [scenes.length]);

  // Keys: beats on the arrows, space plays and pauses. The digits stay the dial's.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const player = video.current ?? audio.current;
      if (e.key === "ArrowRight") go(at + 1);
      else if (e.key === "ArrowLeft") go(at - 1);
      else if (e.key === " " && player) void (player.paused ? player.play() : player.pause());
      else if (e.key === ">") speed(stepRate(rate, 1));
      else if (e.key === "<") speed(stepRate(rate, -1));
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [at, go, rate]); // eslint-disable-line react-hooks/exhaustive-deps

  const ended = () => {
    if (at === scenes.length - 1) onWatched?.();
    else if (through) go(at + 1);
  };
  // Playing on into the next beat: it starts as soon as it is shown.
  useEffect(() => {
    if (at === 0) return;
    const p = video.current ?? audio.current;
    if (p && through) void p.play().catch(() => undefined);
  }, [at]); // eslint-disable-line react-hooks/exhaustive-deps

  const sentences = s?.audio?.sentences ?? [];
  const lit = sentences.findIndex((x) => t >= x.start && t < x.end + 0.35);
  if (!s) return <p className="fb-soft">This has no beats.</p>;
  return (
    <section className="fb-st-main fb-ms" aria-label={title}>
      <header className="fb-st-head">
        <div>
          <h2 className="fb-h">
            <Maths text={title} />
          </h2>
          <p className="fb-soft">
            <Maths text={question} />
          </p>
        </div>
        <div className="fb-st-tools">
          <span className="vp-speed" role="group" aria-label="Speed">
            {RATES.map((r) => (
              <button key={r} type="button" className={r === rate ? "on" : undefined} aria-pressed={r === rate} onClick={() => speed(r)}
                title={`Play at ${rateLabel(r)} (< and > step it)`}>
                {rateLabel(r)}
              </button>
            ))}
          </span>
          <label className="fb-ms-through">
            <input type="checkbox" checked={through} onChange={(e) => setThrough(e.target.checked)} /> Play through
          </label>
          {tools}
        </div>
      </header>

      <ol className="fb-st-strip" aria-label="Beats">
        {scenes.map((x, i) => (
          <li key={i}>
            <button type="button" className={i < at ? "past" : i === at ? "now" : undefined} onClick={() => go(i)}
              title={x.title} aria-label={`Beat ${i + 1}: ${x.title}`} />
          </li>
        ))}
      </ol>

      <div className="fb-ms-stage">
        {s.video ? (
          <video key={s.video} ref={video} className="fb-ms-video" src={media(s.video)} poster={s.frame ? media(s.frame) : undefined}
            controls preload="metadata" onLoadedMetadata={(e) => { e.currentTarget.playbackRate = rate; }}
            onTimeUpdate={(e) => setT(e.currentTarget.currentTime)} onEnded={ended} />
        ) : (
          <div className="fb-ms-missing">
            {s.frame ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={media(s.frame)} alt={s.title} />
            ) : (
              <p className="fb-soft">This beat would not draw; its words and its voice are here.</p>
            )}
            {s.audio && (
              <audio key={s.audio.file} ref={audio} src={media(s.audio.file)} controls preload="metadata"
                onTimeUpdate={(e) => setT(e.currentTarget.currentTime)} onEnded={ended} />
            )}
          </div>
        )}
        <div className="fb-ms-words">
          <p className="fb-kicker">
            {String(at + 1).padStart(2, "0")} · <Maths text={s.title} />
          </p>
          <ol className="fb-st-said">
            {s.narration.map((n, i) => (
              <li key={i} className={i === lit ? "now" : lit >= 0 && i < lit ? "past" : "later"}>
                <Maths text={n} />
              </li>
            ))}
          </ol>
          <div className="fb-st-nav">
            <button type="button" className="fb-key" onClick={() => go(at - 1)} disabled={at === 0}>
              ← Back
            </button>
            <span className="fb-dim">
              Beat {at + 1} of {scenes.length}
            </span>
            <button type="button" className="fb-key" onClick={() => go(at + 1)} disabled={at === scenes.length - 1}>
              Next →
            </button>
          </div>
          {after}
        </div>
      </div>
    </section>
  );
}

/** A unit's story in Manim, leading on to the tutor. Reaching the end marks the story watched. */
export function ManimStory({ slug, unit, story, onWatched }: { slug: string; unit: string; story: Story; onWatched: () => void }) {
  return (
    <ManimPlayer
      title={story.title}
      question={story.question}
      scenes={(story.scenes as unknown as ManimScene[]) ?? []}
      media={(f) => `/api/books/${slug}/story/${unit}/media?f=${encodeURIComponent(f)}`}
      onWatched={onWatched}
      tools={
        <a className="fb-key" href={`/books/${slug}?ch=tutor&unit=${unit}`}>
          On to the tutor
        </a>
      }
    />
  );
}
