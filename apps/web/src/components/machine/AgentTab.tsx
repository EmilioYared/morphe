"use client";

/**
 * The agent's harness, in the machine (`lib/agent-harness.ts`): the two recursions of Harness²
 * drawn once, its eight components each with the files that are it and their versions from git,
 * and its library, the lessons the learner kept, each with how its change went.
 */
import { useEffect, useState } from "react";

import type { Component, Lesson } from "@/lib/agent-harness";

const VERDICT: Record<string, string> = { helped: "up", hurt: "down", "no effect": "flat", confounded: "flat", unmeasured: "flat" };

export function AgentTab({ onOpen }: { onOpen: (p: string) => void }) {
  const [h, setH] = useState<{ about: string; components: Component[]; library: Lesson[]; error?: string } | null>(null);
  useEffect(() => {
    void fetch("/api/machine/agent", { cache: "no-store" })
      .then((r) => r.json())
      .then(setH)
      .catch((e) => setH({ about: "", components: [], library: [], error: String(e) }));
  }, []);

  if (!h) return <p className="mc-note mc-agent-pad">reading the agent’s harness…</p>;
  if (h.error) return <p className="mc-note mc-agent-pad">Could not read the agent’s harness: {h.error}</p>;

  return (
    <div className="mc-agent">
      <p className="mc-agent-lede">
        <b>The agent’s harness.</b> {h.about}
      </p>

      <div className="loops" aria-label="The two recursions">
        <div>
          <h3>Task level, every change</h3>
          <ol>
            <li>you ask, aimed at a part</li>
            <li>it proposes, in its own copy</li>
            <li>the Sandbox measures it</li>
            <li>you accept or revert</li>
          </ol>
        </div>
        <span className="arrow">each decision leaves a lesson →</span>
        <div>
          <h3>Harnessing level, every decision</h3>
          <ol>
            <li>a lesson is drafted: what worked, what to do next time</li>
            <li>its verdict is the measurement’s, not the model’s</li>
            <li>you keep it or discard it</li>
            <li>the next change near it reads it</li>
          </ol>
        </div>
      </div>

      <h3 className="sec">Its eight components</h3>
      <table className="comps">
        <tbody>
          {h.components.map((c) => (
            <tr key={c.component} className={c.files.length || c.code ? "" : "none"}>
              <th>{c.component}</th>
              <td>
                {c.files.map((f) => (
                  <button key={f.path} type="button" onClick={() => onOpen(f.path)} disabled={!f.exists} title={f.version?.last ? `${f.version.last.hash} ${f.version.last.date}: ${f.version.last.subject}` : "not committed yet"}>
                    {f.path.replace(/^\.agent\//, "")}
                    <span>{f.version?.n ? `v${f.version.n}` : "new"}</span>
                  </button>
                ))}
                {c.code && (
                  <button type="button" onClick={() => onOpen(c.code!)} className="code">
                    {c.code.split("/").pop()}
                    <span>code</span>
                  </button>
                )}
              </td>
              <td className="line">{c.line}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3 className="sec">Its library {h.library.length ? `(${h.library.length})` : ""}</h3>
      {h.library.length === 0 ? (
        <p className="mc-note">No lessons yet. The first comes after the first change you accept or revert, if you keep it.</p>
      ) : (
        <ul className="lib">
          {h.library.map((l) => (
            <li key={l.file}>
              <button type="button" onClick={() => onOpen(`.agent/${l.file}`)}>
                <b>{l.title}</b>
                <span className={`v ${VERDICT[l.verdict]}`}>{l.verdict}</span>
                <span className="d">
                  {l.decided} · {l.date}
                </span>
              </button>
              <p>{l.text}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
