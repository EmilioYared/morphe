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
import { Sitting } from "@/components/philos/views/Sitting";
import { CheckFirst } from "@/components/CheckFirst";
import { SegmentStrip } from "@/components/SegmentStrip";
import { tellMorphe } from "@/lib/morphe";
import { onCmd } from "@/components/philos/bus";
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
  const root = useRef<HTMLDivElement>(null);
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
    "check" | "sitting" | "plan" | "brief" | "lesson" | "bench" | "knobs"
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
  // Philos: the units are walked with previous and next (and the console), not listed beside the
  // lesson; the views (check first, the plan, settings...) open from the console.
  const order = units.map((u) => u.id);
  const here = unit ? order.indexOf(unit) : -1;
  const prevU = here > 0 ? units[here - 1] : null;
  const nextU = here >= 0 && here < units.length - 1 ? units[here + 1] : null;
  useEffect(
    () =>
      onCmd(({ name, arg }) => {
        if (name === "next" && nextU) setUnit(nextU.id);
        else if (name === "prev" && prevU) setUnit(prevU.id);
        else if (name === "unit" && arg) setUnit(arg);
        else if (name === "check" || name === "sitting" || name === "plan") setShow(name);
        else if (name === "compare") setShow("bench");
        else if (name === "prompt") setShow("brief");
        else if (name === "message") setShow("lesson");
        else if (name === "settings") setShow("knobs");
      }),
    [nextU, prevU],
  );
  const VIEW: Record<string, string> = { check: "check first", plan: "the plan", bench: "compare settings", brief: "system prompt", lesson: "message", knobs: "tutor settings" };
  const cur = here >= 0 ? units[here] : null;
  return (
    <div className="plan-in" ref={root}>
      <div className="tcols units-off ph-tutor">
        <div className="tmain">
          <nav className="ph-unitbar" aria-label="Units">
            <button type="button" disabled={!prevU} onClick={() => prevU && setUnit(prevU.id)} title={prevU ? `${prevU.id} ${prevU.title}` : "the first unit"}>
              ‹ <span>{prevU ? prevU.title : "first unit"}</span>
            </button>
            <span className="ph-unitbar-here">
              {cur ? (
                <>
                  <b className="mono">{cur.id}</b> {cur.title}
                  {(ended[cur.id] ?? cur.ended) && <span className="ph-unitbar-done"> ✓</span>}
                  <small className="mono"> · {here + 1} of {units.length}{plan ? ` · ${plan.words.toLocaleString()} words` : ""}{busy ? " · building…" : ""}</small>
                </>
              ) : "pick a unit in the console"}
            </span>
            {show !== "sitting" ? (
              <button type="button" className="ph-unitbar-view" onClick={() => setShow("sitting")} title="Back to the lesson">
                {VIEW[show] ?? show} ✕
              </button>
            ) : (
              <span />
            )}
            <button type="button" disabled={!nextU} onClick={() => nextU && setUnit(nextU.id)} title={nextU ? `${nextU.id} ${nextU.title}` : "the last unit"}>
              <span>{nextU ? nextU.title : "last unit"}</span> ›
            </button>
          </nav>
          {!unit && <p className="asub">Pick a unit on the left.</p>}
          {error && <p className="rwarn">{error}</p>}
          {!plan && busy && <p className="asub">Building the prompt…</p>}

          {plan && (
            <>
              {show === "check" && (
                <div className="tsit-solo">
                  <SegmentStrip slug={slug} unit={plan.unit} />
                  <CheckFirst slug={slug} unit={plan.unit} />
                </div>
              )}
              {show === "plan" && <Beats plan={plan} />}
              {(show === "brief" || show === "lesson") && (
                <pre className="tprompt" onDoubleClick={() => copy(show === "brief" ? got!.brief : got!.lesson)} title="double-click to copy">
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

          {show === "knobs" && (
          <section className="tset ph-knobs">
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
          </section>
          )}
        </div>
      </div>
    </div>
  );
}
