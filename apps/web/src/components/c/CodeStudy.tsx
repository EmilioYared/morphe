"use client";

/**
 * A codestudy run's answer in the sandbox (`sandbox_tasks/codestudy.py`): a repository taught as its
 * core abstractions. The summary; the abstractions drawn with the relationships between them, a
 * relationship the dependency graph backs said as such and one it does not marked "not in the
 * graph"; each abstraction's files, and the files skipped; then the chapters in their order, each
 * rendered as the tutor's turns are, its diagrams drawn, with how much of its code is the
 * repository's as written. Two runs compared are looked at one at a time, A or B.
 */
import { useEffect, useMemo, useState } from "react";

import { Picture } from "@/components/b/Story";
import { elkLayout, routePath, type ElkPlaced } from "@/lib/elklayout";
import { renderParts } from "@/lib/renderparts";
import type { Scene, Visual } from "@/lib/storytypes";

interface Abstraction {
  name: string;
  description: string;
  files: number[];
}
interface Relationship {
  from: number;
  to: number;
  label: string;
  grounded: boolean;
  evidence: string[];
}
interface Chapter {
  abstraction: number;
  name: string;
  markdown: string;
  code_blocks: number;
  verbatim: number;
}
export interface StudyAnswer {
  variant: string;
  summary: string;
  abstractions: Abstraction[];
  skipped: { file: number; why: string }[];
  coverage: { placed: number; skipped: number; missing: number; twice: number; share: number };
  relationships: Relationship[];
  order: number[];
  chapters: Chapter[];
  problems: string[];
  cost_usd: number;
}

const scene = (visual: Visual): Scene => ({
  id: "d",
  beat: "insight",
  title: "",
  narration: [""],
  visual,
  predict: null,
  ideas: [],
  background: false,
  ungrounded: false,
});

/** A chapter's Markdown cut where its ```diagram blocks are: text to render, diagrams to draw. */
function parts(md: string): ({ text: string } | { diagram: Visual })[] {
  const out: ({ text: string } | { diagram: Visual })[] = [];
  const re = /```diagram\n([\s\S]*?)```/g;
  let at = 0;
  for (const m of md.matchAll(re)) {
    out.push({ text: md.slice(at, m.index) });
    try {
      const d = JSON.parse(m[1]) as { nodes?: unknown[]; edges?: unknown[]; direction?: string };
      if (Array.isArray(d.nodes) && d.nodes.length)
        out.push({ diagram: { kind: "diagram", nodes: d.nodes as never, edges: (d.edges ?? []) as never, direction: d.direction === "down" ? "down" : "right" } });
      else out.push({ text: "*(a diagram that could not be read)*" });
    } catch {
      out.push({ text: "*(a diagram that could not be read)*" });
    }
    at = (m.index ?? 0) + m[0].length;
  }
  out.push({ text: md.slice(at) });
  return out.filter((p) => !("text" in p) || p.text.trim());
}

function ChapterView({ c, n, open, onToggle }: { c: Chapter; n: number; open: boolean; onToggle: () => void }) {
  const ps = useMemo(() => parts(c.markdown), [c.markdown]);
  const [html, setHtml] = useState<string[] | null>(null);
  useEffect(() => {
    if (!open || html) return;
    const texts = ps.flatMap((p) => ("text" in p ? [p.text] : []));
    renderParts("", texts)
      .then(setHtml)
      .catch(() => setHtml(texts.map((t) => `<pre>${t.replace(/</g, "&lt;")}</pre>`)));
  }, [open, html, ps]);
  let k = 0;
  return (
    <section className={`cs-chapter${open ? " open" : ""}`}>
      <button type="button" className="cs-chapter-head" onClick={onToggle} aria-expanded={open}>
        <span>
          {n}. {c.name}
        </span>
        <small>{c.code_blocks ? `code as written: ${c.verbatim} of ${c.code_blocks} blocks` : "no code blocks"}</small>
      </button>
      {open && (
        <div className="cs-chapter-body">
          {!html ? (
            <p className="sb-about">Rendering…</p>
          ) : (
            ps.map((p, i) =>
              "text" in p ? (
                <div key={i} className="cs-md" dangerouslySetInnerHTML={{ __html: html[k++] ?? "" }} />
              ) : (
                <div key={i} className="cs-diagram">
                  <Picture slug="" scene={scene(p.diagram)} said={0} />
                </div>
              ),
            )
          )}
        </div>
      )}
    </section>
  );
}

const BOX_W = 168;
const BOX_H = 46;

/** The abstractions and their relationships, laid out by ELK so arrows route around the boxes. An
 *  arrow the dependency graph backs is solid; one it does not is dashed. */
function Overview({ a }: { a: StudyAnswer }) {
  const [placed, setPlaced] = useState<ElkPlaced | null>(null);
  useEffect(() => {
    let live = true;
    elkLayout(
      a.abstractions.map((_, k) => ({ id: `a${k}`, width: BOX_W, height: BOX_H })),
      a.relationships.map((r, i) => ({ id: `r${i}`, from: `a${r.from}`, to: `a${r.to}`, label: { width: Math.min(150, 8 + r.label.length * 6.2), height: 14 } })),
      { "elk.direction": "DOWN", "elk.spacing.nodeNode": "28", "elk.layered.spacing.nodeNodeBetweenLayers": "56" },
    )
      .then((p) => live && setPlaced(p))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [a]);
  if (!placed) return <p className="sb-about">Laying out…</p>;
  return (
    <svg className="cs-graph" viewBox={`-6 -6 ${placed.width + 12} ${placed.height + 12}`} style={{ maxWidth: placed.width + 12 }} role="img"
      aria-label={`${a.abstractions.length} abstractions and ${a.relationships.length} relationships`}>
      <defs>
        <marker id="cs-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0,0 L10,5 L0,10 z" className="cs-head" />
        </marker>
      </defs>
      {a.relationships.map((r, i) => {
        const e = placed.edges.get(`r${i}`);
        if (!e) return null;
        return (
          <g key={i} className={`cs-edge${r.grounded ? "" : " asserted"}`}>
            <title>{[`${a.abstractions[r.from]?.name} → ${a.abstractions[r.to]?.name}: ${r.label}`, ...(r.grounded ? r.evidence : ["not found in the dependency graph"])].join("\n")}</title>
            <path d={routePath(e.points)} markerEnd="url(#cs-head)" />
            {e.label && (
              <text x={e.label.x} y={e.label.y + 4} textAnchor="middle">
                {r.label.length > 24 ? `${r.label.slice(0, 23)}…` : r.label}
              </text>
            )}
          </g>
        );
      })}
      {a.abstractions.map((x, k) => {
        const n = placed.nodes.get(`a${k}`);
        if (!n) return null;
        return (
          <g key={k} className="cs-node" transform={`translate(${n.x},${n.y})`}>
            <rect width={BOX_W} height={BOX_H} />
            <foreignObject width={BOX_W} height={BOX_H}>
              <div className="cs-node-label">{x.name}</div>
            </foreignObject>
          </g>
        );
      })}
    </svg>
  );
}

function Study({ a, files }: { a: StudyAnswer; files: string[] }) {
  const [open, setOpen] = useState<number | null>(0);
  const grounded = a.relationships.filter((r) => r.grounded).length;
  return (
    <div className="cs">
      <p className="cs-facts">
        {a.abstractions.length} abstractions · files placed {a.coverage.placed}, skipped {a.coverage.skipped}, left out {a.coverage.missing}
        {a.relationships.length ? ` · ${grounded} of ${a.relationships.length} relationships backed by the graph` : ""} ·{" "}
        {a.cost_usd ? `$${a.cost_usd.toFixed(2)}` : "no model asked"}
      </p>
      {a.summary && <p className="cs-summary">{a.summary}</p>}
      {a.abstractions.length > 1 && a.relationships.length > 0 && (
        <div className="cs-overview">
          <Overview a={a} />
          <p className="sb-about">Solid: the dependency graph finds an import or a call between the two. Dashed: it does not. Hover an arrow for the evidence.</p>
        </div>
      )}
      <ol className="cs-abstractions">
        {a.order.map((k) => {
          const x = a.abstractions[k];
          if (!x) return null;
          return (
            <li key={k}>
              <b>{x.name}</b>
              <p>{x.description}</p>
              <p className="cs-files">{x.files.map((i) => files[i] ?? `#${i}`).join(" · ") || "no files"}</p>
            </li>
          );
        })}
      </ol>
      {a.skipped.length > 0 && (
        <details className="cs-skipped">
          <summary>{a.skipped.length} files skipped</summary>
          <ul>
            {a.skipped.map((s) => (
              <li key={s.file}>
                {files[s.file] ?? `#${s.file}`} <span className="sb-about">{s.why}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {a.relationships.some((r) => !r.grounded) && (
        <details className="cs-skipped">
          <summary>relationships the graph does not show</summary>
          <ul>
            {a.relationships
              .filter((r) => !r.grounded)
              .map((r, i) => (
                <li key={i}>
                  {a.abstractions[r.from]?.name} → {a.abstractions[r.to]?.name}: {r.label}
                </li>
              ))}
          </ul>
        </details>
      )}
      {a.chapters.length > 0 && (
        <div className="cs-chapters">
          <h4>The tutorial</h4>
          {a.chapters.map((c, i) => (
            <ChapterView key={i} c={c} n={i + 1} open={open === i} onToggle={() => setOpen(open === i ? null : i)} />
          ))}
        </div>
      )}
      {a.problems.length > 0 && (
        <details className="cs-skipped">
          <summary>{a.problems.length} problems found while checking</summary>
          <ul>
            {a.problems.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function CodeStudyView({ runs, files }: { runs: { label: string; answer: StudyAnswer | null }[]; files: string[] }) {
  const [at, setAt] = useState(0);
  const r = runs[Math.min(at, runs.length - 1)];
  return (
    <div className="cs-wrap">
      {runs.length > 1 && (
        <div className="cs-tabs" role="tablist">
          {runs.map((x, i) => (
            <button key={i} type="button" role="tab" aria-selected={i === at} className={i === at ? "on" : ""} onClick={() => setAt(i)}>
              {x.label}
            </button>
          ))}
        </div>
      )}
      {r.answer ? <Study key={at} a={r.answer} files={files} /> : <p className="sb-about">No usable answer.</p>}
    </div>
  );
}
