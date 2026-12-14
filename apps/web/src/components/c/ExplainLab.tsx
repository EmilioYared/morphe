"use client";

/**
 * An `explain` run in the sandbox (`sandbox_tasks/explain.py`): a unit told as an animated
 * explanation. Each scene: its frame as it was drawn (or, for Manim, its video), the sentences
 * said over it, and what the critic saw in each round. Above, the judge's verdict: the quiz it
 * answered from the frames alone, and its ratings. Two runs compared are looked at one at a time.
 */
import { useState } from "react";

import { Maths } from "@/components/b/Maths";
import { StagePlayer, type StageStep } from "@/components/b/StagePlayer";
import { VideoPlayer, type VideoManifest } from "@/components/b/VideoPlayer";

interface CriticRound {
  round: number;
  ok: boolean;
  problems: string[];
  unrepaired?: boolean;
}
interface ExplainScene {
  title: string;
  beat: string;
  narration: string[];
  frame: string | null;
  video: string | null;
  rendered: boolean;
  /** Absent for a long-form video's steps, which are looked at per scene. */
  critic?: CriticRound[];
  code?: string;
  errors?: { round: number | string; error: string }[];
  /** Its narration spoken (`explainlab.py voice`): the track, and when each sentence is said. */
  audio?: { file: string; seconds: number; voice: string; sentences: { sentence: number; start: number; end: number }[] };
  /** For Manim paced by its voice: the video's length, the voice's, and how far apart. */
  sync?: { video: number; voice: number; drift: number } | null;
}
export interface ExplainAnswer {
  variant: string;
  title?: string;
  question?: string;
  scenes: ExplainScene[];
  problems: string[];
  cost_usd: number;
  /** A stage (`stagelab.py`): its page, played live rather than recorded. */
  page?: string;
  /** A long-form video (`videolab.py`): its manifest, played live. */
  video?: VideoManifest;
}

const media = (p: string) => `/api/sandbox/media?p=${encodeURIComponent(p)}`;

function Run({ a, score }: { a: ExplainAnswer; score: Record<string, unknown> }) {
  const pct = (x: unknown) => (typeof x === "number" ? `${Math.round(x * 100)}%` : "–");
  return (
    <div className="xl">
      <p className="cs-facts">
        {a.variant} · {a.scenes.length} scenes, {a.scenes.filter((s) => s.rendered).length} drawn · quiz from the pictures alone{" "}
        {typeof score.pictures_right === "number" ? `${score.pictures_right} of ${score.asked}` : "–"} · from frames and words{" "}
        {typeof score.right === "number" ? `${score.right} of ${score.asked}` : "–"} · pictures match words {pct(score.matches)} · clear{" "}
        {pct(score.clear)} · faithful {pct(score.faithful)}
        {typeof score.drift === "number" ? ` · voice drift ${score.drift.toFixed(1)}s a beat` : ""} · ${a.cost_usd.toFixed(2)}
      </p>
      {typeof score.why === "string" && score.why && <p className="xl-why">The judge: {score.why}</p>}
      {a.title && (
        <h3 className="xl-title">
          {a.title} {a.question && <small><Maths text={a.question} /></small>}
        </h3>
      )}
      {a.video && <VideoPlayer video={a.video} media={media} />}
      {a.page && (
        <StagePlayer page={media(a.page)} steps={a.scenes as unknown as StageStep[]} media={media} title={a.title} />
      )}
      <ol className="xl-scenes">
        {a.scenes.map((s, i) => (
          <li key={i} className="xl-scene">
            <div className="xl-media">
              {s.video ? (
                <SceneVideo src={media(s.video)} poster={s.frame ? media(s.frame) : null} title={`Scene ${i + 1}: ${s.title}`} />
              ) : s.frame ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={media(s.frame)} alt={`Scene ${i + 1}: ${s.title}`} loading="lazy" decoding="async" />
              ) : (
                <p className="sb-about">not drawn</p>
              )}
            </div>
            <div className="xl-words">
              <p className="xl-head">
                {i + 1}. {s.title} <small>{s.beat}</small>
              </p>
              {s.sync && (
                <p className="sb-about">
                  voice {s.sync.voice.toFixed(1)}s, animation {s.sync.video.toFixed(1)}s{s.sync.drift > 0.5 ? `: ${s.sync.drift.toFixed(1)}s apart` : ", in step"}
                </p>
              )}
              {s.audio && !s.sync && (
                <audio className="xl-audio" src={media(s.audio.file)} controls preload="none" title={`Kokoro, ${s.audio.voice}, ${s.audio.seconds.toFixed(1)} s`} />
              )}
              <ol className="xl-said">
                {s.narration.map((n, k) => (
                  <li key={k}>
                    <Maths text={n} />
                  </li>
                ))}
              </ol>
              {(s.critic?.length ?? 0) > 0 && (
                <ul className="xl-critic">
                  {s.critic!.map((c, k) => (
                    <li key={k} className={c.ok ? "ok" : "bad"}>
                      critic, round {c.round}: {c.ok ? "nothing to fix" : c.problems.join("; ")}
                      {c.unrepaired ? " (the repair was refused by the checks; kept as it was)" : ""}
                    </li>
                  ))}
                </ul>
              )}
              {(s.errors?.length ?? 0) > 0 && (
                <details className="cs-skipped">
                  <summary>{s.errors!.length} render error{s.errors!.length === 1 ? "" : "s"} fed back</summary>
                  <ul>
                    {s.errors!.map((e, k) => (
                      <li key={k}>
                        <code>{String(e.round)}</code> {e.error.split("\n").filter(Boolean).slice(-2).join(" ")}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {s.code && (
                <details className="cs-skipped">
                  <summary>its Manim code</summary>
                  <pre className="xl-code">{s.code}</pre>
                </details>
              )}
            </div>
          </li>
        ))}
      </ol>
      {a.problems.length > 0 && (
        <details className="cs-skipped">
          <summary>{a.problems.length} problems</summary>
          <ul>
            {a.problems.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function ExplainView({ runs }: { runs: { label: string; answer: ExplainAnswer | null; score: Record<string, unknown> }[] }) {
  const [at, setAt] = useState(0);
  const r = runs[Math.min(at, runs.length - 1)];
  return (
    <div className="cs-wrap">
      {runs.length > 1 && (
        <div className="cs-tabs" role="tablist">
          {runs.map((x, i) => (
            <button key={i} type="button" role="tab" aria-selected={i === at} className={i === at ? "on" : ""} onClick={() => setAt(i)}>
              {x.label}
            </button>
          ))}
        </div>
      )}
      {r.answer ? <Run key={at} a={r.answer} score={r.score} /> : <p className="sb-about">No usable answer.</p>}
    </div>
  );
}

/** A scene's video, held as its first frame until it is played. A run has dozens of scenes; with
 *  every video element made at once, each fetched its poster and a piece of itself before anything
 *  was asked, and the gallery opened slowly. The frame loads when it nears the screen. */
function SceneVideo({ src, poster, title }: { src: string; poster: string | null; title: string }) {
  const [on, setOn] = useState(false);
  if (on) return <video src={src} controls autoPlay poster={poster ?? undefined} />;
  return (
    <button type="button" className="xl-poster" onClick={() => setOn(true)} aria-label={`Play ${title}`}>
      {poster ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={poster} alt="" loading="lazy" decoding="async" />
      ) : (
        <span className="xl-poster-blank" />
      )}
      <span className="xl-play" aria-hidden="true">▶</span>
    </button>
  );
}
