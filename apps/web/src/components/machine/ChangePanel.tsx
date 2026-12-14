"use client";

/**
 * "This change": where the learner asks the system to be different, and decides.
 *
 * Say what should change (aimed at what Inspect pointed at, or the file open), choose the model,
 * start. The agent's steps arrive as it works, in its own copy of the app. When it is done: what it
 * says it changed, the files (the diff opens in the editor), a probe in the Sandbox when the change
 * touches the tutor's prompts, and accept or revert. Every step that spends or changes anything
 * happens only when pressed (`lib/change.ts`). A decision leaves a lesson for the agent's library,
 * drafted in the background; it is kept only when the learner keeps it.
 */
import { useCallback, useEffect, useState } from "react";

import type { ChangeRecord } from "@/lib/change";
import type { Listing } from "@/lib/sandboxtypes";

import { AIM } from "@/components/machine/events";

interface State {
  open: ChangeRecord | null;
  /** Every decision whose lesson drafts or waits to be kept, newest first. */
  lessons: ChangeRecord[];
  past: ChangeRecord[];
  error?: string;
}

/** The lesson a decision left: drafting, then the learner's to keep (perhaps edited) or discard. */
function LessonBox({ c, act, busy }: { c: ChangeRecord; act: (b: Record<string, unknown>, label: string) => Promise<void>; busy: string | null }) {
  const l = c.lesson!;
  const [title, setTitle] = useState(l.title ?? "");
  const [text, setText] = useState(l.text ?? "");
  useEffect(() => {
    setTitle(l.title ?? "");
    setText(l.text ?? "");
  }, [l.title, l.text]);
  return (
    <div className="mc-chg-lesson">
      <h3>
        What the agent learned <span className={`v ${l.verdict.replace(" ", "-")}`}>{l.verdict}</span>
      </h3>
      <p className="from">
        from “{c.prompt.slice(0, 90)}”, {c.state}
      </p>
      {l.state === "reflecting" && <p className="live">writing the lesson (Claude Haiku, a fraction of a cent)…</p>}
      {l.state === "failed" && <p className="mc-note">The lesson could not be written: {l.error}.</p>}
      {l.state === "drafted" && (
        <>
          <input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="The lesson's title" />
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} aria-label="The lesson" />
          <p className="mc-note small">Kept, it goes into the agent’s library, and every later change near it reads it. Edit it first if it says something you would not.</p>
        </>
      )}
      <div className="mc-chg-row">
        {l.state === "drafted" && (
          <button type="button" className="go" disabled={!!busy} onClick={() => void act({ action: "keep-lesson", id: c.id, title, text }, "keep")}>
            {busy === "keep" ? "Keeping…" : "Keep the lesson"}
          </button>
        )}
        {(l.state === "drafted" || l.state === "failed") && (
          <button type="button" className="ghost" disabled={!!busy} onClick={() => void act({ action: "discard-lesson", id: c.id }, "discard")}>
            Discard
          </button>
        )}
      </div>
    </div>
  );
}

const STEP: Record<string, string> = { read: "Read", edit: "Edited", write: "Wrote", find: "Looked for", said: "", asked: "You asked" };
const short = (p: string) => p.replace(/^apps\/web\/src\//, "").replace(/^packages\/tutor\/config\/harness\//, "harness/").replace(/^services\/ingest\/pipeline\//, "pipeline/");

export function ChangePanel({ aim, setAim, showDiff }: { aim: string[]; setAim: (a: string[]) => void; showDiff: (cand?: "a" | "b") => void }) {
  const [st, setSt] = useState<State | null>(null);
  const [prompt, setPrompt] = useState("");
  const [model, setModel] = useState("sonnet");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sure, setSure] = useState<"accept" | "revert" | null>(null);
  const [why, setWhy] = useState("");
  const [more, setMore] = useState("");
  const [two, setTwo] = useState(false);

  const read = useCallback(async () => {
    try {
      const d = (await (await fetch("/api/machine/change", { cache: "no-store" })).json()) as Partial<State>;
      // An error reply keeps what was shown and says what went wrong, rather than emptying the panel.
      if (d.error || !Array.isArray(d.past)) setSt((s) => (s ? { ...s, error: d.error ?? "the change could not be read" } : { open: null, lessons: [], past: [], error: d.error }));
      else setSt({ open: d.open ?? null, lessons: d.lessons ?? [], past: d.past, error: undefined });
    } catch {
      /* The next read catches up. */
    }
  }, []);
  useEffect(() => {
    void read();
    const t = setInterval(() => void read(), 2500);
    return () => clearInterval(t);
  }, [read]);

  const act = async (body: Record<string, unknown>, label: string) => {
    setBusy(label);
    setErr(null);
    setSure(null);
    try {
      const r = await fetch("/api/machine/change", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const d = (await r.json()) as { error?: string };
      if (d.error) setErr(d.error);
      else if (body.action === "accept" || body.action === "revert") setWhy("");
      else if (body.action === "refine") setMore("");
      else if (body.action === "start") {
        setPrompt("");
        setAim([]);
      }
      await read();
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(null);
    }
  };

  const c = st?.open ?? null;
  const last = !c ? st?.past?.[0] : null;

  return (
    <div className="mc-chg">
      <h2>This change</h2>
      {!st && <p className="mc-note">reading…</p>}

      {st?.lessons?.map((l) => (l.lesson ? <LessonBox key={l.id} c={l} act={act} busy={busy} /> : null))}

      {st && !c && (
        <>
          {last && (last.state === "accepted" || last.state === "reverted") && (
            <p className="mc-chg-last">
              Last: <b>{last.prompt.slice(0, 80)}</b> — {last.state}
              {last.commits.length ? ` (${last.commits.join(", ")})` : ""}.
            </p>
          )}
          {last?.state === "accepted" &&
            (last.versions ?? []).map((v) => (
              <div key={`${v.task}-${v.version}`} className="mc-chg-use">
                {v.used ? (
                  <p>
                    <b>
                      {v.task} {v.version}
                    </b>{" "}
                    is now the version in use{v.used.includes(".") ? " for crux-first sittings" : ""}.
                  </p>
                ) : (
                  <>
                    <p>
                      It added <b>{v.task} {v.version}</b>. Accepting it did not put it in use: the app still runs the version{" "}
                      <code>active.json</code> names.
                      {last.probe?.run && typeof last.probe.overall === "number" && typeof last.probe.baseline?.overall === "number"
                        ? ` Measured, it scored ${last.probe.overall.toFixed(3)} against ${last.probe.baseline.overall.toFixed(3)}.`
                        : " It was not measured."}
                    </p>
                    <div className="mc-chg-row">
                      {(v.task === "tutor" ? ["tutor.crux", "tutor"] : [v.task]).map((key) => (
                        <button key={key} type="button" className="ghost" disabled={!!busy} onClick={() => void act({ action: "use-version", key, version: v.version, id: last.id }, `use-${key}`)}>
                          {busy === `use-${key}` ? "Switching…" : `Use it${key === "tutor.crux" ? " for crux-first sittings" : key === "tutor" ? " for the ordinary tutor" : ""}`}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            ))}
          <p className="mc-note">
            Say what the system should do differently. An agent makes the change in its own copy of the app; nothing you use changes until you accept it.
          </p>
          <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="What should the system do differently?" rows={5} />
          <div className="mc-chg-aim">
            {aim.length === 0 ? (
              <span className="mc-note">Aimed at nothing yet: Inspect a part of the page and choose “Aim a change here”, or the agent finds where it lives.</span>
            ) : (
              <>
                <span className="mc-note">Aimed at</span>
                {aim.map((a) => (
                  <span key={a} className="chip" title={a}>
                    {short(a)}
                    <button type="button" aria-label={`Drop ${a}`} onClick={() => setAim(aim.filter((x) => x !== a))}>
                      ✕
                    </button>
                  </span>
                ))}
              </>
            )}
          </div>
          <div className="mc-chg-row">
            <select value={model} onChange={(e) => setModel(e.target.value)} aria-label="The agent's model">
              <option value="sonnet">Claude Sonnet</option>
              <option value="opus">Claude Opus</option>
            </select>
            <button type="button" className="go" disabled={!prompt.trim() || !!busy} onClick={() => void act({ action: "start", prompt, aim, model, two }, "start")}>
              {busy === "start" ? "Starting…" : "Start the change"}
            </button>
          </div>
          <label className="mc-chg-two">
            <input type="checkbox" checked={two} onChange={(e) => setTwo(e.target.checked)} />
            <span>
              <b>Two candidates, then compose.</b> A makes it the general way, B the narrow way, each in its own copy; you measure them and compose
              the change from both, or take one. About three times the cost.
            </span>
          </label>
          <p className="mc-note small">It runs Claude through the claude CLI, with file tools only (no shell, no web). A small change costs cents; you see the cost when it ends.</p>
        </>
      )}

      {c && (
        <>
          <div className="mc-chg-ask">
            <span>you asked</span>
            <p>{c.prompt}</p>
            {c.aim.length > 0 && <p className="aim">aimed at {c.aim.map(short).join(", ")}</p>}
          </div>
          {c.reads && c.reads.length > 0 && <p className="mc-chg-reads">It read: {c.reads.join(" · ")}</p>}
          {c.from && <p className="mc-chg-reads">From the candidates: {c.from}</p>}
          {(c.state === "proposing" || c.state === "proposed") && c.candidates && (
            <Candidates c={c} busy={busy} showDiff={showDiff} act={act} />
          )}
          <ol className="mc-chg-steps">
            {c.steps.map((s, i) => (
              <li key={i} className={s.kind}>
                {s.kind === "said" ? <p>{s.what}</p> : s.kind === "asked" ? <p><b>You asked</b> {s.what}</p> : <>
                  <b>{STEP[s.kind]}</b> <code>{short(s.what)}</code>
                </>}
              </li>
            ))}
            {c.state === "running" && <li className="live">working in its own copy of the app…</li>}
          </ol>

          {c.state === "ready" && (
            <>
              <div className="mc-chg-files">
                <b>
                  {c.files.length} file{c.files.length === 1 ? "" : "s"} changed
                </b>
                {c.cost_usd !== null && <span> · ${c.cost_usd.toFixed(2)}</span>}
                <ul>
                  {c.files.map((f) => (
                    <li key={f.path}>
                      <code>{short(f.path)}</code> <span className="add">+{f.added}</span> <span className="rem">−{f.removed}</span>
                    </li>
                  ))}
                </ul>
                <button type="button" className="ghost" onClick={() => window.dispatchEvent(new Event("machine:preview"))} title="See this change's copy of the app before you accept it">
                Preview it
              </button>
              <button type="button" className="ghost" onClick={() => showDiff()}>
                  Read the diff
                </button>
              </div>

              <div className="mc-chg-refine">
                <textarea value={more} onChange={(e) => setMore(e.target.value)} rows={2} placeholder="Not quite? Say what to change, and the same agent goes on." />
                <button type="button" className="ghost" disabled={!!busy || !more.trim()} onClick={() => void act({ action: "refine", id: c.id, text: more }, "refine")}>
                  {busy === "refine" ? "Asking…" : "Ask for more"}
                </button>
              </div>

              <div className="mc-chg-checks">
                {!c.checks?.length && !c.checking ? (
                  <>
                    <p>The agent cannot run anything. The machine can run the checks on its copy: Python compiles, the prompt and Sandbox tests, the typecheck and the web tests. Local and free, a minute or two.</p>
                    <button type="button" className="ghost" disabled={!!busy} onClick={() => void act({ action: "check", id: c.id }, "check")}>
                      {busy === "check" ? "Starting…" : "Run the checks"}
                    </button>
                  </>
                ) : c.checking ? (
                  <p className="live">Running the checks on its copy…</p>
                ) : (
                  <ul>
                    {c.checks!.map((k) => (
                      <li key={k.name} className={k.ok ? "ok" : "bad"} title={k.tail}>
                        {k.ok ? "✓" : "✗"} {k.name}
                        {!k.ok && <pre>{k.tail}</pre>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {c.probeable && (
                <div className="mc-chg-probe">
                  {!c.probe ? (
                    <ProbePicker c={c} busy={busy} onProbe={(set, fresh) => void act({ action: "probe", id: c.id, set, workflow: "in use", fresh }, "probe")} />
                  ) : !c.probe.run ? (
                    <p className="live">
                      Measuring in the Sandbox: {c.probe.task ?? "tutor"} {c.probe.workflow} on {c.probe.set}, run from this change’s own copy
                      {c.fresh ? ", and beside it the same without the change" : ""}…
                    </p>
                  ) : (
                    <p className="score">
                      {c.probe.metric ?? "overall"} <b>{c.probe.baseline?.overall?.toFixed(3) ?? "–"}</b> without it → <b className={(c.probe.overall ?? 0) >= (c.probe.baseline?.overall ?? 0) ? "up" : "down"}>{c.probe.overall?.toFixed(3) ?? "–"}</b> with it
                      <span>
                        {" "}
                        ({c.probe.task ?? "tutor"} {c.probe.workflow}, {c.probe.set};{" "}
                        {c.probe.baseline?.fresh ? "without it run at the same time" : `without it: the latest run on record${c.probe.baseline ? `, ${c.probe.baseline.run.slice(0, 8)}` : ""}`})
                      </span>
                    </p>
                  )}
                </div>
              )}

              <div className="mc-chg-decide">
                {sure === "accept" ? (
                  <p className="mc-note">
                    Accepting merges it into the app you are using{c.files.some((f) => /^(services|packages\/tutor\/config)\//.test(f.path)) ? ", and commits its backend part on backend and in the main checkout" : ""}.
                  </p>
                ) : sure === "revert" ? (
                  <p className="mc-note">Reverting removes its copy of the app and its branch. Nothing else was touched.</p>
                ) : null}
                {sure && <textarea className="why" value={why} onChange={(e) => setWhy(e.target.value)} rows={2} placeholder="Why? (optional: the agent learns from it)" />}
                <button type="button" className="go" disabled={!!busy} onClick={() => (sure === "accept" ? void act({ action: "accept", id: c.id, why }, "accept") : setSure("accept"))}>
                  {busy === "accept" ? "Accepting…" : sure === "accept" ? "Yes, accept it" : "Accept"}
                </button>
                <button type="button" className="ghost" disabled={!!busy} onClick={() => (sure === "revert" ? void act({ action: "revert", id: c.id, why }, "revert") : setSure("revert"))}>
                  {busy === "revert" ? "Reverting…" : sure === "revert" ? "Yes, revert it" : "Revert"}
                </button>
              </div>
            </>
          )}
          {c.state === "running" && (
            <button type="button" className="ghost" disabled={!!busy} onClick={() => void act({ action: "revert", id: c.id }, "revert")}>
              Stop and revert
            </button>
          )}
        </>
      )}
      {(err || st?.error) && <p className="mc-chg-err">{err ?? st?.error}</p>}
      {st?.past?.some((p) => p.state === "failed") && !c && (
        <p className="mc-note small">
          The last change that failed: {st.past.find((p) => p.state === "failed")?.error}
        </p>
      )}
    </div>
  );
}

/**
 * Measuring a change before it is accepted: any change to what the Sandbox runs (the pipeline's code
 * and workflows, its prompts) runs from the change's own copy over a set the learner picks, beside
 * the latest run without it. Each set says what its last run cost and took: the estimate.
 */
function ProbePicker({ c, busy, onProbe }: { c: ChangeRecord; busy: string | null; onProbe: (set: string, fresh: boolean) => void }) {
  const [listing, setListing] = useState<Listing | null>(null);
  const [set, setSet] = useState("");
  const [fresh, setFresh] = useState(true);
  useEffect(() => {
    void fetch("/api/sandbox", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: Listing) => setListing(d))
      .catch(() => setListing(null));
  }, []);
  const files = c.files.map((f) => f.path);
  const sets = listing?.sets ?? [];
  const last = (name: string) => listing?.runs.find((r) => r.set === name) ?? null;
  // The set the change most likely moves: a unit's plan of ideas, else the tutor's prompts.
  useEffect(() => {
    if (set || !sets.length) return;
    const unitish = files.some((f) => /unitplan|workflows\/unit|sitting\.py|planideas/.test(f));
    const pick = unitish
      ? [...sets].filter((s) => s.task === "unit").sort((a, b) => a.items - b.items)[0]
      : sets.find((s) => s.name === "hybrid-roadmap") ?? sets.find((s) => s.task === "tutor");
    setSet((pick ?? sets[0]).name);
  }, [sets, set, files]);
  if (!listing) return <p className="mc-note">reading the Sandbox’s sets…</p>;
  const l = set ? last(set) : null;
  return (
    <>
      <p>
        It changes what the Sandbox runs, so it can be measured: the Sandbox runs this change’s own copy (its code, workflows and prompts) over a set,
        on Sonnet, the version in use, and compares it with a run without it.
      </p>
      <label className="mc-chg-set">
        <span>Set</span>
        <select value={set} onChange={(e) => setSet(e.target.value)}>
          {sets.map((s) => (
            <option key={s.name} value={s.name}>
              {s.name} · {s.task} · {s.items} piece{s.items === 1 ? "" : "s"}
            </option>
          ))}
        </select>
      </label>
      <FreshBox fresh={fresh} setFresh={setFresh} />
      <p className="mc-note small">
        {l
          ? `About $${((l.summary.cost_usd ?? 0) * (fresh ? 2 : 1)).toFixed(2)} and ${Math.round((l.summary.seconds ?? 0) / 60)} min${fresh ? ", the two runs side by side" : ""}, from this set's last run.`
          : "No run on this set yet: no estimate."}
      </p>
      <button type="button" className="ghost" disabled={!!busy || !set} onClick={() => onProbe(set, fresh)}>
        {busy === "probe" ? "Starting…" : "Measure it in the Sandbox"}
      </button>
    </>
  );
}

/** Two candidates side by side: what each did, its files and diff, a probe, then compose or take one. */
function Candidates({
  c,
  busy,
  showDiff,
  act,
}: {
  c: ChangeRecord;
  busy: string | null;
  showDiff: (cand?: "a" | "b") => void;
  act: (b: Record<string, unknown>, label: string) => Promise<void>;
}) {
  const [sets, setSets] = useState<Listing["sets"]>([]);
  const [set, setSet] = useState("");
  const [fresh, setFresh] = useState(true);
  useEffect(() => {
    void fetch("/api/sandbox", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: Listing) => {
        setSets(d.sets ?? []);
        setSet((x) => x || (d.sets.find((s) => s.name === "hybrid-roadmap") ?? d.sets[0])?.name || "");
      })
      .catch(() => setSets([]));
  }, []);
  const proposed = c.state === "proposed";
  return (
    <div className="mc-cands">
      {proposed && c.candidates!.some((k) => k.files.some((f) => /^(services\/ingest\/pipeline|packages\/tutor\/config)\//.test(f.path))) && (
        <label className="mc-chg-set">
          <span>Measure on</span>
          <select value={set} onChange={(e) => setSet(e.target.value)}>
            {sets.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name} · {s.task} · {s.items} piece{s.items === 1 ? "" : "s"}
              </option>
            ))}
          </select>
        </label>
      )}
      {proposed && <FreshBox fresh={fresh} setFresh={setFresh} shared />}
      {c.candidates!.map((k) => (
        <section key={k.name} className={`mc-cand${k.done ? "" : " live"}`}>
          <h3>
            {k.name.toUpperCase()} <span>{k.name === "a" ? "the general way" : "the narrow way"}</span>
            {k.cost_usd !== null && <em>${k.cost_usd.toFixed(2)}</em>}
          </h3>
          {!k.done ? (
            <p className="mc-note">working… {k.steps.filter((s) => s.kind !== "said").length} steps</p>
          ) : (
            <>
              <p>{k.summary ?? k.error ?? "It said nothing."}</p>
              <p className="mc-note small">
                {k.files.length} file{k.files.length === 1 ? "" : "s"}: {k.files.map((f) => f.path.split("/").pop()).join(", ")}
              </p>
              <div className="mc-chg-row">
                <button type="button" className="ghost" onClick={() => showDiff(k.name)} disabled={!k.files.length}>
                  Its diff
                </button>
                <button type="button" className="ghost" onClick={() => window.dispatchEvent(new Event("machine:preview"))} disabled={!k.files.length}>
                  Preview
                </button>
                {proposed && !k.probe && k.files.some((f) => /^(services\/ingest\/pipeline|packages\/tutor\/config)\//.test(f.path)) && (
                  <button type="button" className="ghost" disabled={!!busy || !set || !k.files.length} onClick={() => void act({ action: "probe-candidate", id: c.id, name: k.name, set, fresh }, `probe-${k.name}`)}>
                    {busy === `probe-${k.name}` ? "Starting…" : "Measure"}
                  </button>
                )}
              </div>
              {k.probe && (
                <p className={k.probe.run ? "score" : "live"}>
                  {k.probe.run ? (
                    <>
                      {k.probe.metric} <b>{k.probe.baseline?.overall?.toFixed(3) ?? "–"}</b> → <b className={(k.probe.overall ?? 0) >= (k.probe.baseline?.overall ?? 0) ? "up" : "down"}>{k.probe.overall?.toFixed(3) ?? "–"}</b>
                      <span> on {k.probe.set}{k.probe.baseline?.fresh ? ", without it run at the same time" : ", against the latest run on record"}</span>
                    </>
                  ) : (
                    `measuring on ${k.probe.set}…`
                  )}
                </p>
              )}
            </>
          )}
        </section>
      ))}
      {proposed && (
        <div className="mc-chg-decide">
          <button type="button" className="go" disabled={!!busy} onClick={() => void act({ action: "compose", id: c.id }, "compose")}>
            {busy === "compose" ? "Composing…" : "Compose both"}
          </button>
          {c.candidates!.map((k) => (
            <button key={k.name} type="button" className="ghost" disabled={!!busy || !k.files.length} onClick={() => void act({ action: "take", id: c.id, name: k.name }, `take-${k.name}`)}>
              Take {k.name.toUpperCase()}
            </button>
          ))}
          <button type="button" className="ghost" disabled={!!busy} onClick={() => void act({ action: "revert", id: c.id }, "revert")}>
            Revert
          </button>
        </div>
      )}
    </div>
  );
}

/** Whether to run the Sandbox without the change too, at the same moment: a fair comparison, since a
 *  run on record may be days old and its judge's mood with it; it doubles the cost. */
function FreshBox({ fresh, setFresh, shared = false }: { fresh: boolean; setFresh: (b: boolean) => void; shared?: boolean }) {
  return (
    <label className="mc-chg-two">
      <input type="checkbox" checked={fresh} onChange={(e) => setFresh(e.target.checked)} />
      <span>
        <b>Also run it without the change, now.</b> Both are judged at the same moment, so the gap is the change and not a different day.
        {shared ? " One such run serves both candidates." : ""} Twice the cost; off, it is compared with the latest run on record.
      </span>
    </label>
  );
}
