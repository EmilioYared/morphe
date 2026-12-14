"use client";

import { TeachLesson } from "@/components/b/TeachLesson";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { Said } from "@/components/b/Maths";
import { Explain } from "@/components/b/Explain";
import { Shadows } from "@/components/b/Shadows";
import { MODELS, MODEL_LABELS, isLocal } from "@/lib/models";
import {
  ORIGIN_WORDS,
  REACH,
  ranked,
  type Discovery,
  type DiscoveryHead,
  type Hypothesis,
  type Startable,
  type Status,
  type Kind,
  earnedOf,
  filterRuns,
  inMathlib,
  pageOf,
  reachOf,
  verdictOf,
} from "@/lib/discovertypes";

const PAGE = 12;

/**
 * Discovering correspondences, on the night channel. A structure goes in as Lean; what comes out is
 * what else it may be, each claim classified and decided by Lean. The structure and the other one
 * are two bodies in four dimensions (`Shadows`), of the shapes the claim's kind names, that close on
 * each other as far as Lean lets them: one body (or meeting as the kind says) when proved,
 * flickering when only the statement stands, dashed when refused, loose for an analogy.
 */

const KIND_WORDS: Record<Hypothesis["kind"], string> = {
  isomorphism: "Isomorphism",
  equivalence: "Equivalence",
  duality: "Duality",
  adjunction: "Adjunction",
  "shared structure": "Shared structure",
  representation: "Representation",
  analogy: "Analogy",
};

const when = (id: string) =>
  id.replace(/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2}).*/, "$1-$2-$3 $4:$5");

function Run({
  run,
  onDelete,
}: {
  run: Discovery & { id: string };
  onDelete: () => void;
}) {
  const hs = useMemo(() => ranked(run.hypotheses), [run.hypotheses]);
  const [at, setAt] = useState(0);
  const [sure, setSure] = useState(false);
  useEffect(() => {
    setAt(0);
    setSure(false);
  }, [run.id]);
  const h = hs[at];

  return (
    <article className="fb-cr-run" aria-labelledby="fb-cr-run-title">
      <header className="fb-cr-run-head">
        <h2 id="fb-cr-run-title">{run.title}</h2>
        <p className="fb-dim">
          {run.question && (
            <>
              Asked to <Said text={run.question.replace(/^./, (c) => c.toLowerCase()).replace(/[.\s]+$/, "")} />.{" "}
            </>
          )}
          Asked{" "}
          {MODEL_LABELS[run.model as keyof typeof MODEL_LABELS] ?? run.model} on{" "}
          {when(run.id)}, for ${run.cost_usd.toFixed(2)}.{" "}
          {run.from.startsWith("node:")
            ? "Started from a kept node."
            : "Started from pasted Lean."}
        </p>
      </header>

      {run.problems.length > 0 && (
        <div className="fb-cr-problems">
          <p>Nothing was proposed:</p>
          <ul>
            {run.problems.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      {h && (
        <>
          <figure className="fb-cr-hero">
            <Shadows
              key={`${run.id}-${at}`}
              kind={h.kind}
              status={h.status}
              reach={reachOf(h)}
              big
              label={`${run.title} and ${h.other || h.title}: ${verdictOf(h)}`}
            />
            <figcaption>
              <span>{run.title}</span>
              <span className={`fb-cr-verdict is-${h.status}`}>
                {verdictOf(h)}
              </span>
              <span>{h.other || h.title}</span>
            </figcaption>
          </figure>

          <Explain key={`${run.id}-${run.hypotheses.indexOf(h)}`} run={run.id} claim={run.hypotheses.indexOf(h)} title={h.title} />
          <TeachLesson of={{ kind: "discovery", run: run.id, claim: run.hypotheses.indexOf(h) }} />

          <ol className="fb-cr-list" aria-label="Correspondences, strongest first">
            {hs.map((x, i) => (
              <li key={i}>
                <button
                  type="button"
                  className={i === at ? "is-on" : undefined}
                  aria-pressed={i === at}
                  onClick={() => setAt(i)}
                >
                  <Shadows
                    kind={x.kind}
                    status={x.status}
                    reach={reachOf(x)}
                  />
                  <span className="fb-cr-li-title">{x.title}</span>
                  <span className="fb-cr-li-kind">
                    {KIND_WORDS[x.kind]}, {x.status}
                    {earnedOf(x) === false ? ", not shown as claimed" : ""}
                    {inMathlib(x.obligation) ? ", already in Mathlib" : ""}
                    {(x.claims ?? []).length > 0 ? `, ${x.claims!.length} more claim${x.claims!.length === 1 ? "" : "s"}` : ""}
                    {x.round && x.round > 1 ? `, round ${x.round}` : ""}
                    {x.obligation?.restatement ? ", a restatement" : ""}
                  </span>
                </button>
              </li>
            ))}
          </ol>

          <section className="fb-cr-claim" aria-label="The correspondence chosen">
            <h3>
              {KIND_WORDS[h.kind]} with {h.other || "a structure of its own"}
              <small> ({ORIGIN_WORDS[h.other_from]})</small>
            </h3>
            {h.obligation && (
              <div className={`fb-cr-obligation${h.obligation.earned ? "" : " is-not"}`}>
                <p>
                  <b>{h.obligation.earned ? `Shown as ${KIND_WORDS[h.kind].toLowerCase()}.` : `Not shown as ${KIND_WORDS[h.kind].toLowerCase()}.`}</b>{" "}
                  <Said text={h.obligation.why} />
                </p>
                {h.obligation.restatement && (
                  <p>
                    <b>A restatement.</b> <code>corr</code> only takes apart or puts back together what it was given: no lemma, no
                    arithmetic, nothing proved beyond the definitions.
                  </p>
                )}
                {!h.obligation.direct && h.obligation.mathlib && (
                  <p>
                    <b>Already in Mathlib.</b> Lean&apos;s library search closes this statement by itself with{" "}
                    <code>{h.obligation.mathlib}</code>: found, not made.
                  </p>
                )}
                {h.obligation.direct && (
                  <p>
                    <b>Already in Mathlib.</b> <code>corr</code> is <code>{h.obligation.direct}</code> applied as it stands: found, not made.
                  </p>
                )}
                {h.obligation.axioms.length > 0 && (
                  <p className="fb-dim">
                    Rests on {h.obligation.axioms.map((a, i) => (
                      <span key={a}>
                        {i > 0 ? ", " : ""}
                        <code>{a}</code>
                      </span>
                    ))}
                    {h.obligation.axioms.includes("sorryAx") ? ": sorryAx is a proof admitted, not given." : "."}
                  </p>
                )}
              </div>
            )}
            {(h.transported ?? []).length > 0 && (
              <div className="fb-cr-claims">
                <h4>Carried across through corr</h4>
                <ul>
                  {h.transported!.map((t) => (
                    <li key={t.name}>
                      <code>{t.name}</code>{" "}
                      <span className="fb-cr-by">{t.status === "proved" ? "proved through corr" : "refused"}</span>
                      {t.statement && <pre className="fb-cr-lean is-peek">{t.statement}</pre>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {(h.claims ?? []).length > 0 && (
              <div className="fb-cr-claims">
                <h4>Further claims</h4>
                <ul>
                  {h.claims!.map((c) => (
                    <li key={c.name}>
                      <code>{c.name}</code>{" "}
                      <span className="fb-cr-by">
                        {c.status === "proved" ? "proved" : "stated, its proof admitted"}
                        {c.restatement ? ", a restatement" : ""}
                        {inMathlib(c) ? `, already in Mathlib as ${inMathlib(c)}` : ""}
                      </span>
                      {c.type && <pre className="fb-cr-lean is-peek">{c.type}</pre>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {h.mapping && (
              <p>
                <b>The map.</b> <Said text={h.mapping} />
              </p>
            )}
            {h.why && (
              <p>
                <b>Why it holds.</b> <Said text={h.why} />
              </p>
            )}
            <div className="fb-cr-two">
              {h.assumptions.length > 0 && (
                <div>
                  <h4>Assuming</h4>
                  <ul>
                    {h.assumptions.map((a, i) => (
                      <li key={i}>
                        <Said text={a} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {h.preserves.length > 0 && (
                <div>
                  <h4>Preserving</h4>
                  <ul>
                    {h.preserves.map((a, i) => (
                      <li key={i}>
                        <Said text={a} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            {h.lean ? (
              <>
                <h4>
                  What Lean was given
                  {h.rounds > 1
                    ? `, after ${h.rounds - 1} repair round${h.rounds > 2 ? "s" : ""}`
                    : ""}
                </h4>
                <pre className="fb-cr-lean">{h.lean}</pre>
              </>
            ) : (
              <p className="fb-dim">
                An analogy states nothing Lean could check, so it is shown as a
                likeness and claimed as nothing more.
              </p>
            )}
            {h.status === "refused" &&
              (h.errors.length > 0 || h.problems.length > 0) && (
                <>
                  <h4>Why Lean refused it</h4>
                  <pre className="fb-cr-errors">
                    {[...h.problems, ...h.errors].join("\n\n")}
                  </pre>
                </>
              )}
          </section>
        </>
      )}

      {((run.properties ?? []).length > 0 || (run.analogies ?? []).length > 0) && (
        <details className="fb-cr-more">
          <summary>How its parts behave, and the analogies tested</summary>
          {(run.properties ?? []).length > 0 && (
            <>
              <p>Shown by Lean before anything was proposed:</p>
              <pre className="fb-cr-lean is-peek">{run.properties!.map((p) => `${p.name.split(".").pop()} : ${p.statement}`).join("\n")}</pre>
            </>
          )}
          {Object.keys(run.profiles ?? {}).length > 0 && (
            <ul className="fb-cr-found">
              {Object.entries(run.profiles!).map(([part, fs]) => (
                <li key={part}>
                  <code>{part}</code> <span>behaves like {fs.map((f) => f.name).join(", ")}</span>
                </li>
              ))}
            </ul>
          )}
          {(run.analogies ?? []).length > 0 && (
            <>
              <p>Each lead&apos;s own theorems, restated for the structure and decided by Lean:</p>
              <ul className="fb-cr-found">
                {run.analogies!.map((a) => (
                  <li key={a.lead}>
                    <code>{a.part}</code> like <code>{a.lead}</code>{" "}
                    <span>
                      ({a.field}): {(a.held ?? []).length} held, {(a.broke ?? []).length} failed, {(a.unsettled ?? []).length} unsettled
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </details>
      )}
      <details className="fb-cr-more">
        <summary>What was searched</summary>
        {(run.statements ?? []).length > 0 && (
          <>
            <p>Lean stated the structure as:</p>
            <pre className="fb-cr-lean is-peek">{(run.statements ?? []).map((s) => `${s.name} : ${s.statement}`).join("\n")}</pre>
          </>
        )}
        {run.queries.length > 0 && (
          <p>
            By words, Mathlib was searched for{" "}
            {run.queries.map((q, i) => (
              <span key={i}>
                {i > 0 ? (i === run.queries.length - 1 ? " and " : ", ") : ""}
                <code>{q}</code>
              </span>
            ))}
            .
          </p>
        )}
        {(run.informal ?? []).length > 0 && (
          <p>
            By meaning, LeanSearch was asked: {(run.informal ?? []).map((q) => `“${q}”`).join("; ")}.
          </p>
        )}
        {(run.notes ?? []).map((n, i) => (
          <p key={i} className="fb-dim">
            {n}
          </p>
        ))}
        {run.mathlib.length > 0 && (
          <ul className="fb-cr-found">
            {run.mathlib.map((m) => (
              <li key={m.name}>
                <code>{m.name}</code> {m.by && <em className="fb-cr-by">found by {m.by.join(" and ")}</em>} <span>{m.type}</span>
              </li>
            ))}
          </ul>
        )}
        {run.kept.length > 0 && (
          <>
            <p>Kept nodes offered as candidates:</p>
            <ul className="fb-cr-found">
              {run.kept.map((k) => (
                <li key={k.key}>
                  <b>{k.title}</b> <span>{k.statement}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {run.queries.length === 0 && run.kept.length === 0 && (
          <p className="fb-dim">Nothing was searched.</p>
        )}
      </details>
      <details className="fb-cr-more">
        <summary>The structure it started from</summary>
        <pre className="fb-cr-lean">{run.input}</pre>
      </details>

      <div className="fb-cr-foot">
        {!sure ? (
          <button
            type="button"
            className="fb-cr-quiet-btn"
            onClick={() => setSure(true)}
          >
            Delete this run
          </button>
        ) : (
          <>
            <button
              type="button"
              className="fb-cr-quiet-btn is-bad"
              onClick={onDelete}
            >
              Delete it, for good
            </button>
            <button
              type="button"
              className="fb-cr-quiet-btn"
              onClick={() => setSure(false)}
            >
              Keep it
            </button>
          </>
        )}
      </div>
    </article>
  );
}

export function Correspond({
  listing,
  nodes,
  open,
  base,
  intro,
}: {
  listing: { runs: DiscoveryHead[]; running: { id: string; progress: string | null } | null };
  nodes: Startable[];
  open: (Discovery & { id: string }) | null;
  /** Where its runs are opened: the discover channel, or a source's correspondences channel. */
  base: string;
  /** Said above the form, when the page around it does not already say what this is. */
  intro?: string;
}) {
  const router = useRouter();
  // The runs, searched and paged: a search reads titles, claims and their partners.
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<Kind | "">("");
  const [status, setStatus] = useState<Status | "">("");
  const shownRuns = useMemo(() => filterRuns(listing.runs, { q, kind, status }), [listing.runs, q, kind, status]);
  const [page, setPage] = useState(() => {
    const i = open ? listing.runs.findIndex((r) => r.id === open.id) : -1;
    return i > 0 ? Math.floor(i / PAGE) : 0;
  });
  useEffect(() => setPage(0), [q, kind, status]);
  const paged = pageOf(shownRuns, page, PAGE);
  const [from, setFrom] = useState<"node" | "paste">(nodes.length ? "node" : "paste");
  const [node, setNode] = useState(nodes[0]?.key ?? "");
  const [lean, setLean] = useState("");
  const [title, setTitle] = useState("");
  const [question, setQuestion] = useState("");
  const [model, setModel] = useState("local");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(listing.running);
  const went = useRef(listing.running?.id ?? null);
  const picked = nodes.find((n) => n.key === node);
  const join = base.includes("?") ? "&" : "?";

  useEffect(() => setRunning(listing.running), [listing.running]);

  // A run takes minutes: its last line is shown, and when it ends the page opens on it.
  useEffect(() => {
    if (!running) return;
    went.current = running.id;
    const t = setInterval(async () => {
      try {
        const b = (await (await fetch("/api/discover")).json()) as { running: { id: string; progress: string | null } | null };
        setRunning(b.running);
        if (!b.running) {
          router.push(`${base}${join}run=${went.current}`);
          router.refresh();
        }
      } catch {
        // The next reading makes up for it.
      }
    }, 3000);
    return () => clearInterval(t);
  }, [running, router, base, join]);

  async function start() {
    setError(null);
    setBusy(true);
    try {
      const body =
        from === "node" && picked
          ? { title: title.trim() || picked.title, lean: picked.code, from: `node:${picked.key}`, model, question }
          : { title: title.trim(), lean, from: "pasted", model, question };
      const r = await fetch("/api/discover", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const b = (await r.json()) as { id?: string; error?: string };
      if (!r.ok || !b.id) setError(b.error ?? `It was not started (${r.status}).`);
      else {
        setRunning({ id: b.id, progress: "Starting" });
        router.refresh();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    const r = await fetch(`/api/discover/${id}`, { method: "DELETE" });
    if (r.ok) {
      router.push(base);
      router.refresh();
    } else setError(((await r.json()) as { error?: string }).error ?? "It was not deleted.");
  }

  const ready = from === "node" ? Boolean(picked) : lean.trim().length > 0;

  return (
    <div className="fb-cr">
      {intro && <p className="fb-soft">{intro}</p>}
      <section className="fb-cr-start" aria-label="Start from a structure">
        <div className="fb-cr-from" role="radiogroup" aria-label="Where the structure comes from">
          <label>
            <input type="radio" name="fb-cr-from" checked={from === "node"} disabled={!nodes.length} onChange={() => setFrom("node")} /> A kept node
          </label>
          <label>
            <input type="radio" name="fb-cr-from" checked={from === "paste"} onChange={() => setFrom("paste")} /> Lean I paste
          </label>
        </div>
        {from === "node" ? (
          <label className="fb-cr-wide">
            <span className="fb-dim">Node, with its Lean already checked</span>
            <select value={node} onChange={(e) => setNode(e.target.value)}>
              {nodes.map((n) => (
                <option key={n.key} value={n.key}>
                  {n.title} ({n.source}, {n.unit})
                  {n.status === "admitted" ? ", proof admitted" : ""}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="fb-cr-wide">
            <span className="fb-dim">Declarations, using Mathlib; no imports or namespace</span>
            <textarea
              value={lean}
              onChange={(e) => setLean(e.target.value)}
              rows={8}
              spellCheck={false}
              placeholder={"structure Codebook (α : Type) where\n  len : α → ℕ\n  kraft : ∑' a, (2:ℝ)^(-(len a : ℝ)) ≤ 1"}
            />
          </label>
        )}
        {from === "node" && picked && <pre className="fb-cr-lean is-peek">{picked.code}</pre>}
        <label className="fb-cr-wide">
          <span className="fb-dim">What to relate, if you know (optional)</span>
          <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Relate Predictor and PrefixCode: a code from a predictor, and a predictor from a code" />
        </label>
        <div className="fb-cr-row">
          <label>
            <span className="fb-dim">Name it</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={from === "node" ? (picked?.title ?? "") : "Prefix codes"} />
          </label>
          <label>
            <span className="fb-dim">Model</span>
            <select value={model} onChange={(e) => setModel(e.target.value)}>
              {MODELS.map((m) => (
                <option key={m} value={m}>
                  {MODEL_LABELS[m]}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="fb-key" disabled={busy || Boolean(running) || !ready} onClick={() => void start()}>
            {running ? "A run is going" : busy ? "Starting…" : "Look for correspondences"}
          </button>
        </div>
        <p className="fb-dim">
          {isLocal(model)
            ? "The local model costs nothing, but a small model rarely writes Lean that checks."
            : "Roughly 50 cents to a dollar a run on Sonnet. Lean loads Mathlib for each round, so a run takes several minutes."}
        </p>
        {running && (
          <p className="fb-st-going" role="status">
            <span className="fb-st-pulse" aria-hidden="true" /> running: {running.progress ?? "starting"}
          </p>
        )}
        {error && <p className="fb-st-bad">{error}</p>}
      </section>

      <div className="fb-cr-grid">
        <nav className="fb-cr-runs" aria-label="Runs">
          <p className="fb-kicker">runs</p>
          {listing.runs.length === 0 ? (
            <p className="fb-dim">none yet. start from a node you kept, or paste a structure.</p>
          ) : (
            <>
            <div className="fb-cr-filter">
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="search: duality, mersenne, entropy…" aria-label="Search runs" />
              <div>
                <select value={kind} onChange={(e) => setKind(e.target.value as Kind | "")} aria-label="Kind">
                  <option value="">any kind</option>
                  {(Object.keys(KIND_WORDS) as Kind[]).map((k) => (
                    <option key={k} value={k}>
                      {KIND_WORDS[k].toLowerCase()}
                    </option>
                  ))}
                </select>
                <select value={status} onChange={(e) => setStatus(e.target.value as Status | "")} aria-label="Verdict">
                  <option value="">any verdict</option>
                  <option value="proved">has a proof</option>
                  <option value="stated">has a statement</option>
                  <option value="refused">has a refusal</option>
                  <option value="analogy">has an analogy</option>
                </select>
              </div>
              <small className="fb-dim">
                {shownRuns.length === listing.runs.length ? `${listing.runs.length} runs` : `${shownRuns.length} of ${listing.runs.length} runs`}
              </small>
            </div>
            {!shownRuns.length && <p className="fb-dim">no run matches. try fewer words, or any kind.</p>}
            <ul>
              {paged.items.map((r) => (
                <li key={r.id}>
                  <Link href={`${base}${join}run=${r.id}`} aria-current={open?.id === r.id ? "page" : undefined}>
                    <span className="fb-cr-r-title">{r.title}</span>
                    <span className="fb-cr-r-meta">
                      {r.running
                        ? "running"
                        : r.counts
                          ? (["proved", "stated", "refused", "analogy"] as Status[])
                              .filter((s) => r.counts![s])
                              .map((s) => `${r.counts![s]} ${s}`)
                              .join(", ") || (r.problems ? "nothing proposed" : "empty")
                          : "no record"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {paged.pages > 1 && (
              <nav className="fb-cr-pager" aria-label="Pages of runs">
                <button type="button" className="fb-key" disabled={paged.page === 0} onClick={() => setPage(paged.page - 1)}>
                  ←
                </button>
                <span className="fb-dim">
                  page {paged.page + 1} of {paged.pages}
                </span>
                <button type="button" className="fb-key" disabled={paged.page >= paged.pages - 1} onClick={() => setPage(paged.page + 1)}>
                  →
                </button>
              </nav>
            )}
            </>
          )}
        </nav>
        {open ? (
          <Run run={open} onDelete={() => void remove(open.id)} />
        ) : (
          <p className="fb-dim fb-cr-none">
            {listing.runs.some((r) => r.running) ? "The run is going; it opens here when it ends." : "Pick a run, or start one above."}
          </p>
        )}
      </div>
    </div>
  );
}
