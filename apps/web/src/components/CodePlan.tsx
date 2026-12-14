"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { CodeStudyView, type StudyAnswer } from "@/components/c/CodeStudy";
import type { CodePlan, CodeStudyKept } from "@/lib/codeplan";
import { tone } from "@/lib/spectrum";

/** The kept study in the shape the sandbox's view reads: files named by index. */
function asAnswer(k: CodeStudyKept): { answer: StudyAnswer; files: string[] } {
  const files = [...new Set(k.abstractions.flatMap((a) => a.files))];
  const at = new Map(files.map((f, i) => [f, i]));
  return {
    files,
    answer: {
      variant: "grounded",
      summary: k.summary,
      abstractions: k.abstractions.map((a) => ({ name: a.name, description: a.description, files: a.files.map((f) => at.get(f) ?? -1).filter((i) => i >= 0) })),
      skipped: [],
      coverage: { placed: files.length, skipped: 0, missing: 0, twice: 0, share: 1 },
      relationships: k.relationships,
      order: k.order,
      chapters: k.chapters,
      problems: k.problems,
      cost_usd: k.cost_usd,
    },
  };
}

/** Where to start in a repository, and the units to teach in order. Two approaches: units that are
 *  groups of files (one model call), or, grounded, units that are the repository's core
 *  abstractions, each with a chapter, every relationship checked against the graph and every
 *  chapter's code quoted as written. A grounded study reviewed in the sandbox can be adopted as it
 *  is, with no model asked. */
export function CodePlanView({
  slug,
  plan,
  files,
  study,
  adoptable = [],
}: {
  slug: string;
  plan: CodePlan | null;
  /** Source files in the graph, or null when there is no graph yet. */
  files: number | null;
  /** The grounded approach's study, when the plan was made that way. */
  study?: CodeStudyKept | null;
  /** Grounded sandbox runs of this repository that can be adopted. */
  adoptable?: { id: string; started: string; cost_usd: number; abstractions: number }[];
}) {
  const router = useRouter();
  const [approach, setApproach] = useState<"grounded" | "files">("grounded");
  const [adopt, setAdopt] = useState<string>(adoptable[0]?.id ?? "");
  const [model, setModel] = useState("local");
  const [busy, setBusy] = useState(false);
  const [secs, setSecs] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!busy) return setSecs(0);
    const t = setInterval(() => setSecs((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/books/${slug}/plan`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model, approach, adopt: approach === "grounded" && adopt ? adopt : undefined }),
      });
      const d = (await r.json()) as { error?: string };
      if (d.error) setError(d.error);
      else router.refresh();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const controls = (label: string) => (
    <div className="cp-run">
      <label className="sgb-model">
        <span>Approach</span>
        <select
          className="tap"
          value={approach}
          disabled={busy}
          onChange={(e) => {
            const a = e.target.value as "grounded" | "files";
            setApproach(a);
            setModel("local");
          }}
        >
          <option value="grounded">core abstractions, grounded (recommended)</option>
          <option value="files">groups of files</option>
        </select>
      </label>
      {approach === "grounded" && adoptable.length > 0 && (
        <label className="sgb-model">
          <span>From</span>
          <select className="tap" value={adopt} disabled={busy} onChange={(e) => setAdopt(e.target.value)}>
            {adoptable.map((r) => (
              <option key={r.id} value={r.id}>
                the sandbox run of {r.started.slice(0, 16).replace("T", " ")}: {r.abstractions} abstractions, free
              </option>
            ))}
            <option value="">a new study, on the model chosen</option>
          </select>
        </label>
      )}
      {/* Always shown: adopting a reviewed run asks no model, so it is greyed out then; choosing a
          model goes back to a new study on it. */}
      <label className="sgb-model" title={approach === "grounded" && adopt ? "Taking a reviewed sandbox run asks no model. Choose one to make a new study instead." : undefined}>
        <span>Model</span>
        <select
          className="tap"
          value={approach === "grounded" && adopt ? "" : model}
          disabled={busy}
          onChange={(e) => {
            setModel(e.target.value);
            setAdopt("");
          }}
        >
          {approach === "grounded" && adopt && <option value="">none needed (taken as it is)</option>}
          <option value="haiku">haiku</option>
          <option value="sonnet">sonnet</option>
          <option value="opus">opus</option>
          <option value="local">local, Qwen3.5 4B</option>
        </select>
      </label>
      <button className="tap sgb-go" disabled={busy} aria-busy={busy} onClick={() => void run()}>
        {busy ? `${approach === "grounded" && !adopt ? "Studying the repository" : "Reading the graph"}… ${secs}s` : label}
      </button>
    </div>
  );

  if (files === null) {
    return (
      <div className="cg">
        <div className="cg-empty">
          <h1>Build the graph first</h1>
          <p>The plan is decided from what depends on what, so it needs the graph.</p>
          <Link className="tap sgb-go" href={`/books/${slug}?ch=graph`}>
            Go to the graph
          </Link>
        </div>
      </div>
    );
  }

  if (!plan) {
    return (
      <div className="cg">
        <div className="cg-empty">
          <h1>Decide what to teach first</h1>
          <p>
            Grounded, the recommended way: a model finds this repository&apos;s core abstractions (ideas, which may span
            files), relates them, orders them for a newcomer and writes a chapter on each. Every relationship is checked
            against the graph and every chapter&apos;s code is quoted as written. Each abstraction is a unit. A few model
            calls, a few minutes; a study reviewed in the sandbox can be taken as it is, free.
          </p>
          <p>
            Groups of files, the earlier way: a model reads the graph of these {files} files, decides where to start and
            groups the files into units. One model call.
          </p>
          {controls("Plan the teaching order")}
          {error && (
            <p className="cg-warn" role="alert">
              {error}
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="cg">
      <div className="cp">
        <aside className="cp-side">
          <section className="cp-start">
            <p className="cg-dim">Start here</p>
            <h1 className="mono">{plan.start.file}</h1>
            <p>{plan.start.why}</p>
          </section>

          <div className="cp-next">
            <Link className="tap sgb-go" href={`/books/${slug}?ch=segments`}>
              Segment these units
            </Link>
            <p className="mono cg-dim">
              {plan.approach === "grounded" ? "core abstractions, grounded; " : "groups of files; "}
              {plan.units.length} units, {plan.skip.length} files skipped,{" "}
              {plan.model ?? "unknown model"}, ${(plan.cost_usd ?? 0).toFixed(4)}
            </p>
          </div>

          {error && (
            <p className="cg-warn" role="alert">
              {error}
            </p>
          )}
          {plan.cleared?.sittings_moved_to && (
            <p className="cg-note">
              Earlier sittings no longer match these units, so they were moved to{" "}
              <code className="mono">{plan.cleared.sittings_moved_to}</code>.
            </p>
          )}

          {plan.taught_early.length > 0 && (
            <details className="cp-more">
              <summary>
                {plan.taught_early.length} files are taught before something they depend on
              </summary>
              <p className="cg-dim">
                This can be the right way in, such as showing what a program does before its
                helpers.
              </p>
              <ul className="mono">
                {plan.taught_early.map((e) => (
                  <li key={`${e.file}>${e.before}`}>
                    {e.file} before {e.before}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {plan.skip.length > 0 && (
            <details className="cp-more">
              <summary>{plan.skip.length} files skipped</summary>
              <ul>
                {plan.skip.map((s) => (
                  <li key={s.file}>
                    <span className="mono">{s.file}</span>
                    {s.why && ` ${s.why}`}
                  </li>
                ))}
              </ul>
            </details>
          )}

          <section className="cp-again">
            <h3>Plan again</h3>
            <p className="cg-dim">
              A new plan changes what each unit holds, so all segments are discarded and any
              sittings are moved aside.
            </p>
            {controls("Plan again")}
          </section>
        </aside>

        <ol className="cp-units">
          {plan.units.map((u, i) => (
            <li key={u.id} style={tone(i, plan.units.length)}>
              <h2>
                <Link href={`/books/${slug}?ch=segments&unit=${u.id}`}>{u.title}</Link>
              </h2>
              {u.why && <p>{u.why}</p>}
              <p className="mono cp-files">
                {u.files.join("  ")}
                <span className="cg-dim"> {u.lines.toLocaleString()} lines</span>
              </p>
              {/* One pixel for every 25 lines, so the size of a unit can be seen. */}
              <span
                className="cp-meter"
                aria-hidden="true"
                style={{ width: Math.ceil(u.lines / 25) * 7 }}
              />
            </li>
          ))}
        </ol>
      </div>
      {study && (
        <section className="cp-study">
          <h2>The repository, as its core abstractions</h2>
          {(() => {
            const { answer, files: paths } = asAnswer(study);
            return <CodeStudyView runs={[{ label: "", answer }]} files={paths} />;
          })()}
        </section>
      )}
    </div>
  );
}
