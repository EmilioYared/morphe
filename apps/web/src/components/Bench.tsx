"use client";

/**
 * One knob, swept: the same opening turn under each of its values.
 *
 * This is the "which setting is best" instrument, and it is deliberately
 * not a scoring machine. The checks are pass/fail against config that is
 * not a matter of taste, and the measurements are there to compare — but
 * the verdict is the text, which is why every arm opens.
 *
 * Opening turns only. The first turn is where `explanation_mode`, `tone`
 * and `pace` are visible; comparing two settings over a whole sitting
 * would be comparing two conversations as much as two configurations.
 */
import { useCallback, useEffect, useMemo, useState } from "react";

import { failed, KNOBS, type Arm, type Bench as Rec } from "@/lib/tutor";

/**
 * `Models.md` names the model as the thing to raise when teaching turns
 * feel flat, which makes it the one axis worth sweeping beside the knobs.
 * It is not a knob, and `sitting.py` pulls it out of an arm rather than
 * passing it to `settings()`.
 */
const SWEEPS: Record<string, string[]> = { ...KNOBS, model: ["haiku", "sonnet"] };

const COLS: [keyof Arm | string, string, string][] = [
  ["words", "words", "length of the turn"],
  ["questions", "q", "questions asked"],
  ["escapes", "esc", "questions carrying the unfamiliar-term line"],
  ["numbers", "num", "numeric values — the worked-instance rule"],
  ["embeds", "fig", "figures embedded out of figures mentioned"],
  ["asks_first_at", "asks@", "where the first question falls, 0 opens with one"],
];

function Row({ a, on, open }: { a: Arm; on: boolean; open: () => void }) {
  if (a.error) {
    return (
      <tr className="berr">
        <td>{a.label}</td>
        <td colSpan={COLS.length + 1}>{a.error}</td>
      </tr>
    );
  }
  const d = a.audit!;
  const bad = failed(d);
  const cell: Record<string, string> = {
    words: d.words.toLocaleString(),
    questions: String(d.questions),
    escapes: String(d.escapes),
    numbers: String(d.numbers),
    embeds: d.figures === 0 ? "—" : `${d.embeds}/${d.figures}`,
    asks_first_at: d.asks_first_at === null ? "—" : d.asks_first_at.toFixed(2),
  };
  return (
    <tr className={on ? "on" : ""} onClick={open}>
      <td className="blabel">{a.label}</td>
      {COLS.map(([k, , why]) => (
        <td key={String(k)} className="mono" title={why}>
          {cell[String(k)]}
        </td>
      ))}
      <td>
        {bad.length === 0 ? (
          <span className="sok">clean</span>
        ) : (
          bad.map((k) => (
            <span key={k} className="sbad">
              {k.replace(/_/g, " ")}
            </span>
          ))
        )}
      </td>
    </tr>
  );
}

export function Bench({
  slug,
  unit,
  knobs,
}: {
  slug: string;
  unit: string;
  /** Held constant across the arms, so only the swept knob varies. */
  knobs: Record<string, string>;
}) {
  const [rec, setRec] = useState<Rec | null>(null);
  const [sweep, setSweep] = useState("explanation_mode");
  const [times, setTimes] = useState(1);
  const [busy, setBusy] = useState(false);
  const [secs, setSecs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [raw, setRaw] = useState(false);

  const url = `/api/books/${slug}/bench/${unit}`;

  const arms = useMemo(() => {
    const held = Object.entries(knobs).filter(([k]) => k !== sweep);
    return SWEEPS[sweep].map((v) =>
      [...held.map(([k, hv]) => `${k}=${hv}`), `${sweep}=${v}`].join(","),
    );
  }, [knobs, sweep]);

  useEffect(() => {
    let dead = false;
    void (async () => {
      try {
        const r = await fetch(url);
        const d = (await r.json()) as { bench: Rec | null };
        if (!dead && r.ok) setRec(d.bench);
      } catch {
        /* No bench yet is the normal case and not worth an error. */
      }
    })();
    return () => {
      dead = true;
    };
  }, [url]);

  useEffect(() => {
    if (!busy) return setSecs(0);
    const t = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);

  const run = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ arms, repeat: times }),
      });
      const d = (await r.json()) as { bench?: Rec; error?: string };
      if (!r.ok) setError(d.error ?? `the bench failed (${r.status})`);
      else {
        setRec(d.bench ?? null);
        setPick(null);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }, [url, arms, times]);

  const calls = arms.length * times;
  const shown = rec?.arms.find((a) => a.label === pick);

  return (
    <div className="tbench">
      <div className="bctl">
        <label>
          <span className="tkn mono">sweep</span>
          <select value={sweep} onChange={(e) => setSweep(e.target.value)}>
            {Object.keys(SWEEPS).map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="tkn mono">runs each</span>
          <select value={times} onChange={(e) => setTimes(Number(e.target.value))}>
            {[1, 2, 3].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <button className="sgo" disabled={busy} onClick={run}>
          {busy ? `Running ${calls} turns… ${secs}s` : `Run ${calls} turns`}
        </button>
        <span className="asub">
          {SWEEPS[sweep].length} values of <code className="mono">{sweep}</code>, every
          other knob held where you set it.
        </span>
      </div>

      {times === 1 && (
        <p className="snote">
          One run per value. Benched once, <code className="mono">direct</code> asked four
          questions; benched again with nothing changed it asked none — so read a single
          column as a sample, not a verdict, or raise the runs.
        </p>
      )}
      {error && <p className="rwarn">{error}</p>}

      {!rec ? (
        <p className="asub">
          No bench run for this unit yet. Each arm is one model call, and they run
          concurrently.
        </p>
      ) : (
        <>
          <table className="btab">
            <thead>
              <tr>
                <th>setting</th>
                {COLS.map(([k, label, why]) => (
                  <th key={String(k)} title={why}>
                    {label}
                  </th>
                ))}
                <th>checks</th>
              </tr>
            </thead>
            <tbody>
              {rec.arms.map((a, i) => (
                <Row
                  key={`${a.label}-${i}`}
                  a={a}
                  on={a.label === pick}
                  open={() => setPick(a.label === pick ? null : a.label)}
                />
              ))}
            </tbody>
          </table>
          <p className="asub">
            Run {new Date(rec.at).toLocaleString()} on the{" "}
            <code className="mono">{rec.channel}</code> channel. Click a row to read the
            turn — the numbers narrow the field and the text decides it.
          </p>
          {shown?.turn && (
            <div className="bshow">
              <div className="sth">
                <span className="mono">{shown.label}</span>
                <span className="mono dim">
                  {shown.model} · {((shown.turn.ms ?? 0) / 1000).toFixed(1)}s
                </span>
                <button className="sraw" onClick={() => setRaw((r) => !r)}>
                  {raw ? "rendered" : "raw markdown"}
                </button>
              </div>
              {raw || !shown.turn.html ? (
                <div className="stext">{shown.turn.text}</div>
              ) : (
                <div
                  className="stext md"
                  dangerouslySetInnerHTML={{ __html: shown.turn.html }}
                />
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
