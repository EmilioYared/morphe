"use client";

/**
 * The classroom's player (unit@v5, `workflows/classroom.py`): a unit taught as slides whose parts the
 * narration reveals and lights, with quizzes between ideas. Played here, with no model calls: each
 * scene's script runs in order, "reveal" shows a part, "spotlight" lights one, "say" is spoken and shown
 * as the caption: by the browser's own voice, by Kokoro when the learner has had this classroom voiced
 * (`classroom_voice.py`, made only when asked, from the button here), or held for a reading time when
 * the voice is off.
 *
 * The drawings are drawn in ink on white. In Philos the slide is a dark panel and the drawings are
 * turned over to match (`philos.css`), so the model keeps drawing ink on white.
 */
import katex from "katex";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { onCmd } from "@/components/philos/bus";
import type { ClassroomScene, ScenePart } from "@/lib/tutor";

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

function tex(src: string, display: boolean): string {
  try {
    return katex.renderToString(src, { displayMode: display, throwOnError: false });
  } catch {
    return esc(src);
  }
}

/** A line of the slide's words: **bold** and $inline maths$. */
function rich(s: unknown): string {
  const parts = String(s ?? "").split(/(\$[^$]+\$)/g);
  return parts
    .map((p) => (p.length > 2 && p.startsWith("$") && p.endsWith("$") ? tex(p.slice(1, -1), false) : esc(p).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")))
    .join("");
}

function partHtml(p: ScenePart, slug: string): string {
  switch (p.type) {
    case "text":
      return rich(p.text);
    case "bullets":
      return "<ul>" + (p.items ?? []).map((x) => `<li>${rich(x)}</li>`).join("") + "</ul>";
    case "math":
      return tex(p.latex ?? "", true);
    case "table":
      return (
        "<table><thead><tr>" +
        (p.header ?? []).map((h) => `<th>${rich(h)}</th>`).join("") +
        "</tr></thead><tbody>" +
        (p.rows ?? []).map((r) => "<tr>" + r.map((c) => `<td>${rich(c)}</td>`).join("") + "</tr>").join("") +
        "</tbody></table>"
      );
    case "svg":
      // Checked by the workflow: well-formed, a viewBox, no script and no handlers.
      return (p.svg ?? "").replace(/<script[\s\S]*?<\/script>/gi, "");
    case "figure":
      return (
        `<img alt="${esc(p.caption)}" src="/api/books/${slug}/asset?p=${encodeURIComponent(p.src ?? "")}" decoding="async">` +
        (p.caption ? `<figcaption>${rich(p.caption)}</figcaption>` : "")
      );
    case "code":
      return `<pre>${esc(p.code)}</pre>`;
    default:
      return "";
  }
}

function speechOf(s: string): string {
  return s.replace(/\$([^$]+)\$/g, "$1").replace(/\*\*/g, "");
}

type VoiceMode = "off" | "browser" | "kokoro";
const VOICE_KEY = "cp.voice";

interface Natural {
  manifest: { total: number; done: number; finished: boolean; clips: Record<string, { file: string; seconds: number }> } | null;
  making: boolean;
  error: string | null;
}

export function ClassroomPlayer({ slug, scenes, unit, seq = 1 }: { slug: string; scenes: ClassroomScene[]; unit?: string; seq?: number }) {
  const [at, setAt] = useState(0);
  const [shown, setShown] = useState<Set<string>>(new Set());
  const [lit, setLit] = useState<string | null>(null);
  const [said, setSaid] = useState<string>("");
  const [playing, setPlaying] = useState(false);
  const [voice, setVoiceState] = useState<VoiceMode>("browser");
  const [natural, setNatural] = useState<Natural | null>(null);
  const [asking, setAsking] = useState(false);
  const voiceUrl = unit ? `/api/books/${slug}/voice/${unit}?seq=${seq}` : null;
  const setVoice = useCallback((v: VoiceMode) => {
    setVoiceState(v);
    try {
      localStorage.setItem(VOICE_KEY, v);
    } catch {
      /* For this visit. */
    }
  }, []);
  useEffect(() => {
    try {
      const v = localStorage.getItem(VOICE_KEY);
      if (v === "off" || v === "browser" || v === "kokoro") setVoiceState(v);
    } catch {
      /* The browser's voice, then. */
    }
  }, []);
  // What has been voiced for this sitting, read again every few seconds while it is being made.
  const readNatural = useCallback(async () => {
    if (!voiceUrl) return;
    const r = await fetch(voiceUrl, { cache: "no-store" }).catch(() => null);
    if (r?.ok) setNatural((await r.json()) as Natural);
  }, [voiceUrl]);
  useEffect(() => {
    void readNatural();
  }, [readNatural]);
  useEffect(() => {
    if (!natural?.making) return;
    const t = setInterval(readNatural, 3000);
    return () => clearInterval(t);
  }, [natural?.making, readNatural]);
  const makeNatural = async () => {
    if (!voiceUrl) return;
    setAsking(true);
    try {
      const r = await fetch(voiceUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ seq }) });
      const d = (await r.json()) as { error?: string };
      if (!r.ok) setNatural((n) => ({ manifest: n?.manifest ?? null, making: false, error: d.error ?? `Voicing answered ${r.status}` }));
      else await readNatural();
    } finally {
      setAsking(false);
    }
  };
  const naturalReady = Boolean(natural?.manifest?.finished);
  const clipsRef = useRef<Natural["manifest"]>(null);
  clipsRef.current = natural?.manifest ?? null;
  const audio = useRef<HTMLAudioElement | null>(null);
  const [rate, setRate] = useState(1);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [full, setFull] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  // The scenes beside the slide fold away (its button, or "scenes" in the console); remembered here.
  const [listOff, setListOff] = useState(false);
  useEffect(() => {
    try {
      setListOff(localStorage.getItem("ph.cp.scenesOff") === "1");
    } catch {
      /* Shown. */
    }
  }, []);
  const foldList = useCallback((off: boolean) => {
    setListOff(off);
    try {
      localStorage.setItem("ph.cp.scenesOff", off ? "1" : "0");
    } catch {
      /* For this visit. */
    }
  }, []);
  useEffect(
    () =>
      onCmd(({ name }) => {
        if (name === "scenes") foldList(!listOff);
      }),
    [listOff, foldList],
  );
  // The slide is as big as leaves room below it for the narration and the controls: the height from
  // the stage's top to the bottom of what scrolls, measured, so the words spoken are never off screen.
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const box = stage?.closest<HTMLElement>(".fb-room-body") ?? null;
    if (!stage || !box) return;
    const measure = () => {
      const top = stage.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
      stage.style.setProperty("--cp-avail", `${Math.max(240, box.clientHeight - top - 12)}px`);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    return () => ro.disconnect();
  }, [listOff]);
  /** The slide's parts, fitted: their type and drawings scaled down until all of them fit the slide. */
  const partsRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  const token = useRef(0);
  const step = useRef(0);
  /** The script step of the phrase on screen in this scene, -1 before the first. */
  const cur = useRef(-1);
  const voiceRef = useRef(voice);
  const rateRef = useRef(rate);
  voiceRef.current = voice;
  rateRef.current = rate;

  const scene = scenes[at];

  const stop = useCallback(() => {
    token.current++;
    setPlaying(false);
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    audio.current?.pause();
    audio.current = null;
  }, []);

  const go = useCallback(
    (k: number) => {
      stop();
      const n = Math.max(0, Math.min(scenes.length - 1, k));
      setAt(n);
      step.current = 0;
      cur.current = -1;
      setShown(new Set());
      setLit(null);
      const sc = scenes[n];
      setSaid(sc?.kind === "quiz" ? (sc.intro ?? "Answer the questions.") : "");
    },
    [scenes, stop],
  );

  useEffect(() => () => stop(), [stop]);

  // Full screen: the slide, its narration and the controls fill the screen; Esc (or the button) leaves.
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === stageRef.current);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  const toggleFull = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void stageRef.current?.requestFullscreen?.().catch(() => undefined);
  }, []);

  const speak = (text: string, mine: number) =>
    new Promise<void>((done) => {
      const ms = Math.max(1800, (text.split(/\s+/).length * 330) / rateRef.current);
      // Kokoro's clip of this phrase, when this classroom was voiced: played at the chosen speed.
      const clip = voiceRef.current === "kokoro" ? clipsRef.current?.clips[text] : undefined;
      if (clip && voiceUrl) {
        const a = new Audio(`${voiceUrl}&file=${clip.file}`);
        a.playbackRate = rateRef.current;
        audio.current = a;
        let ended = false;
        const fin = () => {
          if (!ended) {
            ended = true;
            if (audio.current === a) audio.current = null;
            done();
          }
        };
        a.onended = fin;
        a.onerror = () => setTimeout(fin, ms);
        if (token.current !== mine) return fin();
        void a.play().catch(() => setTimeout(fin, ms));
        setTimeout(fin, (clip.seconds * 1000) / rateRef.current + 4000);
        return;
      }
      if (voiceRef.current === "off" || !("speechSynthesis" in window)) {
        setTimeout(done, ms);
        return;
      }
      const u = new SpeechSynthesisUtterance(speechOf(text));
      u.rate = rateRef.current;
      let ended = false;
      const fin = () => {
        if (!ended) {
          ended = true;
          done();
        }
      };
      u.onend = fin;
      u.onerror = fin;
      window.speechSynthesis.speak(u);
      setTimeout(fin, ms * 3 + 4000);
      if (token.current !== mine) window.speechSynthesis.cancel();
    });

  const play = async (from = at) => {
    const mine = ++token.current;
    setPlaying(true);
    const sc = scenes[from];
    if (!sc) return;
    if (sc.kind === "quiz") {
      await speak(sc.intro ?? "", mine);
      if (token.current === mine) setPlaying(false);
      return;
    }
    const script = sc.script ?? [];
    while (step.current < script.length && token.current === mine) {
      const j = step.current++;
      const s = script[j];
      if (s.do === "reveal" && s.id) {
        const id = s.id;
        setShown((x) => new Set(x).add(id));
        setLit(id);
      } else if (s.do === "spotlight" && s.id) setLit(s.id);
      else if (s.do === "say" && s.text) {
        cur.current = j;
        setSaid(s.text);
        await speak(s.text, mine);
      }
    }
    if (token.current !== mine) return;
    setLit(null);
    if (from < scenes.length - 1) {
      setAt(from + 1);
      step.current = 0;
      cur.current = -1;
      setShown(new Set());
      const next = scenes[from + 1];
      setSaid(next?.kind === "quiz" ? (next.intro ?? "") : "");
      void play(from + 1);
    } else setPlaying(false);
  };

  /** The script steps that are said, in a scene: its phrases. A quiz has none. */
  const sayAt = (sc: ClassroomScene | undefined) => (sc?.kind === "slide" ? (sc.script ?? []).flatMap((x, j) => (x.do === "say" ? [j] : [])) : []);

  /** Show one phrase as the slide stands when it is said: what was revealed before it, what is lit. Playing
   *  goes on from it; paused stays paused. `j` null is a scene with no phrases (a quiz). */
  const showPhrase = (n: number, j: number | null, resume: boolean) => {
    stop();
    const sc = scenes[n];
    if (!sc) return;
    setAt(n);
    if (j === null) {
      step.current = 0;
      cur.current = -1;
      setShown(new Set());
      setLit(null);
      setSaid(sc.kind === "quiz" ? (sc.intro ?? "Answer the questions.") : "");
      if (resume) void play(n);
      return;
    }
    const script = sc.script ?? [];
    const now = new Set<string>();
    let on: string | null = null;
    for (let i = 0; i < j; i++) {
      const x = script[i];
      if (x.do === "reveal" && x.id) {
        now.add(x.id);
        on = x.id;
      } else if (x.do === "spotlight" && x.id) on = x.id;
    }
    setShown(now);
    setLit(on);
    setSaid(script[j]?.text ?? "");
    cur.current = j;
    step.current = resume ? j : j + 1;
    if (resume) void play(n);
  };

  /** The next or previous phrase, into the next or previous scene at either end. */
  const phrase = (dir: 1 | -1) => {
    let n = at;
    let says = sayAt(scenes[n]);
    const pos = says.indexOf(cur.current);
    let k = dir > 0 ? pos + 1 : (pos === -1 ? -1 : pos - 1);
    if (k >= says.length) {
      n = at + 1;
      if (n >= scenes.length) return;
      says = sayAt(scenes[n]);
      k = 0;
    } else if (k < 0) {
      n = at - 1;
      if (n < 0) return;
      says = sayAt(scenes[n]);
      k = says.length - 1;
    }
    showPhrase(n, says[k] ?? null, playing);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (!t?.closest?.(".fn-cp") && !document.fullscreenElement) return;
      if (e.key === "ArrowRight") go(at + 1);
      else if (e.key === "ArrowLeft") go(at - 1);
      else if (e.key.toLowerCase() === "f") toggleFull();
      else if (e.key === "," || e.key === "<") phrase(-1);
      else if (e.key === "." || e.key === ">") phrase(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Fit a slide that holds more than its page. A line of code cannot wrap, so each code block first
  // takes its own smaller type, just enough for its longest line (`--cfit`; past the smallest it
  // scrolls inside its box), and the rest of the slide keeps its size. Then the whole slide, from full
  // size, steps down until nothing overflows its height or width.
  // Hidden parts keep their place, so they count, and nothing moves when one is revealed.
  const fitParts = useCallback(() => {
    const el = partsRef.current;
    if (!el) return;
    const blocks = [...el.querySelectorAll<HTMLElement>("pre")];
    // Code starts smaller than the prose around it, so it shrinks only a little (to nine tenths) before
    // it wraps its long lines instead: wrapped code reads, code too small to see does not.
    const fitCode = () => {
      for (const pre of blocks) {
        pre.style.setProperty("--cfit", "1");
        pre.classList.remove("wrap");
        if (pre.scrollWidth <= pre.clientWidth + 1) continue;
        const need = Math.floor((pre.clientWidth / pre.scrollWidth) * 100) / 100;
        pre.style.setProperty("--cfit", String(Math.max(0.9, need)));
        if (need < 0.9) pre.classList.add("wrap");
      }
    };
    const over = () => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;
    let f = 1;
    el.classList.remove("scroll");
    el.style.setProperty("--fit", "1");
    fitCode();
    // Down to seven tenths, below which a slide's words are too small to read. A slide that still holds
    // more scrolls inside itself, and the part the narration lights is brought into view: nothing is cut off.
    while (f > 0.7 && over()) {
      f = Math.round((f - 0.05) * 100) / 100;
      el.style.setProperty("--fit", String(f));
    }
    if (over()) el.classList.add("scroll");
    setFit(f);
  }, []);
  useLayoutEffect(fitParts, [at, scenes, fitParts]);
  useEffect(() => {
    if (!lit) return;
    const part = partsRef.current?.querySelector<HTMLElement>(".fn-cp-part.lit");
    if (part && partsRef.current?.classList.contains("scroll")) part.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [lit]);
  // Again once the layout has settled (entering or leaving full screen moves it after this render, which
  // once fitted a slide to the wrong size), whenever the slide changes size, and when one of its images
  // arrives (an image measured before it loaded once left a figure cut off): each changes what fits.
  useEffect(() => {
    let raf = 0;
    const later = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        raf = requestAnimationFrame(fitParts);
      });
    };
    later();
    // The slide's own size is fixed by its 16:9 shape, so fitting the parts inside it never moves it.
    const slide = partsRef.current?.parentElement;
    const ro = slide && typeof ResizeObserver !== "undefined" ? new ResizeObserver(later) : null;
    if (slide && ro) ro.observe(slide);
    const imgs = [...(partsRef.current?.querySelectorAll("img") ?? [])].filter((im) => !im.complete);
    for (const im of imgs) {
      im.addEventListener("load", later);
      im.addEventListener("error", later);
    }
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      for (const im of imgs) {
        im.removeEventListener("load", later);
        im.removeEventListener("error", later);
      }
    };
  }, [at, full, scenes, fitParts]);

  if (!scene) return null;
  const parts = scene.parts ?? [];
  const cols = parts.some((p) => p.side);

  return (
    <div className={`fn-cp${listOff ? " list-off" : ""}`} tabIndex={-1}>
      <nav className="fn-cp-list" aria-label="Scenes" hidden={listOff}>
        <ol>
          {scenes.map((s, i) => (
            <li key={i}>
              <button type="button" aria-current={i === at ? "true" : undefined} onClick={() => go(i)}>
                <small>{i + 1}</small>
                <span>
                  {s.kind === "quiz" ? "Quiz: " : ""}
                  {s.title}
                </span>
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <div className={`fn-cp-stage${full ? " is-full" : ""}`} ref={stageRef}>
        <section className="fn-cp-slide" aria-live="polite">
          <h3 dangerouslySetInnerHTML={{ __html: rich(scene.title) }} />
          {scene.kind === "quiz" ? (
            <div className="fn-cp-quiz">
              {(scene.questions ?? []).map((q, qi) => {
                const key = `${at}:${qi}`;
                const picked = answers[key];
                return (
                  <div key={qi} className="fn-cp-q">
                    <p dangerouslySetInnerHTML={{ __html: `${qi + 1}. ${rich(q.q)}` }} />
                    <div className="fn-cp-opts">
                      {q.options.map((o, oi) => (
                        <button
                          key={oi}
                          type="button"
                          disabled={picked !== undefined}
                          className={picked === undefined ? "" : oi === q.answer ? "right" : oi === picked ? "wrong" : ""}
                          onClick={() => setAnswers((a) => ({ ...a, [key]: oi }))}
                          dangerouslySetInnerHTML={{ __html: rich(o) }}
                        />
                      ))}
                    </div>
                    {picked !== undefined ? (
                      <p className="fn-cp-why" dangerouslySetInnerHTML={{ __html: (picked === q.answer ? "Right. " : "Not quite. ") + rich(q.why) }} />
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className={`fn-cp-parts${cols ? " cols" : ""}`} ref={partsRef} style={{ ["--fit" as string]: fit }}>
              {parts.map((p) => {
                const hidden = p.hidden && !shown.has(p.id);
                return (
                  <div
                    key={p.id}
                    className={`fn-cp-part t-${p.type}${hidden ? " hidden" : ""}${lit === p.id ? " lit" : ""}${p.side ? ` side-${p.side}` : ""}`}
                    role={p.type === "svg" ? "img" : undefined}
                    aria-label={p.type === "svg" ? p.alt : undefined}
                    dangerouslySetInnerHTML={{ __html: partHtml(p, slug) }}
                  />
                );
              })}
            </div>
          )}
        </section>
        <p className="fn-cp-caption" dangerouslySetInnerHTML={{ __html: said ? rich(said) : playing ? "" : "Press Play: the teacher narrates each slide." }} />
        <div className="fn-cp-bar">
          <button type="button" className="fn-cp-fold" onClick={() => foldList(!listOff)} aria-expanded={!listOff} title={listOff ? "Show the scenes beside the slide" : "Hide the scenes, and give the slide the room"}>
            {listOff ? "☰ scenes" : "‹ scenes"}
          </button>
          <button type="button" onClick={() => go(at - 1)} disabled={at === 0}>
            ◀ Back
          </button>
          <button type="button" onClick={() => phrase(-1)} title="The previous phrase (,)" aria-label="Previous phrase">
            ‹
          </button>
          <button type="button" className="primary" onClick={() => (playing ? stop() : void play())}>
            {playing ? "Pause" : "Play"}
          </button>
          <button type="button" onClick={() => phrase(1)} title="The next phrase (.)" aria-label="Next phrase">
            ›
          </button>
          <button type="button" onClick={() => go(at + 1)} disabled={at === scenes.length - 1}>
            Next ▶
          </button>
          <label>
            Speed{" "}
            <select value={rate} onChange={(e) => setRate(Number(e.target.value))}>
              {[0.9, 1, 1.15, 1.3, 1.5, 1.75, 2].map((r) => (
                <option key={r} value={r}>
                  {r}×
                </option>
              ))}
            </select>
          </label>
          <label>
            Voice{" "}
            <select value={voice === "kokoro" && !naturalReady ? "browser" : voice} onChange={(e) => setVoice(e.target.value as VoiceMode)}>
              <option value="off">off</option>
              <option value="browser">browser</option>
              <option value="kokoro" disabled={!naturalReady}>
                {naturalReady ? "Kokoro (natural)" : "Kokoro (not made yet)"}
              </option>
            </select>
          </label>
          {voiceUrl && !naturalReady && (
            natural?.making ? (
              <span className="fn-cp-where" role="status">
                Voicing {natural.manifest?.done ?? 0} of {natural.manifest?.total ?? "…"}
              </span>
            ) : (
              <button type="button" onClick={() => void makeNatural()} disabled={asking}
                title="Record every phrase of this classroom with Kokoro, a natural voice that runs on this machine (about a second a phrase)">
                {asking ? "Starting…" : natural?.manifest?.done ? "Finish the natural voice" : "Make the natural voice"}
              </button>
            )
          )}
          {natural?.error && <span className="fn-cp-where">{natural.error}</span>}
          <button type="button" onClick={toggleFull} title="Full screen (F); Esc leaves">
            {full ? "Exit full screen" : "Full screen"}
          </button>
          <span className="fn-cp-where">
            Scene {at + 1} of {scenes.length}
          </span>
        </div>
      </div>
    </div>
  );
}
