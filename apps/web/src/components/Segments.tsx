"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import type { IdeaPlanView } from "@/lib/ideaplan";
import type { Segment, UnitSegments } from "@/lib/segments";
import { byChapter, cutsAt, edges, estimate, type SegmentRun } from "@/lib/segmentview";
import { renderParts as render } from "@/lib/renderparts";
import { tone } from "@/lib/spectrum";

interface Row {
  id: string;
  title: string;
  words: number;
  chapter: number;
  chapterTitle: string;
  /** Words per segment, or null when the unit has no segments yet. */
  segmentWords: number[] | null;
  cost: number;
}

const POLL_MS = 3000;

const dollars = (n: number) => `$${n < 1 ? n.toFixed(4) : n.toFixed(2)}`;

const at = (slug: string, unit: string) => `/books/${slug}?ch=segments&unit=${encodeURIComponent(unit)}`;

/** Sentence numbers as runs: [1, 2, 3, 7] is "1–3, 7". */
function runs(ns: number[]): string {
  return spans(ns)
    .map(([a, b]) => (a === b ? String(a) : `${a}–${b}`))
    .join(", ");
}

/** Sentence numbers as [first, last] runs, ascending. */
function spans(ns: number[]): [number, number][] {
  const s = [...new Set(ns)].sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (let k = 0; k < s.length; k++) {
    const a = s[k];
    while (k + 1 < s.length && s[k + 1] === s[k] + 1) k++;
    out.push([a, s[k]]);
  }
  return out;
}

/** The plan's ideas that teach any of a segment's sentences, with which of them. */
function ideasIn(plan: IdeaPlanView | null, s: Segment): { k: number; title: string; ns: number[] }[] {
  if (!plan) return [];
  return plan.ideas
    .map((idea, k) => ({
      k,
      title: idea.title,
      ns: idea.sentences.filter((n) => n >= s.firstSentence && n <= s.lastSentence),
    }))
    .filter((x) => x.ns.length > 0);
}

/** Every unit as one strip, each cell as wide as its words, with its cuts drawn in it. */
function Ribbon({
  slug,
  units,
  unit,
  fresh,
}: {
  slug: string;
  units: Row[];
  unit: string;
  fresh: Set<string>;
}) {
  const first = units[0]?.chapter ?? 0;
  const chapters = (units.at(-1)?.chapter ?? 0) - first + 1;
  return (
    <nav className="sgr" aria-label="The whole book, unit by unit">
      {units.map((u) => (
        <Link
          key={u.id}
          href={at(slug, u.id)}
          className={`sgr-cell${u.segmentWords ? " done" : ""}${u.id === unit ? " on" : ""}${
            fresh.has(u.id) ? " fresh" : ""
          }`}
          style={{ ...tone(u.chapter - first, chapters), flexGrow: Math.max(u.words, 1) }}
          aria-current={u.id === unit ? "page" : undefined}
          aria-label={`${u.id} ${u.title}, ${
            u.segmentWords ? `${u.segmentWords.length} segments` : "not segmented"
          }`}
          title={`${u.id} ${u.title}\n${u.words.toLocaleString()} words, ${
            u.segmentWords ? `${u.segmentWords.length} segments` : "not segmented yet"
          }`}
        >
          {cutsAt(u.segmentWords ?? []).map((x) => (
            <span key={x} className="sgr-cut" style={{ left: `${x * 100}%` }} />
          ))}
        </Link>
      ))}
    </nav>
  );
}

/** What the whole-book run is doing, or how the last one ended. */
function RunStatus({ run, slug }: { run: SegmentRun; slug: string }) {
  const refused = run.refused > 0 && (
    <>
      {" "}
      Refused:{" "}
      {run.refusedUnits.map((id, i) => (
        <span key={id}>
          {i > 0 && ", "}
          <Link href={at(slug, id)} className="mono">
            {id}
          </Link>
        </span>
      ))}
      . Run the book again to retry them.
    </>
  );
  const counted = run.total
    ? `${run.done} of ${run.total} units segmented, ${dollars(run.spent)} spent.`
    : "Starting.";
  if (run.state === "running") {
    return (
      <p className="sgb-status live" role="status">
        <span className="sgb-pulse" aria-hidden="true" />
        Segmenting the book. {counted}
        {refused}
      </p>
    );
  }
  if (run.state === "unknown") {
    return (
      <p className="sgb-status" role="status">
        This page lost track of the last run after {run.done} units, usually because the server
        restarted. Saved units are kept, so run the book again to finish the rest.
      </p>
    );
  }
  if (run.state === "failed" && run.refused === 0) {
    return (
      <p className="sgb-status bad" role="status">
        The last run stopped after {run.done} units: {run.error ?? "see its log"}. Saved units are
        kept, so run the book again to finish the rest.
      </p>
    );
  }
  return (
    <p className={`sgb-status${run.refused ? " bad" : ""}`} role="status">
      Last run: {counted}
      {refused}
    </p>
  );
}

/**
 * The unit's sentences in a row, 1 to N, and what each lies in: its segment, and its idea when a
 * plan exists. A cut is where one segment's colour stops; an idea that spans a cut, or a cut inside
 * an idea, is seen at once.
 */
function SentenceMap({
  count,
  segments,
  plan,
  active,
  onSegment,
  onIdea,
}: {
  count: number;
  segments: Segment[];
  plan: IdeaPlanView | null;
  active: number | null;
  onSegment: (i: number) => void;
  onIdea: (k: number) => void;
}) {
  const step = count <= 40 ? 5 : count <= 120 ? 10 : count <= 300 ? 25 : 50;
  const ticks = [1, ...Array.from({ length: Math.floor(count / step) }, (_, i) => (i + 1) * step).filter((n) => n > 1 && n < count), count];
  const grid = { gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` };
  return (
    <div className="sgm" aria-label={`The unit's ${count} sentences, and where each lies`}>
      <div className="sgm-row">
        <span className="sgm-label">Sentence</span>
        <div className="sgm-grid sgm-ticks" style={grid}>
          {ticks.map((n) => (
            <span key={n} className="mono" style={{ gridColumn: `${n} / span 1` }}>
              {n}
            </span>
          ))}
        </div>
      </div>
      <div className="sgm-row">
        <span className="sgm-label">Segments</span>
        <div className="sgm-grid" style={grid}>
          {segments.map((s, i) => (
            <button
              key={s.firstSentence}
              type="button"
              className={`sgm-seg${active === i ? " on" : ""}`}
              style={{ ...tone(i, segments.length), gridColumn: `${s.firstSentence} / ${s.lastSentence + 1}` }}
              onClick={() => onSegment(i)}
              data-tip={`Segment ${i + 1}: sentences ${s.firstSentence}–${s.lastSentence}, ${s.words} words`}
              aria-label={`Segment ${i + 1}: sentences ${s.firstSentence} to ${s.lastSentence}, ${s.words} words`}
            >
              {i + 1}
            </button>
          ))}
        </div>
      </div>
      {plan && (
        <div className="sgm-row">
          <span className="sgm-label">Ideas</span>
          <div className="sgm-grid" style={grid}>
            {plan.ideas.flatMap((idea, k) =>
              spans(idea.sentences).map(([a, b]) => (
                <button
                  key={`${k}-${a}`}
                  type="button"
                  className="sgm-idea"
                  style={{ ...tone(k, plan.ideas.length), gridColumn: `${a} / ${b + 1}` }}
                  onClick={() => onIdea(k)}
                  data-tip={`Idea ${k + 1}, ${idea.title}: sentences ${runs(idea.sentences)}`}
                  aria-label={`Idea ${k + 1}, ${idea.title}: sentences ${a} to ${b}`}
                >
                  {k + 1}
                </button>
              )),
            )}
            {plan.furniture.flatMap((f, j) =>
              spans(f.sentences).map(([a, b]) => (
                <span
                  key={`f${j}-${a}`}
                  className="sgm-furn"
                  style={{ gridColumn: `${a} / ${b + 1}` }}
                  data-tip={`Not an idea, sentences ${a}–${b}: ${f.why || "no reason given"}`}
                  title={`Not an idea, sentences ${a}–${b}: ${f.why || "no reason given"}`}
                />
              )),
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** The unit's plan of ideas, each with what it teaches and the sentences it covers, in full. */
function PlanOfIdeas({
  plan,
  segments,
  onSegment,
}: {
  plan: IdeaPlanView;
  segments: Segment[];
  onSegment: (i: number) => void;
}) {
  const text = useMemo(() => new Map(plan.sentences.map((s) => [s.n, s])), [plan]);
  const sittingOf = (k: number) => plan.groups.findIndex((g) => g.includes(k));
  const attached = new Set(plan.attached);
  return (
    <div className="sgp">
      <p className="sgp-about">
        A crux-first sitting with questions off teaches this unit by these {plan.ideas.length}{" "}
        {plan.ideas.length === 1 ? "idea" : "ideas"}, in this order, instead of by its segments
        {plan.groups.length > 1 ? `, ${plan.groups.length} sittings of them` : ""}. Planned by{" "}
        {plan.model ?? "an unknown model"}
        {plan.workflow ? ` (${plan.workflow})` : ""}
        {plan.made ? ` on ${plan.made.slice(0, 10)}` : ""}
        {plan.cost != null ? `, ${dollars(plan.cost)}` : ""}; kept in <span className="mono">{plan.file}</span>.
      </p>
      <ol className="sgp-ideas">
        {plan.ideas.map((idea, k) => {
          const words = idea.sentences.reduce((n, s) => n + (text.get(s)?.words ?? 0), 0);
          const inSegs = segments
            .map((s, i) => (idea.sentences.some((n) => n >= s.firstSentence && n <= s.lastSentence) ? i : -1))
            .filter((i) => i >= 0);
          const sitting = sittingOf(k);
          return (
            <li key={k} id={`idea-${k + 1}`} className="sgp-idea" style={tone(k, plan.ideas.length)}>
              <header>
                <span className="sgp-n mono">{k + 1}</span>
                <h3>{idea.title || "Untitled idea"}</h3>
              </header>
              <p className="sgp-crux">
                <b>Crux.</b> {idea.crux || "None given."}
              </p>
              <p className="sgp-facts mono">
                <span>sentences {runs(idea.sentences)}</span>
                <span>{words.toLocaleString()} words</span>
                {sitting >= 0 && plan.groups.length > 1 && <span>sitting {sitting + 1}</span>}
                {inSegs.length > 0 && (
                <span>
                  in segment{inSegs.length === 1 ? "" : "s"}{" "}
                  {inSegs.map((i, j) => (
                    <span key={i}>
                      {j > 0 && ", "}
                      <button type="button" className="sgp-seglink" onClick={() => onSegment(i)}>
                        {i + 1}
                      </button>
                    </span>
                  ))}
                </span>
                )}
              </p>
              {idea.needs.length > 0 && (
                <p className="sgp-needs">
                  <b>Needs first:</b> {idea.needs.join("; ")}
                </p>
              )}
              <details className="sgp-sents" open>
                <summary>
                  Its {idea.sentences.length} {idea.sentences.length === 1 ? "sentence" : "sentences"}
                </summary>
                <ol>
                  {idea.sentences.map((n) => (
                    <li key={n} className={attached.has(n) ? "attached" : undefined}>
                      <span className="mono">{n}</span>
                      <span>
                        {text.get(n)?.text ?? "(not in the plan's copy of the unit)"}
                        {attached.has(n) && <em> Placed nowhere by the model; code gave it to this idea.</em>}
                      </span>
                    </li>
                  ))}
                </ol>
              </details>
            </li>
          );
        })}
      </ol>
      {plan.furniture.length > 0 && (
        <section className="sgp-furn">
          <h3>Not taught as an idea</h3>
          <ul>
            {plan.furniture.map((f, j) => (
              <li key={j}>
                <span className="mono">sentences {runs(f.sentences)}</span> {f.why || "No reason given."}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Each unit, and each of its segments as rendered markdown. */
export function Segments({
  slug,
  units,
  unit,
  result,
  initialRun,
}: {
  slug: string;
  units: Row[];
  unit: string;
  result: UnitSegments | null;
  initialRun: SegmentRun | null;
}) {
  const router = useRouter();
  const asked = useSearchParams().get("unit");
  const [model, setModel] = useState("local");
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [html, setHtml] = useState<string[] | null>(null);
  const [edgeHtml, setEdgeHtml] = useState<{ open: string; close: string | null }[] | null>(null);
  const [run, setRun] = useState<SegmentRun | null>(initialRun);
  const [view, setView] = useState<"text" | "cuts" | "plan">("plan");
  // Planning a unit's ideas ahead (`planideas.py`), followed while it runs.
  const [ideasJob, setIdeasJob] = useState<{ state: string; progress: string | null; error: string | null } | null>(null);
  const [planTick, setPlanTick] = useState(0);
  const [planned, setPlanned] = useState<string[]>([]);
  const [active, setActive] = useState(0);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [plan, setPlan] = useState<IdeaPlanView | null | undefined>(undefined);

  const unitsNav = useRef<HTMLElement | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  /** Set while a click on the bar is scrolling; calling it ends the jump. */
  const jumping = useRef<(() => void) | null>(null);
  const seen = useRef(new Set(units.filter((u) => u.segmentWords).map((u) => u.id)));

  const here = units.findIndex((u) => u.id === unit);
  const current = units[here];
  const prev = units[here - 1];
  const next = units[here + 1];
  const segments = useMemo(() => result?.segments ?? [], [result]);
  const key = JSON.stringify(segments.map((s) => s.text));
  const count = Math.max(result?.sentences ?? 0, segments.at(-1)?.lastSentence ?? 0);

  const done = units.filter((u) => u.segmentWords);
  const remaining = units.length - done.length;
  const totalSegments = done.reduce((n, u) => n + (u.segmentWords?.length ?? 0), 0);
  const totalCost = done.reduce((n, u) => n + u.cost, 0);
  const running = run?.state === "running";
  const estimated = estimate(model, remaining);

  // Asked for no unit, the page opens on one that has segments to show, not on an empty cover.
  const jumpTo = !asked && !current?.segmentWords ? done.find((u) => u.id !== unit)?.id ?? null : null;
  useEffect(() => {
    if (jumpTo) router.replace(at(slug, jumpTo), { scroll: false });
  }, [jumpTo, slug, router]);

  // The unit's plan of ideas, when a sitting has made one.
  useEffect(() => {
    setPlan(undefined);
    let dead = false;
    fetch(`/api/books/${slug}/segments/${encodeURIComponent(unit)}/plan`)
      .then((r) => r.json())
      .then((b: { plan?: IdeaPlanView | null }) => {
        if (!dead) setPlan(b.plan ?? null);
      })
      .catch(() => {
        if (!dead) setPlan(null);
      });
    return () => {
      dead = true;
    };
  }, [slug, unit, planTick]);

  // A planning job of this source: followed every few seconds while it runs; when it ends, the
  // unit's plan is read again.
  useEffect(() => {
    let dead = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const read = async () => {
      const d = (await (await fetch(`/api/books/${slug}/ideas`, { cache: "no-store" })).json().catch(() => ({}))) as {
        job?: { state: string; progress: string | null; error: string | null } | null;
        planned?: string[];
      };
      if (dead) return;
      setPlanned(d.planned ?? []);
      setIdeasJob((was) => {
        if (was?.state === "running" && d.job?.state !== "running") setPlanTick((t) => t + 1);
        return d.job ?? null;
      });
      if (d.job?.state === "running") timer = setTimeout(() => void read(), 3000);
    };
    void read();
    return () => {
      dead = true;
      if (timer) clearTimeout(timer);
    };
  }, [slug, planTick]);
  const planning = ideasJob?.state === "running";
  const planIdeas = async (all: boolean) => {
    setProblems([]);
    const r = await fetch(`/api/books/${slug}/ideas`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(all ? { all: true, model } : { unit, model }),
    });
    const d = (await r.json().catch(() => ({}))) as { job?: { state: string; progress: string | null; error: string | null }; error?: string };
    if (d.error) setProblems([d.error]);
    else if (d.job) {
      setIdeasJob(d.job);
      setPlanTick((t) => t + 1);
    }
  };

  useEffect(() => {
    setHtml(null);
    setActive(0);
    const parts = JSON.parse(key) as string[];
    if (!parts.length) return;
    let dead = false;
    render(slug, parts)
      .then((got) => {
        if (!dead) setHtml(got);
      })
      .catch((e: unknown) => {
        if (!dead) setProblems([e instanceof Error ? e.message : String(e)]);
      });
    return () => {
      dead = true;
    };
  }, [key, slug]);

  // The cuts view is rendered the first time it is asked for, with maths and bold intact.
  useEffect(() => {
    setEdgeHtml(null);
    if (view !== "cuts") return;
    const found = (JSON.parse(key) as string[]).map((text) => edges(text));
    if (!found.length) return;
    let dead = false;
    render(slug, found.flatMap((e) => [e.open, e.close ?? ""]))
      .then((got) => {
        if (!dead) {
          setEdgeHtml(
            found.map((e, i) => ({ open: got[i * 2], close: e.close ? got[i * 2 + 1] : null })),
          );
        }
      })
      .catch((e: unknown) => {
        if (!dead) setProblems([e instanceof Error ? e.message : String(e)]);
      });
    return () => {
      dead = true;
    };
  }, [view, key, slug]);

  // A message about one unit means nothing once another is open.
  useEffect(() => setProblems([]), [unit]);

  // The router only resets the window, and this page scrolls inside `.sg`.
  useEffect(() => {
    scroller.current?.scrollTo(0, 0);
  }, [unit]);

  // Keep the open unit visible in its own list, without moving the page.
  useEffect(() => {
    const nav = unitsNav.current;
    const row = nav?.querySelector<HTMLElement>("[aria-current]");
    if (!nav || !row) return;
    const above = row.offsetTop - nav.offsetTop;
    if (above < nav.scrollTop || above + row.offsetHeight > nav.scrollTop + nav.clientHeight) {
      nav.scrollTop = above - nav.clientHeight / 2;
    }
  }, [unit]);

  // Follow the run. A newly saved unit redraws the ribbon and the list.
  const doneCount = run?.done ?? 0;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      void fetch(`/api/books/${slug}/segments`)
        .then((r) => r.json())
        .then((body: { run?: SegmentRun | null }) => {
          if (!body.run) return;
          setRun(body.run);
          if (body.run.done !== doneCount || body.run.state !== "running") router.refresh();
        })
        .catch(() => {
          /* A missed poll is made up by the next one. */
        });
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [running, doneCount, slug, router]);

  // A cell lights once as its unit lands: the one bright thing is what just happened.
  useEffect(() => {
    const landed = units.filter((u) => u.segmentWords && !seen.current.has(u.id)).map((u) => u.id);
    if (!landed.length) return;
    landed.forEach((id) => seen.current.add(id));
    setFresh(new Set(landed));
    const timer = setTimeout(() => setFresh(new Set()), 1200);
    return () => clearTimeout(timer);
  }, [units]);

  // Which segment is being read, for the bar that stays on screen.
  useEffect(() => {
    if (view === "plan" || !segments.length) return;
    const seen = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting && !jumping.current) {
            setActive(Number((e.target as HTMLElement).dataset.at));
          }
        }
      },
      { rootMargin: "-20% 0px -70% 0px" },
    );
    scroller.current?.querySelectorAll(".sg-seg").forEach((el) => seen.observe(el));
    return () => seen.disconnect();
  }, [view, key, segments.length]);

  const scrollTo = (el: HTMLElement | null) => {
    const box = scroller.current;
    if (!el || !box) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    jumping.current?.();

    // Figures load as the scroll passes them and push the target further down,
    // so a smooth scroll stops short. Land exactly once it ends, and ignore the
    // segments it passes on the way.
    const land = () => {
      jumping.current?.();
      el.scrollIntoView({ block: "start" });
    };
    const timer = setTimeout(land, 1500);
    box.addEventListener("scrollend", land);
    jumping.current = () => {
      clearTimeout(timer);
      box.removeEventListener("scrollend", land);
      jumping.current = null;
    };
    el.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
  };

  const goTo = (i: number) => {
    setActive(i);
    if (view === "plan") {
      setView("text");
      requestAnimationFrame(() => scrollTo(document.getElementById(`segment-${i + 1}`)));
      return;
    }
    scrollTo(document.getElementById(`segment-${i + 1}`));
  };

  const goToIdea = (k: number) => {
    if (view !== "plan") {
      setView("plan");
      requestAnimationFrame(() => scrollTo(document.getElementById(`idea-${k + 1}`)));
      return;
    }
    scrollTo(document.getElementById(`idea-${k + 1}`));
  };

  const segmentUnit = async () => {
    setBusy(true);
    setProblems([]);
    try {
      const r = await fetch(`/api/books/${slug}/segments/${unit}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model }),
      });
      const got = (await r.json()) as { error?: string; refused?: boolean; problems?: string[] };
      if (got.error) setProblems([got.error]);
      else if (got.refused) setProblems(got.problems ?? ["The answer was refused."]);
      else router.refresh();
    } catch (e) {
      setProblems([e instanceof Error ? e.message : String(e)]);
    } finally {
      setBusy(false);
    }
  };

  const segmentBook = async () => {
    setStarting(true);
    setProblems([]);
    try {
      const r = await fetch(`/api/books/${slug}/segments`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model }),
      });
      const got = (await r.json()) as { error?: string; run?: SegmentRun };
      if (got.error) setProblems([got.error]);
      else if (got.run) setRun(got.run);
    } catch (e) {
      setProblems([e instanceof Error ? e.message : String(e)]);
    } finally {
      setStarting(false);
    }
  };

  const unitButton = (
    <button
      className="tap"
      disabled={busy || running}
      aria-busy={busy}
      onClick={() => void segmentUnit()}
    >
      {busy ? `Segmenting ${unit} with ${model}…` : result ? "Segment again" : "Segment this unit"}
    </button>
  );

  const planButtons = (
    <span className="sg-planacts">
      <button className="tap" disabled={planning} onClick={() => void planIdeas(false)}>
        {planning ? "Planning…" : plan ? "Plan again" : "Plan this unit"}
      </button>
      <button className="tap" disabled={planning} onClick={() => void planIdeas(true)} title="Every taught unit not planned yet, in order">
        Plan every unit
      </button>
    </span>
  );
  const planStatus = planning ? (
    <p className="sg-planning" role="status">
      Planning with {model}: {(ideasJob?.progress ?? "starting…").replace(/^\[[\d:]+\]\s*/, "")}
    </p>
  ) : ideasJob?.state === "failed" ? (
    <p className="sg-planning bad" role="status">The last planning failed: {ideasJob.error ?? "see its log"}.</p>
  ) : null;

  const noPlan = (
    <p className="sg-noplan">
      No plan of ideas for this unit yet. Plan it now to read its ideas before you study; otherwise a
      crux-first sitting with questions off plans it when it starts. It is taught by that plan, not by
      the segments.
    </p>
  );

  return (
    <div className="sg sgx" ref={scroller}>
      <header className="sgb">
        <Ribbon slug={slug} units={units} unit={unit} fresh={fresh} />
        <p className="sgb-key">
          The whole source, one block a unit, as wide as its words. A line inside a block is a cut;
          a dotted block is not segmented yet.
        </p>
        {view === "plan" ? (
          <div className="sgb-row">
            <p className="sgb-count">
              <b>
                {units.filter((u) => planned.includes(u.id)).length} of {units.length}
              </b>{" "}
              units planned into ideas
              <span className="mono sgb-aside">a crux-first sitting with questions off teaches by its plan</span>
            </p>
            <div className="sgb-do">
              <label className="sgb-model">
                <span>Model</span>
                <select className="tap" value={model} disabled={planning} onChange={(e) => setModel(e.target.value)}>
                  <option value="haiku">haiku</option>
                  <option value="sonnet">sonnet</option>
                  <option value="opus">opus</option>
                  <option value="local">local, Qwen3.5 4B</option>
                </select>
              </label>
              <button
                className="tap sgb-go"
                disabled={planning || units.every((u) => planned.includes(u.id))}
                onClick={() => void planIdeas(true)}
              >
                {planning
                  ? "Planning…"
                  : units.every((u) => planned.includes(u.id))
                    ? "Every unit planned"
                    : `Plan the ${units.filter((u) => !planned.includes(u.id)).length} units not planned`}
              </button>
            </div>
          </div>
        ) : (
        <div className="sgb-row">
          <p className="sgb-count">
            <b>
              {done.length} of {units.length}
            </b>{" "}
            units segmented
            <span className="mono sgb-aside">
              {totalSegments} segments, {dollars(totalCost)}
            </span>
          </p>
          <div className="sgb-do">
            <label className="sgb-model">
              <span>Model</span>
              <select
                className="tap"
                value={model}
                disabled={busy || running}
                onChange={(e) => setModel(e.target.value)}
              >
                <option value="haiku">haiku</option>
                <option value="sonnet">sonnet</option>
                <option value="opus">opus</option>
                <option value="local">local, Qwen3.5 4B</option>
              </select>
            </label>
            <button
              className="tap sgb-go"
              disabled={busy || running || starting || remaining === 0}
              aria-busy={running || starting}
              onClick={() => void segmentBook()}
            >
              {running
                ? "Segmenting the book…"
                : remaining === 0
                  ? "Whole book segmented"
                  : remaining === units.length
                    ? `Segment the whole book (${remaining} units)`
                    : `Segment the remaining ${remaining} ${remaining === 1 ? "unit" : "units"}`}
            </button>
            {!running && remaining > 0 && estimated !== null && (
              <span className="mono sgb-aside">about {dollars(estimated)}</span>
            )}
          </div>
        </div>
        )}
        {run && <RunStatus run={run} slug={slug} />}
      </header>

      <nav className="sg-units" aria-label="Units" ref={unitsNav}>
        {byChapter(units).map((c, i, all) => (
          <section key={c.chapter} style={tone(i, all.length)}>
            <h2 className="sg-ch">{c.items[0].chapterTitle}</h2>
            {c.items.map((u) => (
              <Link
                key={u.id}
                href={at(slug, u.id)}
                className={`sg-unit${u.id === unit ? " on" : ""}${u.segmentWords ? " done" : ""}`}
                aria-current={u.id === unit ? "page" : undefined}
                title={`${u.id} ${u.title}`}
              >
                <span className="mono sg-unit-id">{u.id}</span>
                <span className="sg-unit-t">{u.title}</span>
                <span
                  className="mono sg-unit-n"
                  aria-label={u.segmentWords ? `${u.segmentWords.length} segments` : "not segmented"}
                >
                  {u.segmentWords ? u.segmentWords.length : "–"}
                </span>
              </Link>
            ))}
          </section>
        ))}
      </nav>

      <main className="sg-main">
        <div className="sg-head">
          <h1>{current.title}</h1>
          <p className="mono sg-facts">
            <span>{unit}</span>
            <span>{current.words.toLocaleString()} words</span>
            {result && (
              <>
                <span>
                  {segments.length} {segments.length === 1 ? "segment" : "segments"}
                </span>
                <span>{result.sentences} sentences</span>
                <span>{result.model ?? "unknown model"}</span>
                <span>{dollars(result.cost ?? 0)}</span>
                {result.retried && <span>second attempt</span>}
              </>
            )}
          </p>
          <div className="sg-turn">
            {prev ? (
              <Link className="tap" href={at(slug, prev.id)} title={`${prev.id} ${prev.title}`}>
                ← Previous
              </Link>
            ) : (
              <span className="tap" aria-disabled="true">
                ← Previous
              </span>
            )}
            {next ? (
              <Link className="tap" href={at(slug, next.id)} title={`${next.id} ${next.title}`}>
                Next →
              </Link>
            ) : (
              <span className="tap" aria-disabled="true">
                Next →
              </span>
            )}
          </div>
        </div>

        {problems.length > 0 && (
          <div className="note bad" role="alert">
            {problems.map((p) => (
              <div key={p}>{p}</div>
            ))}
          </div>
        )}
        {result?.stale && (
          <div className="note bad" role="alert">
            This unit&apos;s text changed after these segments were made, so they cut it in the
            wrong places. Segment it again.
          </div>
        )}

        {jumpTo ? (
          <p className="sg-wait" role="status">
            Opening {jumpTo}, the first unit with segments…
          </p>
        ) : result ? (
          <>
            <div className="sg-tools">
              <div className="sg-bar" role="group" aria-label="Segments, sized by their words">
                {segments.map((s, i) => (
                  <button
                    key={s.firstSentence}
                    className={`sg-bit${view !== "plan" && active === i ? " on" : ""}`}
                    style={{ ...tone(i, segments.length), flexGrow: Math.max(s.words, 1) }}
                    onClick={() => goTo(i)}
                    aria-label={`Segment ${i + 1}, ${s.words} words, sentences ${s.firstSentence} to ${s.lastSentence}`}
                    data-tip={`Segment ${i + 1}: ${s.words} words, sentences ${s.firstSentence}–${s.lastSentence}`}
                  >
                    <b>{i + 1}</b>
                    {s.words / Math.max(current.words, 1) > 0.07 && <span className="sg-bit-w">{s.words}w</span>}
                  </button>
                ))}
              </div>
              <div className="sg-tools-row">
                <div className="sg-view" role="tablist" aria-label="What to show">
                  <button
                    className="tap"
                    role="tab"
                    aria-selected={view === "plan"}
                    aria-pressed={view === "plan"}
                    onClick={() => setView("plan")}
                  >
                    Plan of ideas{plan ? ` (${plan.ideas.length})` : ""}
                  </button>
                  <button
                    className="tap"
                    role="tab"
                    aria-selected={view === "text"}
                    aria-pressed={view === "text"}
                    onClick={() => setView("text")}
                    title="What the tutor teaches by when it asks questions"
                  >
                    Segments, with the text
                  </button>
                  <button
                    className="tap"
                    role="tab"
                    aria-selected={view === "cuts"}
                    aria-pressed={view === "cuts"}
                    onClick={() => setView("cuts")}
                    title="What the tutor teaches by when it asks questions"
                  >
                    Segments, cuts only
                  </button>
                </div>
                <div className="sg-view">
                  <Link className="tap" href={`/books/${slug}?ch=tutor&unit=${unit}`}>
                    Teach this unit
                  </Link>
                  {view === "plan" ? planButtons : unitButton}
                </div>
              </div>
            </div>

            {view === "plan" && (
              <section className="sg-how" aria-label="This unit's plan of ideas">
                {plan === null && noPlan}
                {planStatus}
                {plan === undefined && <p className="sg-noplan">Reading the plan…</p>}
              </section>
            )}
            {view !== "plan" && (
            <section className="sg-how" aria-label="How this unit was cut">
              <p>
                <b>How it was cut.</b> {result.model ?? "A model"} was shown the unit&apos;s {count}{" "}
                sentences, numbered, and asked only where an explanation stops. It answered with
                sentence numbers
                {segments.length > 1
                  ? `: cut after ${segments
                      .slice(0, -1)
                      .map((s) => s.lastSentence)
                      .join(", ")}`
                  : ": no cut, one segment"}
                . Code cut there, so the {segments.length}{" "}
                {segments.length === 1 ? "segment rejoins" : "segments rejoin"} to the unit&apos;s
                exact text. No reason is kept for a cut; what stands either side of it is below.
              </p>
              {count > 0 && (
                <SentenceMap
                  count={count}
                  segments={segments}
                  plan={plan ?? null}
                  active={active}
                  onSegment={goTo}
                  onIdea={goToIdea}
                />
              )}
              {planStatus}
            </section>
            )}

            {view === "plan" ? (
              plan ? <PlanOfIdeas plan={plan} segments={segments} onSegment={goTo} /> : null
            ) : (
              segments.map((s, i) => {
                const edge = edgeHtml?.[i];
                const ideas = ideasIn(plan ?? null, s);
                const nextSeg = segments[i + 1];
                return (
                  <div key={s.firstSentence}>
                    <section
                      id={`segment-${i + 1}`}
                      data-at={i}
                      className="sg-seg"
                      style={tone(i, segments.length)}
                    >
                      <header className="sg-seg-side">
                        <h2 className="mono">{i + 1}</h2>
                        <p className="mono">{s.words.toLocaleString()} words</p>
                        <p className="mono">
                          sentences {s.firstSentence}–{s.lastSentence}
                        </p>
                        <p className="mono">
                          lines {s.startLine}–{s.endLine}
                        </p>
                      </header>
                      {view === "cuts" ? (
                        <div className="sg-edges">
                          {edge ? (
                            <>
                              <div className="ub-md" dangerouslySetInnerHTML={{ __html: edge.open }} />
                              {edge.close && (
                                <>
                                  <p className="sg-skip" aria-label="Middle of the segment left out">
                                    …
                                  </p>
                                  <div
                                    className="ub-md"
                                    dangerouslySetInnerHTML={{ __html: edge.close }}
                                  />
                                </>
                              )}
                            </>
                          ) : (
                            problems.length === 0 && <p className="sg-wait">Rendering…</p>
                          )}
                        </div>
                      ) : html === null ? (
                        problems.length === 0 && <p className="sg-wait">Rendering…</p>
                      ) : (
                        <div
                          className="ub-md sg-text"
                          // Rendered and sanitized server-side by the same
                          // pipeline the book pages use.
                          dangerouslySetInnerHTML={{ __html: html[i] ?? "" }}
                        />
                      )}
                      {plan && (
                        <aside className="sg-seg-ideas" aria-label={`Ideas in segment ${i + 1}`}>
                          <p className="sg-seg-ideas-h">Ideas in these sentences</p>
                          {ideas.length ? (
                            <ul>
                              {ideas.map((x) => (
                                <li key={x.k} style={tone(x.k, plan.ideas.length)}>
                                  <button type="button" onClick={() => goToIdea(x.k)}>
                                    <span className="mono">{x.k + 1}</span> {x.title}
                                  </button>
                                  <small className="mono">sentences {runs(x.ns)}</small>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p>None: the plan teaches no idea here.</p>
                          )}
                        </aside>
                      )}
                    </section>
                    {nextSeg && (
                      <p className="sg-cut mono" style={tone(i + 1, segments.length)}>
                        <span>
                          Cut {i + 1} of {segments.length - 1}: after sentence {s.lastSentence}.
                          Segment {i + 2} starts at sentence {nextSeg.firstSentence}.
                        </span>
                      </p>
                    )}
                  </div>
                );
              })
            )}

            {next && (
              <Link className="sg-next" href={at(slug, next.id)}>
                <span>Next unit</span>
                <b>{next.title}</b>
              </Link>
            )}
          </>
        ) : (
          <div className="sg-empty">
            <h2>This unit has no segments yet</h2>
            <p>
              Segment it on its own to try a model, or segment the whole book from the top of this
              page. One unit takes one model call, or two if the first answer is refused.
            </p>
            {unitButton}
            {plan === null && noPlan}
            {plan && (
              <>
                <h2 className="sg-empty-plan">Plan of ideas</h2>
                <PlanOfIdeas plan={plan} segments={[]} onSegment={() => undefined} />
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
