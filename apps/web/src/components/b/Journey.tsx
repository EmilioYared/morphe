/**
 * The whole journey on one sheet: a row for each main phase, in the order it starts. Across a row,
 * the phase's name, its bar on a timeline of months (filled with its progress, its milestones as
 * diamonds under it), then a column for each side track holding what is read beside that phase.
 * Every name is whole (the part before a subtitle; the full title on hover), and wraps rather than
 * being cut. Every mark links to its place on the page or into the engine. Drawn on the server, no
 * script; the stationery's layout is `stage-roadmap.css`.
 */
import type { CSSProperties } from "react";

import { type Roadmap, type Woven } from "@/lib/roadmap";

const MONTHS = 24;

/** A title up to its subtitle: never cut mid-word; the whole title goes on hover. */
const head = (title: string) => title.split(/[:(]| — /)[0].trim();
const pct = (m: number) => `${(Math.min(MONTHS, Math.max(0, m)) / MONTHS) * 100}%`;

export function Journey({ map, woven, hrefs, frac, ticked, held }: {
  map: Roadmap;
  woven: Woven[];
  /** Where each resource leads: its room in the engine, or the intake page. */
  hrefs: Record<string, string>;
  /** Each phase's progress, 0 to 1. */
  frac: Record<string, number>;
  /** The milestones ticked. */
  ticked: string[];
  /** The resources already in the library. */
  held: string[];
}) {
  const done = new Set(ticked);
  const have = new Set(held);
  const [main, ...sides] = map.tracks;
  const ticks = Array.from({ length: MONTHS / 3 + 1 }, (_, k) => k * 3);
  const style = { ["--sides" as string]: sides.length } as CSSProperties;

  return (
    <figure className="fb-jr rmj" aria-label="The whole journey: each main phase on a timeline, with what is read beside it">
      <p className="rmj-key" aria-label="Key">
        <span><i className="rmj-k-bar"><i /></i>a phase over its months, filled as done</span>
        <span><i className="rmj-dia" />a milestone</span>
        <span><i className="rmj-dia done" />ticked</span>
        <span><i className="rmj-pill core rmj-k-pill">core</i><i className="rmj-pill rmj-k-pill">companion</i>beside the phase</span>
        <span><b className="rmj-held">✓</b>in your library</span>
      </p>
      <div className="rmj-grid" style={style}>
        <div className="rmj-row rmj-headrow">
          <div className="rmj-name rmj-th">
            <b>Main track</b>
            <span>{main.share.replace(/^about /, "")}</span>
          </div>
          <div className="rmj-time rmj-th" aria-hidden="true">
            <span className="rmj-track">
              <span className="rmj-unit">months</span>
              {ticks.map((m) => (
                <span key={m} className="rmj-tick" style={{ left: pct(m) }}>
                  {m}
                </span>
              ))}
            </span>
          </div>
          {sides.map((t) => (
            <div key={t.id} className={`rmj-cell rmj-th trk-${t.id}`}>
              <b>{head(t.title.replace(/^Side track: /, ""))}</b>
              <span>{t.share.replace(/^about /, "").replace(/, off the critical path$/, "")}</span>
            </div>
          ))}
        </div>

        {woven.map((w, i) => {
          const p = w.phase;
          const f = frac[p.id] ?? 0;
          const s = p.start ?? 0;
          const e = p.end ?? MONTHS;
          const got = p.milestones.filter((m) => done.has(m.id)).length;
          return (
            <div key={p.id} className="rmj-row">
              <a className="rmj-name" href={`#rm-${p.id}`} title={p.title}>
                <span className="rmj-n">{String(i + 1).padStart(2, "0")}</span>
                <span className="rmj-pt">
                  <b>{head(p.title)}</b>
                  <span>
                    months {s}–{e} · {Math.round(f * 100)}%
                  </span>
                </span>
              </a>
              <div className="rmj-time">
                <span className="rmj-track">
                  <a className="rmj-bar" href={`#rm-${p.id}`} style={{ left: pct(s), width: `calc(${pct(e)} - ${pct(s)})` }}
                    aria-label={`${p.title}: months ${s} to ${e}, ${Math.round(f * 100)}% done`}>
                    <i style={{ width: `${Math.round(f * 100)}%` }} />
                  </a>
                  <span className="rmj-dias" style={{ left: pct(s) }} title={`${got} of ${p.milestones.length} milestones ticked`}>
                    {p.milestones.map((m) => (
                      <a key={m.id} href={`#rm-item-${m.id}`} className={`rmj-dia${done.has(m.id) ? " done" : ""}`} title={m.title}
                        aria-label={`milestone: ${m.title}${done.has(m.id) ? " (ticked)" : ""}`} />
                    ))}
                    <span className="rmj-ms">
                      {got}/{p.milestones.length}
                    </span>
                  </span>
                </span>
              </div>
              {sides.map((t) => {
                const items = w.side.filter((x) => x.track.id === t.id).map((x) => x.item);
                const ms = w.sideMilestones.filter((x) => x.track.id === t.id).map((x) => x.milestone);
                return (
                  <div key={t.id} className={`rmj-cell trk-${t.id}`} data-track={head(t.title.replace(/^Side track: /, ""))}>
                    {items.length + ms.length > 0 && (
                      <ul className="rmj-pills">
                        {items.map((r) => (
                          <li key={r.id}>
                            <a className={`rmj-pill${r.role === "core" ? " core" : ""}`} href={hrefs[r.id] ?? `#rm-item-${r.id}`}
                              title={`${r.title} · ${r.by} · ${r.role}, ${r.hours} h${have.has(r.id) ? " · in your library" : ""}`}>
                              {head(r.title)}
                              {have.has(r.id) && <b className="rmj-held"> ✓</b>}
                            </a>
                          </li>
                        ))}
                        {ms.map((m) => (
                          <li key={m.id}>
                            <a className="rmj-pill ms" href={`#rm-item-${m.id}`} title={`milestone: ${m.title}`}>
                              <i className={`rmj-dia${done.has(m.id) ? " done" : ""}`} />
                              {m.title}
                            </a>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </figure>
  );
}
