"use client";

/**
 * Stage four, actually running: the sitting, as a transcript you can answer.
 *
 * The prompt tabs answer "what will it be told". This one answers the
 * question that matters more and cannot be answered by reading a prompt:
 * whether what comes back is any good. So each turn carries what could be
 * checked about it mechanically — and, as loudly, what could not.
 *
 * Turns are rendered, because the tutor writes real markdown — headings,
 * pipe tables and LaTeX — and 68 pieces of `$...$` shown as source is not
 * something anyone can judge. The raw text is one click away and kept for
 * the case rendering hides: a table the tutor wrote wrongly still renders
 * as *a* table, and that is a finding about the tutor.
 */
import { TaughtFromSitting } from "@/components/TaughtFromSitting";
import { ClassroomPlayer } from "@/components/n/ClassroomPlayer";
import { Viz } from "@/components/Viz";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { failed, type Audit, type IdeaPlan, type Sitting as Rec, type Turn } from "@/lib/tutor";
import { ModelPick } from "@/components/ModelPick";
import { Writing } from "@/components/Writing";
import { type ModelName } from "@/lib/models";
import { place, tone } from "@/lib/spectrum";

const WHY: Record<string, string> = {
  escape_line:
    "a question was asked without the unfamiliar-term line, so a learner who has not met a term has no way to say so",
  open_prose:
    "options were offered; Interaction.invariants says an independent attempt is open prose, because options measure recognition",
  worked_numbers:
    "a teaching turn with no numeric value in it — the worked-instance rule asks for actual values, not a rule in variables",
  taught_what_was_due:
    "a concept from the beat this turn owed was never mentioned",
  said_uncalibrated:
    "nothing has been measured for this book and the turn did not say so, which presents a default level as a measured one",
};

const LABEL: Record<string, string> = {
  escape_line: "escape line",
  open_prose: "open prose",
  worked_numbers: "worked numbers",
  taught_what_was_due: "taught the beat",
  said_uncalibrated: "declared the cold start",
};

function Measures({ a }: { a: Audit }) {
  const bad = failed(a);
  const pass = Object.entries(a.checks).filter(([, v]) => v === true).length;
  const n = (k: number, one: string, many = `${one}s`) => `${k.toLocaleString()} ${k === 1 ? one : many}`;
  return (
    <div className="smeas">
      <span>{n(a.words, "word")}</span>
      <span>{n(a.questions, "question")}</span>
      {a.coverage !== null && (
        <span title={a.seen.join(", ")}>
          names {Math.round(a.coverage * 100)}% of the unit&apos;s terms
        </span>
      )}
      <span title="numeric values, which the worked-instance rule asks for">{n(a.numbers, "number")}</span>
      {a.figures > 0 && (
        <span
          title={
            a.embeds > 0
              ? "figures drawn in the turn, of the figures it mentions"
              : "figures mentioned, none drawn: the unit has them and they render"
          }
        >
          {a.embeds} of {n(a.figures, "figure")} drawn
        </span>
      )}
      {a.asks_first_at !== null && (
        <span title="where the first question falls in the turn: a socratic turn asks near the start, a direct one near the end">
          first question {Math.round(a.asks_first_at * 100)}% of the way in
        </span>
      )}
      {bad.length === 0 ? (
        <span className="sok">{pass === 1 ? "1 check passes" : `${pass} checks pass`}</span>
      ) : (
        bad.map((k) => (
          <span key={k} className="sbad" title={WHY[k]}>
            {LABEL[k] ?? k}
          </span>
        ))
      )}
    </div>
  );
}

/**
 * A turn's body. Rendered HTML comes from `renderTurn` on the server,
 * sanitized there before KaTeX runs, so nothing the model wrote reaches
 * the page as markup.
 *
 * A turn carrying figures arrives already cut into parts: prose as HTML,
 * each ```viz block as the JSON its component draws from. Interleaved in
 * order, so a figure stays where the explanation put it.
 */
function Body({ t, raw }: { t: Turn; raw: boolean }) {
  if (raw) return <div className="stext">{t.text}</div>;

  if (t.parts && t.parts.length > 0) {
    return (
      <div className="stext md">
        {t.parts.map((p, i) =>
          p.kind === "viz" ? (
            <Viz key={i} code={p.spec} whole />
          ) : (
            <div key={i} dangerouslySetInnerHTML={{ __html: p.html }} />
          ),
        )}
      </div>
    );
  }

  if (!t.html) return <div className="stext">{t.text}</div>;
  return <div className="stext md" dangerouslySetInnerHTML={{ __html: t.html }} />;
}

/**
 * A unit taught by its ideas, in the segment strip's place: a block for each idea of the plan, as
 * wide as its source words, the ones this sitting teaches full and the rest faded, each taught one
 * marked. Pressed, an idea opens beneath the line with its crux.
 */
function IdeaStrip({ plan, mine, taught }: { plan: IdeaPlan; mine: number[]; taught: number[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const n = plan.ideas.length;
  const total = plan.ideas.reduce((s, i) => s + i.words, 0);
  const now = taught.length ? taught[taught.length - 1] : null;
  return (
    <div className="seg-strip">
      <div className="seg-strip-head">
        <span>
          {n} idea{n === 1 ? "" : "s"} in {plan.groups.length} sitting{plan.groups.length === 1 ? "" : "s"},{" "}
          {total.toLocaleString()} words
          {now !== null && ` · this turn: idea ${now + 1}, ${plan.ideas[now].title}`}
        </span>
        <span className="seg-strip-hint">press one to read its crux</span>
      </div>
      <ol className="seg-strip-line" aria-label="The unit's ideas">
        {plan.ideas.map((idea, k) => (
          <li
            key={k}
            style={{ flexGrow: Math.max(1, idea.words), ...(tone(k, n) as CSSProperties), opacity: mine.includes(k) ? 1 : 0.4 }}
          >
            <button
              type="button"
              className={open === k || now === k ? "on" : undefined}
              aria-expanded={open === k}
              title={`Idea ${k + 1}: ${idea.title}${taught.includes(k) ? " (taught)" : mine.includes(k) ? "" : " (another sitting's)"}`}
              onClick={() => setOpen(open === k ? null : k)}
            >
              {taught.includes(k) ? `${k + 1}✓` : k + 1}
            </button>
          </li>
        ))}
      </ol>
      {plan.attached.length > 0 && (
        <p className="seg-strip-note">
          {plan.attached.length} sentence{plan.attached.length === 1 ? "" : "s"} the plan left out went to the idea beside
          {plan.attached.length === 1 ? " it" : " them"}.
        </p>
      )}
      {open !== null && (
        <article className="seg-strip-open" style={tone(open, n) as CSSProperties} aria-label={`Idea ${open + 1}`}>
          <header>
            <b>
              Idea {open + 1}: {plan.ideas[open].title}
            </b>{" "}
            <span>{plan.ideas[open].words} words</span>
            <button type="button" onClick={() => setOpen(null)} aria-label="Close the idea">
              ×
            </button>
          </header>
          <p>{plan.ideas[open].crux}</p>
        </article>
      )}
    </div>
  );
}

/** What made a turn, for the machine's Inspect (`lib/inspect.ts`): the teaching version, its place, whether it asks. */
type Made = { teach?: string; index: number; questions?: string };

function TurnView({ t, raw, made }: { t: Turn; raw: boolean; made?: Made }) {
  const mark = made
    ? { "data-made": "turn", "data-teach": made.teach ?? "", "data-turn": made.index, "data-questions": made.questions ?? "", "data-idea": t.idea ? String(t.idea) : "" }
    : {};
  if (t.role === "learner") {
    return (
      <div className="sturn learner" {...mark}>
        <div className="sth mono">you</div>
        <div className="stext">{t.text}</div>
      </div>
    );
  }
  const a = t.audit;
  return (
    <div className="sturn tutor" {...mark}>
      <div className="sth">
        <span className="mono">the tutor</span>
        {t.idea && (
          <span className="mono">
            idea {t.idea}: {t.title}
          </span>
        )}
        <span className="mono dim">
          {t.model} · {((t.ms ?? 0) / 1000).toFixed(1)}s ·{" "}
          {(t.output_tokens ?? 0).toLocaleString()} tokens out
        </span>
      </div>
      {a && <Measures a={a} />}
      {a && a.options > 0 && (
        <div className="swarn">
          Options offered, which the invariants forbid:{" "}
          <code className="mono">{a.option_lines.join("  ")}</code>
        </div>
      )}
      {a && a.defer_phrases.length > 0 && (
        <div className="snote">
          Mentions dropping something ({a.defer_phrases.join(", ")}). Naming a second
          sitting is required when the plan has one — read the close before calling it
          a defect.
        </div>
      )}
      <Body t={t} raw={raw} />
      {a && (
        <details className="sunchecked">
          <summary>What this does not check</summary>
          <ul>
            {a.unchecked.map((u) => (
              <li key={u}>{u}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/**
 * Whether the tutor's last turn closes the unit, by its own words ("the unit is done", "that finishes
 * all five segments") or, taught by ideas, by every idea being taught with none left. Only a
 * suggestion: ending is the learner's press, and the box stays until it is pressed.
 */
function saysDone(rec: Rec): boolean {
  if (rec.plan) return Boolean(rec.done) && (rec.left ?? 0) === 0;
  const last = [...rec.turns].reverse().find((t) => t.role === "tutor");
  if (!last) return false;
  return /\b(unit is (done|complete|finished)|(finishes|completes|covers) (all|every|the last)\b[^.]*\bsegments?|that (finishes|completes|wraps up) the unit|we('| ha)ve (finished|completed|covered) (the|this) unit|end of the unit)\b/i.test(
    last.text ?? "",
  );
}

export function Sitting({
  slug,
  unit,
  knobs,
  onRan,
  cold = false,
  strip,
}: {
  slug: string;
  unit: string;
  /** The unit's segment strip, shown above the sitting unless it is taught by a plan of ideas. */
  strip?: ReactNode;
  /** The panel's current overrides. Used to open a sitting, never to change one. */
  knobs: Record<string, string>;
  onRan?: () => void;
  /** Nothing has been measured about the learner: the page says so, so the tutor's first sentence can
   *  teach (Interaction.md, `uncalibrated_notice: header`). */
  cold?: boolean;
}) {
  const [rec, setRec] = useState<Rec | null>(null);
  const [loading, setLoading] = useState(true);
  /** The model a new sitting runs on. Its later turns keep the one it opened with. */
  const [model, setModel] = useState<ModelName>("local");
  /** The tutor this source's flow chose (`/api/books/<slug>/flow`): which one teaches is the flow's, not this page's. */
  const [tutor, setTutor] = useState<{ flow: string; id: string; about: string; settings?: Record<string, unknown> } | null>(null);
  const [busy, setBusy] = useState<"" | "run" | "say" | "reset" | "again" | "over" | "end">("");
  /** This unit has a plan of ideas (planned in the Ideas tab): a crux-first sitting with no questions teaches by it. */
  const [planned, setPlanned] = useState(false);
  /** That plan, in the idea strip's shape: shown before the first sitting when it will teach by it. */
  const [ahead, setAhead] = useState<IdeaPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [secs, setSecs] = useState(0);
  const [raw, setRaw] = useState(false);
  /** Which sitting is on screen; `null` is the latest, which is the default. */
  const [seq, setSeq] = useState<number | null>(null);
  /** Bumped to re-read the same URL after a reset has changed what is there. */
  const [reload, setReload] = useState(0);
  const tail = useRef<HTMLDivElement>(null);
  /** The turn being written, while a local model streams it. */
  const [draft, setDraft] = useState<string | null>(null);
  /** The turn after the one on screen, being made (or made) while the learner reads: one ahead, never more. */
  const nextTurn = useRef<{ key: string; at: number; done: Promise<void> } | null>(null);
  /** Seconds a turn had already taken when Next was pressed for it. */
  const [lead, setLead] = useState(0);
  /** This unit's classroom being made in the background (lib/classroom.ts), or failed to be. */
  const [making, setMaking] = useState<{ state: "running" | "failed"; started: string; error?: string } | null>(null);
  /** Seconds since it was started, ticking while it is made. */
  const [makingSecs, setMakingSecs] = useState(0);

  const url = `/api/books/${slug}/sitting/${unit}`;

  // A classroom being made: read again every five seconds until its sitting is there, and count the time.
  useEffect(() => {
    if (making?.state !== "running") return;
    const t0 = Date.parse(making.started);
    const tick = setInterval(() => setMakingSecs(Math.max(0, Math.floor((Date.now() - t0) / 1000))), 1000);
    let dead = false;
    const poll = setInterval(async () => {
      const r = await fetch(url, { cache: "no-store" }).catch(() => null);
      if (!r?.ok || dead) return;
      const d = (await r.json()) as { sitting: Rec | null; making?: typeof making };
      if (dead) return;
      if (d.sitting) {
        setRec(d.sitting);
        setMaking(null);
        onRan?.();
      } else setMaking(d.making ?? null);
    }, 5000);
    return () => {
      dead = true;
      clearInterval(tick);
      clearInterval(poll);
    };
  }, [making, url, onRan]);
  const at = seq === null ? url : `${url}?seq=${seq}`;

  // A different unit is a different sitting to be looking at, and keeping
  // `seq` across the change would open unit B at the number that happened
  // to be showing for unit A.
  useEffect(() => setSeq(null), [unit]);

  useEffect(() => {
    let dead = false;
    void fetch(`/api/books/${slug}/flow`, { cache: "no-store" })
      .then((r) => r.json())
      .then((f: { flow?: string; blocks?: Record<string, { id: string; about: string; settings?: Record<string, unknown> }> }) => {
        if (!dead && f.flow && f.blocks?.tutor) setTutor({ flow: f.flow, ...f.blocks.tutor });
      })
      .catch(() => undefined);
    return () => {
      dead = true;
    };
  }, [slug, reload]);

  useEffect(() => {
    let dead = false;
    void fetch(`/api/books/${slug}/ideas`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { planned?: string[] }) => {
        if (dead) return;
        const has = (d.planned ?? []).includes(unit);
        setPlanned(has);
        if (!has) {
          setAhead(null);
          return;
        }
        void fetch(`/api/books/${slug}/segments/${unit}/plan`, { cache: "no-store" })
          .then((r) => r.json())
          .then((v: { plan?: { ideas: { title: string; crux: string; sentences: number[] }[]; groups: number[][]; attached: number[]; sentences: { n: number; words: number }[] } | null }) => {
            if (dead || !v.plan) return;
            const words = new Map(v.plan.sentences.map((x) => [x.n, x.words]));
            setAhead({
              ideas: v.plan.ideas.map((i) => ({ title: i.title, crux: i.crux, words: i.sentences.reduce((n, k) => n + (words.get(k) ?? 0), 0) })),
              groups: v.plan.groups,
              attached: v.plan.attached,
            });
          })
          .catch(() => undefined);
      })
      .catch(() => undefined);
    return () => {
      dead = true;
    };
  }, [slug, unit]);

  useEffect(() => {
    let dead = false;
    setLoading(true);
    setRec(null);
    setError(null);
    void (async () => {
      try {
        const r = await fetch(at);
        const d = (await r.json()) as { sitting: Rec | null; error?: string; making?: typeof making };
        if (dead) return;
        if (!r.ok) setError(d.error ?? `could not read the sitting (${r.status})`);
        else {
          setRec(d.sitting);
          setMaking(d.sitting ? null : (d.making ?? null));
        }
      } catch (e) {
        if (!dead) setError(String(e));
      } finally {
        if (!dead) setLoading(false);
      }
    })();
    return () => {
      dead = true;
    };
  }, [at, reload]);

  // While a turn runs, its draft is read a little more than once a second.
  const writing = busy === "run" || busy === "say" || busy === "again";
  useEffect(() => {
    if (!writing) return setDraft(null);
    let dead = false;
    const read = async () => {
      try {
        const r = await fetch(`${url}?draft=1`);
        const d = (await r.json()) as { draft?: string | null };
        if (!dead) setDraft(d.draft ?? null);
      } catch {
        /* The next read catches up. */
      }
    };
    const t = setInterval(() => void read(), 700);
    void read();
    return () => {
      dead = true;
      clearInterval(t);
    };
  }, [writing, url]);

  /** Whether the model running this turn streams: only the one on this machine does. */
  const streams = (rec?.model ?? model).startsWith("local");

  // A turn is a model call and has taken thirty-five seconds. A spinner
  // with no number reads as a hang at about ten.
  useEffect(() => {
    if (!busy) return setSecs(0);
    const t = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);

  // With no questions, the turn after the one on screen is made while it is read, so Next has it ready.
  // It is kept beside the sitting's record and enters it, in order, only when Next is pressed.
  useEffect(() => {
    if (!rec || busy) return;
    const latest = rec.seqs?.length ? rec.seqs[rec.seqs.length - 1] : (rec.seq ?? 1);
    const open = rec.knobs?.questions === "off" && (rec.seq ?? 1) === latest && (rec.plan ? !rec.done : !rec.full);
    if (!open) return;
    const key = `${rec.seq ?? 1}:${rec.turns.length}`;
    if (nextTurn.current?.key === key) return;
    const done = fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ say: "Next.", ahead: true }),
    }).then(
      () => undefined,
      () => undefined,
    );
    nextTurn.current = { key, at: Date.now(), done };
  }, [rec, busy, url]);

  const send = useCallback(
    async (body: object, kind: "run" | "say" | "again" | "end") => {
      setBusy(kind);
      setError(null);
      try {
        const r = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        const d = (await r.json()) as { sitting?: Rec; error?: string; refused?: string[]; making?: typeof making };
        if (!r.ok) setError(d.error ?? `the turn failed (${r.status})`);
        else {
          setRec(d.sitting ?? null);
          if (d.making !== undefined) setMaking(d.making ?? null);
          setReply("");
          // A continuation makes a new latest, and that is the one just
          // returned: stay on "latest" rather than pinning the number we
          // happened to be viewing, which is now the older sitting.
          if (kind === "again") setSeq(null);
          if (kind === "end" && d.sitting) {
            window.dispatchEvent(new CustomEvent("ke-unit-ended", { detail: { unit, ended: Boolean(d.sitting.ended) } }));
          }
          if (d.refused?.length) setError(`ignored, not a known value: ${d.refused.join(", ")}`);
          onRan?.();
          requestAnimationFrame(() =>
            tail.current?.scrollIntoView({ behavior: "smooth", block: "end" }),
          );
        }
      } catch (e) {
        setError(String(e));
      } finally {
        setBusy("");
      }
    },
    [url, onRan],
  );

  /** Next: take the turn made ahead (waiting for it if it is still being made); make one now if there is none. */
  const next = useCallback(async () => {
    if (!rec) return;
    const made = nextTurn.current?.key === `${rec.seq ?? 1}:${rec.turns.length}` ? nextTurn.current : null;
    setBusy("say");
    setError(null);
    setLead(made ? Math.floor((Date.now() - made.at) / 1000) : 0);
    let taken = false;
    try {
      if (made) await made.done;
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ take: true }),
      });
      const d = (await r.json()) as { sitting?: Rec | null };
      if (r.ok && d.sitting) {
        setRec(d.sitting);
        onRan?.();
        taken = true;
        requestAnimationFrame(() => tail.current?.scrollIntoView({ behavior: "smooth", block: "end" }));
      }
    } catch {
      /* Made on the spot below. */
    }
    setLead(0);
    if (taken) setBusy("");
    else await send({ say: "Next." }, "say");
  }, [rec, url, onRan, send]);

  const startOver = useCallback(async () => {
    setBusy("over");
    setError(null);
    try {
      const r = await fetch(`${url}?all=1`, { method: "DELETE" });
      const d = (await r.json()) as { error?: string };
      if (!r.ok) setError(d.error ?? "starting over failed");
      else {
        setSeq(null);
        setReload((n) => n + 1);
        onRan?.();
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }, [url, onRan]);

  const reset = useCallback(async () => {
    setBusy("reset");
    setError(null);
    try {
      const r = await fetch(at, { method: "DELETE" });
      const d = (await r.json()) as { error?: string };
      if (!r.ok) setError(d.error ?? "the reset failed");
      else {
        // Not `setRec(null)`. A unit that was continued still has its
        // earlier sitting after the latest is thrown away, and blanking
        // the panel would report the unit as never run. Re-reading is what
        // knows the difference.
        setSeq(null);
        setReload((n) => n + 1);
        onRan?.();
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy("");
    }
  }, [at, onRan]);

  if (loading)
    return (
      <>
        {strip}
        <p className="asub">Reading the sitting…</p>
      </>
    );

  const drift = rec
    ? Object.entries(knobs).filter(([k, v]) => String(rec.knobs[k]) !== v)
    : [];

  // A unit can have more than one sitting: the round-trip cap stops a long
  // one with the unit unfinished, and continuing opens the next beside it
  // rather than over it. `mine` is the one on screen, `last` the one a
  // reply would reach, and `back` says those differ.
  const seqs = rec?.seqs ?? [];
  const mine = rec?.seq ?? 1;
  const last = seqs.length ? seqs[seqs.length - 1] : mine;
  const back = mine !== last;
  /** Taught by a plan of ideas: the ideas each turn of this sitting taught, by index. */
  const taught = (rec?.turns ?? []).flatMap((t) => (t.role === "tutor" && t.idea ? [t.idea - 1] : []));
  /** A classroom (unit@v5): its scenes, played by the player instead of read as turns. */
  const scenes = rec?.whole?.scenes?.length ? rec.whole.scenes : null;
  const classroom = tutor?.id === "classroom";

  return (
    <div className="tsit">
      {scenes ? null : rec?.plan ? (
        <IdeaStrip plan={rec.plan} mine={rec.ideas ?? []} taught={taught} />
      ) : !rec && !loading && ahead && tutor?.id === "ideas" ? (
        <IdeaStrip plan={ahead} mine={ahead.groups[0] ?? []} taught={[]} />
      ) : classroom ? null : (
        strip
      )}
      {error && <p className="rwarn">{error}</p>}
      {!scenes && !classroom && (
        <p className="sit-watch">
          <a href={`/books/${slug}?ch=story&unit=${unit}`}>Watch this unit explained, animated in Manim and voiced</a>
        </p>
      )}
      {cold && !classroom && !scenes && (
        <p className="sit-cold">
          Taught at a default level: nothing has been measured about what you know yet, so every{" "}
          {rec?.plan || (!rec && ahead && tutor?.id === "ideas") ? "idea" : "part"} is taught in full.
        </p>
      )}

      {!rec ? (
        <div className="sstart">
          <p>
            {classroom
              ? "This unit has not been taught yet. Make its classroom, then watch it here."
              : "This unit has not been taught yet. Choose the model and start: every turn is saved as it is written, so you can leave and pick up where you stopped."}
          </p>
          {!classroom && (
            <ModelPick
              value={model}
              disabled={!!busy}
              className="tap sit-model"
              label="Model the tutor runs on"
              onChange={setModel}
            />
          )}
          <p className="sit-byplan on">
            {tutor ? (
              <>
                Taught by the <b>{tutor.flow.replace(/@v\d+$/, "")}</b> flow: {tutor.about}.{" "}
                {classroom
                  ? `Made on ${typeof tutor.settings?.model === "string" ? tutor.settings.model : "sonnet"}. `
                  : tutor.id === "tutor@active" || (tutor.id === "crux" && typeof tutor.settings?.questions === "string" && tutor.settings.questions !== "off")
                  ? "It asks you questions as it goes. "
                  : "No questions: it explains everything and asks nothing; you press Next for each part. "}
                The flow is this source&apos;s, chosen at the top of its room.
              </>
            ) : (
              "Reading which tutor this source's flow uses…"
            )}
          </p>
          {classroom && making?.state === "running" ? (
            <p className="sit-byplan on" role="status">
              Being made in the background: {Math.floor(makingSecs / 60)}m {String(makingSecs % 60).padStart(2, "0")}s so far, usually
              two to three minutes. You can open other units and make their classrooms meanwhile; this page shows it when it is
              ready.
            </p>
          ) : null}
          {classroom && making?.state === "failed" ? (
            <p className="rwarn">The last attempt failed: {making.error}</p>
          ) : null}
          {!(classroom && making?.state === "running") && (
          <button
            className="sgo"
            disabled={!!busy}
            aria-busy={busy === "run"}
            onClick={() =>
              send({ knobs, model }, "run")
            }
          >
            {busy === "run" ? (classroom ? "Starting…" : `Teaching… ${secs}s`) : classroom ? (making?.state === "failed" ? "Try again" : "Make the classroom") : "Start the lesson"}
          </button>
          )}
          <p className="asub">
            {classroom
              ? "The whole unit is made at once in the background, in about two to three minutes: an outline, every scene, and a check that everything the unit teaches is covered. Start as many units as you like; each is kept when it is done."
              : "Claude answers in thirteen to thirty-five seconds, all at once; the model on this machine takes about a minute, and you can watch it write."}
          </p>
          {busy === "run" && <Writing text={draft} streams={streams} secs={secs} />}
        </div>
      ) : (
        <>
          <div className="shead">
            {rec.cap ? (
              <span className="sit-cells" aria-hidden="true">
                {Array.from({ length: rec.cap }, (_, k) => (
                  <i
                    key={k}
                    style={
                      k < rec.turns.filter((t) => t.role === "tutor").length
                        ? { background: place(k, rec.cap!) }
                        : undefined
                    }
                  />
                ))}
              </span>
            ) : null}
            <span className="mono">
              {seqs.length > 1 && `sitting ${mine} of ${last} · `}
              turn {rec.turns.filter((t) => t.role === "tutor").length}
              {rec.cap ? ` of ${rec.cap}` : ""} · {rec.model}
            </span>
            {seqs.length > 1 && (
              <span className="sseqs">
                {seqs.map((n) => (
                  <button
                    key={n}
                    className={n === mine ? "sseq on" : "sseq"}
                    disabled={!!busy || n === mine}
                    title={n === last ? `sitting ${n}, the current one` : `sitting ${n}`}
                    onClick={() => setSeq(n === last ? null : n)}
                  >
                    {n}
                  </button>
                ))}
              </span>
            )}
            <button
              className="sover"
              disabled={!!busy}
              onClick={startOver}
              title="Every sitting of this unit is set aside (kept in sittings/_reset, nothing deleted), so the next one is its first. Its plan of ideas stays."
            >
              {busy === "over" ? "starting over…" : "Start this unit over"}
            </button>
          </div>

          {back && (
            <p className="snote">
              You are reading sitting {mine} of {last}. It is kept as the record of
              what was taught; a reply goes to the latest sitting, not to this one.{" "}
              <button className="slink" onClick={() => setSeq(null)}>
                Go to sitting {last}
              </button>
            </p>
          )}

          {/* What the sitting ran under and the tools for it, folded: the lesson comes first. */}
          <details className="sdetails">
            <summary>
              Settings and tools{drift.length > 0 ? ", changed since this sitting began" : ""}
            </summary>
            <p className="mono sknobs">
              {Object.entries(rec.knobs)
                .map(([k, v]) => `${k}=${v}`)
                .join(", ")}
            </p>
            <div className="stools">
              <button className="sraw" onClick={() => setRaw((r) => !r)}>
                {raw ? "rendered" : "raw markdown"}
              </button>
              {/* Not offered on a superseded sitting. Throwing away the one
                  a later sitting was built from leaves that later sitting
                  quoting a transcript nothing can show you. */}
              {!back && (
                <button className="sreset" disabled={!!busy} onClick={reset}>
                  {busy === "reset" ? "resetting…" : "Reset this sitting"}
                </button>
              )}
            </div>
            {drift.length > 0 && (
              <p className="snote">
                The knobs above differ from the ones this sitting opened with (
                {drift.map(([k, v]) => `${k}=${v}`).join(", ")}). A sitting runs under the
                settings it started with, so the transcript stays a record of one
                configuration — reset to run the new ones.
              </p>
            )}
            {rec.handoff && (
              <p className="snote">
                Sitting {mine} continues sitting {rec.handoff.seq}, which spent{" "}
                {rec.handoff.round_trips} round trips. The tutor opened this one holding
                that sitting&apos;s last {rec.handoff.tail.length} turns —{" "}
                {rec.handoff.chars.toLocaleString()} characters, the close that names what
                was still owed
                {rec.handoff.dropped > 0
                  ? `, with ${rec.handoff.dropped} earlier turns left on disk rather than replayed`
                  : ""}
                .{" "}
                <button className="slink" onClick={() => setSeq(rec.handoff!.seq)}>
                  Read sitting {rec.handoff.seq}
                </button>
              </p>
            )}
          </details>

          {scenes ? (
            <>
              <ClassroomPlayer slug={slug} scenes={scenes} unit={unit} seq={rec.seq ?? 1} />
              <details className="sdetails">
                <summary>Read the classroom as text</summary>
                {rec.turns.map((t, i) => (
                  <TurnView key={`${t.at}-${i}`} t={t} raw={raw} made={{ teach: rec.teach, index: i, questions: rec.knobs?.questions }} />
                ))}
              </details>
            </>
          ) : (
            rec.turns.map((t, i) => (
              <TurnView key={`${t.at}-${i}`} t={t} raw={raw} made={{ teach: rec.teach, index: i, questions: rec.knobs?.questions }} />
            ))
          )}
          {(busy === "say" || busy === "again") && (
            <Writing text={draft} streams={streams} secs={secs + lead} ahead={lead > 0} />
          )}

          {/* The unit ended: the learner accepted the tutor's close. No more replies until reopened. */}
          {rec.ended && (
            <div className="sended" role="status">
              <span className="sended-tick" aria-hidden="true">
                ✓
              </span>
              <div>
                <strong>Unit finished.</strong>{" "}
                <span className="asub">
                  Ended {new Date(rec.ended).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}. This
                  sitting takes no more replies; keep what was taught below.
                </span>
              </div>
              {!back && (
                <button className="slink" disabled={!!busy} onClick={() => send({ reopen: true }, "end")}>
                  Reopen
                </button>
              )}
            </div>
          )}
          {!rec.ended && !back && saysDone(rec) && (
            <div className="sended sended-ask">
              <p>
                <strong>The tutor says the unit is done.</strong> End it here: the box closes and the unit is ticked.
              </p>
              <button className="sgo" disabled={!!busy} onClick={() => send({ end: true }, "end")}>
                {busy === "end" ? "Ending…" : "✓ End the unit"}
              </button>
            </div>
          )}

          {rec.full && !back && !rec.plan && !rec.ended && (
            <div className="sfull">
              <p>
                <strong>This sitting is full.</strong> It has spent all {rec.cap} round
                trips <code className="mono">Interaction.md</code> allows one, and the
                tutor will have said the unit needs a second sitting. That is the cap
                working rather than a failure to explain: it exists so a long session
                stops and says what is left instead of compressing the remaining beats
                into a summary.
              </p>
              <button
                className="sgo"
                disabled={!!busy}
                onClick={() => send({ again: true }, "again")}
              >
                {busy === "again" ? `Continuing… ${secs}s` : `Continue in sitting ${last + 1}`}
              </button>
              <p className="asub">
                This transcript is kept, not reset. The new sitting carries the close of
                it — the part naming what is still owed — rather than the whole replay,
                and runs under the same knobs and model, so the unit stays one lesson in
                two parts.
              </p>
            </div>
          )}

          {/* The unit's later segments are another sitting's. A sitting ends by teaching its share, often
              well before the cap, so the way on is offered whenever segments are left. */}
          {/* Taught by ideas, a sitting ends at the last idea of its group, and the next starts at the next group. */}
          {!scenes && rec.plan && !back && rec.done && !rec.ended && (
            <div className="sreply snextsit">
              {(rec.left ?? 0) > 0 ? (
                <>
                  <button
                    className="sgo"
                    style={{ whiteSpace: "nowrap" }}
                    disabled={!!busy}
                    onClick={() => send({ again: true }, "again")}
                  >
                    {busy === "again" ? `Starting… ${secs}s` : `Start sitting ${last + 1}`}
                  </button>
                  <p className="asub">
                    This sitting has taught its ideas. {rec.left} idea{rec.left === 1 ? " is" : "s are"} left for later
                    sittings; the next starts at idea {(rec.plan.groups[mine]?.[0] ?? 0) + 1}.
                  </p>
                </>
              ) : (
                <p className="asub">Every idea of the unit&apos;s plan has been taught.</p>
              )}
            </div>
          )}
          {!rec.plan && !rec.full && !back && !rec.ended && (rec.left ?? 0) > 0 && (
            <div className="sreply snextsit">
              <button
                className="sgo"
                style={{ whiteSpace: "nowrap" }}
                disabled={!!busy}
                onClick={() => send({ again: true }, "again")}
              >
                {busy === "again" ? `Starting… ${secs}s` : `Start sitting ${last + 1}`}
              </button>
              <p className="asub">
                {rec.left} segment{rec.left === 1 ? " is" : "s are"} left for later sittings. When the
                tutor says this sitting is done, start the next one here; it carries on from where
                this one closed.
              </p>
            </div>
          )}

          {/* A superseded sitting takes no replies. `say` appends to the
              latest, so a box here would send your answer somewhere other
              than the transcript you are reading. */}
          {!scenes && !back && !rec.ended && rec.knobs?.questions === "off" && !(rec.plan && rec.done) && (
            <div className="sreply snext">
              <button
                className="sgo"
                disabled={!!busy}
                autoFocus
                onClick={() => void next()}
                onKeyDown={(e) => {
                  if (e.key.toLowerCase() === "n") void next();
                }}
              >
                {busy === "say" ? `Explaining… ${secs + lead}s` : "Next"}
              </button>
              <span className="asub">
                No questions in this sitting: Next (or N, or Enter) moves to the next {rec.plan ? "idea" : "part"}.
              </span>
            </div>
          )}
          {!back && !rec.ended && rec.knobs?.questions !== "off" && (
            <>
              <div className="sreply">
                <textarea
                  value={reply}
                  placeholder="Answer the tutor, ask for a hint, or say a term is unfamiliar."
                  onChange={(e) => setReply(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && reply.trim()) {
                      void send({ say: reply }, "say");
                    }
                  }}
                  rows={3}
                />
                <button
                  className="sgo"
                  disabled={!!busy || !reply.trim()}
                  onClick={() => send({ say: reply }, "say")}
                >
                  {busy === "say" ? `Thinking… ${secs}s` : "Send"}
                </button>
              </div>
              <p className="asub">
                Ctrl/Cmd+Enter sends. Nothing here writes an ability band: a transcript
                shows whether the tutor is any good, not what you know, and a band needs
                a graded checkpoint.{" "}
                {!saysDone(rec) && (
                  <button className="slink" disabled={!!busy} onClick={() => send({ end: true }, "end")}>
                    End the unit here
                  </button>
                )}
              </p>
            </>
          )}
          {/* The unit's keeping, under its latest sitting only. */}
          {!back && <TaughtFromSitting slug={slug} unit={unit} sittings={seqs.length || 1} />}
          <div ref={tail} />
        </>
      )}
    </div>
  );
}
