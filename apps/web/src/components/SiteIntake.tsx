"use client";

/**
 * Crawl a website.
 *
 * `robots.txt` is read before anything is made, so the desk can say what
 * the site asked for while there is still nothing to undo. It is obeyed by
 * default and can be turned off, because the two are different questions:
 * that file tells crawlers what is worth indexing as much as what is off
 * limits, and a page listed in it is still a page the server hands to
 * anyone who asks. Whether to keep a copy of one you can already open is
 * the reader's call.
 *
 * The cap and the delay are shown rather than hidden because they decide
 * how long this takes and whether it finishes: requests from one address
 * with no gap between them is what gets the address rate-limited.
 */
import { useState } from "react";

import { linkRoadmap } from "@/lib/roadmapLink";

export function SiteIntake({ url: startUrl, roadmap }: { url?: string; roadmap?: string } = {}) {
  const [url, setUrl] = useState(startUrl ?? "");
  const [maxPages, setMaxPages] = useState(200);
  const [delay, setDelay] = useState(1);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [asked, setAsked] = useState<{ allowed: boolean | null; delay: number; why: string } | null>(null);
  const [obeyRobots, setObeyRobots] = useState(true);
  const [done, setDone] = useState<{ slug: string; host: string; delay: number } | null>(null);

  const ask = async () => {
    setBusy("Asking the site…");
    setErr(null);
    setAsked(null);
    try {
      const r = await fetch("/api/sites/check", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const out = await r.json();
      if (out.error) setErr(out.error);
      else setAsked(out);
    } finally {
      setBusy(null);
    }
  };

  if (done) {
    return (
      <div className="note">
        Crawling <b>{done.host}</b>, one page at a time with {done.delay}s between
        requests. It writes each page as it goes, so closing this page costs
        nothing already fetched.{" "}
        <a href={`/books/${done.slug}?ch=pages`}>Watch the pages arrive</a>.
      </div>
    );
  }

  return (
    <section className="cintake">
      <p className="ar-io">
        Give a domain and every page under it is fetched once and written to
        disk — the HTML first, before anything is read out of it, so the
        text can be re-read later without going back to the site.
        Subdomains count as the same site; links off the domain are recorded
        and not followed.
      </p>

      <div className="cintake-row">
        <input
          className="field"
          value={url}
          placeholder="https://42exam.net/"
          onChange={(e) => {
            setUrl(e.target.value);
            setAsked(null);
          }}
          disabled={Boolean(busy)}
        />
        <button className="tap" onClick={() => void ask()}
                disabled={Boolean(busy) || !url.trim()}>
          {busy === "Asking the site…" ? busy : "Ask the site"}
        </button>
      </div>

      {err && <div className="note bad">{err}</div>}

      {asked && (
        <>
          <div className="note">
            {asked.allowed === false ? (
              <>
                This host lists the start URL in its robots.txt as one crawlers
                should skip. That is a request to bots, not a lock — the pages
                are still served to anyone who asks. Untick below to fetch them
                anyway.
              </>
            ) : asked.allowed === null ? (
              <>Its robots.txt could not be read, so there is nothing to obey. {asked.why}</>
            ) : (
              <>
                Nothing in its robots.txt objects.
                {asked.delay > 0
                  ? ` It asks for ${asked.delay}s between requests, and that is used instead of yours if it is longer.`
                  : " It asks for no particular delay, so the one below is used."}
              </>
            )}
          </div>

          {(
            <>
              <div className="cintake-row">
                <label>
                  <span className="mono">at most</span>{" "}
                  <input
                    className="field smin"
                    type="number"
                    min={1}
                    max={5000}
                    value={maxPages}
                    disabled={Boolean(busy)}
                    onChange={(e) => setMaxPages(Number(e.target.value))}
                  />{" "}
                  <span className="ar-io">pages</span>
                </label>
                <label>
                  <span className="mono">waiting</span>{" "}
                  <input
                    className="field smin"
                    type="number"
                    min={0.5}
                    max={30}
                    step={0.5}
                    value={delay}
                    disabled={Boolean(busy)}
                    onChange={(e) => setDelay(Number(e.target.value))}
                  />{" "}
                  <span className="ar-io">seconds between requests</span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={obeyRobots}
                    disabled={Boolean(busy)}
                    onChange={(e) => setObeyRobots(e.target.checked)}
                  />{" "}
                  <span className="ar-io">follow robots.txt</span>
                </label>
              </div>
              <p className="ar-io">
                At this delay, that many pages would take about{" "}
                {minutes(maxPages * Math.max(delay, obeyRobots ? asked.delay || 0 : 0))}
                . The cap stops a misread link pattern turning into a long run
                you did not ask for; raise it for a big site.
              </p>
              <button
                className="tap"
                disabled={Boolean(busy)}
                onClick={async () => {
                  setBusy("Starting…");
                  setErr(null);
                  try {
                    const r = await fetch("/api/sites", {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ url, maxPages, maxDepth: 6, delay, obeyRobots }),
                    });
                    const out = await r.json();
                    if (out.error) setErr(out.error);
                    else {
                      await linkRoadmap(roadmap, out.slug);
                      setDone(out);
                    }
                  } finally {
                    setBusy(null);
                  }
                }}
              >
                {busy === "Starting…" ? busy : "Crawl it"}
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}

/** A duration a person can judge, from seconds. */
function minutes(seconds: number): string {
  if (seconds < 90) return `${Math.round(seconds)} seconds`;
  const m = seconds / 60;
  if (m < 90) return `${Math.round(m)} minutes`;
  return `${(m / 60).toFixed(1)} hours`;
}
