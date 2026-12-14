"use client";

/**
 * Add to a document already cut into units (`/api/books/<slug>/add`): a file or a folder, read as the
 * intake reads it (`lib/docread.ts`), becomes new units after the last. Nothing already there moves.
 */
import { useRouter } from "next/navigation";
import { useState } from "react";

import { FOLDER_INPUT, readFile, readFolder, type ReadDocument } from "@/lib/docread";

export function DocumentAdd({ slug }: { slug: string }) {
  const router = useRouter();
  const [doc, setDoc] = useState<ReadDocument | null>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const take = async (read: () => Promise<ReadDocument>) => {
    setError(null);
    setDone(null);
    try {
      const d = await read();
      setDoc(d);
      setTitle(d.title);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const add = async () => {
    if (!doc) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/books/${slug}/add`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: doc.text, title, figures: doc.figures }),
      });
      const d = (await r.json()) as { added?: string[]; error?: string };
      if (!r.ok || !d.added) setError(d.error ?? "nothing was added");
      else {
        setDone(`Added ${d.added.length} unit${d.added.length === 1 ? "" : "s"}: ${d.added.join(", ")}.`);
        setDoc(null);
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="fn-docadd">
      <summary>Add to this document</summary>
      <p className="fb-dim">
        A file or a folder of chapters, added after the last unit as new units. Every unit already here keeps its text,
        its place and everything made from it.
      </p>
      <div className="fn-docadd-row">
        <label>
          <span>A file</span>
          <input type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" disabled={busy}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void take(() => readFile(f)); }} />
        </label>
        <label>
          <span>Or a folder</span>
          <input type="file" multiple disabled={busy} {...FOLDER_INPUT}
            onChange={(e) => { const l = e.target.files; if (l?.length) void take(() => readFolder(l)); }} />
        </label>
      </div>
      {doc && (
        <>
          <label className="fn-docadd-title">
            <span>Its title, if it has no heading</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} disabled={busy} />
          </label>
          <p className="fb-dim">
            {doc.name}: {doc.text.split(/\s+/).filter(Boolean).length.toLocaleString()} words
            {doc.chapters.length > 1 ? ` in ${doc.chapters.length} files` : ""}
            {doc.figures.length ? `, ${doc.figures.length} figure${doc.figures.length === 1 ? "" : "s"}` : ""}.
          </p>
          {doc.missing.length ? (
            <p className="fb-err">
              {doc.missing.length} image link{doc.missing.length === 1 ? "" : "s"} could not be brought: {doc.missing.slice(0, 3).join("; ")}
              {doc.missing.length > 3 ? "…" : ""}
            </p>
          ) : null}
          <button type="button" className="fb-key" onClick={() => void add()} disabled={busy}>
            {busy ? "Adding…" : "Add as new units"}
          </button>
        </>
      )}
      {error && <p className="fb-err">{error}</p>}
      {done && <p role="status">{done}</p>}
    </details>
  );
}
