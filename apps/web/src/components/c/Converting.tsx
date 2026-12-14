"use client";

/**
 * A book on its way to markdown, as a 1994 copy dialog would have shown it, if the copy went
 * to the sky: the book's pages float up into a cloud (Kaggle's GPUs, which is to say, the
 * cloud), and text falls back down into a document. Which way they travel follows the run's
 * own log; so does the checklist under it, which says exactly where the run is.
 */
import { useEffect, useState } from "react";

import { convertProgress } from "@/lib/convertsteps";

function since(started: string, now: number): string {
  const s = Math.max(0, Math.round((now - new Date(started).getTime()) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${m} min` : m ? `${m} min ${s % 60} s` : `${s} s`;
}

/** What the book is going through, as a sentence after its title. */
const DOING: Record<string, string> = {
  outline: "is having its printed outline read.",
  send: "is sending its pages up.",
  read: "is being read on Kaggle's GPUs.",
  back: "is coming back down as text.",
  stitch: "is being stitched back together.",
};

export function Converting({ title, log, started }: { title: string; log: string; started: string }) {
  const p = convertProgress(log);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const at = p.steps.find((s) => s.state === "now");

  return (
    <section className="cv" aria-label={`Converting ${title}`}>
      <div className="cv-title">Converting</div>
      <div className="cv-body">
        <p className="cv-what">
          <b>{title}</b>
          <span>
            {p.queued ? "is waiting in Kaggle's queue for a GPU." : at ? DOING[at.id] : "is starting."}
          </span>
        </p>

        <div className={`cv-sky ${p.phase}${p.queued ? " queued" : ""}`} aria-hidden>
          <svg className="cv-cloud" viewBox="0 0 26 12" shapeRendering="crispEdges">
            <path d="M9 0h6v1h2v1h1v1h3v1h2v1h1v2h1v3h-1v1H1v-1H0V6h1V5h2V4h2V2h2V1h2z" />
            <rect className="cv-gpu" x="11" y="6" width="1" height="1" />
            <rect className="cv-gpu b" x="13" y="6" width="1" height="1" />
            <rect className="cv-gpu c" x="15" y="6" width="1" height="1" />
          </svg>
          <svg className="cv-book" viewBox="0 0 16 14" shapeRendering="crispEdges">
            <rect x="0" y="4" width="14" height="10" className="k" />
            <rect x="1" y="5" width="12" height="8" className="w" />
            <rect x="2" y="2" width="14" height="10" className="k" />
            <rect x="3" y="3" width="12" height="8" className="w" />
            <rect x="4" y="5" width="8" height="1" className="k" />
            <rect x="4" y="7" width="9" height="1" className="k" />
            <rect x="4" y="9" width="6" height="1" className="k" />
          </svg>
          <svg className="cv-doc" viewBox="0 0 14 16" shapeRendering="crispEdges">
            <path className="k" d="M0 0h10l4 4v12H0z" />
            <path className="w" d="M1 1h8v4h4v10H1z" />
            {[6, 8, 10, 12].map((y, i) => (
              <rect key={y} className={`k cv-line l${i}`} x="3" y={y} width={i % 2 ? 6 : 8} height="1" />
            ))}
          </svg>
          {[0, 1, 2].map((i) => (
            <span key={`p${i}`} className={`cv-page p${i}`} />
          ))}
          {[0, 1, 2, 3].map((i) => (
            <span key={`t${i}`} className={`cv-text t${i}`} />
          ))}
        </div>

        <ol className="cv-steps">
          {p.steps.map((s) => (
            <li key={s.id} className={s.state}>
              <span className="cv-mark" aria-hidden>
                {s.state === "done" ? "✓" : s.state === "now" ? "▸" : ""}
              </span>
              {s.name}
              {s.id === "read" && s.state === "now" && p.queued ? <em> waiting for a GPU</em> : null}
              <span className="sr-only">{s.state === "done" ? ", done" : s.state === "now" ? ", in progress" : ""}</span>
            </li>
          ))}
        </ol>

        <p className="cv-meta">
          <span>{since(started, now)} so far</span>
          {p.pages ? <span>{p.pages} pages</span> : null}
          <span>The run is detached: closing this window does not stop it.</span>
        </p>
      </div>
    </section>
  );
}
