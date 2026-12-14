"use client";

/**
 * Putting a source in.
 *
 * Two intakes, one action. A book is bounded by its printed contents; a
 * paper is bounded by its bookmarks and the back matter printed on the
 * page, because a paper's bookmarks cover its numbered sections and never
 * its bibliography. Everything after that is the same, so the choice is a
 * toggle rather than a second screen.
 *
 * Dropping a PDF registers it, parses its structure, and
 * starts the conversion -- the outline runs first because it costs three
 * seconds and the conversion costs hours of a weekly GPU allowance that
 * cannot be reclaimed once spent.
 *
 * A path is offered beside the drop target because these files run to tens
 * of megabytes and the server is on the same disk: there is no reason to
 * push a 60 MB book through localhost to reach it.
 */
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { linkRoadmap } from "@/lib/roadmapLink";

interface Result {
  slug?: string;
  name?: string;
  chapters?: number;
  started?: boolean;
  outline?: string;
  warning?: string;
  error?: string;
}

export function Intake({ only, roadmap }: { only?: "book" | "paper"; roadmap?: string } = {}) {
  const router = useRouter();
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [out, setOut] = useState<Result | null>(null);
  const [path, setPath] = useState("");
  // Pinned when a pipeline lane owns the drop: the lane already says
  // which kind it is, so offering the choice again would let you file a
  // paper under the book flow from inside the paper flow's own box.
  const [kind, setKind] = useState<"book" | "paper">(only ?? "book");
  const picker = useRef<HTMLInputElement>(null);

  async function send(init: RequestInit, label: string) {
    setBusy(label);
    setOut(null);
    try {
      const r = await fetch("/api/sources", { method: "POST", ...init });
      const body = (await r.json()) as Result;
      setOut(body);
      if (body.slug) await linkRoadmap(roadmap, body.slug);
      if (body.started && body.slug) {
        router.push(`/books/${body.slug}`);
      } else {
        router.refresh();
      }
    } catch (e) {
      setOut({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  }

  function upload(file: File) {
    const form = new FormData();
    form.set("file", file);
    form.set("kind", kind);
    void send({ body: form }, `Reading ${file.name}`);
  }

  return (
    <>
      <div className="kinds" role="radiogroup" aria-label="What kind of source"
           hidden={Boolean(only)}>
        {(["book", "paper"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            className={`tap ${kind === k ? "on" : ""}`}
            onClick={() => setKind(k)}
            disabled={Boolean(busy)}
          >
            {k === "book" ? "Book" : "Paper"}
          </button>
        ))}
        <span className="hint">
          {kind === "book"
            ? "Cut into chapters by its printed contents."
            : "Cut into sections; references and appendices are kept, not taught."}
        </span>
      </div>

      <div
        className={`drop ${over ? "over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const file = e.dataTransfer.files[0];
          if (file) upload(file);
        }}
      >
        <b>{busy ?? (over ? "Let go to add it" : "Drop the PDF here")}</b>
        {busy ? (
          <span>Reading its contents page, then sending the pages to be turned into text.</span>
        ) : (
          <>
            <span>or</span>
            <button type="button" className="tap" onClick={() => picker.current?.click()}>
              Choose a PDF
            </button>
            <span>Conversion starts as soon as it is added.</span>
          </>
        )}
        <input
          ref={picker}
          type="file"
          accept="application/pdf,.pdf"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) upload(file);
            e.target.value = "";
          }}
        />
      </div>

      <div className="or">or give the path of one already on this machine</div>

      <form
        style={{ display: "flex", gap: 8 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!path.trim()) return;
          void send(
            {
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ path, kind }),
            },
            "Reading the contents",
          );
        }}
      >
        <input
          className="field"
          value={path}
          onChange={(e) => setPath(e.target.value)}
          placeholder={kind === "paper" ? "D:\\papers\\2203.11171v4.pdf" : "D:\\books\\some-book.pdf"}
          spellCheck={false}
        />
        <button className="tap" disabled={Boolean(busy) || !path.trim()}>
          Add it
        </button>
      </form>

      {out?.warning && <div className="note bad">{out.warning}</div>}

      {out && (
        <div className={`note ${out.error ? "bad" : ""}`}>
          {out.started ? (
            <>
              <b>{out.name}</b> —{" "}
              {out.chapters
                ? `${out.chapters} ${kind === "paper" ? "sections" : "chapters"} found, converting now.`
                : "converting now; the split comes later, locally."}
            </>
          ) : (
            <>
              {out.error}
              {out.chapters !== undefined && out.chapters > 0 && (
                <>
                  {" "}
                  <b>{out.chapters}</b> chapter(s) were found.
                </>
              )}
            </>
          )}
          {out.outline && <pre className="log">{out.outline}</pre>}
        </div>
      )}
    </>
  );
}
