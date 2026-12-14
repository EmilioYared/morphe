"use client";

/**
 * Adding a hybrid source: Markdown files, PDFs and folders of them, in the order you give
 * (`hybridsource.py`, `/api/hybrid`). Whatever is added goes at the end of the list: a path typed on this
 * computer, files or a folder chosen in the browser, or files dropped here. A folder stands for its own
 * Markdown and PDF files, by name, and the pictures its Markdown shows come with them. Every entry is
 * one chapter, and the list is the order: drag an entry, or move it with its arrows, before making it.
 */
import { useRouter } from "next/navigation";
import { useRef, useState, type DragEvent } from "react";

import { FOLDER_INPUT } from "@/lib/docread";

import "./hybrid-intake.css";

interface Item {
  path: string;
  type: "pdf" | "md";
  title: string;
  from?: string;
  bytes?: number;
}

interface Expanded {
  items?: Item[];
  skipped?: string[];
  errors?: string[];
  error?: string;
}

const newBatch = () => Math.random().toString(36).slice(2, 12).padEnd(8, "0");
const TAKES = /\.(pdf|md|markdown|txt)$/i;
const PICTURE = /\.(png|jpe?g|gif|webp|svg)$/i;

function size(n?: number) {
  if (!n) return "";
  return n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;
}

export function HybridIntake() {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [title, setTitle] = useState("");
  const [paths, setPaths] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const batches = useRef<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);

  /** What these files and folders give, added at the end of the list. */
  const add = async (given: string[], label: string) => {
    setBusy(label);
    setError(null);
    try {
      const r = await fetch("/api/hybrid", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ act: "expand", paths: given }) });
      const d = (await r.json()) as Expanded;
      if (!r.ok || d.error) throw new Error(d.error ?? `Listing answered ${r.status}`);
      const got = d.items ?? [];
      setItems((now) => {
        const have = new Set(now.map((x) => x.path));
        return [...now, ...got.filter((x) => !have.has(x.path))];
      });
      if (!title && got.length) setTitle(got[0].from || got[0].title);
      setNotes([
        ...(d.errors ?? []),
        ...((d.skipped ?? []).length ? [`Left out, not PDF or Markdown: ${(d.skipped ?? []).slice(0, 8).join(", ")}${(d.skipped ?? []).length > 8 ? ", …" : ""}`] : []),
      ]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  /** Files from the browser: written to this machine first, keeping a folder's own layout. */
  const upload = async (files: File[], asFolder: boolean) => {
    const wanted = files.filter((f) => TAKES.test(f.name) || (asFolder && PICTURE.test(f.name)));
    if (!wanted.length) {
      setError(asFolder ? "That folder has no PDF or Markdown files." : "Choose PDF or Markdown files.");
      return;
    }
    const batch = newBatch();
    batches.current.push(batch);
    setBusy(`Copying ${wanted.length} file${wanted.length === 1 ? "" : "s"}…`);
    setError(null);
    try {
      const form = new FormData();
      form.set("batch", batch);
      for (const f of wanted) {
        form.append("file", f);
        form.append("rel", (asFolder && f.webkitRelativePath) || f.name);
      }
      const r = await fetch("/api/hybrid/upload", { method: "POST", body: form });
      const d = (await r.json()) as { root?: string; saved?: { path: string; rel: string }[]; error?: string };
      if (!r.ok || !d.saved) throw new Error(d.error ?? `Copying answered ${r.status}`);
      if (asFolder) {
        const top = d.saved[0]?.rel.split("/")[0];
        await add([`${d.root}${d.root?.includes("\\") ? "\\" : "/"}${top}`], "Reading the folder…");
      } else {
        await add(d.saved.map((s) => s.path), "Reading the files…");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  };

  const move = (from: number, to: number) =>
    setItems((now) => {
      if (to < 0 || to >= now.length || from === to) return now;
      const next = [...now];
      const [it] = next.splice(from, 1);
      next.splice(to, 0, it);
      return next;
    });

  const clear = async () => {
    for (const b of batches.current) await fetch(`/api/hybrid/upload?batch=${b}`, { method: "DELETE" }).catch(() => null);
    batches.current = [];
    setItems([]);
    setNotes([]);
    setTitle("");
  };

  const make = async () => {
    setBusy("Making the source…");
    setError(null);
    try {
      const r = await fetch("/api/hybrid", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ act: "create", title: title.trim(), items }) });
      const d = (await r.json()) as { slug?: string; error?: string };
      if (!r.ok || !d.slug) throw new Error(d.error ?? `Making answered ${r.status}`);
      batches.current = [];
      router.push(`/books/${d.slug}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(null);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const files = [...e.dataTransfer.files];
    if (files.length) void upload(files, false);
  };

  const pdfs = items.filter((x) => x.type === "pdf").length;
  const mds = items.length - pdfs;

  return (
    <div className="hyb">
      <div
        className={over ? "hyb-add over" : "hyb-add"}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <label className="hyb-paths">
          <span>Paths on this computer, one a line: a file or a folder</span>
          <textarea
            className="field"
            rows={3}
            value={paths}
            disabled={Boolean(busy)}
            placeholder={"D:\\notes\\intro.md\nD:\\course\\lecture 1.pdf\nD:\\guide"}
            onChange={(e) => setPaths(e.target.value)}
          />
        </label>
        <div className="hyb-row">
          <button
            type="button"
            className="tap"
            disabled={Boolean(busy) || !paths.trim()}
            onClick={async () => {
              await add(paths.split(/\r?\n/), "Reading…");
              setPaths("");
            }}
          >
            Add these
          </button>
          <span className="hyb-or">or</span>
          <button type="button" className="tap" disabled={Boolean(busy)} onClick={() => fileInput.current?.click()}>
            Choose files
          </button>
          <button type="button" className="tap" disabled={Boolean(busy)} onClick={() => folderInput.current?.click()}>
            Choose a folder
          </button>
          <span className="hyb-or">or drop files here</span>
          <input
            ref={fileInput}
            hidden
            type="file"
            multiple
            accept=".pdf,.md,.markdown,.txt"
            onChange={(e) => {
              void upload([...(e.target.files ?? [])], false);
              e.target.value = "";
            }}
          />
          <input
            ref={folderInput}
            hidden
            type="file"
            multiple
            {...FOLDER_INPUT}
            onChange={(e) => {
              void upload([...(e.target.files ?? [])], true);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {busy && <p className="hyb-busy" role="status">{busy}</p>}
      {error && <p className="fb-err" role="alert">{error}</p>}
      {notes.map((n) => (
        <p key={n} className="hyb-note">
          {n}
        </p>
      ))}

      {items.length > 0 && (
        <>
          <ol className="hyb-list" aria-label="Chapters, in order">
            {items.map((it, i) => (
              <li
                key={it.path}
                className={dragging === i ? "hyb-item dragging" : "hyb-item"}
                draggable
                onDragStart={() => setDragging(i)}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragging !== null && dragging !== i) {
                    move(dragging, i);
                    setDragging(i);
                  }
                }}
                onDragEnd={() => setDragging(null)}
              >
                <span className="hyb-grip" aria-hidden="true">
                  ⋮⋮
                </span>
                <span className="hyb-n">{i + 1}</span>
                <span className={`hyb-type ${it.type}`}>{it.type === "pdf" ? "PDF" : "MD"}</span>
                <span className="hyb-what">
                  <input
                    className="field"
                    aria-label={`Chapter ${i + 1} title`}
                    value={it.title}
                    disabled={Boolean(busy)}
                    onChange={(e) => setItems((now) => now.map((x, k) => (k === i ? { ...x, title: e.target.value } : x)))}
                  />
                  <small title={it.path}>
                    {it.from ? `${it.from} › ` : ""}
                    {it.path.split(/[\\/]/).pop()} {size(it.bytes)}
                  </small>
                </span>
                <span className="hyb-acts">
                  <button type="button" className="tap quiet" aria-label={`Move chapter ${i + 1} up`} disabled={i === 0 || Boolean(busy)} onClick={() => move(i, i - 1)}>
                    ↑
                  </button>
                  <button type="button" className="tap quiet" aria-label={`Move chapter ${i + 1} down`} disabled={i === items.length - 1 || Boolean(busy)} onClick={() => move(i, i + 1)}>
                    ↓
                  </button>
                  <button type="button" className="tap quiet" aria-label={`Remove chapter ${i + 1}`} disabled={Boolean(busy)} onClick={() => setItems((now) => now.filter((_, k) => k !== i))}>
                    ✕
                  </button>
                </span>
              </li>
            ))}
          </ol>

          <label className="hyb-title">
            <span>Call it</span>
            <input className="field" value={title} disabled={Boolean(busy)} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <p className="hyb-sum">
            {items.length} chapter{items.length === 1 ? "" : "s"}, in this order.{" "}
            {mds > 0 && `${mds} Markdown, read now with the pictures they show. `}
            {pdfs > 0 && `${pdfs} PDF${pdfs === 1 ? "" : "s"}, converted on Kaggle in one job (Setup links Kaggle). `}
            {pdfs === 0 && "Nothing to convert: it is ready to cut and teach as soon as it is made."}
          </p>
          <div className="hyb-row">
            <button type="button" className="tap fn-btn-main" disabled={Boolean(busy) || !title.trim()} onClick={() => void make()}>
              Make this source
            </button>
            <button type="button" className="tap quiet" disabled={Boolean(busy)} onClick={() => void clear()}>
              Start over
            </button>
          </div>
        </>
      )}
    </div>
  );
}
