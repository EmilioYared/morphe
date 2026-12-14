"use client";

/**
 * A document in: a Markdown or text file, taken as it is (`/api/sources/document`), or a folder of them
 * (a guide written as chapters), joined with the images they show (`lib/docread.ts`). Its title is the
 * first heading, else the file's or folder's name, and can be changed; its room opens at Partition, since
 * there is nothing to convert. More can be added to it once it is cut (`DocumentAdd.tsx`).
 */
import Link from "next/link";
import { useState } from "react";

import { FOLDER_INPUT, readFile, readFolder, type ReadDocument } from "@/lib/docread";

export function DocumentIntake() {
  const [doc, setDoc] = useState<ReadDocument | null>(null);
  const [folder, setFolder] = useState(false);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ slug: string; title: string; refreshed: boolean } | null>(null);

  const take = async (read: () => Promise<ReadDocument>, isFolder: boolean) => {
    setError(null);
    setDone(null);
    try {
      const d = await read();
      setDoc(d);
      setFolder(isFolder);
      setTitle(d.title);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const put = async () => {
    if (!doc) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/sources/document", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title, text: doc.text, figures: doc.figures }),
      });
      const d = (await r.json()) as { slug?: string; title?: string; refreshed?: boolean; error?: string };
      if (!r.ok || !d.slug) setError(d.error ?? "the document was not put in");
      else setDone({ slug: d.slug, title: d.title ?? title, refreshed: Boolean(d.refreshed) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="urlin">
      <label className="urlin-row">
        <span className="ar-side-k">A file</span>
        <input className="field" type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" disabled={busy}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void take(() => readFile(f), false); }} />
      </label>
      <label className="urlin-row">
        <span className="ar-side-k">Or a folder</span>
        <input className="field" type="file" multiple disabled={busy} {...FOLDER_INPUT}
          onChange={(e) => { const l = e.target.files; if (l?.length) void take(() => readFolder(l), true); }} />
      </label>
      {doc && (
        <label className="urlin-row">
          <span className="ar-side-k">Call it</span>
          <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} disabled={busy} />
        </label>
      )}
      <p className="ar-cost">
        Nothing is converted and nothing is spent: the text is kept as it is, its headings are its chapters, and its room
        opens at Partition. A folder&apos;s .md and .txt files are joined in the order of their names, with the images they
        show.{" "}
        {doc &&
          `${doc.name}: ${doc.text.split(/\s+/).filter(Boolean).length.toLocaleString()} words${
            folder ? ` in ${doc.chapters.length} file${doc.chapters.length === 1 ? "" : "s"}, ${doc.figures.length} figure${doc.figures.length === 1 ? "" : "s"}` : ""
          }.`}
      </p>
      {doc?.missing.length ? (
        <p className="fb-err">
          {doc.missing.length} image link{doc.missing.length === 1 ? "" : "s"} point outside the folder or at a missing file, and
          stay as written: {doc.missing.slice(0, 4).join("; ")}
          {doc.missing.length > 4 ? "…" : ""}
        </p>
      ) : null}
      <button type="button" className="tap" onClick={() => void put()} disabled={busy || !doc?.text.trim() || !title.trim()}>
        {busy ? "Putting it in…" : "Put it in"}
      </button>
      {error && <p className="fb-err">{error}</p>}
      {done && (
        <p>
          {done.refreshed ? "Refreshed" : "Put in"}: <Link href={`/books/${done.slug}?ch=partition`}>{done.title}</Link>, ready to partition.
        </p>
      )}
    </div>
  );
}
