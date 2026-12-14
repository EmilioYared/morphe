"use client";

/**
 * Help, as WinHelp drew it: a row of buttons, then a topic, with jumps in green.
 *
 * Contents lists the pipelines. A pipeline's topic lists its stages; a stage's
 * topic says what it reads and writes, where it runs, what it costs, its steps,
 * its rules, why it is built that way and which files hold it. The browse
 * buttons step through the stages in order. The knowledge graph and the
 * keyboard have topics of their own. Search finds a stage by any word in it,
 * History lists where you have been, and Glossary explains the words.
 *
 * The topic is in the address, so the browser's Back works as Back does here.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { Accessory } from "@/components/c/Modal";
import { Win } from "@/components/c/Win";
import type { AnyFlow, AnyStage } from "@/lib/architecture";

const WHERE: Record<string, string> = {
  local: "on this machine",
  cpu: "on a rented CPU",
  gpu: "on a rented GPU",
  model: "by a model",
  person: "by you",
  off: "switched off for now",
};

export const GLOSSARY: [string, string][] = [
  ["Source", "Anything put in to be learned: a book, a lecture course, a repository."],
  ["Unit", "One piece of a source small enough to teach in a sitting: a chapter, or part of one."],
  ["Partition", "The cut of a source into units, along the boundaries its author drew."],
  ["Segment", "A slice of a unit, cut where one explanation stops. The tutor teaches one at a time."],
  ["Sitting", "A lesson with the tutor over one unit, saved turn by turn."],
  ["Plan", "For a repository: where to start, and which files to teach in what order."],
  ["Graph", "For a repository: what depends on what, read from the code and never run."],
  ["Sorry", "Lean's word for a proof admitted rather than given. The statement still stands exactly."],
  ["Lean", "A language in which a definition or a proof is checked by a small kernel. The knowledge graph is written in it."],
  ["Mathlib", "Lean's library of mathematics: measure, calculus, algebra. The knowledge graph builds on it."],
  ["Draft", "Lean written by a model for one unit, kept only if Lean accepts it, each declaration quoting its sentence."],
  ["Morphism", "In Diagrams, a theorem drawn as an arrow between the definitions it relates."],
  ["Dreamware", "What you are looking at. It has been running for longer than you think."],
];

export const KEYS: [string, string][] = [
  ["1 – 6", "In a source's window, open that stage."],
  ["Escape", "Close a menu, a dialog or an accessory."],
  ["Enter", "In File Manager, open the selected source."],
  ["Double-click a title bar", "Maximise or restore a window."],
  ["Double-click a task", "In Calendar, rename it."],
  ["wake up", "Type it anywhere nobody is listening."],
];

/** The architecture's prose marks bold, italic and code the markdown way. */
export function md(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g).map((part, i) => {
    if (/^\*\*[^*]+\*\*$/.test(part)) return <b key={i}>{part.slice(2, -2)}</b>;
    if (/^\*[^*]+\*$/.test(part)) return <i key={i}>{part.slice(1, -1)}</i>;
    if (/^`[^`]+`$/.test(part)) return <code key={i}>{part.slice(1, -1)}</code>;
    return part;
  });
}

function topicHref(t: string) {
  return `/how?topic=${encodeURIComponent(t)}`;
}

function Jump({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link href={topicHref(to)} className="hp-jump">
      {children}
    </Link>
  );
}

export function Help({
  flows: pipelines,
  parts,
  topic,
}: {
  flows: AnyFlow[];
  /** The rest of the system, drawn and browsed the same way as the pipelines. */
  parts: AnyFlow[];
  topic: string;
}) {
  const flows = useMemo(() => [...pipelines, ...parts], [pipelines, parts]);
  const router = useRouter();
  const [history, setHistory] = useState<string[]>([]);
  const [panel, setPanel] = useState<"search" | "history" | "glossary" | null>(null);
  const [q, setQ] = useState("");

  const stages = useMemo(() => flows.flatMap((f) => f.stages), [flows]);
  const stage = topic.startsWith("stage:") ? stages.find((s) => s.id === topic.slice(6)) : undefined;
  const flow = topic.startsWith("flow:")
    ? flows.find((f) => f.kind === topic.slice(5))
    : stage
      ? flows.find((f) => f.kind === stage.kind)
      : undefined;

  const title = stage
    ? stage.name
    : flow
      ? flow.title
      : topic === "graph"
        ? "Diagrams"
        : topic === "keys"
          ? "Keyboard"
          : topic === "lost"
            ? "If you are lost"
            : topic === "glossary"
              ? "Glossary"
              : "Contents";

  useEffect(() => {
    let list: string[] = [];
    try {
      list = JSON.parse(sessionStorage.getItem("c.helpHistory") ?? "[]");
    } catch {
      /* A fresh history. */
    }
    const entry = `${topic}|${title}`;
    list = [entry, ...list.filter((e) => e !== entry)].slice(0, 20);
    try {
      sessionStorage.setItem("c.helpHistory", JSON.stringify(list));
    } catch {
      /* Not kept. */
    }
    setHistory(list);
  }, [topic, title]);

  // Browse: the stages in order, across every pipeline.
  const at = stage ? stages.indexOf(stage) : -1;
  const prev = at > 0 ? stages[at - 1] : undefined;
  const next = at >= 0 && at < stages.length - 1 ? stages[at + 1] : undefined;

  const found = useMemo(() => {
    const k = q.trim().toLowerCase();
    if (k.length < 2) return [];
    return stages.filter((s) =>
      [s.name, s.line, s.reads, s.writes, s.cost, ...s.steps, ...s.rules, ...s.files].join(" ").toLowerCase().includes(k),
    );
  }, [q, stages]);

  let body: ReactNode;
  if (stage) {
    body = <StageTopic stage={stage} flow={flow} />;
  } else if (flow) {
    body = (
      <>
        <h2 className="hp-title">{flow.title}</h2>
        <p className="hp-lead">{flow.line}</p>
        <p>
          It starts with {flow.from} and ends with {flow.to}, in {flow.stages.length} stages:
        </p>
        <ol className="hp-steps">
          {flow.stages.map((s) => (
            <li key={s.id}>
              <Jump to={`stage:${s.id}`}>{s.name}</Jump> — {md(s.line)}
            </li>
          ))}
        </ol>
      </>
    );
  } else if (topic === "graph") {
    body = (
      <>
        <h2 className="hp-title">Diagrams</h2>
        <p className="hp-lead">
          <Link href="/formal" className="hp-jump">
            Diagrams
          </Link>{" "}
          draws what can be stated exactly: the Lean library in <code>services/formal</code>, which formalizes what the
          sources teach. Each box is a definition or a theorem, and each arrow runs from what is used to what uses it.
          Lean found every arrow in a finished term, so nothing on the page is a guess.
        </p>
        <table className="hp-table">
          <tbody>
            <tr>
              <th>∎</th>
              <td>Proved: Lean checked it, and nothing beneath it is admitted.</td>
            </tr>
            <tr>
              <th>≔</th>
              <td>A definition.</td>
            </tr>
            <tr>
              <th>sorry</th>
              <td>
                Stated, with its proof admitted. Lean&apos;s own word for a gap, and an honest one: the statement is exact
                even while the proof is owed.
              </td>
            </tr>
            <tr>
              <th>dotted</th>
              <td>Proved, but on top of something admitted.</td>
            </tr>
          </tbody>
        </table>
        <p>
          Foundations sit at the left and what rests on the most at the right, as a commuting diagram is drawn. Point at
          a box to light what it rests on; pick it to read its statement, its Lean, the goal it still owes and what it
          takes from Mathlib. Not everything a source says can be formalized: what cannot stays in the source, quoted.
        </p>
      </>
    );
  } else if (topic === "keys") {
    body = (
      <>
        <h2 className="hp-title">Keyboard</h2>
        <table className="hp-table">
          <tbody>
            {KEYS.map(([k, v]) => (
              <tr key={k}>
                <th>{k}</th>
                <td>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </>
    );
  } else if (topic === "glossary") {
    body = (
      <>
        <h2 className="hp-title">Glossary</h2>
        <dl className="hp-gloss">
          {GLOSSARY.map(([term, def]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{def}</dd>
            </div>
          ))}
        </dl>
      </>
    );
  } else if (topic === "lost") {
    body = (
      <>
        <h2 className="hp-title">If you are lost</h2>
        <p>Stay where you are. Someone will come.</p>
        <p>If nobody comes, you can always go back to the <Jump to="contents">Contents</Jump>.</p>
        <p className="hp-faint">Nobody has ever needed this topic. You are the first. Or you are the first again.</p>
      </>
    );
  } else {
    body = (
      <>
        <h2 className="hp-title">Knowledge Engine Help Contents</h2>
        <p className="hp-lead">
          Put in a source, and it is cut into segments that a tutor teaches you one at a time. What a source states
          exactly is formalized in Lean and drawn as the knowledge graph. Choose a pipeline to see what happens to each
          kind of source, stage by stage, or a part to see the rest. The Librarian has read all of this, and can be asked
          about any of it.
        </p>
        <h3 className="hp-h">Pipelines</h3>
        <ul className="hp-list">
          {pipelines.map((f) => (
            <li key={f.kind}>
              <Jump to={`flow:${f.kind}`}>{f.title}</Jump>
              <span className="hp-faint"> — {f.stages.length} stages</span>
            </li>
          ))}
        </ul>
        <h3 className="hp-h">The rest of the system</h3>
        <ul className="hp-list">
          {parts.map((f) => (
            <li key={f.kind}>
              <Jump to={`flow:${f.kind}`}>{f.title}</Jump>
              <span className="hp-faint"> — {md(f.line)}</span>
            </li>
          ))}
        </ul>
        <h3 className="hp-h">Also</h3>
        <ul className="hp-list">
          <li>
            <Jump to="graph">Diagrams</Jump>
          </li>
          <li>
            <Jump to="keys">Keyboard</Jump>
          </li>
          <li>
            <Jump to="lost">If you are lost</Jump>
          </li>
        </ul>
      </>
    );
  }

  return (
    <>
      <Win
        id="help"
        title={`Knowledge Engine Help - ${title}`}
        status={
          <>
            <span>
              {stages.length} stages in {pipelines.length} pipelines and {parts.length} parts
            </span>
            <span>There is no index. There never was.</span>
          </>
        }
      >
        <div className="hp">
          <div className="hp-bar" role="toolbar" aria-label="Help">
            <Link href={topicHref("contents")} className="c-btn">
              <u>C</u>ontents
            </Link>
            <button type="button" className="c-btn" onClick={() => setPanel("search")}>
              <u>S</u>earch
            </button>
            <button type="button" className="c-btn" onClick={() => router.back()}>
              <u>B</u>ack
            </button>
            <button type="button" className="c-btn" onClick={() => setPanel("history")}>
              His<u>t</u>ory
            </button>
            <button type="button" className="c-btn" onClick={() => setPanel("glossary")}>
              <u>G</u>lossary
            </button>
            {prev ? (
              <Link href={topicHref(`stage:${prev.id}`)} className="c-btn" title={prev.name}>
                &lt;&lt;
              </Link>
            ) : (
              <span className="c-btn" aria-disabled="true">
                &lt;&lt;
              </span>
            )}
            {next ? (
              <Link href={topicHref(`stage:${next.id}`)} className="c-btn" title={next.name}>
                &gt;&gt;
              </Link>
            ) : (
              <span className="c-btn" aria-disabled="true">
                &gt;&gt;
              </span>
            )}
          </div>
          <article className="hp-topic">{body}</article>
        </div>
      </Win>

      {panel === "search" && (
        <Accessory title="Search" onClose={() => setPanel(null)} width={480} height={400}>
          <div className="c-pad c-applet">
            <label className="c-field">
              Type a word to find:
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            <ul className="hp-found">
              {found.map((s) => (
                <li key={s.id}>
                  <Link href={topicHref(`stage:${s.id}`)} className="hp-jump" onClick={() => setPanel(null)}>
                    {s.name}
                  </Link>{" "}
                  <span className="hp-faint">({flows.find((f) => f.kind === s.kind)?.title})</span>
                </li>
              ))}
              {q.trim().length >= 2 && found.length === 0 && <li className="hp-faint">No topic has that word in it.</li>}
            </ul>
          </div>
        </Accessory>
      )}
      {panel === "history" && (
        <Accessory title="Help History" onClose={() => setPanel(null)} width={380} height={360}>
          <ul className="c-pad hp-found">
            {history.map((h) => {
              const [t, name] = h.split("|");
              return (
                <li key={h}>
                  <Link href={topicHref(t)} className="hp-jump" onClick={() => setPanel(null)}>
                    {name}
                  </Link>
                </li>
              );
            })}
          </ul>
        </Accessory>
      )}
      {panel === "glossary" && (
        <Accessory title="Glossary" onClose={() => setPanel(null)} width={480} height={420}>
          <dl className="c-pad hp-gloss">
            {GLOSSARY.map(([term, def]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{def}</dd>
              </div>
            ))}
          </dl>
        </Accessory>
      )}
    </>
  );
}

export function StageTopic({ stage, flow }: { stage: AnyStage; flow?: AnyFlow }) {
  return (
    <>
      <p className="hp-crumb">
        <Jump to="contents">Contents</Jump> › {flow && <Jump to={`flow:${flow.kind}`}>{flow.title}</Jump>} › stage {stage.n}
      </p>
      <h2 className="hp-title">{stage.name}</h2>
      <p className="hp-lead">{md(stage.line)}</p>
      <table className="hp-table">
        <tbody>
          <tr>
            <th>Reads</th>
            <td>{stage.reads}</td>
          </tr>
          <tr>
            <th>Writes</th>
            <td>{stage.writes}</td>
          </tr>
          <tr>
            <th>Runs</th>
            <td>{WHERE[stage.where] ?? stage.where}</td>
          </tr>
          <tr>
            <th>Costs</th>
            <td>{stage.cost}</td>
          </tr>
        </tbody>
      </table>
      {stage.steps.length > 0 && (
        <>
          <h3 className="hp-h">What it does</h3>
          <ol className="hp-steps">
            {stage.steps.map((s, i) => (
              <li key={i}>{md(s)}</li>
            ))}
          </ol>
        </>
      )}
      {stage.rules.length > 0 && (
        <>
          <h3 className="hp-h">What it promises and refuses</h3>
          <ul className="hp-rules">
            {stage.rules.map((r, i) => (
              <li key={i}>
                <span className="hp-note" aria-hidden="true">
                  !
                </span>
                <span>{md(r)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {stage.detail.length > 0 && (
        <>
          <h3 className="hp-h">Why it is built this way</h3>
          {stage.detail.map((d, i) => (
            <p key={i}>{md(d)}</p>
          ))}
        </>
      )}
      <h3 className="hp-h">Where it lives</h3>
      {stage.files.length ? (
        <ul className="hp-files">
          {stage.files.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      ) : (
        <p className="hp-faint">No files. This stage exists only as a prompt.</p>
      )}
      {stage.sharedWith && stage.sharedWith.length > 0 && (
        <p className="hp-faint">The same code runs for: {stage.sharedWith.join(", ")}.</p>
      )}
    </>
  );
}
