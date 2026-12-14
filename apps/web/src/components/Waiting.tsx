"use client";

/**
 * A book with no markdown yet.
 *
 * Either it is converting -- hours, on Kaggle's queue -- or it never
 * started. There is nothing to compare, so this screen is only the log and
 * the one control, and it gets out of the way the moment `book.md` lands.
 */
import { useCallback, useEffect, useState } from "react";

import { Converting } from "@/components/c/Converting";
import type { Job } from "@/lib/pipeline";

/** A conversion prints steadily for hours; a faster tick buys noise. */
const POLL_MS = 15_000;

/**
 * The job kinds that end in the markdown this screen is waiting for.
 *
 * A course converts under `kind: "course"` and a site under `"crawl"`,
 * and matching only `"convert"` meant those two kinds watched their own
 * run go by without seeing it: the page said nothing had started while
 * the log beside it filled up with Kaggle's queue. `"map"` stays out,
 * which is what the kind test was for -- mapping writes against the same
 * folder and would otherwise be read here as a conversion.
 */
const MAKES_MARKDOWN = new Set(["convert", "course", "crawl"]);

export function Waiting({
  slug,
  title,
  hasPdf,
  kind = "book",
}: {
  slug: string;
  title: string;
  hasPdf: boolean;
  kind?: string;
}) {
  const [job, setJob] = useState<Job | null>(null);
  const [log, setLog] = useState("");
  const [python, setPython] = useState<string | null>(null);
  const [kaggle, setKaggle] = useState(true);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const poll = useCallback(async () => {
    const r = await fetch("/api/jobs").then((x) => x.json());
    setPython(r.python);
    setKaggle(r.kaggle);
    const name = decodeURIComponent(slug);
    // Runs are matched by folder, and the map stage writes against the same
    // book -- so without the kind test a mapping run would show here as a
    // conversion, with its log read as one.
    const mine =
      (r.jobs as Job[]).find(
        (j) => MAKES_MARKDOWN.has(j.kind) && j.outDir.includes(name),
      ) ?? null;
    setJob(mine);
    if (mine) {
      const d = await fetch(`/api/jobs/${mine.id}`).then((x) => x.json());
      setLog(d.log ?? "");
      // The markdown is what this page is waiting for, so when the run ends
      // the page reloads into the comparison rather than announcing itself.
      if (d.job?.state === "done") location.reload();
    }
  }, [slug]);

  useEffect(() => {
    void poll();
    const t = setInterval(() => void poll(), POLL_MS);
    return () => clearInterval(t);
  }, [poll]);

  const post = async (path: string) => {
    setBusy(true);
    setErr(null);
    setSaid(null);
    try {
      const r = await fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug }),
      });
      const body = await r.json();
      if (!r.ok) throw new Error(body.error ?? r.statusText);
      return body;
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const running = job?.state === "running";

  return (
    <div className="hall">
      <div className="hall-in">
        {running && job ? (
          <Converting title={title} log={log} started={job.started} />
        ) : (
        <div className="lede">
          <h1>{title}</h1>
          <p>
            {running
              ? "Converting on Kaggle. Roughly 35 minutes of GPU for an 800-page book, and longer in wall-clock once the queue and the finalisation tail are counted. The run is detached, so this page can be closed."
              : kind === "course"
                ? "No markdown for this course yet. Its lectures convert one part at a time, each as its own Kaggle run."
                : "No markdown for this book yet."}
          </p>
        </div>
        )}

        {!python && (
          <div className="note bad">
            No Python found. Create <code className="mono">services/ingest/.venv</code> and install{" "}
            <code className="mono">requirements.txt</code>.
          </div>
        )}
        {!kaggle && (
          <div className="note bad">
            No Kaggle credentials at <code className="mono">~/.kaggle/credentials.json</code>.
          </div>
        )}
        {/* A course has no single PDF and never will: it is a folder of
            them, converted part by part, and `course.json` records the
            lectures rather than a file. Saying its `source.json` is
            missing a PDF is true of a book and nonsense here. */}
        {!hasPdf && kind !== "course" && (
          <div className="note bad">
            No PDF recorded in this book&rsquo;s <code className="mono">source.json</code>, so there
            is nothing to convert.
          </div>
        )}

        {job && !running && (
          <div className="note">
            <b>{job.state}</b> since {new Date(job.started).toLocaleString()}
            {job.progress ? <> — {job.progress}</> : null}
            {job.state === "unknown" && (
              <>
                {" "}
                The process is gone; it may have finished elsewhere. The log says how far it got.
              </>
            )}
            {job.error ? <> {job.error}</> : null}
          </div>
        )}

        {!running && (
          <div style={{ display: "flex", gap: 8, margin: "16px 0" }}>
            <button
              className="tap"
              disabled={busy || !python || !hasPdf}
              onClick={async () => {
                const r = await post("/api/outline");
                if (r) setSaid(r.output ?? "");
              }}
            >
              Check the outline
            </button>
            <button
              className="tap"
              disabled={busy || !python || !kaggle || !hasPdf}
              onClick={async () => {
                const r = await post("/api/convert");
                if (r) {
                  setSaid("Started. It runs detached, so closing this page does not stop it.");
                  void poll();
                }
              }}
            >
              {job ? "Convert again" : "Convert"}
            </button>
          </div>
        )}

        {err && <div className="note bad">{err}</div>}
        {said && <pre className="log">{said}</pre>}
        {log && <pre className="log">{log}</pre>}
      </div>
    </div>
  );
}
