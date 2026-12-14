"use client";

/**
 * The machine's explorer: the repository as a tree, a folder read when it is opened. A file is
 * marked with the colour of what it carries (yellow code, green prompts, blue data). Which folders
 * are open is remembered in this browser.
 */
import { useCallback, useEffect, useState } from "react";

export interface Entry {
  name: string;
  path: string;
  dir: boolean;
  carries: "code" | "prompt" | "data" | "other";
}

/** The pipe colour of what a file carries (`machine.css`). */
export const PIPE: Record<Entry["carries"], string> = { code: "pc", prompt: "pp", data: "pd", other: "po" };

const OPEN_KEY = "machine.explorer.open";

export function Explorer({ active, onOpen }: { active: string | null; onOpen: (path: string) => void }) {
  const [kids, setKids] = useState<Record<string, Entry[] | "loading" | "error">>({});
  const [open, setOpen] = useState<Set<string>>(new Set([""]));
  /** A new file being named: the path typed so far, or null when the field is closed. */
  const [naming, setNaming] = useState<string | null>(null);
  const [made, setMade] = useState<string | null>(null);

  const create = async () => {
    const rel = (naming ?? "").trim();
    if (!rel) return;
    setMade(null);
    const r = await fetch("/api/machine/file", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: rel, create: true }) });
    const d = (await r.json().catch(() => ({}))) as { path?: string; error?: string };
    if (!r.ok || !d.path) {
      setMade(d.error ?? "it could not be made");
      return;
    }
    setNaming(null);
    // Its folder shows it, open, and the editor opens it.
    const dir = d.path.includes("/") ? d.path.slice(0, d.path.lastIndexOf("/")) : "";
    void load(dir);
    onOpen(d.path);
  };

  const load = useCallback(async (dir: string) => {
    setKids((k) => ({ ...k, [dir]: "loading" }));
    try {
      const r = await fetch(`/api/machine/tree?path=${encodeURIComponent(dir)}`, { cache: "no-store" });
      const d = (await r.json()) as { entries?: Entry[] };
      setKids((k) => ({ ...k, [dir]: d.entries ?? "error" }));
    } catch {
      setKids((k) => ({ ...k, [dir]: "error" }));
    }
  }, []);

  useEffect(() => {
    let saved: string[] = [""];
    try {
      saved = JSON.parse(localStorage.getItem(OPEN_KEY) ?? '[""]');
    } catch {
      /* The root only. */
    }
    const s = new Set(["", ...saved]);
    setOpen(s);
    for (const d of s) void load(d);
  }, [load]);

  const toggle = (dir: string) => {
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(dir)) n.delete(dir);
      else {
        n.add(dir);
        if (!kids[dir] || kids[dir] === "error") void load(dir);
      }
      try {
        localStorage.setItem(OPEN_KEY, JSON.stringify([...n]));
      } catch {
        /* For this visit. */
      }
      return n;
    });
  };

  const rows = (dir: string, depth: number): React.ReactNode => {
    const list = kids[dir];
    const pad = { paddingLeft: 12 + depth * 12 };
    if (list === "loading" || list === undefined) return <li className="mc-note" style={pad}>reading…</li>;
    if (list === "error") return <li className="mc-note" style={pad}>could not read</li>;
    return list.map((e) => (
      <li key={e.path}>
        <button
          type="button"
          onClick={() => (e.dir ? toggle(e.path) : onOpen(e.path))}
          title={e.path}
          className={e.dir ? "dir" : active === e.path ? "on" : undefined}
          style={{ paddingLeft: 10 + depth * 12 }}
        >
          {e.dir ? <span className="chev">{open.has(e.path) ? "▾" : "▸"}</span> : <i className={`dot ${PIPE[e.carries]}`} />}
          {e.name}
        </button>
        {e.dir && open.has(e.path) && <ul>{rows(e.path, depth + 1)}</ul>}
      </li>
    ));
  };

  return (
    <nav aria-label="The repository" className="mc-tree">
      <h2>
        <span>THE APP</span>
        <span>KNOWLEDGE_WEB</span>
      </h2>
      {naming === null ? (
        <button type="button" className="mc-tree-new" onClick={() => setNaming(active && active.includes("/") ? `${active.slice(0, active.lastIndexOf("/"))}/` : "")}>
          + New file
        </button>
      ) : (
        <form
          className="mc-tree-name"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <input
            autoFocus
            value={naming}
            onChange={(e) => setNaming(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setNaming(null)}
            placeholder="path/from/the/root.md"
            aria-label="The new file's path from the root"
            spellCheck={false}
          />
          {made && <p className="mc-tree-err">{made}</p>}
          <p className="mc-tree-hint">Enter makes it, empty, and opens it. Esc closes. Never in library/.</p>
        </form>
      )}
      <ul>{rows("", 0)}</ul>
    </nav>
  );
}
