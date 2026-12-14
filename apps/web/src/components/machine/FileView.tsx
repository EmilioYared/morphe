"use client";

/**
 * A file of the repository, in the machine's editor (Monaco, bundled): its path, what it carries, and
 * its text to read and change by hand. Ctrl+S or Save writes it into the working tree, never commits;
 * the head says when it has unsaved edits and when, saved, it differs from git's HEAD. When the open
 * change touched the file, it opens on the change's diff of it, read-only, the main checkout's text
 * beside the change's copy.
 *
 * Unsaved edits outlive switching tabs (they wait here, in memory, until the file is opened again)
 * but not a reload, which asks first.
 */
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";

import { SHOW_CIRCUIT } from "@/components/machine/events";
import { PIPE } from "@/components/machine/Explorer";
import type { EditorHandle } from "@/components/machine/MonacoPane";

const MonacoPane = dynamic(() => import("@/components/machine/MonacoPane"), {
  ssr: false,
  loading: () => <p className="mc-note">starting the editor…</p>,
});

interface RepoFile {
  path: string;
  carries: "code" | "prompt" | "data" | "other";
  bytes: number;
  lines: number;
  text: string | null;
  why?: string;
  error?: string;
  hash?: string | null;
  /** It differs from git's HEAD in the checkout. */
  changed?: boolean;
  writable?: boolean;
  refused?: string;
  /** The open change's copy of it, when the change touched it. */
  change?: { id: string; text: string } | null;
}

const CARRIES: Record<RepoFile["carries"], string> = { code: "code", prompt: "prompt", data: "data", other: "file" };

/** Unsaved edits by path, with the hash of the text they were made on. */
const drafts = new Map<string, { text: string; base: string }>();

export function FileView({ path, line }: { path: string; line?: number }) {
  const [file, setFile] = useState<RepoFile | null>(null);
  const [gen, setGen] = useState(0);
  const [mode, setMode] = useState<"edit" | "diff">("edit");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const handle = useRef<EditorHandle | null>(null);

  // The machine's tab strip marks a file with unsaved edits (they outlive the tab being switched).
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("machine:dirty", { detail: { path, dirty } }));
  }, [path, dirty]);

  const load = useCallback(async (p: string, signal: { dead: boolean }) => {
    try {
      const r = await fetch(`/api/machine/file?path=${encodeURIComponent(p)}`, { cache: "no-store" });
      const d = (await r.json()) as RepoFile;
      if (signal.dead) return;
      setFile(d);
      setMode(d.change ? "diff" : "edit");
      setGen((g) => g + 1);
    } catch (e) {
      if (!signal.dead) setFile({ path: p, carries: "other", bytes: 0, lines: 0, text: null, error: String(e) });
    }
  }, []);

  useEffect(() => {
    const signal = { dead: false };
    setFile(null);
    setDirty(false);
    setSaid(null);
    void load(path, signal);
    return () => {
      signal.dead = true;
    };
  }, [path, load]);

  useEffect(() => {
    if (!dirty) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [dirty]);

  const save = useCallback(async () => {
    const h = handle.current;
    if (!h || !file?.hash || !file.writable || saving) return;
    const text = h.value();
    setSaving(true);
    try {
      const r = await fetch("/api/machine/file", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path: file.path, text, base: file.hash }),
      });
      const d = (await r.json()) as { hash?: string; changed?: boolean; error?: string };
      if (!r.ok || !d.hash) {
        setSaid({ ok: false, text: d.error ?? `could not save (${r.status})` });
        return;
      }
      h.markSaved();
      drafts.delete(file.path);
      setFile({ ...file, text, hash: d.hash, changed: d.changed, lines: text.split("\n").length, bytes: new TextEncoder().encode(text).length });
      setSaid({ ok: true, text: "saved" });
    } catch (e) {
      setSaid({ ok: false, text: String(e) });
    } finally {
      setSaving(false);
    }
  }, [file, saving]);

  // Ctrl+S anywhere in the file's pane (Monaco takes it itself while it has the focus).
  const onKey = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void save();
    }
  };

  const reopen = () => {
    handle.current?.markSaved();
    drafts.delete(path);
    setDirty(false);
    setSaid(null);
    void load(path, { dead: false });
  };

  // The editor closes with edits unsaved (another tab, the diff): keep them for when it opens again.
  const hash = file?.hash ?? null;
  const onLeave = useCallback(
    (text: string) => {
      if (hash) drafts.set(path, { text, base: hash });
    },
    [path, hash],
  );

  const draft = file?.hash ? drafts.get(path) : undefined;
  const brought = !!draft && draft.base === file?.hash;
  const editable = mode === "edit" && !!file?.writable;

  return (
    <div className="mc-file ed" onKeyDown={onKey}>
      <div className="mc-file-head">
        <b>
          <i className={PIPE[file?.carries ?? "other"]} />
          <span className="name" title={path}>{path}</span>
          {dirty && (
            <span className="mc-ed-mark dirty" title="Edited here and not saved">
              unsaved
            </span>
          )}
          {!dirty && file?.changed && (
            <span className="mc-ed-mark changed" title="Differs from git's last commit. Nothing is committed for you.">
              changed since commit
            </span>
          )}
        </b>
        {file && !file.error && (
          <span className="meta">
            {said && <span className={said.ok ? "mc-ed-said" : "mc-ed-said bad"}>{said.text}</span>}
            {file.change && (
              <span className="mc-ed-modes" role="group" aria-label="Show">
                <button type="button" className={mode === "diff" ? "on" : ""} aria-pressed={mode === "diff"} onClick={() => setMode("diff")} title="The open change beside the main checkout, read-only">
                  Change diff
                </button>
                <button type="button" className={mode === "edit" ? "on" : ""} aria-pressed={mode === "edit"} onClick={() => setMode("edit")} title="The main checkout's file, to edit">
                  File
                </button>
              </span>
            )}
            <button type="button" className="mc-btn" onClick={() => window.dispatchEvent(new CustomEvent(SHOW_CIRCUIT, { detail: path }))} title="What this file depends on, and what depends on it">
              Circuit
            </button>
            {file.text !== null && (
              <button type="button" className="mc-btn" onClick={reopen} title="Read the file from disk again, dropping unsaved edits">
                Reopen
              </button>
            )}
            {editable && (
              <button type="button" className="mc-btn mc-ed-save" onClick={() => void save()} disabled={!dirty || saving} title="Write it into the working tree (Ctrl+S). Nothing is committed.">
                {saving ? "Saving…" : "Save"}
              </button>
            )}
            <span className="mc-ed-size">
              {CARRIES[file.carries]} · {file.lines ? `${file.lines.toLocaleString()} lines · ` : ""}
              {(file.bytes / 1000).toFixed(1)} kB
            </span>
          </span>
        )}
      </div>
      {!file ? (
        <p className="mc-note">reading…</p>
      ) : file.error ? (
        <p className="mc-note">{file.error}</p>
      ) : file.why || file.text === null ? (
        <p className="mc-note">{file.why ?? "not text"}</p>
      ) : (
        <>
          {mode === "diff" && file.change ? (
            <p className="mc-ed-band diff">
              The open change ({file.change.id}) touched this file: the main checkout&apos;s lines in red, the change&apos;s copy in green (side by side when the pane is wide). Read-only.
            </p>
          ) : !file.writable ? (
            <p className="mc-ed-band">Read-only: {file.refused ?? "this file cannot be written from the machine"}.</p>
          ) : brought ? (
            <p className="mc-ed-band draft">Unsaved edits from before, brought back. Save them, or Reopen to drop them.</p>
          ) : null}
          {mode === "diff" && file.change ? (
            <MonacoPane key={`diff:${file.path}:${gen}`} mode="diff" path={file.path} original={file.text} modified={file.change.text} />
          ) : (
            <MonacoPane
              key={`edit:${file.path}`}
              mode="edit"
              path={file.path}
              gen={gen}
              text={brought && draft ? draft.text : file.text}
              saved={file.text}
              line={line}
              readOnly={!file.writable}
              handle={handle}
              onDirty={setDirty}
              onSave={() => void save()}
              onLeave={onLeave}
            />
          )}
        </>
      )}
    </div>
  );
}
