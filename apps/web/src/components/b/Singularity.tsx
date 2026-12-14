"use client";

/**
 * Morphe, in the corner of every page: the assistants' one face. In a source's story or tutor he is
 * the lesson assistant (questions about this lesson; the page tells him which, `lib/morphe.ts`);
 * everywhere else he is the Librarian. Morphe: a single line of
 * light that keeps finding its shape (`morph.ts`). It drifts between forms while it waits, holds
 * still when pointed at, morphs fast while the conversation is waiting on an answer, and settles
 * into the trefoil knot, the logo, when the answer comes. Pressed, it opens the conversation,
 * built into the page but mounted only then, so it never takes the focus.
 *
 * (The file keeps its old name, Singularity, so the places that open it need not change.)
 */
import { useEffect, useRef, useState } from "react";

import { OPEN_SINGULARITY } from "@/components/b/Keys";
import { Form, strokeForm, type Mood } from "@/components/b/morph";
import { Ask } from "@/components/Ask";
import { LibrarianChat } from "@/components/c/Librarian";
import { currentLesson, MORPHE_LESSON, type Lesson } from "@/lib/morphe";
import { Enhanceable } from "@/components/b/enhance/Enhanceable";
import { loopTubes } from "@/lib/enhance";

const GREETING =
  "I'm Morphe. Everything here becomes a form in the end. Ask what you left unfinished, what today holds, or how any of this works.";

/** What the conversation sends while it waits on the model, and when the answer is in. */
const BUSY = "c-librarian-busy";
const SIZE = 76;

export function Singularity() {
  const [open, setOpen] = useState(false);
  // The lesson on this page, if it has one: then he answers about it.
  const [lesson, setLesson] = useState<Lesson | null>(null);
  useEffect(() => {
    setLesson(currentLesson());
    const on = (e: Event) => setLesson((e as CustomEvent<Lesson | null>).detail);
    window.addEventListener(MORPHE_LESSON, on);
    return () => window.removeEventListener(MORPHE_LESSON, on);
  }, []);
  const [near, setNear] = useState(false);
  const [busy, setBusy] = useState(false);
  const [kept, setKept] = useState(false);
  const pic = useRef<HTMLCanvasElement>(null);
  const form = useRef(new Form());

  // The conversation's own signal: thinking while it waits, then the knot when the answer comes.
  useEffect(() => {
    let t = 0;
    const on = (e: Event) => {
      const b = (e as CustomEvent<boolean>).detail;
      setBusy(b);
      if (!b) {
        setKept(true);
        window.clearTimeout(t);
        t = window.setTimeout(() => setKept(false), 2600);
      }
    };
    window.addEventListener(BUSY, on);
    return () => {
      window.removeEventListener(BUSY, on);
      window.clearTimeout(t);
    };
  }, []);

  const mood: Mood = busy ? "think" : kept ? "kept" : near ? "near" : "rest";

  useEffect(() => {
    const canvas = pic.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = SIZE * dpr;
    canvas.height = SIZE * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    form.current.set(still ? "kept" : mood, performance.now() / 1000);
    if (still) {
      const { p } = form.current.at(performance.now() / 1000 + 2);
      strokeForm(ctx, p, SIZE, 1, { spread: 0.9, width: 1.7 });
      return;
    }
    let raf = 0;
    let last = 0;
    const frame = (ms: number) => {
      raf = requestAnimationFrame(frame);
      if (document.hidden || ms - last < 1000 / 30) return;
      last = ms;
      const { p, glow } = form.current.at(ms / 1000);
      // The last frame fades toward transparent, not toward black: a trail with nothing behind it.
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "rgba(0,0,0,0.42)";
      ctx.fillRect(0, 0, SIZE, SIZE);
      ctx.globalCompositeOperation = "source-over";
      strokeForm(ctx, p, SIZE, glow, { spread: 0.9, width: 1.7 });
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [mood]);

  // Opened from the keyboard: the finder asks by event here, or by address from another page.
  useEffect(() => {
    const ask = () => setOpen(true);
    window.addEventListener(OPEN_SINGULARITY, ask);
    if (
      window.location.hash === "#singularity" ||
      window.location.hash === "#morphe"
    )
      setOpen(true);
    return () => window.removeEventListener(OPEN_SINGULARITY, ask);
  }, []);

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open]);

  return (
    <>
      {open && (
        <div className={`fb-c fb-sing-panel${lesson ? " lesson" : ""}`} role="dialog" aria-label={lesson ? "Morphe, about this lesson" : "Morphe"}>
          {lesson ? (
            <Ask slug={lesson.slug} unit={lesson.unit} docked />
          ) : (
            <LibrarianChat
              name="Morphe"
              greeting={GREETING}
              onClose={() => setOpen(false)}
            
            />
          )}
        </div>
      )}
      <button
        type="button"
        className={`fb-sing fb-morphe${open ? " open" : ""}`}
        aria-expanded={open}
        aria-label={
          open ? "Close the conversation with Morphe" : lesson ? "Ask Morphe about this lesson" : "Talk to Morphe"
        }
        onClick={() => setOpen((o) => !o)}
        onPointerEnter={() => setNear(true)}
        onPointerLeave={() => setNear(false)}
        onFocus={() => setNear(true)}
        onBlur={() => setNear(false)}
      >
        <Enhanceable
          id="morphe"
          label="Morphe"
          shape={(_t, level) =>
            loopTubes(
              form.current.at(performance.now() / 1000).p.map(([x, y]) => [x, -y] as [number, number]),
              (i, n) => 0.22 * Math.sin((i / n) * Math.PI * 6),
              0.075,
              [0.82, 0.9, 1],
              1.1,
              level >= 3 ? 2 : 4,
            )
          }
        >
          <canvas
            ref={pic}
            className="fb-morphe-pic"
            style={{ width: SIZE, height: SIZE }}
            aria-hidden="true"
          />
        </Enhanceable>
        <span className="fb-sing-name">{open ? "close" : "morphe"}</span>
      </button>
    </>
  );
}
