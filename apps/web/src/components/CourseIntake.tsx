"use client";

/**
 * A course of lecture PDFs, put in order before anything is spent.
 *
 * Every other intake takes one file and needs no decision: a book's order
 * is its binding, a paper's is its section numbering, a playlist's comes
 * back from the API with a position per video. A folder of lecture decks
 * has only what the filenames happen to say, and what they say is usually
 * right and sometimes nothing at all.
 *
 * So the order is shown before it is committed, and the proposal says how
 * much of itself was actually read. `all` is a list to glance at; `none`
 * is a list to put right, and says so. The reason it matters is that
 * nothing downstream can tell: a course mapped in the wrong order
 * partitions cleanly, maps cleanly, and teaches lecture seven as though it
 * followed lecture two.
 *
 * Reordering is up and down buttons rather than drag and drop — a keyboard
 * reaches them, they work on a phone, and the list is nine rows and not
 * nine hundred.
 */
import { useState } from "react";

interface Part {
  pdf: string;
  part: number | null;
  title: string;
  part_title?: string;
  stem?: string;
}
interface Lecture {
  n: number;
  title: string;
  parts: Part[];
}
interface Proposal {
  inferred?: "all" | "partial" | "none";
  note?: string;
  files?: number;
  lectures?: Lecture[];
  unplaced?: Part[];
  error?: string;
}

const base = (p: string) => p.split(/[\\/]/).pop() ?? p;

export function CourseIntake() {
  // One id per visit, so a person's drops gather in one staging folder and
  // a second tab's do not land in it.
  const [batch] = useState(() => Math.random().toString(36).slice(2, 12));
  const [dropped, setDropped] = useState<{ pdf: string; name: string; bytes: number }[]>([]);
  const [over, setOver] = useState(false);
  const [folder, setFolder] = useState("");
  const [title, setTitle] = useState("");
  const [pro, setPro] = useState<Proposal | null>(null);
  const [lectures, setLectures] = useState<Lecture[]>([]);
  const [unplaced, setUnplaced] = useState<Part[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<{ slug: string; lectures: number; files: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const call = async (body: Record<string, unknown>, label: string) => {
    setBusy(label);
    setErr(null);
    try {
      const r = await fetch("/api/courses", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      return (await r.json()) as Record<string, unknown>;
    } finally {
      setBusy(null);
    }
  };

  const look = async (pdfs?: string[]) => {
    const out = (await call(
      pdfs?.length ? { act: "propose", pdfs } : { act: "propose", folder },
      "Reading the names…",
    )) as Proposal;
    if (out.error) {
      setErr(out.error);
      return;
    }
    setPro(out);
    setLectures(out.lectures ?? []);
    setUnplaced(out.unplaced ?? []);
    if (!title && folder) setTitle(base(folder.replace(/[\\/]+$/, "")));
  };

  /**
   * Take dropped files, upload them, and keep the order they arrived in.
   *
   * Appended rather than replacing, so dropping decks in batches — or one
   * at a time, which is how a person states an order the filenames do not
   * carry — builds the sequence up. The proposal is then read over the
   * whole accumulated list, so grouping two parts of one lecture still
   * works across separate drops.
   */
  const take = async (list: FileList | File[]) => {
    const all = [...list];
    const pdfs = all.filter((f) => /\.pdf$/i.test(f.name));
    if (!pdfs.length) {
      setErr(all.length ? "Those are not PDFs. A course is PDFs." : "Nothing to add.");
      return;
    }
    setBusy(`Uploading ${pdfs.length} file${pdfs.length === 1 ? "" : "s"}…`);
    setErr(null);
    try {
      const form = new FormData();
      form.set("batch", batch);
      for (const f of pdfs) form.append("file", f);
      const r = await fetch("/api/courses/upload", { method: "POST", body: form });
      const out = (await r.json()) as {
        saved?: { pdf: string; name: string; bytes: number }[];
        refused?: { name: string; why: string }[];
        error?: string;
      };
      if (out.error) {
        setErr(out.error);
        return;
      }
      // Files already dropped keep their place; only new ones are appended.
      const have = new Set(dropped.map((d) => d.pdf));
      const next = [...dropped, ...(out.saved ?? []).filter((d) => !have.has(d.pdf))];
      setDropped(next);
      if (out.refused?.length) {
        setErr(out.refused.map((x) => `${x.name}: ${x.why}`).join("\n"));
      }
      await look(next.map((d) => d.pdf));
    } finally {
      setBusy(null);
    }
  };

  const move = (i: number, by: number) => {
    const next = [...lectures];
    const j = i + by;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    setLectures(next);
  };

  /** Fold a lecture into the one above it, as another part of it. */
  const joinUp = (i: number) => {
    if (i === 0) return;
    const next = [...lectures];
    const [gone] = next.splice(i, 1);
    next[i - 1] = {
      ...next[i - 1],
      parts: [...next[i - 1].parts, ...gone.parts],
    };
    setLectures(next);
  };

  /** Break a lecture's parts back out into one lecture each. */
  const split = (i: number) => {
    const next = [...lectures];
    const [one] = next.splice(i, 1);
    next.splice(i, 0, ...one.parts.map((p, k) => ({
      n: one.n,
      title: k === 0 ? one.title : (p.part_title || one.title),
      parts: [p],
    })));
    setLectures(next);
  };

  /** Place an unplaced file as a lecture of its own, at the end. */
  const place = (k: number) => {
    const p = unplaced[k];
    setUnplaced(unplaced.filter((_, i) => i !== k));
    setLectures([...lectures, { n: lectures.length + 1, title: p.title || base(p.pdf), parts: [p] }]);
  };

  const rename = (i: number, label: string) => {
    const next = [...lectures];
    next[i] = { ...next[i], title: label };
    setLectures(next);
  };

  const files = lectures.reduce((n, l) => n + l.parts.length, 0);

  if (done) {
    return (
      <div className="note">
        <b>{title}</b> is converting: {done.lectures} lectures, {done.files} PDFs,
        in the order above. Each deck is its own conversion and they run one
        after another, so this takes hours and survives closing the page.{" "}
        <a href={`/books/${done.slug}`}>Open the course</a>.
      </div>
    );
  }

  return (
    <section className="cintake">
      <p className="ar-io">
        The order comes from numbers in the filenames where there are any,
        and you set the rest below before anything is converted. Add them
        all at once or a few at a time: each lands after the last.
      </p>

      <div
        className={`cintake-drop ${over ? "over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (!busy) void take(e.dataTransfer.files);
        }}
      >
        <label>
          <b>{busy?.startsWith("Uploading") ? busy : over ? "Let go to add them" : "Drop the PDFs here"}</b>
          <span className="ar-io">
            {dropped.length ? `${dropped.length} added so far. Drop more to put them after these.` : "or"}
          </span>
          <input
            type="file"
            accept="application/pdf,.pdf"
            multiple
            disabled={Boolean(busy)}
            onChange={(e) => {
              if (e.target.files?.length) void take(e.target.files);
              e.target.value = "";
            }}
          />
          <span className="tap cintake-choose" aria-hidden="true">Choose PDFs</span>
        </label>
      </div>

      {/* Still here for the decks already on this machine: pushing 60 MB
          through localhost to reach a server on the same disk is work for
          nothing, and these are slide decks with images in them. */}
      <details className="cintake-path">
        <summary>Or give a folder already on this machine</summary>
        <div className="cintake-row">
          <input
            className="field"
            value={folder}
            placeholder="D:\\path\\to\\your\\course_folder"
            onChange={(e) => setFolder(e.target.value)}
            disabled={Boolean(busy)}
          />
          <button className="tap" onClick={() => void look()}
                  disabled={Boolean(busy) || !folder.trim()}>
            {busy === "Reading the names…" ? busy : "Read the folder"}
          </button>
        </div>
      </details>

      {err && <div className="note bad">{err}</div>}

      {pro && (
        <>
          <div className={`note ${pro.inferred === "none" ? "bad" : ""}`}>{pro.note}</div>

          <label className="cintake-row">
            <span className="mono">title</span>
            <input className="field" value={title} disabled={Boolean(busy)}
                   onChange={(e) => setTitle(e.target.value)} />
          </label>

          <ol className="cintake-list">
            {lectures.map((l, i) => (
              <li key={`${l.parts[0]?.pdf ?? i}`}>
                <span className="mono cintake-n">{i + 1}</span>
                <input
                  className="field cintake-label"
                  value={l.title}
                  aria-label={`Lecture ${i + 1} title`}
                  onChange={(e) => rename(i, e.target.value)}
                  disabled={Boolean(busy)}
                />
                <span className="cintake-acts">
                  <button className="tap quiet" onClick={() => move(i, -1)}
                          disabled={Boolean(busy) || i === 0} aria-label="Move up">↑</button>
                  <button className="tap quiet" onClick={() => move(i, 1)}
                          disabled={Boolean(busy) || i === lectures.length - 1}
                          aria-label="Move down">↓</button>
                  {i > 0 && (
                    <button className="tap quiet" onClick={() => joinUp(i)} disabled={Boolean(busy)}
                            title="Make this another part of the lecture above">
                      join up
                    </button>
                  )}
                  {l.parts.length > 1 && (
                    <button className="tap quiet" onClick={() => split(i)} disabled={Boolean(busy)}
                            title="Separate the parts into one lecture each">
                      split
                    </button>
                  )}
                </span>
                <ul className="cintake-parts">
                  {l.parts.map((p, k) => (
                    <li key={p.pdf}>
                      {l.parts.length > 1 && <span className="mono">part {k + 1}</span>}
                      {p.part_title ? <b>{p.part_title}</b> : null}
                      <span className="cintake-file mono">{base(p.pdf)}</span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>

          {unplaced.length > 0 && (
            <div className="cintake-unplaced">
              <p className="ar-io">
                No lecture number in these, so nothing has been assumed about
                where they go. Place each one, or leave it out — a file left
                out is simply not part of the course.
              </p>
              <ul>
                {unplaced.map((p, k) => (
                  <li key={p.pdf}>
                    <span className="mono cintake-file">{base(p.pdf)}</span>
                    <button className="tap quiet" onClick={() => place(k)} disabled={Boolean(busy)}>
                      add at the end
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="cintake-row">
            <button
              className="tap"
              disabled={Boolean(busy) || !title.trim() || !lectures.length}
              onClick={async () => {
                const out = await call(
                  {
                    act: "create",
                    title: title.trim(),
                    lectures: lectures.map((l, i) => ({
                      n: i + 1,
                      label: l.title,
                      parts: l.parts.map((p, k) => ({
                        pdf: p.pdf,
                        part: k + 1,
                        title: p.part_title ?? "",
                      })),
                    })),
                  },
                  "Starting…",
                );
                if (out.error) setErr(String(out.error));
                else setDone(out as unknown as typeof done);
              }}
            >
              {busy === "Starting…"
                ? busy
                : `Convert ${lectures.length} lectures in this order`}
            </button>
            {dropped.length > 0 && (
              <button
                className="tap quiet"
                disabled={Boolean(busy)}
                onClick={async () => {
                  // Dropping writes bytes before the course exists, so
                  // changing your mind has to be able to take them back.
                  setBusy("Discarding…");
                  try {
                    await fetch(`/api/courses/upload?batch=${batch}`, { method: "DELETE" });
                    setDropped([]);
                    setPro(null);
                    setLectures([]);
                    setUnplaced([]);
                    setErr(null);
                  } finally {
                    setBusy(null);
                  }
                }}
              >
                {busy === "Discarding…" ? busy : "Discard these uploads"}
              </button>
            )}
            <span className="ar-io">
              {files} PDF{files === 1 ? "" : "s"}, converted one after another.
              The order is recorded now and not re-read from the filenames
              afterwards.
            </span>
          </div>
        </>
      )}
    </section>
  );
}
