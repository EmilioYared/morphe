"use client";

/**
 * A crawled page as it looks, beside the same page as it is now.
 *
 * For a website this is what "converted" means. A book has a printed page
 * to check the markdown against; a site's equivalent is the document it
 * was fetched from — and the useful comparison is not markup against text
 * but *then* against *now*, because a site changes and the archive is the
 * only record of what it said when it was read.
 *
 * Both panes are sandboxed iframes. The saved one is served with
 * `Content-Security-Policy: sandbox`, so its scripts run in an origin of
 * their own and cannot reach this app; the `sandbox` attribute here says
 * the same thing a second time, which costs nothing and means the
 * isolation does not depend on one of the two being right.
 */
import { useState } from "react";

export interface SitePage {
  url: string;
  title: string;
  file: string;
  words?: number;
}

type Mode = "both" | "saved" | "live";

export function SitePreview({ slug, pages }: { slug: string; pages: SitePage[] }) {
  const [at, setAt] = useState(0);
  const [mode, setMode] = useState<Mode>("both");
  const page = pages[at];
  if (!page) return null;

  const saved = `/api/books/${slug}/page?file=${encodeURIComponent(page.file)}&render=1`;

  return (
    <section className="sprev">
      <div className="sprev-bar">
        <select
          className="tap"
          value={at}
          onChange={(e) => setAt(Number(e.target.value))}
          aria-label="Which page"
        >
          {pages.map((p, i) => (
            <option key={p.url} value={i}>
              {p.title || p.url}
            </option>
          ))}
        </select>

        <span className="sprev-modes">
          {(["both", "saved", "live"] as Mode[]).map((m) => (
            <button
              key={m}
              className="tap"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
            >
              {m === "both" ? "Both" : m === "saved" ? "As saved" : "Live now"}
            </button>
          ))}
        </span>

        <a className="tap right" href={page.url} target="_blank" rel="noreferrer noopener">
          Open the real page
        </a>
        <a className="tap" href={saved.replace("&render=1", "")} target="_blank"
           rel="noreferrer noopener">
          The markup
        </a>
      </div>

      <p className="ar-io sprev-note">
        The markup on the left is the archive — the bytes as fetched. Its
        stylesheets and images are loaded from the site now, because a saved
        page references them by path and a path means nothing here; so the
        words are from then and the look is from today. The right pane is
        the page as it stands. A site that refuses to be embedded will leave
        it blank, and <i>Open the real page</i> is the way round that.
      </p>

      <div className={`sprev-panes ${mode}`}>
        {mode !== "live" && (
          <figure className="sprev-pane">
            <figcaption>
              As saved{page.words ? ` · ${page.words.toLocaleString()} words` : ""}
            </figcaption>
            <iframe
              title={`${page.title} as saved`}
              src={saved}
              sandbox="allow-scripts allow-popups"
              loading="lazy"
            />
          </figure>
        )}
        {mode !== "saved" && (
          <figure className="sprev-pane">
            <figcaption>Live now · {new URL(page.url).hostname}</figcaption>
            <iframe
              title={`${page.title} live`}
              src={page.url}
              sandbox="allow-scripts allow-popups allow-forms"
              loading="lazy"
              referrerPolicy="no-referrer"
            />
          </figure>
        )}
      </div>
    </section>
  );
}
