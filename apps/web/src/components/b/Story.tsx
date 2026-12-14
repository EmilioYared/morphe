"use client";

import katex from "katex";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { OPEN_SINGULARITY } from "@/components/b/Keys";
import { tellMorphe } from "@/lib/morphe";
import { Viz } from "@/components/Viz";
import { VideoPlayer } from "@/components/b/VideoPlayer";
import type { Telling, TellingStyle } from "@/lib/story";
import { ManimStory } from "@/components/b/ManimStory";
import { Maths } from "@/components/b/Maths";
import { Diagram, Equation, Numbers, Statement } from "@/components/b/StoryVisuals";
import { MODELS, MODEL_LABELS } from "@/lib/models";
import { renderParts } from "@/lib/renderparts";
import { BEAT_WORDS, back, diagramLevels, forward, start, stepOf, type Place, type Scene, type Story, type Visual } from "@/lib/storytypes";

/**
 * The story channel: a unit told as scenes, one picture held large that changes as its sentences
 * are said, the sentences beside it one at a time. → or space moves on, ← goes back; a scene that
 * asks you to predict waits for you first. V reads it aloud in the browser's own voice, A opens the
 * lesson assistant beside it. Reaching the last sentence marks the story watched.
 */

export interface StoryUnit {
  id: string;
  title: string;
  chapter: string;
  storied: boolean;
  /** How long its story runs, when it has one with timings. */
  seconds?: number | null;
}

function Figure({ slug, v }: { slug: string; v: Extract<Visual, { kind: "figure" }> }) {
  const [html, setHtml] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    renderParts(slug, [`![](<${v.path}>)`])
      .then((h) => !gone && setHtml(h[0] ?? ""))
      .catch(() => !gone && setHtml(""));
    return () => {
      gone = true;
    };
  }, [slug, v.path]);
  return (
    <figure className="fb-st-figure">
      {html === null ? <p className="fb-dim">setting the figure…</p> : <div dangerouslySetInnerHTML={{ __html: html }} />}
      <figcaption>
        <b>{v.label}.</b> {v.caption}
      </figcaption>
    </figure>
  );
}

export function Picture({ slug, scene, said }: { slug: string; scene: Scene; said: number }) {
  const v = scene.visual;
  if (v.kind === "equation") return <Equation v={v} step={said} />;
  if (v.kind === "diagram") return <Diagram v={v} step={said} sentences={scene.narration.length} />;
  if (v.kind === "figure") return <Figure slug={slug} v={v} />;
  if (v.kind === "statement") return <Statement v={v} />;
  if (v.kind === "numbers") return <Numbers v={v} />;
  // A plot, a grid or a net: the tutor's own live figures, with their knobs.
  return (
    <div className="fb-st-live">
      <Viz code={JSON.stringify(v)} />
    </div>
  );
}

/** What a story was told after, in words: other sources by their titles and how they are linked, then
 *  the lessons before it in this source. */
function buildsOn(story: Story): string {
  const parts: string[] = [];
  for (const s of story.after_sources ?? []) {
    const t = s.title.length > 70 ? `${s.title.slice(0, 70)}…` : s.title;
    parts.push(`${t} (${s.how === "cites" ? "which this paper cites" : "which cites this paper"})`);
  }
  if (story.after?.length) parts.push(`the lesson${story.after.length === 1 ? "" : "s"} before (${story.after.join(", ")})`);
  return parts.length ? parts.join(", and ") : "what came before";
}

type Style = "crux" | "video" | "scenes";
const STYLES: { value: Style; name: string; say: string }[] = [
  { value: "crux", name: "Crux first", say: "the whole unit in Manim and voiced, opening on the idea it turns on, every idea given a scene; about 4 minutes and $3 a unit on Sonnet" },
  { value: "video", name: "Story-first video", say: "animated in Manim and voiced, tens of minutes and about $2 a unit on Sonnet" },
  { value: "scenes", name: "Simple diagrams", say: "scenes the app draws, under a minute and a few cents a unit" },
];

/** How a story is told, as a radio group: one line each, with what it costs. */
function StylePick({ style, onPick, name }: { style: Style; onPick: (s: Style) => void; name: string }) {
  return (
    <fieldset className="fb-st-style">
      <legend>Style</legend>
      {STYLES.map((x) => (
        <label key={x.value}>
          <input type="radio" name={name} value={x.value} checked={style === x.value} onChange={() => onPick(x.value)} />
          <span>
            <b>{x.name}</b>, {x.say}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export function StoryChannel({ slug, units, at, story: current, making: madeSoFar, tellings = [] }: {
  slug: string;
  units: StoryUnit[];
  at: string | null;
  story: Story | null;
  making?: Story | null;
  /** Every way this unit has been told, newest of each style; more than one can be switched between. */
  tellings?: Telling[];
}) {
  // Morphe, in the corner, answers questions about this unit while its story is open.
  useEffect(() => {
    if (!at) return;
    tellMorphe({ slug, unit: at, where: "story" });
    return () => tellMorphe(null);
  }, [slug, at]);
  // Which telling is watched: the one chosen last on this machine when this unit has it, else the
  // story in force. Switching only changes what is watched; nothing is moved.
  const [told, setTold] = useState<TellingStyle | null>(null);
  useEffect(() => {
    try {
      const want = localStorage.getItem("ke.story.told") as TellingStyle | null;
      setTold(want && tellings.some((t) => t.style === want) ? want : null);
    } catch {
      setTold(null);
    }
  }, [at, tellings]);
  const tellAs = (s: TellingStyle) => {
    setTold(s);
    try {
      localStorage.setItem("ke.story.told", s);
    } catch {}
  };
  const story = tellings.find((t) => t.style === told)?.story ?? current;
  // A video being made can be watched as it is made: read again every few seconds while a run goes
  // or a part-made video is there, and the room read again once it is kept.
  const [making, setMaking] = useState<Story | null>(madeSoFar ?? null);
  useEffect(() => setMaking(madeSoFar ?? null), [madeSoFar, at]);
  const router = useRouter();
  const [place, setPlace] = useState<Place>(() => (story?.scenes.length ? start(story, 0) : { scene: 0, said: 0 }));
  const [aloud, setAloud] = useState(false);
  // The units are a drawer: closed, the picture takes the width. Remembered on this machine.
  const [railOff, setRailOff] = useState(false);
  useEffect(() => {
    try {
      setRailOff(localStorage.getItem("ke.story.railOff") === "1");
    } catch {
      /* Open, then. */
    }
  }, []);
  const foldRail = (off: boolean) => {
    setRailOff(off);
    try {
      localStorage.setItem("ke.story.railOff", off ? "1" : "0");
    } catch {
      /* For this visit only. */
    }
  };
  const [model, setModel] = useState("sonnet");
  // How a story is told: crux first in Manim (the default), the story-first Manim video, or simple diagrams drawn by the
  // app, said once and briefly. The one chosen last is remembered on this machine.
  const [style, setStyle] = useState<Style>("crux");
  useEffect(() => {
    try {
      const kept = localStorage.getItem("ke.story.style.2");
      if (kept === "video" || kept === "scenes") setStyle(kept);
    } catch {}
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem("ke.story.style.2", style);
    } catch {}
  }, [style]);
  const [job, setJob] = useState<{ id: string; state: string } | null>(null);
  const [line, setLine] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Making a unit's story again asks once first: it costs a run, and the new one is shown instead.
  const [again, setAgain] = useState(false);
  useEffect(() => setAgain(false), [at]);
  const said = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (story?.scenes.length) setPlace(start(story, 0));
  }, [story]); // eslint-disable-line react-hooks/exhaustive-deps

  const scene = story?.scenes[place.scene] ?? null;

  // Reaching the last sentence of the last scene is watching the story: what it taught becomes the
  // learner's, for stories made later from the sources linked to this one by citation.
  const marked = useRef<string | null>(null);
  useEffect(() => {
    if (!story || !at || marked.current === story.unit) return;
    const lastScene = story.scenes.length - 1;
    if (place.scene !== lastScene || place.said < story.scenes[lastScene].narration.length - 1) return;
    marked.current = story.unit;
    void fetch(`/api/books/${slug}/story/${at}/seen`, { method: "POST" }).catch(() => undefined);
  }, [story, place, slug, at]);
  const go = useCallback((p: Place) => setPlace(p), []);

  // Keys: on, back, the voice, the assistant. The digits stay the dial's.
  useEffect(() => {
    if (!story) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      if (t?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "ArrowRight" || e.key === " ") go(forward(story, place));
      else if (e.key === "ArrowLeft") go(back(story, place));
      else if (e.key === "v") setAloud((a) => !a);
      else if (e.key === "a") window.dispatchEvent(new Event(OPEN_SINGULARITY));
      else if (e.key === "u") foldRail(!railOff);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [story, place, go, railOff]);

  // The browser's own voice reads each sentence as it is reached.
  useEffect(() => {
    if (!aloud || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const text = scene ? (place.said < 0 ? scene.predict?.question : scene.narration[place.said]) : null;
    if (text) window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
  }, [aloud, place, scene]);
  useEffect(() => () => window.speechSynthesis?.cancel(), []);

  useEffect(() => {
    said.current?.querySelector(".now")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [place]);

  useEffect(() => {
    if (!at || !(making || job?.state === "running")) return;
    const t = setInterval(async () => {
      try {
        const b = (await (await fetch(`/api/books/${slug}/story/${at}`)).json()) as { making?: Story | null };
        if (b.making) setMaking(b.making);
        else if (making) {
          setMaking(null);
          router.refresh();
        }
      } catch {
        // The next reading makes up for it.
      }
    }, 4000);
    return () => clearInterval(t);
  }, [at, slug, making, job?.state, router]);

  // Making a story runs as a job; its last line shows, and the room is read again when it ends.
  useEffect(() => {
    if (!job || job.state !== "running") return;
    const t = setInterval(async () => {
      try {
        const b = (await (await fetch(`/api/jobs/${job.id}`)).json()) as { job: { id: string; state: string }; log: string };
        const last = b.log.trim().split("\n").filter(Boolean).pop() ?? "";
        // Making every unit's: show each story as soon as it is made, not only at the end.
        setLine((was) => {
          if (/^Unit \d+ of \d+/.test(last) && last !== was) router.refresh();
          return last;
        });
        if (b.job.state !== "running") {
          setJob(b.job);
          router.refresh();
        }
      } catch {
        // The next reading makes up for it.
      }
    }, 3000);
    return () => clearInterval(t);
  }, [job, router]);

  async function make() {
    if (!at) return;
    setError(null);
    const r = await fetch(`/api/books/${slug}/story/${at}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model, style }) });
    const b = (await r.json()) as { job?: { id: string; state: string }; error?: string };
    if (!r.ok || !b.job) setError(b.error ?? `It was not started (${r.status}).`);
    else {
      setJob(b.job);
      setLine("Reading the unit for its ideas…");
    }
  }

  async function makeAll() {
    setError(null);
    const r = await fetch(`/api/books/${slug}/story`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model, style }) });
    const b = (await r.json()) as { job?: { id: string; state: string }; error?: string };
    if (!r.ok || !b.job) setError(b.error ?? `It was not started (${r.status}).`);
    else {
      setJob(b.job);
      setLine("Starting with the first unit without a story…");
    }
  }

  const unit = units.find((u) => u.id === at) ?? null;
  const left = units.filter((u) => !u.storied).length;
  return (
    <div className={`fb-st${railOff ? " rail-off" : ""}`}>
      <nav className="fb-st-rail" aria-label="Units">
        <button type="button" className="fb-st-fold" aria-expanded={!railOff} title={railOff ? "Show the units (u)" : "Hide the units, and give the picture the room (u)"} onClick={() => foldRail(!railOff)}>
          {railOff ? "›" : "‹ Hide units"}
        </button>
        <p className="fb-kicker">Units</p>
        <ol>
          {units.map((u) => (
            <li key={u.id}>
              <Link href={`/books/${slug}?ch=story&unit=${u.id}`} aria-current={u.id === at ? "page" : undefined} title={u.chapter || undefined}>
                <span className={`fb-dial-led${u.storied ? " on" : ""}`} aria-hidden="true" />
                <span className="fb-st-rail-t">{u.title}</span>
                <small>
                  {u.id}
                  {u.storied ? ` · has a story${u.seconds ? `, ${Math.floor(u.seconds / 60)}:${String(u.seconds % 60).padStart(2, "0")}` : ""}` : " · no story yet"}
                </small>
              </Link>
            </li>
          ))}
        </ol>
        <div className="fb-st-all">
          {job?.state === "running" ? (
            <p className="fb-st-going" role="status">
              <span className="fb-st-pulse" aria-hidden="true" /> {line}
            </p>
          ) : (
            <>
              <StylePick style={style} onPick={setStyle} name="fb-st-style-rail" />
              <label>
                <span className="fb-dim">Model</span>
                <select value={model} onChange={(e) => setModel(e.target.value)}>
                  {MODELS.map((m) => (
                    <option key={m} value={m}>
                      {MODEL_LABELS[m]}
                    </option>
                  ))}
                </select>
              </label>
              {unit?.storied &&
                (again ? (
                  <div className="fb-st-again" role="group" aria-label="Make this story again">
                    <p>
                      Make &ldquo;{unit.title}&rdquo; again{style === "scenes" ? " as simple diagrams? Under a minute and a few cents" : "? Tens of minutes and a few dollars"} on Sonnet. The story you have now is kept in story/replaced/, not
                      deleted.
                    </p>
                    <button type="button" className="fb-key" onClick={() => { setAgain(false); void make(); }}>
                      Make it again
                    </button>
                    <button type="button" className="fb-key" onClick={() => setAgain(false)}>
                      Keep this one
                    </button>
                  </div>
                ) : (
                  <button type="button" className="fb-key" onClick={() => setAgain(true)}>
                    Make this unit&apos;s story again
                  </button>
                ))}
              {left > 0 ? (
                <>
                  <p className="fb-dim">
                    {left} of {units.length} units have no story. Made one after another, {style === "scenes" ? "as simple diagrams: under a minute and a few cents each" : "story first, in Manim: tens of minutes and a few dollars each"} on Sonnet.
                  </p>
                  <button type="button" className="fb-key" onClick={() => void makeAll()}>
                    Make all {left} stories
                  </button>
                </>
              ) : (
                <p className="fb-dim">Every unit has its story.</p>
              )}
            </>
          )}
          {job?.state === "failed" && <p className="fb-st-bad">It failed. {line}</p>}
        </div>
      </nav>

      {tellings.length > 1 && !making?.video && (
        <div className="fb-st-told" role="tablist" aria-label="How this unit is told">
          <span className="fb-dim">Told as</span>
          {tellings.map((t) => {
            const on = (told ?? tellings.find((x) => x.current)?.style ?? tellings[0].style) === t.style;
            return (
              <button key={t.style} type="button" role="tab" aria-selected={on} className={on ? "on" : undefined} onClick={() => tellAs(t.style)}>
                {t.label}
              </button>
            );
          })}
        </div>
      )}
      {making?.video && at ? (
        <section className="fb-st-video">
          <p className="fb-st-making" role="status">
            <span className="fb-st-pulse" aria-hidden="true" /> Being made: {making.video.ready ?? 0} of {making.video.of ?? "?"} scenes ready. Watch from
            the start; a scene not yet made is waited for.{story ? " The story you had is kept until this one is done." : ""}
          </p>
          <h2 className="fb-h">{making.title || unit?.title}</h2>
          {making.question ? <p className="fb-soft">{making.question}</p> : null}
          <VideoPlayer key={`making-${at}`} video={making.video} media={(f) => `/api/books/${slug}/story/${at}/media?f=${encodeURIComponent(f)}`} />
        </section>
      ) : story?.kind === "video" && story.video && at ? (
        <section className="fb-st-video">
          <h2 className="fb-h">{story.title || unit?.title}</h2>
          {story.question ? <p className="fb-soft">{story.question}</p> : null}
          <VideoPlayer
            key={`${at}-${story.made ?? ""}`}
            video={story.video}
            media={(f) => `/api/books/${slug}/story/${at}/media?f=${encodeURIComponent(f)}`}
            onDone={() => void fetch(`/api/books/${slug}/story/${at}/seen`, { method: "POST" }).catch(() => undefined)}
          />
        </section>
      ) : story?.kind === "manim" && at ? (
        <ManimStory
          slug={slug}
          unit={at}
          story={story}
          onWatched={() => void fetch(`/api/books/${slug}/story/${at}/seen`, { method: "POST" }).catch(() => undefined)}
        />
      ) : !story || !scene ? (
        <section className="fb-st-none">
          <p className="fb-kicker">{unit ? `${unit.id} · no story yet` : "No unit"}</p>
          <h2 className="fb-h">{unit?.title ?? "No unit"}</h2>
          <p className="fb-soft">This unit has no story yet. Choose how it is told, and make it.</p>
          {job?.state === "running" ? (
            <p className="fb-st-going" role="status">
              <span className="fb-st-pulse" aria-hidden="true" /> {line}
            </p>
          ) : (
            <div className="fb-st-make">
              <StylePick style={style} onPick={setStyle} name="fb-st-style-main" />
              <label>
                <span className="fb-dim">Model</span>
                <select value={model} onChange={(e) => setModel(e.target.value)}>
                  {MODELS.map((m) => (
                    <option key={m} value={m}>
                      {MODEL_LABELS[m]}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="fb-key fn-btn-main" disabled={!unit} onClick={() => void make()}>
                Make the story
              </button>
            </div>
          )}
          {job?.state === "failed" && <p className="fb-st-bad">It failed. {line}</p>}
          {error && <p className="fb-st-bad">{error}</p>}
        </section>
      ) : (
        <section className="fb-st-main" aria-label={story.title}>
          <header className="fb-st-head">
            <div>
              <h2 className="fb-h">{story.title}</h2>
              <p className="fb-soft">{story.question}</p>
              {story.assumes && story.assumes.length > 0 && (
                <details className="fb-st-assumes">
                  <summary>Builds on {buildsOn(story)}</summary>
                  <ul>
                    {story.assumes.map((a, i) => {
                      const x = typeof a === "string" ? { from: "", idea: a } : a;
                      const src = story.after_sources?.find((s) => x.from.startsWith(`${s.source}/`));
                      return (
                        <li key={i}>
                          <Maths text={x.idea} />
                          {src && <small className="fb-dim"> from {src.title.length > 60 ? `${src.title.slice(0, 60)}…` : src.title}</small>}
                        </li>
                      );
                    })}
                  </ul>
                </details>
              )}
            </div>
            <div className="fb-st-tools">
              <button type="button" className="fb-key" aria-pressed={aloud} onClick={() => setAloud((a) => !a)}>
                {aloud ? "Reading aloud" : "Read aloud"} <kbd>V</kbd>
              </button>
              <button type="button" className="fb-key" onClick={() => window.dispatchEvent(new Event(OPEN_SINGULARITY))}>
                Ask <kbd>A</kbd>
              </button>
              <Link className="fb-key" href={`/books/${slug}?ch=tutor&unit=${story.unit}`}>
                On to the tutor
              </Link>
            </div>
          </header>

          <ol className="fb-st-strip" aria-label="Scenes">
            {story.scenes.map((s, i) => (
              <li key={s.id}>
                <button
                  type="button"
                  className={i < place.scene ? "past" : i === place.scene ? "now" : undefined}
                  onClick={() => go(start(story, i))}
                  title={`${BEAT_WORDS[s.beat]}: ${s.title}`}
                  aria-label={`Scene ${i + 1}: ${s.title}`}
                />
              </li>
            ))}
          </ol>

          <div className="fb-st-scene">
            <div className="fb-st-stage">
              <p className="fb-kicker fb-st-beat">
                {String(place.scene + 1).padStart(2, "0")} · {BEAT_WORDS[scene.beat]}
                {scene.background && (
                  <span className="fb-st-mark" title="Brings in what a newcomer already knows, not what the unit says">
                    background
                  </span>
                )}
                {scene.ungrounded && (
                  <span className="fb-st-mark doubt" title="Rests on an idea whose sentences were not found in the unit">
                    not found in the text
                  </span>
                )}
              </p>
              <h3 className="fb-st-title"><Maths text={scene.title} /></h3>
              <div className="fb-st-picture" key={scene.id}>
                <Picture slug={slug} scene={scene} said={place.said} />
              </div>
            </div>
            <div className="fb-st-words">
              {scene.predict && (
                <div className={`fb-st-predict${place.said < 0 ? " now" : ""}`}>
                  <p>
                    <b>Predict first.</b> <Maths text={scene.predict.question} />
                  </p>
                  {place.said >= 0 ? (
                    <p className="fb-st-answer">
                      <Maths text={scene.predict.answer} />
                    </p>
                  ) : (
                    <button type="button" className="fb-key" onClick={() => go(forward(story, place))}>
                      Show me
                    </button>
                  )}
                </div>
              )}
              <ol className="fb-st-said" ref={said}>
                {scene.narration.map((n, i) => (
                  <li key={i} className={i === place.said ? "now" : i < place.said ? "past" : "later"}>
                    <Maths text={n} />
                  </li>
                ))}
              </ol>
              <div className="fb-st-nav">
                <button
                  type="button"
                  className="fb-key"
                  onClick={() => go(back(story, place))}
                  disabled={place.scene === 0 && place.said <= (story.scenes[0].predict ? -1 : 0)}
                >
                  ← Back
                </button>
                <span className="fb-dim">
                  Scene {place.scene + 1} of {story.scenes.length}
                </span>
                <button
                  type="button"
                  className="fb-key"
                  onClick={() => go(forward(story, place))}
                  disabled={place.scene === story.scenes.length - 1 && place.said >= scene.narration.length - 1}
                >
                  Next →
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

    </div>
  );
}
