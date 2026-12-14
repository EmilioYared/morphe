"use client";

/**
 * A finding explained: one claim of a discovery run told as scenes (`explain.py`), played the way a
 * story is: one picture held large that changes as its sentences are said, → or space on, ← back, a
 * scene that asks you to predict waiting for you first. The last scene, what Lean decided, is
 * written by code from the run's record, and says so. Making one is one model call, said before it
 * is started.
 */
import { useCallback, useEffect, useState } from "react";

import { ManimPlayer } from "@/components/b/ManimStory";
import { Maths } from "@/components/b/Maths";
import { Picture } from "@/components/b/Story";
import { MODELS, MODEL_LABELS } from "@/lib/models";
import { BEAT_WORDS, back, forward, start, type Explanation, type ManimScene, type Place } from "@/lib/storytypes";

function Player({ e, onClose }: { e: Explanation; onClose: () => void }) {
  const [place, setPlace] = useState<Place>(() => start(e, 0));
  const scene = e.scenes[place.scene];
  const go = useCallback((p: Place) => setPlace(p), []);
  const atEnd = place.scene === e.scenes.length - 1 && place.said >= scene.narration.length - 1;

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const t = ev.target instanceof Element ? ev.target : null;
      if (t?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (ev.key === "ArrowRight" || ev.key === " ") go(forward(e, place));
      else if (ev.key === "ArrowLeft") go(back(e, place));
      else return;
      ev.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [e, place, go]);

  return (
    <section className="fb-ex-player" aria-label={e.title}>
      <header className="fb-st-head">
        <div>
          <h3 className="fb-h">{e.title}</h3>
          <p className="fb-soft">
            <Maths text={e.question} />
          </p>
        </div>
        <div className="fb-st-tools">
          <button type="button" className="fb-key" onClick={onClose}>
            close
          </button>
        </div>
      </header>
      <ol className="fb-st-strip" aria-label="Scenes">
        {e.scenes.map((s, i) => (
          <li key={s.id}>
            <button
              type="button"
              className={i < place.scene ? "past" : i === place.scene ? "now" : undefined}
              onClick={() => go(start(e, i))}
              title={`${BEAT_WORDS[s.beat]}: ${s.title}`}
              aria-label={`Scene ${i + 1}: ${s.title}`}
            />
          </li>
        ))}
      </ol>
      <div className="fb-st-scene">
        <div className="fb-st-stage">
          <p className="fb-kicker fb-st-beat">
            {String(place.scene + 1).padStart(2, "0")} · {scene.by_code ? "what lean decided" : BEAT_WORDS[scene.beat]}
            {scene.by_code && (
              <span className="fb-st-mark" title="Written by code from the run's record, not by the model">
                from the record
              </span>
            )}
            {scene.background && (
              <span className="fb-st-mark" title="General knowledge the record does not hold: what a kind of correspondence is">
                background
              </span>
            )}
            {scene.ungrounded && (
              <span className="fb-st-mark doubt" title="Rests on an idea whose lines were not found in the record">
                not found in the record
              </span>
            )}
          </p>
          <h4 className="fb-st-title"><Maths text={scene.title} /></h4>
          <div className={`fb-st-picture${scene.by_code ? " fb-ex-verdict" : ""}`} key={scene.id}>
            {scene.by_code && scene.visual.kind === "statement" ? (
              // Lean, as Lean printed it: never read as maths (Lean has its own `$`).
              <p className="fb-st-statement">{scene.visual.text}</p>
            ) : (
              <Picture slug="" scene={scene} said={place.said} />
            )}
          </div>
        </div>
        <div className="fb-st-words">
          {scene.predict && (
            <div className={`fb-st-predict${place.said < 0 ? " now" : ""}`}>
              <p>
                <b>predict first.</b> <Maths text={scene.predict.question} />
              </p>
              {place.said >= 0 ? (
                <p className="fb-st-answer">
                  <Maths text={scene.predict.answer} />
                </p>
              ) : (
                <button type="button" className="fb-key" onClick={() => go(forward(e, place))}>
                  show me
                </button>
              )}
            </div>
          )}
          <ol className="fb-st-said">
            {scene.narration.map((n, i) => (
              <li key={i} className={i === place.said ? "now" : i < place.said ? "past" : "later"}>
                <Maths text={n} />
              </li>
            ))}
          </ol>
          <div className="fb-st-nav">
            <button type="button" className="fb-key" onClick={() => go(back(e, place))} disabled={place.scene === 0 && place.said <= (e.scenes[0].predict ? -1 : 0)}>
              ← back
            </button>
            <span className="fb-dim">
              scene {place.scene + 1} of {e.scenes.length}
            </span>
            <button type="button" className="fb-key" onClick={() => go(forward(e, place))} disabled={atEnd}>
              on →
            </button>
          </div>
        </div>
      </div>
      {e.problems.length > 0 && (
        <details className="fb-ex-problems">
          <summary>
            {e.problems.length} thing{e.problems.length === 1 ? "" : "s"} taken out or not found while it was checked
          </summary>
          <ul>
            {e.problems.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/** A finding told in Manim, ending on what Lean decided, written from the record by code. */
function ManimFinding({ e, run, claim, onClose }: { e: Explanation; run: string; claim: number; onClose: () => void }) {
  return (
    <ManimPlayer
      title={e.title}
      question={e.question}
      scenes={e.scenes as unknown as ManimScene[]}
      media={(f) => `/api/discover/${run}/explain/${claim}/media?f=${encodeURIComponent(f)}`}
      tools={
        <button type="button" className="fb-key" onClick={onClose}>
          close
        </button>
      }
      after={
        e.verdict?.length ? (
          <div className="fb-ms-verdict">
            <p className="fb-kicker">what lean decided</p>
            {e.verdict.map((v, i) => (
              <p key={i}>
                <Maths text={v} />
              </p>
            ))}
            {e.shown && <pre className="fb-ms-shown">{e.shown}</pre>}
          </div>
        ) : null
      }
    />
  );
}

export function Explain({ run, claim, title }: { run: string; claim: number; title: string }) {
  const [e, setE] = useState<Explanation | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [model, setModel] = useState("sonnet");
  const [job, setJob] = useState<{ id: string; state: string } | null>(null);
  const [line, setLine] = useState("");
  const [error, setError] = useState<string | null>(null);

  const read = useCallback(async () => {
    try {
      const b = (await (await fetch(`/api/discover/${run}/explain/${claim}`)).json()) as { explanation: Explanation | null };
      setE(b.explanation);
      return b.explanation;
    } catch {
      setE(null);
      return null;
    }
  }, [run, claim]);

  useEffect(() => {
    setE(undefined);
    setOpen(false);
    setJob(null);
    setError(null);
    void read();
  }, [read]);

  // The job's last line shows while it runs; when it ends the explanation is read and opened.
  useEffect(() => {
    if (!job || job.state !== "running") return;
    const t = setInterval(async () => {
      try {
        const b = (await (await fetch(`/api/jobs/${job.id}`)).json()) as { job: { id: string; state: string }; log: string };
        setLine(b.log.trim().split("\n").filter(Boolean).pop() ?? "");
        if (b.job.state !== "running") {
          setJob(b.job);
          if (await read()) setOpen(true);
        }
      } catch {
        // The next reading makes up for it.
      }
    }, 3000);
    return () => clearInterval(t);
  }, [job, read]);

  async function make() {
    setError(null);
    const r = await fetch(`/api/discover/${run}/explain/${claim}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model }) });
    const b = (await r.json()) as { job?: { id: string; state: string }; error?: string };
    if (!r.ok || !b.job) setError(b.error ?? `It was not started (${r.status}).`);
    else {
      setJob(b.job);
      setLine("Reading the record…");
    }
  }

  if (e === undefined) return null;
  if (e && open)
    return e.medium === "manim" ? (
      <ManimFinding e={e} run={run} claim={claim} onClose={() => setOpen(false)} />
    ) : (
      <Player e={e} onClose={() => setOpen(false)} />
    );
  return (
    <div className="fb-ex">
      {e ? (
        <button type="button" className="fb-key fb-ex-play" onClick={() => setOpen(true)}>
          ▶ explain this finding <span className="fb-dim">({e.scenes.length} {e.medium === "manim" ? "beats, in manim" : "scenes"})</span>
        </button>
      ) : job?.state === "running" ? (
        <p className="fb-st-going" role="status">
          <span className="fb-st-pulse" aria-hidden="true" /> {line}
        </p>
      ) : (
        <>
          <p className="fb-soft">
            explain &ldquo;{title}&rdquo; as a short film in manim: the two things, the map between them, a case worked by hand, what it keeps, each beat
            animated and voiced. told from this run&apos;s record alone; what lean decided is written from the record, not by the model. about five minutes and
            a dollar or two on sonnet.
          </p>
          <div className="fb-st-make">
            <label>
              <span className="fb-dim">model</span>
              <select value={model} onChange={(ev) => setModel(ev.target.value)}>
                {MODELS.map((m) => (
                  <option key={m} value={m}>
                    {MODEL_LABELS[m]}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="fb-key" onClick={() => void make()}>
              explain it
            </button>
          </div>
        </>
      )}
      {job?.state === "failed" && <p className="fb-st-bad">it failed. {line}</p>}
      {error && <p className="fb-st-bad">{error}</p>}
    </div>
  );
}
