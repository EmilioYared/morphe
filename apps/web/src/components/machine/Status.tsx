"use client";

/**
 * The machine's status bar: what is running now (a conversion, a cut, a Sandbox run, keeping what
 * was taught), from the job records, read every few seconds while the machine is open.
 */
import { useEffect, useState } from "react";

interface Job {
  id: string;
  kind: string;
  state: string;
  outDir: string;
  progress: string | null;
}

const RUNS = new Set(["sandbox", "probe", "taste"]);

export function Status() {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  useEffect(() => {
    let dead = false;
    const read = async () => {
      try {
        const d = (await (await fetch("/api/jobs", { cache: "no-store" })).json()) as { jobs?: Job[] };
        if (!dead) setJobs(d.jobs ?? []);
      } catch {
        /* The next read catches up. */
      }
    };
    void read();
    const t = setInterval(() => void read(), 5000);
    return () => {
      dead = true;
      clearInterval(t);
    };
  }, []);

  const running = (jobs ?? []).filter((j) => j.state === "running");
  const last = (jobs ?? []).find((j) => j.state !== "running");
  const where = (j: Job) => j.outDir.split(/[\\/]/).filter(Boolean).pop() ?? "";

  return (
    <div className="mc-status">
      {jobs === null ? (
        <span>reading what is running…</span>
      ) : running.length === 0 ? (
        <span>
          <i className="po" /> nothing running
        </span>
      ) : (
        running.map((j) => (
          <span key={j.id} title={j.progress ?? ""}>
            <i className={`${RUNS.has(j.kind) ? "pd" : "pp"} blink`} />
            {j.kind} <b>{where(j)}</b> {(j.progress ?? "").replace(/^\[[\d:]+\]\s*/, "").slice(0, 70)}
          </span>
        ))
      )}
      {last && (
        <span className="last">
          last: {last.kind} {where(last)} <b>{last.state}</b>
        </span>
      )}
    </div>
  );
}
