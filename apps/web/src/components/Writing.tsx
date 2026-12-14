"use client";

/**
 * A turn while it is being written.
 *
 * Before the first words there is one thing moving: a row of pixels lit in a slow
 * sweep, like a line being read. Once text arrives, the rail beside it walks in the
 * spectrum's colours, a pixel cursor cycles them at the end of the text, and the
 * newest lines dissolve in through a dither. A model that sends its reply whole,
 * as Claude does here, keeps the sweep and a line saying so.
 *
 * Headings, bold, inline code and code blocks are shown as they are written, so
 * the draft reads like the finished turn. Everything else waits for the finished
 * turn, which is rendered properly; React escapes the text, so nothing in a draft
 * can become markup.
 */
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";

/** What the tutor does to make a turn, in order. */
const STEPS = [
  { name: "reads the lesson", doing: "Reading the lesson" },
  { name: "writes the turn", doing: "Writing the turn" },
  { name: "checks it", doing: "Checking the turn: its picture, what it covered" },
];

/** About how much of the end of the text dissolves in when it arrives. */
const FRESH = 60;

/** Bold and inline code, within one line. */
function inline(line: string, key: string): ReactNode[] {
  return line.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={`${key}-${i}`}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return <code key={`${key}-${i}`}>{part.slice(1, -1)}</code>;
    }
    return <Fragment key={`${key}-${i}`}>{part}</Fragment>;
  });
}

/**
 * The draft, line by line: headings picked out, code blocks set as code, and the
 * lines from `freshFrom` on marked to dissolve in.
 */
function shape(text: string, freshFrom: number, stamp: number): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  let fence: string | null = null;
  for (const [i, line] of text.split("\n").entries()) {
    const start = at;
    at += line.length + 1;
    const fresh = at > freshFrom;
    // The stamp restarts the dissolve each time new text lands on a line.
    const key = fresh ? `l${i}-${stamp}` : `l${i}`;
    const cls = fresh ? " wr-fresh" : "";
    const marker = /^\s*(`{3,}|~{3,})\s*([\w-]*)/.exec(line);
    if (marker && (fence === null || marker[1][0] === fence[0])) {
      fence = fence === null ? marker[1] : null;
      out.push(
        <span key={key} className={`wr-fence${cls}`}>
          {fence !== null ? marker[2] || "code" : ""}
        </span>,
      );
      continue;
    }
    if (fence !== null) {
      out.push(
        <span key={key} className={`wr-code${cls}`}>
          {line || " "}
        </span>,
      );
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      out.push(
        <span
          key={key}
          className={`wr-h wr-h${Math.min(heading[1].length, 3)}${cls}`}
        >
          {inline(heading[2], key)}
        </span>,
      );
      continue;
    }
    out.push(
      <span key={key} className={`wr-line${cls}`}>
        {line ? inline(line, key) : " "}
      </span>,
    );
    void start;
  }
  return out;
}

export function Writing({
  text,
  streams,
  secs,
  ahead = false,
}: {
  text: string | null;
  /** Whether this model streams, which decides what an empty draft means. */
  streams: boolean;
  /** Seconds the turn has taken so far. */
  secs: number;
  /** The turn was begun ahead of the press that is waiting for it. */
  ahead?: boolean;
}) {
  const [rate, setRate] = useState<number | null>(null);
  const seen = useRef<{ at: number; words: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  // Whatever wrote the draft, a line ends at a line feed here.
  const clean = text ? text.replace(/\r\n?/g, "\n") : "";
  const words = clean ? clean.trim().split(/\s+/).filter(Boolean).length : 0;

  // Words per second, from the first words on, so the wait for the prompt to be
  // read is not counted against the writing.
  useEffect(() => {
    if (!words) return;
    const now = Date.now();
    if (!seen.current) seen.current = { at: now, words };
    else if (now > seen.current.at + 1500) {
      setRate((words - seen.current.words) / ((now - seen.current.at) / 1000));
    }
  }, [words]);

  // Follow the writing, but only for a reader already near the bottom: someone
  // who has scrolled up to read is left where they are.
  useEffect(() => {
    let el = box.current?.parentElement ?? null;
    while (
      el &&
      !(
        el.scrollHeight > el.clientHeight &&
        /auto|scroll/.test(getComputedStyle(el).overflowY)
      )
    ) {
      el = el.parentElement;
    }
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 560)
      el.scrollTop = el.scrollHeight;
  }, [clean]);

  // Words seen once means the text has been written and the tutor is now checking it (its picture,
  // what it covered), which a local model does after the writing.
  const wrote = useRef(false);
  if (words) wrote.current = true;
  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;

  if (!clean) {
    const at = wrote.current ? 2 : 0;
    return (
      <div className="sturn tutor wr wr-waiting swait" role="status" aria-live="polite" ref={box}>
        <div className="swait-head">
          <b>{streams ? STEPS[at].doing : "The tutor is working on the turn"}</b>
          <span className="swait-clock mono" aria-label={`${secs} seconds so far`}>
            {clock}
          </span>
        </div>
        {streams ? (
          <ol className="swait-steps">
            {STEPS.map((s, k) => (
              <li key={s.name} className={k < at ? "done" : k === at ? "now" : undefined}>
                <i aria-hidden="true">{k < at ? "✓" : k + 1}</i>
                <span>{s.name}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="swait-note">The reply arrives in one piece, so there is nothing to watch until it is done.</p>
        )}
        <div className="swait-bar" aria-hidden="true">
          <i />
        </div>
        {ahead && <p className="swait-note">Started before you pressed Next, so this is the wait that was left.</p>}
      </div>
    );
  }

  return (
    <div className="sturn tutor wr" role="status" ref={box}>
      <div className="sth">
        <span className="mono">the tutor</span>
        <span className="mono dim">
          {`writing · ${clock} · ${words.toLocaleString()} words${rate && rate > 0 ? ` · ${rate.toFixed(1)} words/s` : ""}`}
        </span>
      </div>
      <div className="stext wr-text">
        {shape(clean, Math.max(0, clean.length - FRESH), clean.length)}
        <span className="wr-caret" aria-hidden="true" />
      </div>
    </div>
  );
}
