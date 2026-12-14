"use client";

/**
 * Check first, then teach what is new (`frontier.py`). A question for each of the unit's segments,
 * answered before anything is taught; a segment answered right is not taught again, and the lesson
 * starts at the first one missed, one short step a segment, each ending with something to answer.
 * After marking, every question shows the expected answer beside yours, so the check teaches too.
 */
import { useEffect, useRef, useState } from "react";

import { ModelPick } from "@/components/ModelPick";
import { DEFAULT_MODEL, isModel, type ModelName } from "@/lib/models";
import { renderParts } from "@/lib/renderparts";

interface Question {
  id: number;
  segment: number;
  question: string;
  answer: string;
}
interface Turn {
  who: "tutor" | "you";
  segment?: number | null;
  text: string;
}
interface Record_ {
  title?: string;
  segments?: { n: number; words: number }[];
  questions?: Question[];
  unasked?: number[];
  answers?: Record<string, string>;
  marks?: { id: number; segment: number; right: boolean; why: string }[];
  known?: number[];
  missed?: number[];
  turns?: Turn[];
  done?: boolean;
  made?: string;
  /** Every earlier check, with its answers and lesson, oldest first. */
  earlier?: Record_[];
  error?: string;
}

const MODEL_KEY = "ke.check.model";

export function CheckFirst({ slug, unit }: { slug: string; unit: string }) {
  const [rec, setRec] = useState<Record_ | null>(null);
  const [busy, setBusy] = useState<null | "check" | "answer" | "reply">(null);
  const [secs, setSecs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [model, setModel] = useState<ModelName>(DEFAULT_MODEL);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [said, setSaid] = useState("");
  const [html, setHtml] = useState<string[]>([]);
  // Replacing a check asks first: the old one is kept, but it should never be a slip.
  const [sure, setSure] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const url = `/api/books/${slug}/frontier/${unit}`;

  useEffect(() => {
    try {
      const m = localStorage.getItem(MODEL_KEY);
      if (isModel(m)) setModel(m);
    } catch {
      /* The default, then. */
    }
  }, []);

  useEffect(() => {
    let dead = false;
    setRec(null);
    setError(null);
    setAnswers({});
    fetch(url)
      .then((r) => r.json())
      .then((d: Record_) => !dead && (d.error ? setError(d.error) : setRec(d)))
      .catch((e) => !dead && setError(String(e)));
    return () => {
      dead = true;
    };
  }, [url]);

  useEffect(() => {
    if (!busy) return;
    setSecs(0);
    const t = window.setInterval(() => setSecs((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [busy]);

  // The lesson's turns, rendered with the app's Markdown and maths.
  const turns = rec?.turns ?? [];
  const texts = turns.map((t) => t.text);
  const key = texts.join("\u0000");
  useEffect(() => {
    let dead = false;
    if (!texts.length) {
      setHtml([]);
      return;
    }
    renderParts(slug, texts)
      .then((h) => !dead && setHtml(h))
      .catch(() => !dead && setHtml([]));
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, key]);

  useEffect(() => {
    if (turns.length > 1) end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [turns.length]);

  const step = async (body: Record<string, unknown>, which: "check" | "answer" | "reply") => {
    setBusy(which);
    setError(null);
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...body, model, step: which }),
      });
      const d = (await r.json()) as Record_;
      if (!r.ok || d.error) throw new Error(d.error ?? `The ${which} failed.`);
      setRec(d);
      if (which === "reply") setSaid("");
      if (which === "check") setAnswers({});
      setSure(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const pick = (m: ModelName) => {
    setModel(m);
    try {
      localStorage.setItem(MODEL_KEY, m);
    } catch {
      /* For this visit only. */
    }
  };

  const submitOn = (go: () => void) => (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      go();
    }
  };

  if (!rec && !error) return <p className="cf-note">Reading your check…</p>;
  const nSegs = rec?.segments?.length ?? 0;
  const questions = rec?.questions ?? [];
  const marked = !!rec?.marks;
  const working = busy ? `${secs}s` : "";

  return (
    <section className="cf" aria-label="Check first">
      {error && <p className="rwarn">{error}</p>}

      {!questions.length && (
        <div className="cf-intro">
          <p>
            Before anything is taught, answer one question for each segment of this unit. What you get right is not taught again:
            the lesson starts at the first segment you miss, one short step at a time. Leave a box empty when you don't know, which
            is the useful answer here.
          </p>
          <div className="cf-row">
            <ModelPick value={model} onChange={pick} disabled={!!busy} className="tap" label="Model the check runs on" />
            <button className="sgo" disabled={!!busy} aria-busy={busy === "check"} onClick={() => step({}, "check")}>
              {busy === "check" ? `Writing the check… ${working}` : "Write the check"}
            </button>
          </div>
        </div>
      )}

      {questions.length > 0 && !marked && (
        <form
          className="cf-form"
          onSubmit={(e) => {
            e.preventDefault();
            void step({ answers }, "answer");
          }}
        >
          <p className="cf-note">
            {questions.length} question{questions.length === 1 ? "" : "s"}, one a segment
            {rec?.unasked?.length ? ` (segments ${rec.unasked.join(", ")} had none that could be checked, so they are taught)` : ""}.
            A sentence or two is enough. Ctrl+Enter marks them.
          </p>
          <ol>
            {questions.map((q) => (
              <li key={q.id}>
                <label htmlFor={`cf-q${q.id}`}>
                  <span className="cf-seg">segment {q.segment}</span> {q.question}
                </label>
                <textarea
                  id={`cf-q${q.id}`}
                  rows={2}
                  value={answers[String(q.id)] ?? ""}
                  disabled={!!busy}
                  placeholder="Your answer, or leave it empty"
                  onChange={(e) => setAnswers({ ...answers, [String(q.id)]: e.target.value })}
                  onKeyDown={submitOn(() => void step({ answers }, "answer"))}
                />
              </li>
            ))}
          </ol>
          <div className="cf-row">
            <ModelPick value={model} onChange={pick} disabled={!!busy} className="tap" label="Model that marks and teaches" />
            <button type="submit" className="sgo" disabled={!!busy} aria-busy={busy === "answer"}>
              {busy === "answer" ? `Marking, then teaching… ${working}` : "Mark my answers"}
            </button>
            <Again busy={busy} working={working} sure={sure} setSure={setSure} go={() => step({ again: true }, "check")} label="Write a different check" />
          </div>
        </form>
      )}

      {marked && rec && (
        <>
          <div className="cf-result">
            <p>
              {rec.known?.length ? (
                <>
                  You already know <b>{rec.known.length}</b> of {nSegs} segments ({rec.known.join(", ")}), so they are not taught.{" "}
                </>
              ) : (
                <>Nothing here is known yet, so every segment is taught. </>
              )}
              {rec.missed?.length ? <>To learn: {rec.missed.join(", ")}.</> : <>Nothing is left to learn in this unit.</>}
            </p>
            <details>
              <summary>Your answers beside the expected ones</summary>
              <ol className="cf-marks">
                {questions.map((q) => {
                  const m = rec.marks?.find((x) => x.id === q.id);
                  return (
                    <li key={q.id} className={m?.right ? "right" : "wrong"}>
                      <b>
                        {m?.right ? "✓" : "✗"} segment {q.segment}: {q.question}
                      </b>
                      <span>you: {rec.answers?.[String(q.id)]?.trim() || "(left empty)"}</span>
                      <span>expected: {q.answer}</span>
                      {m?.why && <span className="cf-why">{m.why}</span>}
                    </li>
                  );
                })}
              </ol>
            </details>
          </div>

          <div className="cf-lesson">
            {turns.map((t, i) => (
              <div key={i} className={`cf-turn ${t.who}`}>
                <p className="cf-who">
                  {t.who === "you" ? "you" : t.segment ? `the tutor · segment ${t.segment}` : "the tutor"}
                </p>
                {t.who === "tutor" && html[i] ? (
                  <div className="ub-md" dangerouslySetInnerHTML={{ __html: html[i] }} />
                ) : (
                  <p className="cf-plain">{t.text}</p>
                )}
              </div>
            ))}
            <div ref={end} />
          </div>

          {!rec.done ? (
            <form
              className="cf-reply"
              onSubmit={(e) => {
                e.preventDefault();
                if (said.trim()) void step({ said }, "reply");
              }}
            >
              <textarea
                rows={3}
                value={said}
                disabled={!!busy}
                aria-label="Your answer to the tutor"
                placeholder="Answer the tutor's question. Ctrl+Enter sends."
                onChange={(e) => setSaid(e.target.value)}
                onKeyDown={submitOn(() => said.trim() && void step({ said }, "reply"))}
              />
              <div className="cf-row">
                <ModelPick value={model} onChange={pick} disabled={!!busy} className="tap" label="Model that teaches" />
                <button type="submit" className="sgo" disabled={!!busy || !said.trim()} aria-busy={busy === "reply"}>
                  {busy === "reply" ? `Thinking… ${working}` : "Send"}
                </button>
              </div>
            </form>
          ) : (
            <div className="cf-row">
              <p className="cf-note">This unit is done.</p>
              <Again busy={busy} working={working} sure={sure} setSure={setSure} go={() => step({ again: true }, "check")} label="Take a new check" />
            </div>
          )}
        </>
      )}
      {!!rec?.earlier?.length && (
        <details className="cf-earlier">
          <summary>
            Earlier checks on this unit ({rec.earlier.length}), kept as they were
          </summary>
          {[...rec.earlier].reverse().map((e, k) => (
            <article key={k}>
              <p className="cf-who">
                {e.made?.replace("T", " ")} · {e.marks ? `knew ${e.known?.length ? e.known.join(", ") : "none"} of ${e.segments?.length ?? "?"}` : "not answered"}
              </p>
              <ol className="cf-marks">
                {(e.questions ?? []).map((q) => {
                  const m = e.marks?.find((x) => x.id === q.id);
                  return (
                    <li key={q.id} className={m ? (m.right ? "right" : "wrong") : ""}>
                      <b>
                        {m ? (m.right ? "✓ " : "✗ ") : ""}segment {q.segment}: {q.question}
                      </b>
                      {e.answers && <span>you: {e.answers[String(q.id)]?.trim() || "(left empty)"}</span>}
                      <span>expected: {q.answer}</span>
                    </li>
                  );
                })}
              </ol>
              {(e.turns ?? []).map((t, i) => (
                <div key={i} className={`cf-turn ${t.who}`}>
                  <p className="cf-who">{t.who === "you" ? "you" : "the tutor"}</p>
                  <p className="cf-plain">{t.text}</p>
                </div>
              ))}
            </article>
          ))}
        </details>
      )}
    </section>
  );
}

/** Start a new check, after a second press: the one now shown moves to the earlier checks. */
function Again({ busy, working, sure, setSure, go, label }: {
  busy: string | null;
  working: string;
  sure: boolean;
  setSure: (b: boolean) => void;
  go: () => void;
  label: string;
}) {
  if (busy === "check") return <span className="cf-note">Writing a new check… {working}</span>;
  if (!sure)
    return (
      <button type="button" className="cf-quiet" disabled={!!busy} onClick={() => setSure(true)}>
        {label}
      </button>
    );
  return (
    <span className="cf-sure">
      This one moves to the earlier checks below.{" "}
      <button type="button" className="cf-quiet" onClick={go}>
        Yes, write a new one
      </button>{" "}
      <button type="button" className="cf-quiet" onClick={() => setSure(false)}>
        Keep this one
      </button>
    </span>
  );
}
