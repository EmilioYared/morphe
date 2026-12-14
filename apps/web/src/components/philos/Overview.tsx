"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import type { NotesRecord } from "@/lib/notes";

export interface PocUnit {
  id: string;
  title: string;
  words: number;
  ended: boolean;
  notes: number;
}

const KIND_COLOUR: Record<string, string> = {
  concept: "var(--f-yellow)",
  method: "var(--f-green)",
  fact: "var(--f-cyan)",
  term: "var(--f-violet)",
  example: "var(--f-orange)",
  caution: "var(--f-red)",
  question: "var(--f-pink)",
};

type Pick = { kind: "unit"; id: string } | { kind: "note"; id: string } | null;

/** A source at a glance: its units as cells, what it taught as a tree, and an inspector. */
export function Overview({ slug, units, records }: { slug: string; units: PocUnit[]; records: NotesRecord[] }) {
  const [pick, setPick] = useState<Pick>(null);
  const [hover, setHover] = useState<string | null>(null);

  const notes = useMemo(() => records.flatMap((r) => r.notes.map((n) => ({ ...n, unit: r.unit }))), [records]);
  const tree = useMemo(() => layoutTree(notes), [notes]);
  const byId = useMemo(() => new Map(notes.map((n) => [n.id, n])), [notes]);
  const builtOnBy = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const n of notes) for (const b of n.builds_on) m.set(b, [...(m.get(b) ?? []), n.id]);
    return m;
  }, [notes]);

  const maxWords = Math.max(1, ...units.map((u) => u.words));
  const next = units.find((u) => !u.ended && !u.notes);
  const foundations = [...builtOnBy.entries()].filter(([id]) => byId.has(id)).map(([id, by]) => [id, by.length] as const).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const sat = units.filter((u) => u.ended).length;
  const noted = units.filter((u) => u.notes > 0).length;
  const lit = pick?.kind === "note" ? new Set([pick.id, ...(byId.get(pick.id)?.builds_on ?? []), ...(builtOnBy.get(pick.id) ?? [])]) : null;
  const litUnit = pick?.kind === "unit" ? pick.id : hover;

  return (
    <div className="fp fp-in-room">
      <main className="fp-main">
        <div className="fp-panels">
          {/* 102: the units, one cell each, sized by words */}
          <section className="fp-panel">
            <div className="fp-panel-head">
              <span className="fp-n">102</span> Units
              <span className="fp-panel-meta">{sat} sat · {noted} with notes</span>
            </div>
            <div className="fp-cells">
              {units.map((u, i) => (
                <button
                  key={u.id}
                  className={`fp-cell${u.notes ? " noted" : u.ended ? " sat" : ""}${litUnit === u.id ? " lit" : ""}`}
                  onMouseEnter={() => setHover(u.id)}
                  onMouseLeave={() => setHover(null)}
                  onClick={() => setPick({ kind: "unit", id: u.id })}
                  title={`${u.id} · ${u.title}`}
                >
                  <span className="fp-cell-n">{String(i + 1).padStart(2, "0")}</span>
                  <span className="fp-cell-t">{u.title}</span>
                  <span className="fp-cell-bar"><i style={{ width: `${(u.words / maxWords) * 100}%` }} /></span>
                  {u.notes > 0 && <span className="fp-cell-notes">{u.notes}</span>}
                </button>
              ))}
              {!units.length && <p className="fp-empty">Not cut into units yet.</p>}
            </div>
            <div className="fp-key">
              <span><i className="k-noted" />notes written</span>
              <span><i className="k-sat" />sat</span>
              <span><i className="k-open" />to learn</span>
            </div>
          </section>

          {/* 104: what it taught, as a tree; higher builds on more */}
          <section className="fp-panel fp-panel-tree">
            <div className="fp-panel-head">
              <span className="fp-n">104</span> Notes
              <span className="fp-panel-meta">higher = builds on more · {tree.edges.length} arrows</span>
            </div>
            {notes.length ? (
              <svg className="fp-tree" viewBox={`0 0 ${tree.w} ${tree.h}`} preserveAspectRatio="xMidYMid meet">
                <defs>
                  <marker id="fp-ah" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto">
                    <path d="M0 0L8 4L0 8z" fill="currentColor" />
                  </marker>
                </defs>
                {tree.edges.map((e) => {
                  const a = tree.at.get(e.from)!;
                  const b = tree.at.get(e.to)!;
                  const on = lit ? lit.has(e.from) && lit.has(e.to) : litUnit ? byId.get(e.from)?.unit === litUnit || byId.get(e.to)?.unit === litUnit : false;
                  return (
                    <path
                      key={e.from + e.to}
                      className={`fp-edge${on ? " on" : ""}${lit && !on ? " dim" : ""}`}
                      d={`M${a.x} ${a.y + 9} C${a.x} ${(a.y + b.y) / 2}, ${b.x} ${(a.y + b.y) / 2}, ${b.x} ${b.y - 11}`}
                      markerEnd="url(#fp-ah)"
                    />
                  );
                })}
                {notes.map((n) => {
                  const p = tree.at.get(n.id)!;
                  const on = lit?.has(n.id) || (!lit && litUnit === n.unit);
                  return (
                    <g
                      key={n.id}
                      className={`fp-node${on ? " on" : ""}${lit && !lit.has(n.id) ? " dim" : ""}${pick?.kind === "note" && pick.id === n.id ? " sel" : ""}`}
                      transform={`translate(${p.x} ${p.y})`}
                      onClick={() => setPick({ kind: "note", id: n.id })}
                    >
                      <rect x={-8} y={-8} width={16} height={16} style={{ fill: KIND_COLOUR[n.kind] ?? "var(--f-white)" }} />
                      <title>{n.title}</title>
                    </g>
                  );
                })}
                {tree.rule > 0 && (
                  <>
                    <line className="fp-rule" x1={0} x2={tree.w} y1={tree.rule} y2={tree.rule} />
                    <text className="fp-rule-t" x={4} y={tree.rule + 14}>NOT LINKED</text>
                  </>
                )}
              </svg>
            ) : (
              <p className="fp-empty">No notes yet: sit a unit, then save what it taught.</p>
            )}
            <div className="fp-key">
              {Object.entries(KIND_COLOUR).map(([k, c]) => (
                <span key={k}><i style={{ background: c }} />{k}</span>
              ))}
            </div>
          </section>
        </div>
      </main>

      {/* ── Inspector: whatever is picked, in full, without leaving the figure ────────── */}
      <aside className="fp-inspect">
        {pick?.kind === "note" && byId.get(pick.id) ? (
          <NoteCard id={pick.id} byId={byId} builtOnBy={builtOnBy} onPick={(id) => setPick({ kind: "note", id })} />
        ) : pick?.kind === "unit" ? (
          <UnitCard slug={slug} unit={units.find((u) => u.id === pick.id)!} notes={notes.filter((n) => n.unit === pick.id)} onPick={(id) => setPick({ kind: "note", id })} />
        ) : (
          <div className="fp-idle">
            <div className="fp-label">INSPECTOR</div>
            <p>Pick a unit cell or a note square. Everything about it opens here; the figure stays where it is.</p>
            {next && (
              <>
                <div className="fp-label">NEXT UP</div>
                <div className="fp-next">
                  <span className="fp-label">UNIT {next.id}</span>
                  <b>{next.title}</b>
                  <Link className="fp-btn fp-btn-go" href={`/books/${slug}?ch=tutor&unit=${encodeURIComponent(next.id)}`}>Sit it →</Link>
                </div>
              </>
            )}
            {foundations.length > 0 && (
              <>
                <div className="fp-label">FOUNDATIONS · most built on</div>
                {foundations.map(([id, k]) => (
                  <button key={id} className="fp-link" onClick={() => setPick({ kind: "note", id })}>
                    <i style={{ background: KIND_COLOUR[byId.get(id)!.kind] }} />
                    <span className="fp-link-t">{byId.get(id)!.title}</span>
                    <span className="fp-link-k">×{k}</span>
                  </button>
                ))}
              </>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}

type FullNote = NotesRecord["notes"][number] & { unit: string };

function NoteCard({ id, byId, builtOnBy, onPick }: { id: string; byId: Map<string, FullNote>; builtOnBy: Map<string, string[]>; onPick: (id: string) => void }) {
  const n = byId.get(id)!;
  const link = (ids: string[]) =>
    ids.filter((d) => byId.has(d)).map((d) => (
      <button key={d} className="fp-link" onClick={() => onPick(d)}>
        <i style={{ background: KIND_COLOUR[byId.get(d)!.kind] }} />
        {byId.get(d)!.title}
      </button>
    ));
  return (
    <div className="fp-card">
      <div className="fp-label" style={{ color: KIND_COLOUR[n.kind] }}>{n.kind.toUpperCase()} · {n.id}</div>
      <h2>{n.title}</h2>
      <p className="fp-idea">{n.idea}</p>
      <p>{n.explanation}</p>
      <blockquote>{n.quote.replace(/\*\*|__|`/g, "")}</blockquote>
      <div className="fp-label">BUILDS ON</div>
      {link(n.builds_on).length ? link(n.builds_on) : <p className="fp-dim">nothing: it stands on its own</p>}
      <div className="fp-label">BUILT ON BY</div>
      {link(builtOnBy.get(id) ?? []).length ? link(builtOnBy.get(id) ?? []) : <p className="fp-dim">nothing yet</p>}
    </div>
  );
}

function UnitCard({ slug, unit, notes, onPick }: { slug: string; unit: PocUnit; notes: FullNote[]; onPick: (id: string) => void }) {
  return (
    <div className="fp-card">
      <div className="fp-label">UNIT · {unit.id}</div>
      <h2>{unit.title}</h2>
      <dl className="fp-stats">
        <div><dt>words</dt><dd>{unit.words.toLocaleString()}</dd></div>
        <div><dt>sat</dt><dd style={{ color: unit.ended ? "var(--f-yellow)" : undefined }}>{unit.ended ? "yes" : "no"}</dd></div>
        <div><dt>notes</dt><dd style={{ color: unit.notes ? "var(--f-green)" : undefined }}>{unit.notes}</dd></div>
      </dl>
      <div className="fp-actions">
        <Link className="fp-btn" href={`/books/${slug}?ch=convert&unit=${encodeURIComponent(unit.id)}`}>Read</Link>
        <Link className="fp-btn fp-btn-go" href={`/books/${slug}?ch=tutor&unit=${encodeURIComponent(unit.id)}`}>{unit.ended ? "Sit again" : "Sit it"}</Link>
      </div>
      <div className="fp-label">WHAT IT TAUGHT</div>
      {notes.length ? notes.map((n) => (
        <button key={n.id} className="fp-link" onClick={() => onPick(n.id)}>
          <i style={{ background: KIND_COLOUR[n.kind] }} />
          {n.title}
        </button>
      )) : <p className="fp-dim">no notes yet</p>}
    </div>
  );
}

/** Top-down: a note's level is the longest path down what it builds on; leaves at the bottom. */
function layoutTree(notes: { id: string; builds_on: string[] }[]) {
  const ids = new Set(notes.map((n) => n.id));
  const deps = new Map(notes.map((n) => [n.id, n.builds_on.filter((b) => ids.has(b) && b !== n.id)]));
  const level = new Map<string, number>();
  const visit = (id: string, seen: Set<string>): number => {
    if (level.has(id)) return level.get(id)!;
    if (seen.has(id)) return 0;
    seen.add(id);
    const d = deps.get(id) ?? [];
    const l = d.length ? 1 + Math.max(...d.map((x) => visit(x, seen))) : 0;
    level.set(id, l);
    return l;
  };
  notes.forEach((n) => visit(n.id, new Set()));
  const linked = new Set<string>();
  const edges: { from: string; to: string }[] = [];
  for (const [id, d] of deps) for (const b of d) { edges.push({ from: id, to: b }); linked.add(id); linked.add(b); }
  const top = Math.max(0, ...[...linked].map((id) => level.get(id)!));
  // Rows as wide as a square-ish figure needs, so it fills its panel rather than a thin band.
  const per = Math.max(8, Math.min(22, Math.ceil(Math.sqrt(linked.size * 2.2))));
  const GX = 30;
  const GY = 52;
  const rows: string[][] = [];
  for (let l = top; l >= 0; l--) {
    const at = notes.filter((n) => linked.has(n.id) && level.get(n.id) === l).map((n) => n.id);
    // A level too wide for one row is split into rows of equal length, never a full row and a stray.
    const k = Math.ceil(at.length / per);
    const len = Math.ceil(at.length / Math.max(1, k));
    for (let i = 0; i < at.length; i += len) rows.push(at.slice(i, i + len));
  }
  const loose = notes.filter((n) => !linked.has(n.id)).map((n) => n.id);
  const width = Math.max(per, ...rows.map((r) => r.length)) * GX + GX;
  const at = new Map<string, { x: number; y: number }>();
  rows.forEach((r, ri) => r.forEach((id, i) => at.set(id, { x: (width - r.length * GX) / 2 + GX / 2 + i * GX, y: 24 + ri * GY })));
  let y = 24 + rows.length * GY;
  const rule = loose.length ? y - 14 : 0;
  y += 16;
  const cols = Math.floor(width / GX) - 1;
  loose.forEach((id, i) => at.set(id, { x: GX / 2 + (i % cols) * GX + GX / 2, y: y + Math.floor(i / cols) * 30 }));
  const h = y + Math.ceil(loose.length / Math.max(1, cols)) * 30 + 8;
  return { at, edges, w: width, h, rule };
}
