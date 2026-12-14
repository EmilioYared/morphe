"use client";

/**
 * Clean: what a converted source's pages repeat that is not the source, hidden from the stages after.
 *
 * It shows the evidence, always: the rule, what was checked, and the paragraphs that repeat most,
 * each with how many copies it has against the line, whether it is hidden, the pages it is on and
 * any one of those pages with what is hidden struck through. Hiding writes a clean view beside
 * book.md, which is never changed, and cuts the source again from that view; showing everything
 * again drops the view and cuts it as converted.
 */
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState } from "react";

import type { CleanReport } from "@/app/api/books/[slug]/clean/route";
import type { CleanCandidate, CleanPage } from "@/lib/cleanevidence";

const NOUN: Record<string, string> = {
  book: "book",
  paper: "paper",
  course: "course",
  site: "site",
  playlist: "playlist",
  lesson: "lesson",
};

/** Page numbers as runs: 1–4, 9, 12–15. */
function runs(ns: number[]): string {
  const s = [...ns].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < s.length; ) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    out.push(j > i ? `${s[i]}–${s[j]}` : String(s[i]));
    i = j + 1;
  }
  return out.join(", ");
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export function CleanStage({ slug, applied }: { slug: string; applied: CleanReport | null }) {
  const router = useRouter();
  const [report, setReport] = useState<CleanReport | null>(null);
  const [kind, setKind] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = async () => {
    const r = await fetch(`/api/books/${slug}/clean`);
    const b = (await r.json()) as CleanReport & { error?: string; kind?: string | null };
    if (b.kind) setKind(b.kind);
    if (b.error) throw new Error(b.error);
    setReport(b);
  };

  useEffect(() => {
    load().catch((e: Error) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  const noun = NOUN[kind ?? ""] ?? "source";

  const act = async (action: "apply" | "undo") => {
    setBusy(action === "apply" ? `Hiding them and cutting the ${noun} again...` : `Cutting the ${noun} as converted...`);
    setError(null);
    try {
      const r = await fetch(`/api/books/${slug}/clean`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const b = (await r.json()) as { error?: string };
      if (b.error) throw new Error(b.error);
      router.refresh();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const ev = report?.evidence ?? null;
  const blocks = report?.blocks ?? [];
  const found = blocks.filter((b) => !b.kept).length;
  const share = report && report.total_words ? Math.round((100 * report.words) / report.total_words) : 0;
  const pages = report?.pages ?? 0;
  const needed = report?.needed ?? 0;
  // The bar's whole: the pages, or with no page index five times the line, so the line sits at a fifth.
  const whole = pages > 0 ? pages : needed * 5;
  const over = ev?.candidates.filter((c) => c.count >= needed) ?? [];
  const under = ev?.candidates.filter((c) => c.count < needed) ?? [];

  return (
    <div className="cl ce">
      <header className="ce-head">
        <h1>Page furniture</h1>
        {!report && !error && (
          <p className="ce-lede">
            Reading the {noun} for what its pages repeat. This only reads: nothing is hidden until you press
            Hide.
          </p>
        )}
        {report && found === 0 && (
          <p className="ce-lede">
            <b>Nothing hidden.</b> No paragraph repeats on enough of this {noun}&apos;s pages to be anything but
            the {noun}, so Partition cuts it as converted. There is nothing to do here.
          </p>
        )}
        {report && found > 0 && applied && (
          <p className="ce-lede">
            <b>Hidden:</b> {plural(found, "block")} that belong to the page and not to the {noun},{" "}
            {plural(report.paragraphs, "copy", "copies")} in all, {report.words.toLocaleString()} words ({share}% of
            everything it says). Partition and every stage after it read the {noun} without them; the converted
            text is unchanged, and the reader still shows it whole beside the scan.
          </p>
        )}
        {report && found > 0 && !applied && (
          <p className="ce-lede">
            <b>Found, not hidden yet:</b> {plural(found, "block")} that belong to the page and not to the {noun},{" "}
            {plural(report.paragraphs, "copy", "copies")} in all, {report.words.toLocaleString()} words ({share}% of
            everything it says). Pressing <i>Hide these</i> writes a copy without them beside the converted text,
            which is never changed, and cuts the {noun} again from that copy.
          </p>
        )}
      </header>

      {report && (
        <dl className="ce-stats" aria-label="What was checked">
          <div>
            <dt>pages</dt>
            <dd>{pages ? pages.toLocaleString() : "none indexed"}</dd>
          </div>
          {ev && (
            <>
              <div>
                <dt>paragraphs</dt>
                <dd>{ev.paragraphs.toLocaleString()}</dd>
              </div>
              <div>
                <dt>could be furniture</dt>
                <dd>{ev.eligible.toLocaleString()}</dd>
              </div>
              <div>
                <dt>repeat at all</dt>
                <dd>{ev.repeated.toLocaleString()}</dd>
              </div>
            </>
          )}
          <div>
            <dt>the line</dt>
            <dd>{needed.toLocaleString()} copies</dd>
          </div>
          <div className={found ? "ce-hot" : undefined}>
            <dt>hidden</dt>
            <dd>{applied ? plural(found, "block") : found ? "none yet" : "none"}</dd>
          </div>
        </dl>
      )}

      {report && (
        <p className="ce-rule">
          <b>The rule.</b> A paragraph is page furniture when its copies fill more than a fifth of the pages:
          here {pages ? `${needed.toLocaleString()} of ${pages.toLocaleString()}` : `${needed} copies, with no page index`}
          {needed === 8 && pages > 0 ? " (never fewer than 8)" : ""}. Copies are compared by their words, so
          spacing, punctuation and icons do not matter, and in a paragraph of twelve words or fewer the numbers
          do not either (a running header with its page number). Maths, code, headings and the front matter are
          never hidden.
        </p>
      )}

      {report && !ev && (
        <p className="ce-note">The candidates could not be read, so only the verdict above is shown.</p>
      )}

      {ev && ev.candidates.length === 0 && (
        <p className="ce-note">
          No paragraph that could be furniture occurs even twice, so there is nothing near the line.
        </p>
      )}

      {ev && ev.candidates.length > 0 && (
        <section className="ce-cands" aria-labelledby="ce-cands-h">
          <h2 id="ce-cands-h">
            {over.length
              ? `The ${over.length === 1 ? "paragraph" : "paragraphs"} over the line, and the closest under it`
              : "The paragraphs that repeat most, all under the line"}
          </h2>
          <table className="ce-table">
            <thead>
              <tr>
                <th scope="col">copies</th>
                <th scope="col">against the line</th>
                <th scope="col">pages</th>
                <th scope="col">status</th>
                <th scope="col">paragraph</th>
              </tr>
            </thead>
            <tbody>
              {over.map((c) => (
                <Row
                  key={c.key}
                  c={c}
                  whole={whole}
                  needed={needed}
                  slug={slug}
                  open={open === c.key}
                  toggle={() => setOpen(open === c.key ? null : c.key)}
                  applied={!!applied}
                />
              ))}
              <tr className="ce-line">
                <td colSpan={5}>
                  <span>
                    the line: {needed.toLocaleString()} copies
                    {pages ? `, one fifth of ${pages.toLocaleString()} pages` : ""}. Above it is hidden; below it stays.
                  </span>
                </td>
              </tr>
              {under.map((c) => (
                <Row
                  key={c.key}
                  c={c}
                  whole={whole}
                  needed={needed}
                  slug={slug}
                  open={open === c.key}
                  toggle={() => setOpen(open === c.key ? null : c.key)}
                  applied={!!applied}
                />
              ))}
            </tbody>
          </table>
        </section>
      )}

      {error && <p className="cl-error">{error}</p>}
      <div className="cl-actions ce-actions">
        {busy && <span className="cl-busy">{busy}</span>}
        {applied ? (
          <button type="button" className="c-btn" disabled={!!busy} onClick={() => act("undo")}>
            Show everything again
          </button>
        ) : (
          report &&
          found > 0 && (
            <button type="button" className="c-btn c-default" disabled={!!busy} onClick={() => act("apply")}>
              Hide these from the later stages
            </button>
          )
        )}
      </div>
    </div>
  );
}

function Row({
  c,
  whole,
  needed,
  slug,
  open,
  toggle,
  applied,
}: {
  c: CleanCandidate;
  whole: number;
  needed: number;
  slug: string;
  open: boolean;
  toggle: () => void;
  applied: boolean;
}) {
  const status = c.kept ? "kept" : c.hidden ? (applied ? "hidden" : "to hide") : "stays";
  const fill = Math.min(1, c.count / whole);
  const line = Math.min(1, needed / whole);
  return (
    <Fragment>
      <tr className={`ce-row${c.hidden ? " is-over" : ""}${open ? " is-open" : ""}`}>
        <td className="ce-count">×{c.count.toLocaleString()}</td>
        <td>
          <span
            className="ce-bar"
            role="img"
            aria-label={`${c.count} copies; the line is ${needed}`}
            style={{ ["--fill" as string]: `${fill * 100}%`, ["--line" as string]: `${line * 100}%` }}
          >
            <span className="ce-bar-fill" />
            <span className="ce-bar-line" />
          </span>
        </td>
        <td>
          {c.pages.length ? (
            <button type="button" className="ce-where" aria-expanded={open} onClick={toggle}>
              {plural(c.pages.length, "page")} {open ? "▴" : "▾"}
            </button>
          ) : (
            <span className="ce-dim">none indexed</span>
          )}
        </td>
        <td>
          <span className={`ce-status is-${status.replace(" ", "-")}`}>{status}</span>
        </td>
        <td className="ce-text">{c.text}</td>
      </tr>
      {open && (
        <tr className="ce-open">
          <td colSpan={5}>
            <Where c={c} slug={slug} />
          </td>
        </tr>
      )}
    </Fragment>
  );
}

/** The pages a paragraph is on, and any one of them with its paragraphs marked. */
function Where({ c, slug }: { c: CleanCandidate; slug: string }) {
  const [at, setAt] = useState(0);
  const [page, setPage] = useState<CleanPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const n = c.pages[at];
  const sheet = useRef<HTMLDivElement>(null);

  // The page opens on the paragraph asked about, which may sit far down it.
  useEffect(() => {
    const box = sheet.current;
    const hit = box?.querySelector<HTMLElement>(".ce-par.is-this");
    if (box && hit) box.scrollTop = Math.max(0, hit.offsetTop - 24);
  }, [page]);

  useEffect(() => {
    let live = true;
    setPage(null);
    setError(null);
    fetch(`/api/books/${slug}/clean?page=${n}`)
      .then((r) => r.json())
      .then((b: CleanPage & { error?: string }) => {
        if (!live) return;
        if (b.error) setError(b.error);
        else setPage(b);
      })
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [slug, n]);

  return (
    <div className="ce-wherebox">
      <p className="ce-pages">
        On {c.pages.length === 1 ? "page" : "pages"} {runs(c.pages)}
        {c.count > c.pages.length ? ` (${c.count.toLocaleString()} copies: some pages carry it more than once)` : ""}.
      </p>
      <div className="ce-pick">
        <button type="button" className="c-btn" disabled={at === 0} onClick={() => setAt(at - 1)} aria-label="Its previous page">
          ◀
        </button>
        <label>
          page{" "}
          <select value={n} onChange={(e) => setAt(c.pages.indexOf(Number(e.target.value)))}>
            {c.pages.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>{" "}
          {page?.printed ? `(printed ${page.printed})` : ""}
        </label>
        <button
          type="button"
          className="c-btn"
          disabled={at >= c.pages.length - 1}
          onClick={() => setAt(at + 1)}
          aria-label="Its next page"
        >
          ▶
        </button>
        <span className="ce-key">
          <span className="ce-k is-this">this paragraph</span>
          <span className="ce-k is-hidden">hidden</span>
          <span className="ce-k is-repeat">repeats, stays</span>
        </span>
      </div>
      {error && <p className="cl-error">{error}</p>}
      {!page && !error && <p className="ce-dim">Reading page {n}...</p>}
      {page && (
        <div className="ce-page" ref={sheet} aria-label={`Page ${n} as converted`}>
          {page.pars.length === 0 && <p className="ce-dim">This page has no text.</p>}
          {page.pars.map((p) => (
            <p
              key={p.line}
              className={[
                "ce-par",
                p.mark === "hidden" ? "is-hidden" : p.mark === "repeat" ? "is-repeat" : "",
                p.key === c.key ? "is-this" : "",
              ].join(" ")}
            >
              <span className="ce-ln">{p.line}</span>
              {p.mark === "hidden" ? <del>{p.text}</del> : p.text}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
