"use client";

/**
 * Stage four, before it runs: the prompt, for a unit you pick.
 *
 * The question this answers is not "what did the tutor say" but "what is
 * the tutor about to be told, and why that". So the knobs are here, live,
 * and changing one rebuilds the prompt — because a knob you cannot see the
 * effect of is a knob you cannot tune.
 *
 * Nothing on this page composes any of it. Every rebuild shells out to
 * `teach.py`, which assembles the prompt from the tutor's config files, so
 * what is shown is what would be sent and an edit to `Knobs.md` shows up
 * here without a line of this changing.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";

import { Bench } from "@/components/Bench";
import { Sitting } from "@/components/Sitting";
import { CheckFirst } from "@/components/CheckFirst";
import { SegmentStrip } from "@/components/SegmentStrip";
import { tellMorphe } from "@/lib/morphe";
import { tone } from "@/lib/spectrum";
import type { Plan, Prompt } from "@/lib/tutor";

const KNOBS: [string, string[], string][] = [
  ["pace", ["slow", "normal", "fast"], "how many segments one sitting teaches"],
  [
    "questions",
    ["inline", "on_request", "off"],
    "who asks: the tutor checks, you ask about each segment, or nobody",
  ],
  [
    "explanation_mode",
    ["direct", "socratic", "laddered", "analogy_first"],
    "the order and form of a beat, never what is in it",
  ],
  [
    "practice_mode",
    ["checkpoints", "tiered", "blooms", "recall_then_compare", "key_terms"],
    "what the practice is; every mode scores the same",
  ],
  [
    "hint_floor",
    ["1", "2", "3"],
    "which rung of the hint ladder help starts at",
  ],
  ["tone", ["probing", "neutral", "supportive"], "how a correct step is met"],
  [
    "verification",
    ["off", "flagged_only", "all_claims"],
    "how much is checked before you see it",
  ],
  [
    "source_trust",
    ["strict", "normal", "lenient"],
    "what happens to a garbled passage",
  ],
];

function Beats({ plan }: { plan: Plan }) {
  const row = (b: Plan["beats"][number]) => (
    <div key={b.n} className="tbeat">
      <div className="tbh">
        <span className="tbn mono">segment {b.n}</span>
        <span className="tbs">{b.opening}</span>
        <span className="tbc mono">{b.words.toLocaleString()}w</span>
      </div>
    </div>
  );
  return (
    <div className="tbeats">
      {plan.beats.map(row)}
      {plan.nextSitting.length > 0 && (
        <div className="tbeat later">
          <div className="tbh">
            <span className="tbn mono">later sittings</span>
            <span className="tbs">
              over the <code className="mono">pace</code> bound
            </span>
            <span className="tbc mono">{plan.nextSitting.length}</span>
          </div>
        </div>
      )}
      {plan.nextSitting.map(row)}
    </div>
  );
}

export function Tutor({
  slug,
  title,
  units,
  start,
}: {
  slug: string;
  title: string;
  units: { id: string; title: string; chapter: number; chapterTitle: string; ended?: boolean }[];
  start: string | null;
}) {
  const [unitsOff, setUnitsOff] = useState(false);
  useEffect(() => {
    try {
      setUnitsOff(localStorage.getItem("ke.tutor.unitsOff") === "1");
    } catch {
      /* Shown, then. */
    }
  }, []);
  // Folding the app's rail asks for room to read, so the unit list folds with it and comes back
  // as it was when the rail does. The list's own button still opens it while the rail is folded.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const desk = root.current?.closest(".fn-desk");
    if (!desk) return;
    let was = desk.classList.contains("folded");
    const stored = () => {
      try {
        return localStorage.getItem("ke.tutor.unitsOff") === "1";
      } catch {
        return false;
      }
    };
    if (was) setUnitsOff(true);
    const watch = new MutationObserver(() => {
      const now = desk.classList.contains("folded");
      if (now === was) return;
      was = now;
      setUnitsOff(now ? true : stored());
    });
    watch.observe(desk, { attributes: true, attributeFilter: ["class"] });
    return () => watch.disconnect();
  }, []);
  const [unit, setUnit] = useState<string | null>(start);
  // Ended or reopened on this page since it was drawn, so the tick follows without a reload.
  const [ended, setEnded] = useState<Record<string, boolean>>({});
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ unit: string; ended: boolean }>).detail;
      setEnded((x) => ({ ...x, [d.unit]: d.ended }));
    };
    window.addEventListener("ke-unit-ended", on);
    return () => window.removeEventListener("ke-unit-ended", on);
  }, []);
  // The unit being taught is kept in the address, so the next stage opens on the same unit.
  useEffect(() => {
    if (!unit) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("unit") === unit) return;
    url.searchParams.set("unit", unit);
    // Null state, so Next takes it as the page's own change and updates useSearchParams.
    window.history.replaceState(null, "", url);
    // Whatever follows the unit being learned (the original, beside it) hears of the change.
    window.dispatchEvent(new CustomEvent("ke-unit", { detail: unit }));
  }, [unit]);
  const [knobs, setKnobs] = useState<Record<string, string>>({});
  const [got, setGot] = useState<Prompt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState<
    "check" | "sitting" | "plan" | "brief" | "lesson" | "bench"
  >("sitting");

  const query = useMemo(() => new URLSearchParams(knobs).toString(), [knobs]);

  useEffect(() => {
    if (!unit) return;
    let dead = false;
    setBusy(true);
    setError(null);
    void (async () => {
      try {
        const r = await fetch(`/api/books/${slug}/teach/${unit}?${query}`);
        const d = (await r.json()) as Prompt & { error?: string };
        if (dead) return;
        if (!r.ok) {
          setError(d.error ?? `the build failed (${r.status})`);
          setGot(null);
        } else {
          setGot(d);
        }
      } catch (e) {
        if (!dead) setError(String(e));
      } finally {
        if (!dead) setBusy(false);
      }
    })();
    return () => {
      dead = true;
    };
  }, [slug, unit, query]);

  const copy = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      /* A denied clipboard is not worth an error state; the text is on screen. */
    }
  }, []);

  const byChapter = useMemo(() => {
    const m = new Map<number, typeof units>();
    for (const u of units) {
      const got = m.get(u.chapter);
      if (got) got.push(u);
      else m.set(u.chapter, [u]);
    }
    return [...m.entries()];
  }, [units]);

  const plan = got?.plan;
  // Morphe, in the corner, answers questions about this lesson while it is open.
  const lessonUnit = plan?.unit ?? null;
  useEffect(() => {
    if (!lessonUnit) return;
    tellMorphe({ slug, unit: lessonUnit, where: "tutor" });
    return () => tellMorphe(null);
  }, [slug, lessonUnit]);

  // All seven, resolved: what the panel overrides on top of what the build
  // reported. The sitting opens with these, and the bench holds every one
  // of them still except the knob it is sweeping — so an arm is a reading
  // about one knob and not about six that drifted back to their defaults.
  const effective = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(plan?.knobs ?? {})) out[k] = String(v);
    return { ...out, ...knobs };
  }, [plan?.knobs, knobs]);

  // The bar, and the pipeline strip in it, are rendered by the page: they
  // are the same on every stage and need server-read status.
  const changed = Object.keys(knobs).length;
  // u folds the units away and back, as the button does.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.key !== "u") return;
      e.preventDefault();
      setUnitsOff((off) => {
        try {
          localStorage.setItem("ke.tutor.unitsOff", off ? "0" : "1");
        } catch {
          /* For this visit only. */
        }
        return !off;
      });
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const foldUnits = (off: boolean) => {
    setUnitsOff(off);
    // While the rail is folded the list was folded for it, not by choice: opening it there is
    // for this visit and leaves the remembered choice alone.
    if (root.current?.closest(".fn-desk.folded")) return;
    try {
      localStorage.setItem("ke.tutor.unitsOff", off ? "1" : "0");
    } catch {
      /* For this visit only. */
    }
  };
  const tab = (k: typeof show, label: string) => (
    <button key={k} className={show === k ? "on" : ""} aria-pressed={show === k} onClick={() => setShow(k)}>
      {label}
    </button>
  );
  return (
    <div className="plan-in" ref={root}>
      <div className={`tcols${unitsOff ? " units-off" : ""}`}>
        <nav className="tside" aria-label="Units">
          <button
            type="button"
            className="tside-fold"
            aria-expanded={!unitsOff}
            title={
              unitsOff
                ? "Show the units (u)"
                : "Hide the units, and give the lesson the room (u)"
            }
            onClick={() => foldUnits(!unitsOff)}
          >
            {unitsOff ? "›" : "‹ Hide units"}
          </button>
          <div className="tunits">
            {byChapter.map(([n, us], i) => (
              <div key={n} className="tch" style={tone(i, byChapter.length)}>
                <div className="tchh">
                  {n} {us[0].chapterTitle}
                </div>
                {us.map((u) => (
                  <button
                    key={u.id}
                    className={`tu ${unit === u.id ? "sel" : ""}`}
                    aria-current={unit === u.id ? "true" : undefined}
                    onClick={() => setUnit(u.id)}
                  >
                    <span className="mono tuid">{u.id}</span>
                    <span className="tut">{u.title}</span>
                    {(ended[u.id] ?? u.ended) && (
                      <span className="tu-done" title="Unit finished" aria-label="finished">
                        ✓
                      </span>
                    )}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </nav>

        <div className="tmain">
          {!unit && <p className="asub">Pick a unit on the left.</p>}
          {error && <p className="rwarn">{error}</p>}
          {!plan && busy && <p className="asub">Building the prompt…</p>}

          {plan && (
            <>
              <header className="thead">
                <h1>{plan.title}</h1>
                <p className="asub">
                  <span className="mono">{plan.unit}</span>, chapter{" "}
                  {plan.chapter} {plan.chapterTitle}
                  {plan.pages
                    ? `, pp ${plan.pages[0]}–${plan.pages[1]}`
                    : ""}, {plan.words.toLocaleString()} words
                  {busy ? ", rebuilding…" : ""}
                </p>
              </header>

              <div className="ttabs">
                {tab("check", "Check first")}
                {tab("sitting", "The sitting")}
                {tab("plan", "The plan")}
                {tab("bench", "Compare settings")}
                {/* What the model is sent, for checking the tutor rather than learning from it. */}
                <details
                  className="ttabs-more"
                  open={show === "brief" || show === "lesson" || undefined}
                >
                  <summary>What the tutor is sent</summary>
                  <span className="ttabs-more-in">
                    {tab("brief", `System prompt (${got!.brief.length.toLocaleString()} characters)`)}
                    {tab("lesson", `Message (${got!.lesson.length.toLocaleString()} characters)`)}
                    {(show === "brief" || show === "lesson") && (
                      <button
                        className="tcopy"
                        onClick={() =>
                          copy(show === "brief" ? got!.brief : got!.lesson)
                        }
                      >
                        Copy
                      </button>
                    )}
                  </span>
                </details>
              </div>

              {show === "check" && (
                <div className="tsit-solo">
                  <SegmentStrip slug={slug} unit={plan.unit} />
                  <CheckFirst slug={slug} unit={plan.unit} />
                </div>
              )}
              {show === "plan" && <Beats plan={plan} />}
              {(show === "brief" || show === "lesson") && (
                <pre className="tprompt">
                  {show === "brief" ? got!.brief : got!.lesson}
                </pre>
              )}
              {show === "sitting" && (
                <div className="tsit-solo">
                  <Sitting
                    slug={slug}
                    unit={plan.unit}
                    strip={<SegmentStrip slug={slug} unit={plan.unit} />}
                    knobs={effective}
                    cold={plan.profile.confidence === "none" || !Object.keys(plan.profile.bands ?? {}).length}
                  />
                </div>
              )}
              {show === "bench" && (
                <Bench slug={slug} unit={plan.unit} knobs={effective} />
              )}
            </>
          )}

          <details className="tset">
            <summary>
              Tutor settings
              {changed > 0 && <span className="mono"> {changed} changed</span>}
            </summary>
            <p className="asub">
              Taught from the unit&apos;s segments at a default level, each
              segment one step, in the author&apos;s order, with its full text.
              Difficulty levels and recall of earlier units are off for now.
              These seven settings are the list at the foot of{" "}
              <code className="mono">4-teach.md</code>, and changing one
              rebuilds the prompt, which{" "}
              <code className="mono">services/ingest/pipeline/teach.py</code>{" "}
              assembles from the tutor&apos;s config. Open System prompt or
              Message above to read exactly what is sent.
            </p>
            <div className="tknobs">
              {KNOBS.map(([id, values, effect]) => (
                <label key={id} className="tknob" title={effect}>
                  <span className="tkn mono">{id}</span>
                  <select
                    value={knobs[id] ?? plan?.knobs[id] ?? ""}
                    onChange={(e) =>
                      setKnobs((k) => ({ ...k, [id]: e.target.value }))
                    }
                  >
                    {values.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <span className="tke">{effect}</span>
                </label>
              ))}
              {changed > 0 && (
                <button className="treset" onClick={() => setKnobs({})}>
                  back to the defaults
                </button>
              )}
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
