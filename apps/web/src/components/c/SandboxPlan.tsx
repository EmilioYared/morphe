"use client";

/**
 * How a run in the Sandbox works, drawn before one is run: the test pipeline, from the frozen set
 * to the decision it feeds, and the agent itself, the steps of the chosen workflow version, as the
 * workflow declares them (`workflows/<task>.py`). Both follow what is chosen in New run.
 */
import type { ReactNode } from "react";

import { WorkflowChart } from "@/components/c/WorkflowChart";
import type { SandboxSet, TaskInfo, TaskName, WorkflowVersion } from "@/lib/sandboxtypes";

/** A path in a stage's words as code, breakable only after a slash, never inside a name. */
function withPaths(text: string): ReactNode[] {
  return text.split(/(\S*[a-z_]\/\S*?)(?=[.,:;]?(?:\s|$))/i).map((part, i) =>
    i % 2 ? (
      <code key={i}>
        {part.split("/").flatMap((seg, k, all) => (k < all.length - 1 ? [seg, "/", <wbr key={k} />] : [seg]))}
      </code>
    ) : (
      part
    ),
  );
}

interface Stage {
  title: string;
  what: string;
  /** A model is asked here: drawn doubled, as the workflow chart draws a model step. */
  model?: boolean;
}

export function SandboxPlan({
  task,
  info,
  set,
  local,
  modelLabel,
  version,
  active,
}: {
  task: TaskName;
  info: TaskInfo;
  set: SandboxSet | undefined;
  local: boolean;
  modelLabel: string;
  version: WorkflowVersion | null;
  active: string;
}) {
  const label = info.label || task;
  const name = version ? `${task}@${version.version}` : `${task}`;
  const measures = info.metrics.map((m) => m.label.toLowerCase()).join(", ");
  const stages: Stage[] = [
    {
      title: "Frozen set",
      what: set
        ? `${set.name}: ${set.items} pieces, ${set.keyed} with a key. Each piece is its own copy of the text, so re-cutting a book changes nothing measured.`
        : "Choose a set: pieces of books frozen with their answer keys.",
    },
    local
      ? {
          title: `Workflow ${name}`,
          what: `${modelLabel}, through the workflow's steps (below), one piece at a time. ${
            version?.version === active ? "This version is the one the app uses." : "A candidate: the app uses " + `${task}@${active}.`
          }`,
          model: true,
        }
      : {
          title: modelLabel,
          what: "Claude, asked directly, as the app asks it: the line the local model is measured against.",
          model: true,
        },
    {
      title: "Trace",
      what: local
        ? "Every step is recorded: each ask, parse, check and ask-again, with its time and what it refused."
        : "The answer and its time are recorded.",
    },
    {
      title: "Score against the key",
      what: `Code compares each answer with the piece's key${measures ? `: ${measures}` : ""}.${
        task === "tutor" ? " A judge, Claude Sonnet, reads each opening turn too, at about ten cents a piece." : ""
      }`,
      model: task === "tutor",
    },
    {
      title: "Run kept",
      what: "Saved in sandbox/runs/ with every trace. It can be scored again after a key changes, without asking any model.",
    },
    {
      title: "Decision",
      what: `workflows/active.json moves to a new version of ${label.toLowerCase()} only when it scores better than the one in use.`,
    },
  ];

  return (
    <section className="sbp" aria-label={`How a ${label} run works`}>
      <h3 className="sbp-h">How a {label.toLowerCase()} run works</h3>
      <ol className="sbp-pipe">
        {stages.map((s, i) => (
          <li key={s.title} className={`sbp-stage${s.model ? " model" : ""}`}>
            <span className="sbp-n">{i + 1}</span>
            <b>{s.title}</b>
            <span>{withPaths(s.what)}</span>
          </li>
        ))}
      </ol>
      {local && version?.flow ? (
        <div className="sbp-agent">
          <h3 className="sbp-h">The agent: {name}</h3>
          <p className="sb-about">
            Doubled boxes ask the model; single ones are code, which checks and refuses without a model.
          </p>
          <WorkflowChart name={name} flow={version.flow} items={null} />
        </div>
      ) : local ? (
        <p className="sb-about">{name} declares no chart.</p>
      ) : (
        <p className="sb-about">Claude is asked directly, with no workflow: one call a piece.</p>
      )}
    </section>
  );
}
