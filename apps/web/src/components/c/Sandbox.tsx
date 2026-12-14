"use client";

/**
 * The local model's sandbox: run a workflow over frozen pieces of books, see how it scored, and
 * compare it with another run, piece by piece. One tab a task: segmentation, partition and
 * tutoring, each with its own measures (`sandbox_tasks/<task>.py`).
 *
 * Segmentation and partition draw a piece as a strip: its sentences, or a chapter's headings, on
 * a line, the key above it and each run's answer below, solid where it lands on the key and hollow
 * where it does not, a circle where the key wanted something nothing reached. Tutoring shows the
 * turn itself, its live figures as the app judged them, the judge's verdicts and the audit's
 * checks.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";

import { SandboxPlan } from "@/components/c/SandboxPlan";
import { WorkflowChart } from "@/components/c/WorkflowChart";
import { CodeStudyView, type StudyAnswer } from "@/components/c/CodeStudy";
import { ExplainView, type ExplainAnswer } from "@/components/c/ExplainLab";
import { isLocal, MODEL_LABELS, MODELS } from "@/lib/models";
import type { Key, Listing, Run, RunHead, RunItem, TaskInfo, TaskName, Verdict } from "@/lib/sandboxtypes";

const pct = (x: unknown) => (typeof x === "number" ? `${Math.round(x * 100)}` : "—");
/** A measure with its spread when the run was repeated (`--repeat`): how far its mean moved by chance. */
const withSpread = (r: RunHead, k: string) => {
  const sd = r.summary[`${k}_spread`];
  return typeof sd === "number" ? `${pct(r.summary[k])} ±${pct(sd)}` : pct(r.summary[k]);
};
/** Whether two runs' difference on a measure is no bigger than their spreads added; null when either was not repeated. */
const withinNoise = (a: RunHead, b: RunHead, k: string): boolean | null => {
  const [x, y, sa, sb] = [a.summary[k], b.summary[k], a.summary[`${k}_spread`], b.summary[`${k}_spread`]];
  if (typeof x !== "number" || typeof y !== "number" || typeof sa !== "number" || typeof sb !== "number") return null;
  return Math.abs(y - x) <= sa + sb;
};
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const who = (r: RunHead) => (r.workflow ? `${r.workflow} on ${r.model}` : r.model);
const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const num = (x: unknown) => (typeof x === "number" ? x : 0);
/** Seconds as minutes and seconds, or hours and minutes: 1775 is "29m 35s". */
const dur = (x: number) => {
  const s = Math.round(x);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m`;
};
const usd = (x: number) => (x ? `$${x.toFixed(3)}` : "free");

const TABS: TaskName[] = ["segment", "partition", "tutor", "unit", "frontier", "form", "codestudy", "explain"];
const FALLBACK: TaskInfo = { label: "", metrics: [{ key: "f1", label: "F1" }], facts: [] };

/** What each task's scores mean, for the side panel and the Help menu. */
const HOW: Record<TaskName, string[]> = {
  segment: [
    "Each piece is a unit of a book. Its key says where a tutor must pause and where it may.",
    "A cut within two sentences of a pause counts. Recall is the musts found; precision, the cuts at a pause the key allows; F1 weighs the two.",
  ],
  partition: [
    "Each piece is one long chapter's headings. Its key lists the headings that begin a chapter of their own: a part's chapters, or none at all.",
    "Scored exactly, after Partition's guard. Naming a chapter in a chapter that holds none is the failure that matters: it would cut a unit where the author did not.",
  ],
  tutor: [
    "Each piece is a sitting's opening turn. Checks are the sitting's own audit; tools are the live figures (checked by the app's own check) and embedded figures (they must be listed in the lesson), against whether the key expects a figure here.",
    "The judge (Claude Sonnet) answers four questions: faithful to the segments, teaches what is due, asks without giving the answer away, pitched at someone new. Overall is the mean.",
  ],
  unit: [
    "Each piece is a whole unit. A run writes every turn a learner who only presses Next would get: by segments, as the app teaches today, or by a plan of the unit's ideas.",
    "Its key lists every point the unit teaches, written once by a stronger model. A judge marks each point taught, partly taught or missed, quoting where; a quote not found in its turn is not a yes.",
    "Coverage is the points taught (a partly taught one counts half). Faithful is the turns without an error; said once, the turns that do not repeat another.",
  ],
  frontier: [
    "Each piece is one unit's segments. A run checks first: a question a segment, asked before anything is taught, each settled by a quote found in its segment. The answers are marked, and the turn teaches only the first segment missed, in at most 150 words, ending with one thing for the learner to do.",
    "The learner is simulated: they studied only the first half of the segments. Check is the segments given a question; diagnosis, the segments the marks put on the right side; turn, whether it is short, asks, and starts where the learner's knowledge stops. Words spared is what that learner is not taught again.",
  ],
  form: [
    "Each piece is one node kept from a sitting: what the tutor taught, with its own copy of the unit and the tutor's text. A run writes its form in homotopy type theory.",
    "Its key lists the facts that were taught, each as the sentences any one of which may carry its law, the shapes it was taught in, and where it must be checked. Score is the mean of laws F1, shape and route.",
  ],
  explain: [
    "Each piece is one unit, frozen with its text and a quiz written once on it: six questions, each settled by a sentence found in the unit. A run tells it as an animated explanation.",
    "Variants: story is the app's story stage; critic adds render, look and repair, each scene photographed as the app draws it and checked by a vision model against its sentences; manim writes a storyboard and a Manim scene a beat, rendered with errors fed back, then looked at and repaired. The judge sees only the frames and the narration: the quiz it answers from them, and whether the pictures show what the words say. Scenes drawn is measured by code.",
  ],
  codestudy: [
    "Each piece is a repository the app has read, frozen with its files, its dependency graph and the app's own plan of it. A run teaches it as its core abstractions, a chapter each, after PocketFlow-Tutorial-Codebase-Knowledge.",
    "Variants: ours is the app's plan as it is, no model asked; pocketflow is their pipeline, ported; grounded adds this repo's rules. Scored by code: files placed in an abstraction or skipped with a reason, relationships the graph backs, code blocks found in the repository as written. Whether the teaching is good is yours to read.",
  ],
};

/** A column of the runs table: what it shows, what it sorts by, and what its header means. */
interface Col {
  key: string;
  label: string;
  title: string;
  value: (r: RunHead) => number | null;
  show: (r: RunHead) => ReactNode;
  lead?: boolean;
}

function columns(info: TaskInfo): Col[] {
  const n = (r: RunHead, k: string) => (typeof r.summary[k] === "number" ? (r.summary[k] as number) : null);
  return [
    ...info.metrics.map((m, i) => ({
      key: m.key,
      label: m.label,
      title: `${m.label}: the mean over the run's pieces, from 0 to 100, ± how far it moves by chance when the run was repeated.${i === 0 ? " The headline score." : ""}`,
      value: (r: RunHead) => n(r, m.key),
      show: (r: RunHead) => withSpread(r, m.key),
      lead: i === 0,
    })),
    {
      key: "usable",
      label: "Usable",
      title: "Pieces that gave an answer that could be scored, of the pieces in the set.",
      value: (r) => (r.summary.items ? r.summary.usable / r.summary.items : null),
      show: (r) => `${r.summary.usable}/${r.summary.items}`,
    },
    ...info.facts.map((f) => ({
      key: f.key,
      label: f.label,
      title: `${f.label}${f.unit ? `, in ${f.unit}` : ""}, over the whole run.`,
      value: (r: RunHead) => n(r, f.key),
      show: (r: RunHead) => r.summary[f.key]?.toLocaleString() ?? "—",
    })),
    { key: "seconds", label: "Time", title: "How long the run took, start to end.", value: (r) => r.summary.seconds, show: (r) => dur(r.summary.seconds) },
    { key: "cost_usd", label: "Cost", title: "What the run cost in model calls. A run on the local model is free.", value: (r) => r.summary.cost_usd ?? 0, show: (r) => usd(r.summary.cost_usd) },
  ];
}

type Sort = { key: string; dir: 1 | -1 };
const BY_DATE: Sort = { key: "started", dir: -1 };

export function Sandbox({ initial, openRun }: { initial: Listing | null; openRun?: string | null }) {
  const uid = useId();
  const setRef = useRef<HTMLSelectElement>(null);
  const [listing, setListing] = useState<Listing | null>(initial);
  const [task, setTask] = useState<TaskName>(initial?.runs[0]?.task ?? "segment");
  const sets = useMemo(() => listing?.sets.filter((s) => s.task === task) ?? [], [listing, task]);
  const runsOf = useMemo(() => listing?.runs.filter((r) => (r.task ?? "segment") === task) ?? [], [listing, task]);
  const info = listing?.tasks?.[task] ?? FALLBACK;
  const [set, setSet] = useState(sets[0]?.name ?? "");
  const [model, setModel] = useState("local");
  const flows = listing?.workflows[task];
  const [version, setVersion] = useState<string>(flows?.active ?? "");
  // A task's named variant, for a run on Claude: the first, unless one is chosen.
  const [variant, setVariant] = useState<string>("");
  useEffect(() => {
    if (!info.variants?.includes(variant)) setVariant(info.variants?.[0] ?? "");
  }, [info, variant]);
  const [err, setErr] = useState<string | null>(null);
  const [a, setA] = useState<string | null>(runsOf[0]?.id ?? null);
  const [b, setB] = useState<string | null>(null);
  const [runs, setRuns] = useState<Record<string, Run>>({});
  const [sort, setSort] = useState<Sort>(BY_DATE);
  const [composing, setComposing] = useState(false);

  // A run asked for from outside (the machine's Lineage): its task's tab, that run as A.
  useEffect(() => {
    const r = openRun ? listing?.runs.find((x) => x.id === openRun) : undefined;
    if (!r) return;
    setTask(r.task ?? "segment");
    setA(r.id);
    setB(null);
    setSet(r.set);
    setSort(BY_DATE);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRun]);

  const refresh = useCallback(async () => {
    const r = await fetch("/api/sandbox", { cache: "no-store" });
    if (r.ok) setListing((await r.json()) as Listing);
  }, []);

  // A tab shows its own sets and runs, its latest run as A.
  const pick = (t: TaskName) => {
    setTask(t);
    const mine = listing?.runs.filter((r) => (r.task ?? "segment") === t) ?? [];
    setA(mine[0]?.id ?? null);
    setB(null);
    setSet(listing?.sets.find((s) => s.task === t)?.name ?? "");
    setVersion(listing?.workflows[t]?.active ?? "");
    setSort(BY_DATE);
  };

  // While a run is going, follow it; when it ends, show the new run.
  const running = listing?.running ?? null;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(async () => {
      const r = await fetch("/api/sandbox", { cache: "no-store" });
      if (!r.ok) return;
      const next = (await r.json()) as Listing;
      setListing(next);
      if (!next.running && next.runs[0]) {
        setTask(next.runs[0].task ?? "segment");
        setA(next.runs[0].id);
      }
    }, 2500);
    return () => clearInterval(t);
  }, [running]);

  useEffect(() => {
    if (flows && !flows.versions.some((v) => v.version === version)) setVersion(flows.active);
  }, [flows, version]);
  useEffect(() => {
    if (!sets.some((s) => s.name === set)) setSet(sets[0]?.name ?? "");
  }, [sets, set]);
  useEffect(() => {
    if (composing) setRef.current?.focus();
  }, [composing]);

  // Runs are fetched whole only when they are looked at.
  useEffect(() => {
    for (const id of [a, b]) {
      if (!id || runs[id]) continue;
      fetch(`/api/sandbox/runs/${encodeURIComponent(id)}`, { cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<Run>) : null))
        .then((run) => run && setRuns((m) => ({ ...m, [id]: run })));
    }
  }, [a, b, runs]);

  const start = async () => {
    setErr(null);
    const r = await fetch("/api/sandbox", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ set, model, workflow: isLocal(model) ? version : info.variants?.length ? variant : undefined }),
    });
    const body = (await r.json()) as { error?: string };
    if (!r.ok) setErr(body.error ?? r.statusText);
    await refresh();
  };

  const cols = useMemo(() => columns(info), [info]);
  const sorted = useMemo(() => {
    const col = cols.find((c) => c.key === sort.key);
    const v = (r: RunHead) => (col ? col.value(r) : new Date(r.started).getTime());
    // A run with no value for the column goes last, whichever way the column is sorted.
    return [...runsOf].sort((x, y) => {
      const [p, q] = [v(x), v(y)];
      if (p === null || q === null) return p === q ? 0 : p === null ? 1 : -1;
      return (p - q) * sort.dir;
    });
  }, [runsOf, cols, sort]);
  const sortBy = (key: string) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: -1 }));
  const ariaSort = (key: string) => (sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none");
  const arrow = (key: string) => (sort.key === key ? (sort.dir === 1 ? "▲" : "▼") : "");

  const A = a ? runs[a] : undefined;
  const B = b ? runs[b] : undefined;
  const headA = runsOf.find((r) => r.id === a);
  const headB = runsOf.find((r) => r.id === b);
  const about = flows?.versions.find((v) => v.version === version)?.about;
  const inUse = flows ? `${task}@${flows.active}` : null;
  // A task taught two ways names each: the tutor's crux-first opening is in use too (active.json).
  const cruxInUse = listing?.inUse?.[`${task}.crux`] ? `${task}@${listing.inUse[`${task}.crux`]}` : null;
  const claudeLatest = runsOf.find((r) => !r.workflow && r.id !== a);
  const label = info.label || task;
  const chooseA = (id: string) => {
    setA(id);
    if (b === id) setB(null);
  };
  const sortHead = (k: string, children: ReactNode, title: string, className?: string) => (
    <th key={k} scope="col" aria-sort={ariaSort(k)} className={className} title={title}>
      <button type="button" className="sbx-sort" onClick={() => sortBy(k)}>
        <span>{children}</span>
        <i aria-hidden="true">{arrow(k)}</i>
      </button>
    </th>
  );

  return (
    <div className="sbx">
      <div className="sbx-tabs" role="tablist" aria-label="Task">
        {TABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={t === task} className="sbx-tab" onClick={() => pick(t)}>
            {listing?.tasks?.[t]?.label ?? t}
            <small>{listing?.runs.filter((r) => (r.task ?? "segment") === t).length ?? 0}</small>
          </button>
        ))}
      </div>

      <div className="sbx-panel" role="tabpanel" aria-label={label}>
        {running && (
          <section className="sbx-running" aria-label="A run in progress">
            <Progress line={running.progress} total={listing?.sets.find((s) => s.name === set)?.items ?? 0} />
          </section>
        )}

        <section className="sbx-sec" aria-labelledby={`${uid}-runs`}>
          <header className="sbx-bar">
            <h2 id={`${uid}-runs`} className="sbx-h">
              Runs <small>{plural(runsOf.length, "run")} over {plural(sets.length, "set")}{inUse ? `; ${inUse} is in use` : ""}{cruxInUse ? `, ${cruxInUse} for crux-first sittings` : ""}</small>
            </h2>
            <div className="sbx-acts">
              {claudeLatest && (
                <button type="button" className="fn-btn sbx-btn" onClick={() => setB(claudeLatest.id)} disabled={b === claudeLatest.id}>
                  Compare with Claude&apos;s latest
                </button>
              )}
              <button type="button" className="fn-btn sbx-btn" onClick={() => void refresh()}>
                Refresh
              </button>
              <button
                type="button"
                className="fn-btn sbx-btn"
                aria-expanded={composing || !runsOf.length}
                aria-controls={`${uid}-new`}
                onClick={() => setComposing(!composing)}
              >
                {composing ? "Close new run" : "New run…"}
              </button>
            </div>
          </header>

          {(composing || !runsOf.length) && (
            <div id={`${uid}-new`} className="sbx-new">
              <h3 className="sbx-h3">New {label.toLowerCase()} run</h3>
              <div className="sbx-fields">
                <label className="sbx-field sbx-wide">
                  <span>Set</span>
                  <select ref={setRef} className="tap" value={set} onChange={(e) => setSet(e.target.value)} disabled={!!running}>
                    {sets.map((s) => (
                      <option key={s.name} value={s.name}>
                        {s.name}: {s.items} pieces, {s.keyed} keyed
                      </option>
                    ))}
                  </select>
                </label>
                <label className="sbx-field">
                  <span>Model</span>
                  <select className="tap" value={model} onChange={(e) => setModel(e.target.value)} disabled={!!running}>
                    {MODELS.map((m) => (
                      <option key={m} value={m}>
                        {MODEL_LABELS[m]}
                      </option>
                    ))}
                  </select>
                </label>
                {isLocal(model) && flows && (
                  <label className="sbx-field">
                    <span>Workflow</span>
                    <select className="tap" value={version} onChange={(e) => setVersion(e.target.value)} disabled={!!running}>
                      {flows.versions.map((v) => (
                        <option key={v.version} value={v.version}>
                          {task}@{v.version}
                          {v.version === flows.active ? " (in use)" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {!isLocal(model) && !!info.variants?.length && (
                  <label className="sbx-field">
                    <span>Variant</span>
                    <select className="tap" value={variant} onChange={(e) => setVariant(e.target.value)} disabled={!!running}>
                      {info.variants.map((v) => (
                        <option key={v} value={v}>
                          {task}@{v}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {!running && (
                  <button type="button" className="c-btn c-default sbx-go" onClick={start} disabled={!set}>
                    Run
                  </button>
                )}
              </div>
              {isLocal(model) && about && <p className="sb-about">{about}</p>}
              {!isLocal(model) && !info.variants?.length && (
                <p className="sb-about">Claude is asked directly, as the app asks it, for a line to measure against.</p>
              )}
              {running && <p className="sb-about">A run is going; a new one can start when it ends.</p>}
              {err && <p className="sb-err">{err}</p>}
              <details className="sbx-more">
                <summary>How a {label.toLowerCase()} run works</summary>
                <SandboxPlan
                  task={task}
                  info={info}
                  set={sets.find((x) => x.name === set)}
                  local={isLocal(model)}
                  modelLabel={MODEL_LABELS[model as keyof typeof MODEL_LABELS] ?? model}
                  version={flows?.versions.find((v) => v.version === version) ?? null}
                  active={flows?.active ?? ""}
                />
              </details>
            </div>
          )}

          {runsOf.length ? (
            <div className="sbx-scroll">
              <table className="sbx-table">
                <caption className="sbx-cap">
                  Pick A to read a run piece by piece; tick B to set another beside it. Click a header to sort.
                </caption>
                <thead>
                  <tr>
                    <th scope="colgroup" colSpan={2} className="sbx-cmp">
                      Compare
                    </th>
                    {sortHead("started", "Run", "Sort by when the run started", "sbx-run")}
                    {cols.map((c) => sortHead(c.key, c.label, c.title, `sbx-n${c.lead ? " sbx-lead" : ""}`))}
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((r) => (
                    <tr
                      key={r.id}
                      className={r.id === a ? "sbx-a" : r.id === b ? "sbx-b" : undefined}
                      onClick={(e) => {
                        if (!(e.target as Element).closest("input, label, button")) chooseA(r.id);
                      }}
                    >
                      <td className="sbx-pick">
                        <label title={`Read ${who(r)} as A`}>
                          <input type="radio" name={`${uid}-a`} checked={r.id === a} onChange={() => chooseA(r.id)} />
                          <span>A</span>
                        </label>
                      </td>
                      <td className="sbx-pick">
                        <label title={r.id === a ? "This run is A" : `Compare ${who(r)} as B`}>
                          <input
                            type="checkbox"
                            checked={r.id === b}
                            disabled={r.id === a}
                            onChange={(e) => setB(e.target.checked ? r.id : null)}
                          />
                          <span>B</span>
                        </label>
                      </td>
                      <td className="sbx-run" title={r.id}>
                        <b>{who(r)}</b>
                        {r.workflow && r.workflow === inUse && <em className="sbx-use">in use</em>}
                        {r.workflow && r.workflow === cruxInUse && <em className="sbx-use">in use, crux first</em>}
                        <small>
                          {r.set}, <span>{when(r.started)}</span>
                        </small>
                      </td>
                      {cols.map((c) => (
                        <td key={c.key} className={`sbx-n${c.lead ? " sbx-lead" : ""}`}>
                          {c.show(r)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="sbx-empty">No {label.toLowerCase()} runs yet. Choose a set and a model above, and press Run.</p>
          )}

          <details className="sbx-more">
            <summary>How {label.toLowerCase()} is scored</summary>
            {(HOW[task] ?? []).map((l, i) => (
              <p key={i} className="sb-about">
                {l}
              </p>
            ))}
            <p className="sb-about">A workflow version is used for real only when it scores better than the one in use.</p>
          </details>
        </section>

        {headA && (
          <section className="sbx-sec" aria-labelledby={`${uid}-ab`}>
            <header className="sbx-bar">
              <h2 id={`${uid}-ab`} className="sbx-h">
                {headB ? "A against B" : "Run A"}
              </h2>
              {headB && (
                <div className="sbx-acts">
                  <button type="button" className="fn-btn sbx-btn" onClick={() => setB(null)}>
                    Stop comparing
                  </button>
                </div>
              )}
            </header>
            {!A || (b && !B) ? (
              <p className="sb-about">Reading the run…</p>
            ) : (
              <>
                <Readout a={A} b={B} info={info} />
                <Workflows a={A} b={B} listing={listing} />
                <h3 className="sbx-h3">Piece by piece</h3>
                {(task === "segment" || task === "partition") && <StripLegend task={task} />}
                <Pieces a={A} b={B} info={info} />
              </>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

/** The workflow each selected run went through, drawn with what its trace recorded. */
function Workflows({ a, b, listing }: { a: Run; b?: Run; listing: Listing | null }) {
  const flowOf = (r: Run) =>
    listing?.workflows[r.task ?? "segment"]?.versions.find((v) => `${r.task ?? "segment"}@${v.version}` === r.workflow) ?? null;
  const shown = [a, ...(b && b.workflow !== a.workflow ? [b] : [])];
  return (
    <section className="sb-flows" aria-label="Workflows">
      {shown.map((r, i) => {
        const v = flowOf(r);
        const tag = i === 0 ? "A" : "B";
        if (!r.workflow) {
          return (
            <p key={r.id} className="sb-about sb-noflow">
              <b>{tag}</b> {r.model} is Claude, asked directly as the app asks it. Workflows are for the local model.
            </p>
          );
        }
        if (!v?.flow) {
          return (
            <p key={r.id} className="sb-about sb-noflow">
              <b>{tag}</b> {r.workflow} declares no chart.
            </p>
          );
        }
        return (
          <div key={r.id} className="sb-flow">
            <WorkflowChart name={`${tag}: ${r.workflow}`} flow={v.flow} items={r.items} />
            <p className="sb-about">{v.about}</p>
          </div>
        );
      })}
    </section>
  );
}

/** A run's progress, as the pipeline last reported it: `[2/5] <piece> ...`. */
function Progress({ line, total }: { line: string | null; total: number }) {
  const m = /^\[(\d+)\/(\d+)\]\s*(.*)$/.exec(line ?? "");
  const done = m ? Number(m[1]) : 0;
  const of = m ? Number(m[2]) : total;
  const BLOCKS = 20;
  const lit = of ? Math.round((done / of) * BLOCKS) : 0;
  return (
    <div className="sb-progress" role="progressbar" aria-valuemin={0} aria-valuemax={of} aria-valuenow={done}
      aria-label="Pieces done">
      <p className="sb-about">
        {done ? `Piece ${done} of ${of} done.` : "Asking about the first piece..."} The local model answers one question at a
        time.
      </p>
      <div className="sb-blocks">
        {Array.from({ length: BLOCKS }, (_, i) => (
          <i key={i} className={i < lit ? "on" : ""} />
        ))}
      </div>
    </div>
  );
}

/** The selected runs as a benchmark readout: each measure an index bar on one ruled scale. */
function Readout({ a, b, info }: { a: Run; b?: Run; info: TaskInfo }) {
  const runs = [a, ...(b ? [b] : [])];
  const head = info.metrics[0];
  const fact = info.facts[0];
  return (
    <section className="sb-readout" aria-label="Scores of the selected runs">
      <div className="sb-big">
        {runs.map((r, i) => (
          <div key={r.id} className={`sb-bigrow sb-run${i}`}>
            <span className="sb-tag">{i === 0 ? "A" : "B"}</span>
            <span className="sb-bigname">
              <b>{who(r)}</b>
              <small>
                {r.summary.usable}/{r.summary.items} usable
                {fact && r.summary[fact.key] != null ? `, ${fact.label.toLowerCase()} ${r.summary[fact.key]?.toLocaleString()}` : ""},{" "}
                {dur(r.summary.seconds)}, {usd(r.summary.cost_usd)}
              </small>
            </span>
            <span className="sb-bignum" aria-label={`${head.label} ${pct(r.summary[head.key])}`}>{pct(r.summary[head.key])}</span>
          </div>
        ))}
      </div>
      <div className="sb-bars">
        <div className="sb-scale" aria-hidden="true">
          {[0, 25, 50, 75, 100].map((t) => (
            <span key={t} style={{ left: `${t}%` }}>{t}</span>
          ))}
        </div>
        {info.metrics.map((m) => (
          <div key={m.key} className="sb-measure">
            <span className="sb-mlabel">
              {m.label}
              {runs.length === 2 && withinNoise(runs[0], runs[1], m.key) === true ? <em className="sb-noise"> · within the noise</em> : null}
            </span>
            <div className="sb-track">
              {runs.map((r, i) => (
                <div key={r.id} className={`sb-bar sb-run${i}`} style={{ width: `${num(r.summary[m.key]) * 100}%` }}
                  title={`${i === 0 ? "A" : "B"}: ${withSpread(r, m.key)}`} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function Pieces({ a, b, info }: { a: Run; b?: Run; info: TaskInfo }) {
  return (
    <div className="sb-pieces">
      {a.items.map((item) => {
        const other = b?.items.find((x) => x.id === item.id);
        return <Piece key={item.id} item={item} other={other} keyed={a.keys[item.id] ?? null} a={a} b={b} info={info} />;
      })}
    </div>
  );
}

function Piece({ item, other, keyed, a, b, info }: {
  item: RunItem;
  other?: RunItem;
  keyed: Key | null;
  a: Run;
  b?: Run;
  info: TaskInfo;
}) {
  const [open, setOpen] = useState(false);
  const task = a.task ?? "segment";
  const cut = item.id.lastIndexOf("/");
  const [book, ref] = [item.id.slice(0, cut), item.id.slice(cut + 1)];
  const size =
    task === "segment" ? `${item.sentences} sentences` : task === "partition" ? `chapter ${ref}, ${item.headings} headings` : ref;
  let body: ReactNode = null;
  if (task === "segment") {
    body = (
      <Strip n={item.sentences ?? 0} must={keyed?.must ?? []} may={keyed?.may ?? []} keyed={!!keyed}
        rows={[item, ...(other ? [other] : [])].map((r) => r.cuts ?? (r.answer as number[] | null) ?? null)} tol={a.tolerance ?? 2} />
    );
  } else if (task === "partition") {
    body = <PartitionView item={item} other={other} keyed={keyed} />;
  } else if (task === "form") {
    body = <FormView item={item} other={other} keyed={keyed} />;
  } else if (task === "explain") {
    body = (
      <ExplainView
        runs={[
          { label: `A: ${who(a)}`, answer: item.answer as ExplainAnswer | null, score: item.score as Record<string, unknown> },
          ...(other && b ? [{ label: `B: ${who(b)}`, answer: other.answer as ExplainAnswer | null, score: other.score as Record<string, unknown> }] : []),
        ]}
      />
    );
  } else if (task === "frontier") {
    body = <FrontierView item={item} other={other} a={a} b={b} />;
  } else if (task === "codestudy") {
    body = (
      <CodeStudyView
        files={a.paths?.[item.id] ?? b?.paths?.[item.id] ?? []}
        runs={[
          { label: `A: ${who(a)}`, answer: item.answer as StudyAnswer | null },
          ...(other && b ? [{ label: `B: ${who(b)}`, answer: other.answer as StudyAnswer | null }] : []),
        ]}
      />
    );
  } else {
    body = <TutorView item={item} other={other} a={a} b={b} />;
  }
  return (
    <article className="sb-piece">
      <header className="sb-piece-head">
        <h3>
          {item.title} <small>{book}{task === "partition" ? "" : `, ${size}`}{task === "partition" ? `, ${size}` : ""}</small>
        </h3>
        <Scores label="A" item={item} info={info} />
        {other && <Scores label="B" item={other} info={info} />}
      </header>
      {body}
      {keyed?.notes && <p className="sb-notes">{task === "tutor" ? `Figure ${keyed.figure}: ` : ""}{keyed.notes}</p>}
      <button className="sb-steps-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? "Hide" : "Show"} what each run did
      </button>
      {open && (
        <div className="sb-steps">
          <Trace label={`A: ${who(a)}`} item={item} />
          {other && b && <Trace label={`B: ${who(b)}`} item={other} />}
        </div>
      )}
    </article>
  );
}

function Scores({ label, item, info }: { label: string; item: RunItem; info: TaskInfo }) {
  // A record that is not a run (a probe's samples) has no score; it shows as unscored, not as a crash.
  const s = item.score ?? {};
  const parts = info.metrics.map((m) => `${m.label} ${pct(s[m.key])}`);
  const extra =
    s.segments != null
      ? `${s.segments} segments, longest ${num(s.largest).toLocaleString()} words`
      : s.laws != null
        ? `${num(s.laws)} laws, ${num(s.missed)} taught facts missed, ${num(s.invented)} on sentences the key does not allow`
        : s.invented != null
          ? `named ${num(s.named)}, invented ${num(s.invented)}, missed ${num(s.missed)}`
        : s.words != null
          ? `${num(s.words)} words, ${num(s.questions)} questions, ${num(s.figures)} of ${num(s.figure_specs)} live figures drawn`
          : s.concepts != null
            ? `${num(s.concepts)} concepts, ${num(s.claims)} claims`
            : "";
  return (
    <p className="sb-scores">
      <b>{label}</b>{" "}
      {s.usable
        ? `${parts.join(", ")}${extra ? `; ${extra}` : ""}, ${Math.round(item.ms / 1000)}s`
        : `unusable: ${item.problems.join("; ").slice(0, 160)}`}
    </p>
  );
}

function StripLegend({ task }: { task: "segment" | "partition" }) {
  const seg = task === "segment";
  return (
    <ul className="sb-legend">
      <li>
        <Glyph kind="must" /> {seg ? "a pause the key says a tutor must make" : "a heading the key calls a chapter"}
      </li>
      {seg && (
        <li>
          <Glyph kind="may" /> a pause it may make
        </li>
      )}
      <li>
        <Glyph kind="hit" /> {seg ? "a cut at a pause the key allows" : "a chapter the run named, rightly"}
      </li>
      <li>
        <Glyph kind="miss" /> {seg ? "a cut where the key has none" : "a heading it named that is no chapter"}
      </li>
      <li>
        <Glyph kind="lost" /> {seg ? "a must no cut reached" : "a chapter it missed"}
      </li>
    </ul>
  );
}

/** A piece's sentences (or headings) as a line, the key above it and each run's answer below. */
function Strip({ n, must, may, keyed, rows, tol }: {
  n: number;
  must: number[];
  may: number[];
  keyed: boolean;
  rows: (number[] | null)[];
  tol: number;
}) {
  const W = 1000;
  const top = 26;
  const rowH = 18;
  const H = top + 8 + rows.length * rowH;
  // A cut after sentence k sits between k and k + 1; heading k sits at k.
  const x = (k: number) => Math.round(((k + 0.5) / (n + 1)) * W * 10) / 10;
  const allowed = [...must, ...may];
  const near = (c: number, list: number[]) => list.some((p) => Math.abs(p - c) <= tol);
  return (
    <svg className="sb-strip" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${n} places; key and answers`}>
      <line x1={0} x2={W} y1={top} y2={top} className="sb-axis" />
      {may.map((k) => <line key={`y${k}`} x1={x(k)} x2={x(k)} y1={top - 9} y2={top} className="sb-may" />)}
      {must.map((k) => <line key={`m${k}`} x1={x(k)} x2={x(k)} y1={2} y2={top} className="sb-must" />)}
      {rows.map((cuts, i) => {
        const y = top + 8 + i * rowH + rowH / 2;
        return (
          <g key={i}>
            <text x={2} y={y + 4} className="sb-rowlabel">{i === 0 ? "A" : "B"}</text>
            {cuts !== null &&
              must.filter((m) => !cuts.some((c) => Math.abs(c - m) <= tol)).map((m) => (
                <circle key={`l${m}`} cx={x(m)} cy={y} r={5} className="sb-lost" />
              ))}
            {(cuts ?? []).map((c) => (
              <rect key={c} x={x(c) - 3.5} y={y - 3.5} width={7} height={7}
                className={keyed && !near(c, allowed) ? "sb-cut sb-off" : "sb-cut"} />
            ))}
            {cuts === null && <text x={24} y={y + 4} className="sb-rowlabel">no usable answer</text>}
          </g>
        );
      })}
    </svg>
  );
}

function PartitionView({ item, other, keyed }: { item: RunItem; other?: RunItem; keyed: Key | null }) {
  const rows = [item, ...(other ? [other] : [])];
  return (
    <>
      <Strip n={item.headings ?? 0} must={keyed?.divisions ?? []} may={[]} keyed={!!keyed}
        rows={rows.map((r) => (r.answer as number[] | null) ?? null)} tol={0} />
      <div className="sb-cols">
        {rows.map((r, i) => (
          <div key={i} className="sb-col">
            <h4>{i === 0 ? "A" : "B"} named</h4>
            {r.named?.length ? (
              <ul className="sb-chips">
                {r.named.map((t) => {
                  const refused = r.refused?.some((x) => x.title === t);
                  const right = keyed?.titles?.includes(t);
                  return (
                    <li key={t} className={refused ? "sb-chip sb-struck" : right ? "sb-chip sb-hit" : "sb-chip sb-miss"}
                      title={refused ? "refused by Partition's guard: never a chapter" : right ? "a chapter" : "no chapter"}>
                      {t}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="sb-about">{r.answer === null ? "No usable answer." : "No chapters named."}</p>
            )}
          </div>
        ))}
      </div>
    </>
  );
}

interface FormAnswer {
  holds?: boolean;
  checker?: string;
  route?: string;
  laws?: { name?: string; statement?: string; evidence_id?: string | null }[];
  shape?: { composites?: unknown[]; squares?: unknown[]; recursions?: unknown[] };
}

function formShapes(f: FormAnswer | null): string[] {
  const sh = f?.shape ?? {};
  return [
    (sh.composites ?? []).length ? "composite" : "",
    (sh.squares ?? []).length ? "square" : "",
    (sh.recursions ?? []).length ? "recursion" : "",
  ].filter(Boolean);
}

/** A form's laws against the key: each law's sentence marked as in a must group, a may, or neither;
 *  then the key's groups no law reached. */
function FormView({ item, other, keyed }: { item: RunItem; other?: RunItem; keyed: Key | null }) {
  const rows = [item, ...(other ? [other] : [])];
  const groups = keyed?.laws?.must ?? [];
  const may = new Set(keyed?.laws?.may ?? []);
  return (
    <div className="sb-cols">
      {rows.map((r, i) => {
        const f = r.answer as FormAnswer | null;
        const got = new Set((f?.laws ?? []).map((l) => l.evidence_id ?? ""));
        const missed = groups.filter((g) => !g.some((x) => got.has(x)));
        return (
          <div key={i} className="sb-col">
            <h4>
              {i === 0 ? "A" : "B"}: {f?.holds ? `${f.laws?.length ?? 0} laws, ${formShapes(f).join(", ") || "no shape"}, ${f.checker}` : "no form that holds"}
            </h4>
            {f?.holds && (
              <ul className="sb-chips">
                {(f.laws ?? []).map((l, k) => {
                  const id = l.evidence_id ?? "";
                  const inMust = groups.some((g) => g.includes(id));
                  return (
                    <li key={k} className={`sb-chip ${!keyed ? "" : inMust ? "sb-hit" : may.has(id) ? "" : "sb-miss"}`}
                      title={`${l.name ?? ""}: ${l.statement ?? ""}`}>
                      [{id}] {l.name}
                    </li>
                  );
                })}
              </ul>
            )}
            {keyed && f?.holds && missed.length > 0 && (
              <p className="sb-about">Taught, and no law rests on it: {missed.map((g) => g.join(" or ")).join("; ")}.</p>
            )}
            {keyed && (
              <p className="sb-about">
                Key: {groups.length} facts, shape {(keyed.shape ?? []).join(", ") || "none"}, checked in {keyed.checker}.
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

interface FrontierAnswer {
  questions: { id: number; segment: number; question: string; answer: string; quote: string }[];
  unasked: number[];
  learner_knows: number[];
  answers: Record<string, string>;
  marks: { id: number; segment: number; right: boolean; why: string }[];
  known: number[];
  frontier: number | null;
  text: string;
}

/** Check first, then teach what is new: each segment's question, what the learner (who studied only
 *  some segments) answered, whether the mark found it known, and the turn written at the frontier. */
function FrontierView({ item, other, a, b }: { item: RunItem; other?: RunItem; a: Run; b?: Run }) {
  const rows: [RunItem, Run][] = [[item, a], ...(other && b ? [[other, b] as [RunItem, Run]] : [])];
  return (
    <div className="sb-cols">
      {rows.map(([r, run], i) => {
        const ans = r.answer as FrontierAnswer | null;
        const s = r.score as Record<string, unknown>;
        if (!ans) return <p key={i} className="sb-err">No answer: {r.problems.join("; ")}</p>;
        const knew = new Set(ans.learner_knows);
        const found = new Set(ans.known);
        return (
          <div key={i} className="sb-col">
            <h4>
              {i === 0 ? "A" : "B"}: {who(run)}
            </h4>
            <p className="sb-about">
              The learner studied segments {ans.learner_knows.join(", ")}. Found known: {ans.known.join(", ") || "none"}. Taught from
              segment {ans.frontier ?? "none (all known)"}. Spared {String(s.spared_words ?? 0)} of {String(s.unit_words ?? 0)} words.
            </p>
            <ol className="sb-check">
              {ans.questions.map((q) => {
                const m = ans.marks.find((x) => x.id === q.id);
                const wrong = knew.has(q.segment) !== found.has(q.segment);
                return (
                  <li key={q.id} className={wrong ? "sb-bad" : ""}>
                    <b>
                      Segment {q.segment}: {q.question}
                    </b>
                    <span>expected: {q.answer}</span>
                    <span>
                      learner ({knew.has(q.segment) ? "studied it" : "did not study it"}): {ans.answers[String(q.id)] || "—"}
                    </span>
                    <span>
                      {m?.right ? "✓ known" : "✗ to teach"}
                      {wrong ? " · wrong call" : ""} · {m?.why}
                    </span>
                  </li>
                );
              })}
            </ol>
            {ans.unasked.length > 0 && <p className="sb-err">No question kept for segments {ans.unasked.join(", ")}.</p>}
            <pre className="sb-turn">{ans.text}</pre>
          </div>
        );
      })}
    </div>
  );
}

function TutorView({ item, other, a, b }: { item: RunItem; other?: RunItem; a: Run; b?: Run }) {
  const rows: [RunItem, Run][] = [[item, a], ...(other && b ? [[other, b] as [RunItem, Run]] : [])];
  return (
    <div className="sb-cols">
      {rows.map(([r, run], i) => {
        const s = r.score ?? {};
        const verdicts = (s.verdicts ?? null) as Record<string, Verdict> | null;
        const audit = (s.audit ?? {}) as Record<string, boolean | null>;
        const figs = (s.figure_checks ?? []) as { ok: boolean; kind?: string; reason?: string }[];
        const bad = (s.bad_embeds ?? []) as string[];
        return (
          <div key={i} className="sb-col">
            <h4>
              {i === 0 ? "A" : "B"}: {who(run)}
            </h4>
            {verdicts && (
              <ul className="sb-verdicts">
                {Object.entries(verdicts).map(([k, v]) => (
                  <li key={k} className={v.ok ? "" : "sb-bad"}>
                    <b>{v.ok ? "✓" : "✗"} {k.replace("_", " ")}</b> {v.why}
                  </li>
                ))}
              </ul>
            )}
            {typeof s.judge_error === "string" && <p className="sb-err">The judge could not answer: {s.judge_error}</p>}
            <p className="sb-about">
              Checks:{" "}
              {Object.entries(audit)
                .filter(([, v]) => v !== null)
                .map(([k, v]) => `${v ? "✓" : "✗"} ${k.replace(/_/g, " ")}`)
                .join(", ") || "none apply"}
            </p>
            <p className="sb-about">
              Live figures: {figs.length ? figs.map((f) => (f.ok ? `✓ ${f.kind} drawn` : `✗ ${f.reason}`)).join("; ") : "none"}
              {bad.length ? `. Embedded figures not in the lesson: ${bad.length}` : ""}.
            </p>
            {typeof r.answer === "string" && <pre className="sb-turn">{r.answer}</pre>}
          </div>
        );
      })}
    </div>
  );
}

function Trace({ label, item }: { label: string; item: RunItem }) {
  const steps = item.trace?.steps;
  return (
    <div className="sb-trace">
      <h4>{label}</h4>
      {steps?.length ? (
        <ol>
          {steps.map((s, i) => (
            <li key={i} className={s.ok ? "" : "sb-bad"}>
              <span className="sb-step">{s.step}</span>
              <span className="sb-kind">{s.kind === "model" ? "model" : "code"}</span>
              <span>
                {s.ms != null ? `${(s.ms / 1000).toFixed(1)}s` : ""}
                {s.output_tokens ? `, ${s.output_tokens} tokens out` : ""}
                {s.kept ? `kept the ${s.kept}` : ""}
                {s.problems?.length ? s.problems.slice(0, 6).join("; ") : ""}
                {s.error ?? ""}
              </span>
              {s.reply && (
                <details>
                  <summary>Reply</summary>
                  <pre>{s.reply}</pre>
                </details>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="sb-about">Asked directly, with no workflow.</p>
      )}
    </div>
  );
}

function Glyph({ kind }: { kind: "must" | "may" | "hit" | "miss" | "lost" }) {
  return (
    <svg className="sb-glyph" viewBox="0 0 16 16" aria-hidden="true">
      {kind === "must" && <line x1={8} x2={8} y1={1} y2={15} className="sb-must" />}
      {kind === "may" && <line x1={8} x2={8} y1={7} y2={15} className="sb-may" />}
      {kind === "hit" && <rect x={4.5} y={4.5} width={7} height={7} className="sb-cut" />}
      {kind === "miss" && <rect x={4.5} y={4.5} width={7} height={7} className="sb-cut sb-off" />}
      {kind === "lost" && <circle cx={8} cy={8} r={5} className="sb-lost" />}
    </svg>
  );
}
