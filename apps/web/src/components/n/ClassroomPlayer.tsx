"use client";

/**
 * The classroom's player (unit@v5, `workflows/classroom.py`): a unit taught as slides whose parts the
 * narration reveals and lights, with quizzes between ideas. Played here, with no model calls: each
 * scene's script runs in order, "reveal" shows a part, "spotlight" lights one, "say" is spoken by the
 * browser's own voice (or held for a reading time when the voice is off) and shown as the caption.
 *
 * The slide stays a light page in both themes, as a projected slide does: the drawings are drawn in
 * ink on white.
 */
import katex from "katex";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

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

export function ClassroomPlayer({ slug, scenes }: { slug: string; scenes: ClassroomScene[] }) {
  const [at, setAt] = useState(0);
  const [shown, setShown] = useState<Set<string>>(new Set());
  const [lit, setLit] = useState<string | null>(null);
  const [said, setSaid] = useState<string>("");
  const [playing, setPlaying] = useState(false);
  const [voice, setVoice] = useState(true);
  const [rate, setRate] = useState(1);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [full, setFull] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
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
      if (!voiceRef.current || !("speechSynthesis" in window)) {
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

  // Fit a slide that holds more than its page: from full size, down in steps until nothing overflows.
  // Hidden parts keep their place, so they count, and nothing moves when one is revealed.
  const fitParts = useCallback(() => {
    const el = partsRef.current;
    if (!el) return;
    let f = 1;
    el.style.setProperty("--fit", "1");
    while (f > 0.5 && el.scrollHeight > el.clientHeight + 1) {
      f = Math.round((f - 0.05) * 100) / 100;
      el.style.setProperty("--fit", String(f));
    }
    setFit(f);
  }, []);
  useLayoutEffect(fitParts, [at, scenes, fitParts]);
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
    <div className="fn-cp" tabIndex={-1}>
      <nav className="fn-cp-list" aria-label="Scenes">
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
            <input type="checkbox" checked={voice} onChange={(e) => setVoice(e.target.checked)} /> Voice
          </label>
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
