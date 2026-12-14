"use client";

/**
 * Taste rounds inside the machine: two tutoring runs of the same set, their openings unlabelled, and
 * the learner's vote for the one that got the idea in faster. The votes are the Sandbox's
 * (`/api/sandbox/votes`), the same the room's page keeps.
 */
import { useEffect, useMemo, useState } from "react";

import { Taste } from "@/components/b/Taste";
import type { TasteRound, TasteRun } from "@/lib/taste";

export function TasteTab() {
  const [runs, setRuns] = useState<TasteRun[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [set, setSet] = useState("");
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [round, setRound] = useState<TasteRound | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetch("/api/machine/taste", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { runs?: TasteRun[]; error?: string }) => (d.error ? setError(d.error) : setRuns(d.runs ?? [])))
      .catch((e) => setError(String(e)));
  }, []);

  const sets = useMemo(() => [...new Set((runs ?? []).map((r) => r.set))], [runs]);
  const inSet = useMemo(() => (runs ?? []).filter((r) => r.set === set), [runs, set]);

  // A set with two runs or more is the one worth opening on; its two latest are the default pair.
  useEffect(() => {
    if (!runs?.length || set) return;
    const first = sets.find((s) => runs.filter((r) => r.set === s).length > 1) ?? sets[0];
    setSet(first);
  }, [runs, sets, set]);
  useEffect(() => {
    setA(inSet[1]?.id ?? inSet[0]?.id ?? "");
    setB(inSet[0]?.id ?? "");
    setRound(null);
  }, [inSet]);

  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      const d = (await fetch(`/api/machine/taste?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`, { cache: "no-store" }).then((r) => r.json())) as {
        round?: TasteRound;
        error?: string;
      };
      if (d.error) setError(d.error);
      else setRound(d.round ?? null);
    } finally {
      setBusy(false);
    }
  };

  const label = (r: TasteRun) => `${r.workflow ?? "tutor"} on ${r.model}, ${r.started.replace("T", " ").slice(0, 16)}`;

  return (
    <div className="mc-paper mc-taste">
      <div className="mc-paper-head">
        <p>
          <b>Taste.</b> Two runs of the same set, their openings side by side and unlabelled. Vote for the one that got the idea into you
          faster; the votes stand beside the judge’s scores in the Sandbox.
        </p>
      </div>
      {error && <p className="mc-note">{error}</p>}
      {!runs ? (
        !error && <p className="mc-note">reading the tutoring runs…</p>
      ) : !runs.length ? (
        <p className="mc-note">No tutoring runs yet. Run a tutoring set in the Sandbox, then compare two of them here.</p>
      ) : (
        <div className="mc-taste-pick">
          <label>
            <span>Set</span>
            <select value={set} onChange={(e) => setSet(e.target.value)}>
              {sets.map((s) => (
                <option key={s} value={s}>
                  {s} · {runs.filter((r) => r.set === s).length} runs
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>First</span>
            <select value={a} onChange={(e) => setA(e.target.value)}>
              {inSet.map((r) => (
                <option key={r.id} value={r.id}>
                  {label(r)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Second</span>
            <select value={b} onChange={(e) => setB(e.target.value)}>
              {inSet.map((r) => (
                <option key={r.id} value={r.id}>
                  {label(r)}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="go" disabled={busy || !a || !b || a === b} onClick={() => void open()}>
            {busy ? "Opening…" : a === b ? "Choose two runs" : "Compare blind"}
          </button>
        </div>
      )}
      {round && (
        <div className="mc-taste-round">
          <Taste key={`${a}-${b}`} round={round} />
        </div>
      )}
    </div>
  );
}
