"use client";

/**
 * Ask what you were taught: the knowledge graph's agent (graphqa.py) answers from the graph alone,
 * citing the kept nodes it rests on, or says it was not taught. The model is chosen per question;
 * the menu starts on the one Models.md names for it (graph_agent).
 */
import { useEffect, useState } from "react";

import { ModelPick } from "@/components/ModelPick";
import type { GraphAnswer } from "@/app/api/graph/ask/route";
import { isModel, type ModelName } from "@/lib/models";

export function AskGraph() {
  const [q, setQ] = useState("");
  const [model, setModel] = useState<ModelName>("local");
  const [busy, setBusy] = useState(false);
  const [secs, setSecs] = useState(0);
  const [got, setGot] = useState<GraphAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetch("/api/graph/ask", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { model?: string }) => {
        if (isModel(d.model)) setModel(d.model);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!busy) return;
    setSecs(0);
    const t = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);

  const ask = async () => {
    const question = q.trim();
    if (!question || busy) return;
    setBusy(true);
    setError(null);
    setGot(null);
    try {
      const r = await fetch("/api/graph/ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question, model }) });
      const d = (await r.json()) as GraphAnswer & { error?: string };
      if (!r.ok) setError(d.error ?? "it could not answer");
      else setGot(d);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="ag" aria-label="Ask what you were taught">
      <form
        className="ag-ask"
        onSubmit={(e) => {
          e.preventDefault();
          void ask();
        }}
      >
        <label className="ag-q">
          <span>Ask what you were taught</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Have I learned what a bijection is? What did the NLP course teach me?" disabled={busy} />
        </label>
        <ModelPick value={model} onChange={setModel} disabled={busy} className="ag-model" label="The model that answers" />
        <button type="submit" className="fn-btn" disabled={busy || !q.trim()}>
          {busy ? `Looking… ${secs}s` : "Ask"}
        </button>
      </form>
      <p className="ag-note">It answers only from the sittings you kept, cites each one, and says so when something was not taught.</p>
      {error && <p className="ag-err">{error}</p>}
      {got && (
        <div className={`ag-answer ${got.answer === null ? "none" : got.taught ? "yes" : "no"}`}>
          <p className="ag-verdict">{got.answer === null ? "No answer could be checked" : got.taught ? "Taught" : "Not taught"}</p>
          {got.answer !== null ? <p className="ag-text">{got.answer}</p> : <p className="ag-text">{got.problems.join("; ")}</p>}
          {got.cites.length > 0 && (
            <ul className="ag-cites">
              {got.cites.map((c) => (
                <li key={c.id}>
                  <a href={`/books/${c.source}?ch=tutor&unit=${c.unit}`}>
                    <b>{c.title}</b>
                  </a>
                  <span>
                    {c.source} · {c.unit} · sitting {c.sitting}
                    {c.kept ? ` · kept ${c.kept}` : ""}
                  </span>
                  <q>{c.tutor_said}</q>
                </li>
              ))}
            </ul>
          )}
          {(got.related ?? []).length > 0 && (
            <div className="ag-related">
              <p>Not taught, but close to it:</p>
              <ul>
                {(got.related ?? []).map((c) => (
                  <li key={c.id}>
                    <a href={`/books/${c.source}?ch=tutor&unit=${c.unit}`}>{c.title}</a> <span>{c.source} · {c.unit}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <details className="ag-how">
            <summary>
              How it was found · {got.model}
              {got.workflow ? ` ${got.workflow}` : ""} · ${(got.cost_usd ?? 0).toFixed(4)}
            </summary>
            <ol>
              {got.steps.map((s, i) => (
                <li key={i}>
                  {s.kind === "looked"
                    ? `${s.by === "code" ? "Looked up first" : "The model looked up"}: ${(s.calls ?? []).map((c) => `${c.tool}(${Object.values(c.args ?? {}).map(String).join(", ")})`).join("; ")}`
                    : s.kind === "refused"
                      ? `Refused: ${(s.problems ?? []).join("; ")}`
                      : s.kind === "answered"
                        ? "Answered, its citations and quotes checked"
                        : s.kind}
                </li>
              ))}
            </ol>
          </details>
        </div>
      )}
    </section>
  );
}
