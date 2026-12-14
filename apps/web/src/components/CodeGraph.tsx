"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import type { CodeFile, CodeGraph } from "@/lib/codegraph";
import { layout, pathThrough, type LayoutEdge } from "@/lib/graphlayout";
import { tone } from "@/lib/spectrum";

const NODE_W = 196;
const NODE_H = 24;
const COL_GAP = 84;
const ROW_GAP = 8;
const PAD = 12;

interface GraphNode {
  id: string;
  label: string;
  /** Shown faintly: the folder, or the file a function lives in. */
  hint?: string;
}

const base = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const folder = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
const fileOf = (symbol: string) => symbol.slice(0, symbol.indexOf("::"));
const nameOf = (symbol: string) => symbol.slice(symbol.indexOf("::") + 2);

/** A function with its file's name, so the six `main`s on a path can be told apart. */
const pathLabel = (symbol: string) =>
  `${base(fileOf(symbol)).replace(/\.[^.]+$/, "")}.${nameOf(symbol)}`;

/** Each path's file name, with as much of its folder as it takes to tell it from another. */
function fileLabels(paths: string[]): Map<string, string> {
  const count = new Map<string, number>();
  for (const p of paths) count.set(base(p), (count.get(base(p)) ?? 0) + 1);
  return new Map(
    paths.map((p) => {
      if (count.get(base(p))! < 2) return [p, base(p)];
      const parts = p.split("/");
      return [p, parts.slice(-3).join("/")];
    }),
  );
}

/**
 * A dependency graph in columns, foundations on the left.
 *
 * With something chosen, only what touches it stays lit: its dependencies solid
 * and what depends on it dashed, because direction is the whole question. `whole`
 * keeps every node lit, for a drawing that is already only the relevant part.
 */
function Columns({
  nodes,
  edges,
  picked,
  onPick,
  label,
  whole = false,
}: {
  nodes: GraphNode[];
  edges: LayoutEdge[];
  picked: string | null;
  onPick: (id: string) => void;
  label: string;
  whole?: boolean;
}) {
  const pane = useRef<HTMLDivElement | null>(null);
  const placed = useMemo(() => layout(nodes.map((n) => n.id), edges), [nodes, edges]);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const at = new Map(
    placed.map((p) => [
      p.id,
      { x: PAD + p.column * (NODE_W + COL_GAP), y: PAD + p.row * (NODE_H + ROW_GAP) },
    ]),
  );
  const width = PAD * 2 + (Math.max(0, ...placed.map((p) => p.column)) + 1) * (NODE_W + COL_GAP) - COL_GAP;
  const columns = Math.max(0, ...placed.map((p) => p.column)) + 1;
  const columnOf = new Map(placed.map((p) => [p.id, p.column]));
  const height = PAD * 2 + (Math.max(0, ...placed.map((p) => p.row)) + 1) * (NODE_H + ROW_GAP) - ROW_GAP;

  const near = new Set<string>(picked ? [picked] : []);
  if (picked) {
    for (const e of edges) {
      if (e.from === picked) near.add(e.to);
      if (e.to === picked) near.add(e.from);
    }
  }

  // What was chosen from a list or a search may be anywhere in a large drawing.
  const spot = picked ? at.get(picked) : undefined;
  const spotX = spot?.x;
  const spotY = spot?.y;
  useEffect(() => {
    const el = pane.current;
    if (!el || spotX === undefined || spotY === undefined) return;
    el.scrollTo({
      left: Math.max(0, spotX + NODE_W / 2 - el.clientWidth / 2),
      top: Math.max(0, spotY + NODE_H / 2 - el.clientHeight / 2),
    });
  }, [picked, spotX, spotY]);

  return (
    <div className="cg-scroll" role="group" aria-label={label} ref={pane}>
      <svg width={width} height={height} className="cg-svg">
        {edges.map((e) => {
          const a = at.get(e.from);
          const b = at.get(e.to);
          if (!a || !b) return null;
          const mine = picked !== null && (e.from === picked || e.to === picked);
          // Left edge of the dependent to the right edge of what it depends on.
          // An edge running the other way is one that closes a cycle.
          const x1 = a.x;
          const x2 = b.x + NODE_W;
          const y1 = a.y + NODE_H / 2;
          const y2 = b.y + NODE_H / 2;
          const bend = Math.max(30, Math.abs(x1 - x2) / 2);
          return (
            <path
              key={`${e.from}>${e.to}`}
              d={`M${x1},${y1} C${x1 - bend},${y1} ${x2 + bend},${y2} ${x2},${y2}`}
              style={tone(columnOf.get(e.to) ?? 0, columns)}
              className={`cg-edge${whole ? " lit" : picked ? (mine ? " lit" : " dim") : ""}${
                mine && e.to === picked ? " into" : ""
              }`}
            />
          );
        })}
        {placed.map((p) => {
          const n = byId.get(p.id)!;
          const { x, y } = at.get(p.id)!;
          return (
            <g
              key={p.id}
              className={`cg-node${p.id === picked ? " on" : ""}${
                picked && !whole && !near.has(p.id) ? " dim" : ""
              }`}
              transform={`translate(${x},${y})`}
              style={tone(p.column, columns)}
              role="button"
              tabIndex={0}
              aria-label={n.hint ? `${n.label}, ${n.hint}` : n.label}
              aria-pressed={p.id === picked}
              onClick={() => onPick(p.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onPick(p.id);
                }
              }}
            >
              <title>{n.hint ? `${n.hint}/${n.label}` : n.label}</title>
              <rect width={NODE_W} height={NODE_H} />
              <rect className="cg-tag" width={5} height={NODE_H} />
              <text x={12} y={16}>
                {/* The end of a name is the part that tells two apart. */}
                {n.label.length > 27 ? `…${n.label.slice(-26)}` : n.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function FileLinks({
  title,
  paths,
  onPick,
}: {
  title: string;
  paths: string[];
  onPick: (p: string) => void;
}) {
  return (
    <section className="cg-links">
      <h3>
        {title} <span className="mono">{paths.length}</span>
      </h3>
      {paths.length === 0 ? (
        <p className="cg-dim">None found.</p>
      ) : (
        <ul>
          {paths.map((p) => (
            <li key={p}>
              <button onClick={() => onPick(p)} title={p}>
                {p}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const TRUST: Record<CodeFile["precision"], string> = {
  parsed: "Read with Python's parser. Calls on objects, like engine.run(), are not followed.",
  pattern: "Found by pattern, so a link here can be missing or wrong.",
  files: "Imports only. Functions are not read for this language.",
};

/** A repository's dependencies, by file, inside one file, and along one function's path. */
export function CodeGraphView({ slug, graph }: { slug: string; graph: CodeGraph | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<string | null>(null);
  const [symbol, setSymbol] = useState<string | null>(null);
  const [area, setArea] = useState("");
  const [find, setFind] = useState("");

  const build = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/books/${slug}/graph`, { method: "POST" });
      const d = (await r.json()) as { error?: string };
      if (d.error) setError(d.error);
      else router.refresh();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const areas = useMemo(
    () => [...new Set((graph?.files ?? []).map((f) => f.path.split("/")[0]).filter((a) => a))].sort(),
    [graph],
  );

  // Files with no link at all are listed rather than drawn: a tall column of
  // disconnected boxes would push the graph off the screen.
  const { nodes, edges, loose } = useMemo(() => {
    const files = (graph?.files ?? []).filter((f) => !area || f.path.startsWith(`${area}/`));
    const ids = new Set(files.map((f) => f.path));
    const kept = (graph?.file_edges ?? []).filter((e) => ids.has(e.from) && ids.has(e.to));
    const linked = new Set(kept.flatMap((e) => [e.from, e.to]));
    const shown = files.filter((f) => linked.has(f.path));
    const labels = fileLabels(shown.map((f) => f.path));
    return {
      nodes: shown.map((f) => ({ id: f.path, label: labels.get(f.path)!, hint: folder(f.path) })),
      edges: kept,
      loose: files.filter((f) => !linked.has(f.path)).map((f) => f.path),
    };
  }, [graph, area]);

  const chosen = graph?.files.find((f) => f.path === file) ?? null;

  const inside = useMemo(() => {
    if (!chosen) return null;
    const own = (graph?.symbol_edges ?? []).filter(
      (e) => fileOf(e.from) === chosen.path && fileOf(e.to) === chosen.path,
    );
    const ids = new Set([
      ...chosen.symbols.map((s) => `${chosen.path}::${s.name}`),
      ...own.flatMap((e) => [e.from, e.to]),
    ]);
    return {
      nodes: [...ids].map((id) => ({ id, label: nameOf(id) })),
      edges: own,
    };
  }, [chosen, graph]);

  const trace = useMemo(() => {
    if (!symbol || !graph) return null;
    const p = pathThrough(symbol, graph.symbol_edges);
    return {
      cut: p.cut,
      edges: p.edges,
      nodes: p.ids.map((id) => ({ id, label: pathLabel(id) })),
    };
  }, [symbol, graph]);

  const pickFile = (p: string) => {
    setFile(p === file ? null : p);
    setSymbol(null);
  };
  const openFile = (p: string) => {
    setFile(p);
    setSymbol(null);
  };
  const pickSymbol = (id: string) => {
    setSymbol(id === symbol ? null : id);
    if (id !== symbol) setFile(fileOf(id));
  };

  const search = () => {
    const q = find.trim().toLowerCase();
    if (!q || !graph) return;
    const hit = graph.files.find((f) => f.path.toLowerCase().includes(q));
    if (hit) {
      setArea("");
      openFile(hit.path);
      setError(null);
      return;
    }
    const inFile = graph.files.find((f) => f.symbols.some((s) => s.name.toLowerCase().includes(q)));
    if (!inFile) {
      setError(`Nothing in this repository is called "${find.trim()}".`);
      return;
    }
    setError(null);
    setArea("");
    setFile(inFile.path);
    const s = inFile.symbols.find((x) => x.name.toLowerCase().includes(q))!;
    setSymbol(`${inFile.path}::${s.name}`);
  };

  if (!graph) {
    return (
      <div className="cg">
        <div className="cg-empty">
          <h1>No graph yet</h1>
          <p>
            This reads every source file in the repository and works out what depends on what, by
            file and by function. Nothing in the repository is run, and no model is called, so it
            costs nothing.
          </p>
          <button className="tap sgb-go" disabled={busy} aria-busy={busy} onClick={() => void build()}>
            {busy ? "Reading the repository…" : "Build the graph"}
          </button>
          {error && (
            <p className="cg-warn" role="alert">
              {error}
            </p>
          )}
        </div>
      </div>
    );
  }

  const s = graph.summary;
  const uses = chosen
    ? graph.file_edges.filter((e) => e.from === chosen.path).map((e) => e.to)
    : [];
  const usedBy = chosen
    ? graph.file_edges.filter((e) => e.to === chosen.path).map((e) => e.from)
    : [];

  return (
    <div className="cg">
      <header className="cg-head">
        <p className="cg-count">
          <b>{s.files}</b> files, <b>{s.file_edges}</b> dependencies
          <span className="mono cg-dim">
            {s.symbols} functions and classes, {s.symbol_edges} links between them
          </span>
        </p>
        <div className="cg-tools">
          {areas.length > 1 && (
            <label className="sgb-model">
              <span>Folder</span>
              <select className="tap" value={area} onChange={(e) => setArea(e.target.value)}>
                <option value="">All</option>
                {areas.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </label>
          )}
          <input
            className="cg-find"
            type="search"
            aria-label="Find a file or function"
            placeholder="Find a file or function"
            value={find}
            onChange={(e) => setFind(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") search();
            }}
          />
          <button className="tap" disabled={busy} aria-busy={busy} onClick={() => void build()}>
            {busy ? "Reading…" : "Build again"}
          </button>
        </div>
        <p className="cg-note">
          Built {graph.made}
          {graph.commit ? ` at ${graph.commit}` : ""}. {s.tests_excluded} test files left out.
          {s.by_precision.pattern > 0 &&
            ` ${s.by_precision.pattern} files read by pattern, so their links are approximate.`}
          {s.by_precision.files > 0 && ` ${s.by_precision.files} files show imports only.`}
        </p>
        {error && (
          <p className="cg-warn" role="alert">
            {error}
          </p>
        )}
        {graph.cycles.length > 0 && (
          <details className="cg-cycles">
            <summary>
              {graph.cycles.length} {graph.cycles.length === 1 ? "group" : "groups"} of files depend
              on each other
            </summary>
            {graph.cycles.map((c) => (
              <p key={c.join()}>
                {c.map((p, i) => (
                  <span key={p}>
                    {i > 0 && ", "}
                    <button className="cg-link" onClick={() => openFile(p)} title={p}>
                      {base(p)}
                    </button>
                  </span>
                ))}
              </p>
            ))}
          </details>
        )}
      </header>

      <section className="cg-main">
        <p className="cg-legend">
          <span>Foundations on the left</span>
          <span>What depends on them on the right</span>
        </p>
        {nodes.length ? (
          <Columns
            nodes={nodes}
            edges={edges}
            picked={file}
            onPick={pickFile}
            label="Files and what they depend on"
          />
        ) : (
          <p className="cg-dim">No files here depend on each other.</p>
        )}
        {loose.length > 0 && (
          <details className="cg-loose">
            <summary>{loose.length} files with no links to other files</summary>
            <ul>
              {loose.map((p) => (
                <li key={p}>
                  <button className="cg-link" onClick={() => openFile(p)}>
                    {p}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      {chosen ? (
        <section className="cg-detail">
          <header>
            <h2 className="mono">{chosen.path}</h2>
            <p className="cg-dim">
              {chosen.lines.toLocaleString()} lines. {TRUST[chosen.precision]}
              {chosen.error && ` It could not be parsed: ${chosen.error}`}
            </p>
          </header>
          <div className="cg-pair">
            <FileLinks title="Depends on" paths={uses} onPick={openFile} />
            <FileLinks title="Used by" paths={usedBy} onPick={openFile} />
          </div>

          {inside && inside.nodes.length > 0 && (
            <>
              <h3 className="cg-sub">Inside this file</h3>
              <p className="cg-dim">Choose a function to follow its path across files.</p>
              <Columns
                nodes={inside.nodes}
                edges={inside.edges}
                picked={symbol}
                onPick={pickSymbol}
                label={`Functions in ${chosen.path}`}
              />
            </>
          )}

          {trace && symbol && (
            <>
              <h3 className="cg-sub">
                The path through <span className="mono">{nameOf(symbol)}</span>
              </h3>
              <p className="cg-dim">
                What it reaches and what reaches it, up to four steps each way, across files.
                {trace.cut && " Cut off at 60 functions, so there is more than this."}
              </p>
              {trace.nodes.length > 1 ? (
                <Columns
                  nodes={trace.nodes}
                  edges={trace.edges}
                  picked={symbol}
                  onPick={pickSymbol}
                  label={`The code path through ${nameOf(symbol)}`}
                  whole
                />
              ) : (
                <p className="cg-dim">No links were found for this one.</p>
              )}
            </>
          )}
        </section>
      ) : (
        <p className="cg-hint">Choose a file to see what is inside it and what it connects to.</p>
      )}
    </div>
  );
}
