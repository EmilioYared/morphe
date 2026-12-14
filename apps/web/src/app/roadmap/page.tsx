import type { Metadata } from "next";
import Link from "next/link";

import { readFile } from "node:fs/promises";
import path from "node:path";

import { Journey } from "@/components/b/Journey";
import { NorthStar } from "@/components/n/NorthStar";
import { renderMarkdown } from "@/lib/render";
import { RoadmapOpen } from "@/components/b/RoadmapOpen";
import { RoadmapTick } from "@/components/b/RoadmapTick";
import { Strip } from "@/components/b/Strip";
import {
  engineHref, held, INTAKE, ROADMAP_FILE, intakeHref, readProgress, readRoadmap, standing, wanted, weave,
  type Held, type Milestone, type Progress, type Resource, type Standing, type Track,
} from "@/lib/roadmap";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Roadmap" };

/** Each objective keeps one of the tube's lights everywhere it is named. */
const LIGHT: Record<string, string> = {
  math: "var(--p-y)",
  independence: "var(--p-c)",
  depth: "var(--p-g)",
  credibility: "var(--p-m)",
  judgment: "var(--p-r)",
};
/** Each track keeps its own light: the main track yellow, structure green, mind cyan, building magenta. */
const TRACK: Record<string, string> = { ai: "var(--p-y)", structure: "var(--p-g)", mind: "var(--p-c)", build: "var(--p-m)" };

function Dots({ ids, names }: { ids: string[]; names: Record<string, string> }) {
  return (
    <span className="fb-rm-objdots" aria-label={`serves: ${ids.map((o) => names[o]).join(", ") || "you"}`}>
      {ids.map((o) => (
        <i key={o} title={names[o]} style={{ background: LIGHT[o] }} />
      ))}
    </span>
  );
}

function Item({ r, h, st, names, track }: { r: Resource; h?: Held; st?: Standing; names: Record<string, string>; track?: Track }) {
  return (
    <li id={`rm-item-${r.id}`} className={`fb-rm-item role-${r.role}${h ? " held" : ""}${track ? " side" : ""}`}
      style={track ? { ["--track" as string]: TRACK[track.id] } : undefined}>
      <div className="fb-rm-item-head">
        {track && <span className="fb-rm-tracktag">{track.title.replace(/^Side track: /, "").split(" (")[0]}</span>}
        <span className="fb-rm-kind">{r.kind}</span>
        <span className="fb-rm-title">{r.title}</span>
        <span className="fb-rm-by">{r.by}</span>
      </div>
      <div className="fb-rm-meta">
        <span className={`fb-rm-role ${r.role}`}>{r.role}</span>
        <span>{r.hours} h</span>
        <span>{r.free ? "free" : "to buy"}</span>
        <Dots ids={r.objectives} names={names} />
        {h && h.slug ? (
          <Link className={`fb-rm-state held lv${st?.level ?? 1}`} href={`/books/${h.slug}`}>
            {!st || st.level === 1
              ? "added · open in the engine →"
              : st.level === 2
                ? `studying · ${st.taught} of ${st.units} units · ${st.nodes} kept →`
                : `done ✓ · ${st.units} units · ${st.nodes} kept →`}
          </Link>
        ) : h ? (
          <span className="fb-rm-state held">in your library ({h.kind}) ✓</span>
        ) : (
          <span className="fb-rm-state">
            {r.url && (
              <a href={r.url} target="_blank" rel="noreferrer" className="fb-rm-orig">
                original ↗
              </a>
            )}
            <Link href={intakeHref(r)} className="fb-rm-add">
              add to the engine ({INTAKE[r.kind]}) →
            </Link>
          </span>
        )}
      </div>
      <p className="fb-rm-why">{r.why}</p>
      <p className="fb-rm-do">
        <b>do:</b> {r.do}
      </p>
    </li>
  );
}

function Check({ m, names, track, progress }: { m: Milestone; names: Record<string, string>; track?: Track; progress: Progress }) {
  const done = progress.milestones[m.id];
  return (
    <li id={`rm-item-${m.id}`} style={track ? { ["--track" as string]: TRACK[track.id] } : undefined}
      className={`${track ? "side" : ""}${done ? " done" : ""}`}>
      <RoadmapTick id={m.id} done={Boolean(done)} evidence={done?.evidence} title={m.title} />
      <div>
        {track && <span className="fb-rm-tracktag">{track.title.replace(/^Side track: /, "").split(" (")[0]}</span>}
        <b>{m.title}</b>
        <Dots ids={m.objectives} names={names} />
        <p>{m.check}</p>
      </div>
    </li>
  );
}

/** Channel 06: the roadmap. The goal and its objectives, the whole journey on one map, then each phase
 *  in the order it starts, with the side reading that runs beside it; every resource marked as already a
 *  source or still to be added, every phase closed by milestones that can be checked. */
export default async function RoadmapPage() {
  const map = await readRoadmap();
  const have = await held(map);
  const next = wanted(map, have, 3);
  const woven = weave(map);
  const progress = await readProgress();
  const st: Record<string, Standing> = Object.fromEntries(
    await Promise.all(Object.entries(have).map(async ([id, h]) => [id, await standing(h)] as const)),
  );
  // A phase's progress: its core and on-ramp resources' standing (none 0, added 1/3, studying 2/3,
  // done 1) and its milestones ticked, weighted equally.
  const frac = (p: (typeof woven)[number]["phase"]) => {
    const rs = p.items.filter((r) => r.role === "core" || r.role === "on-ramp");
    const res = rs.length ? rs.reduce((n, r) => n + (st[r.id]?.level ?? (have[r.id] ? 1 : 0)) / 3, 0) / rs.length : 0;
    const ms = p.milestones.length ? p.milestones.filter((m) => progress.milestones[m.id]).length / p.milestones.length : 0;
    return (res + ms) / 2;
  };
  const phaseFrac = Object.fromEntries(woven.map((w) => [w.phase.id, frac(w.phase)]));
  const hrefs = Object.fromEntries(map.tracks.flatMap((t) => t.phases.flatMap((p) => p.items)).map((r) => [r.id, engineHref(r, have[r.id])]));
  const all = map.tracks.flatMap((t) => t.phases.flatMap((p) => p.items));
  const names = Object.fromEntries(map.objectives.map((o) => [o.id, o.title]));
  const sides = map.tracks.slice(1);
  // The phase being walked opens; the others fold to one line each until asked for.
  const current = woven.find((w) => phaseFrac[w.phase.id] < 1)?.phase.id;

  // The North Star, written by the learner beside the roadmap's data; no star when the file is not there.
  const starText = await readFile(path.join(path.dirname(ROADMAP_FILE), "north-star.md"), "utf8").catch(() => null);
  const star = starText ? (await renderMarkdown(starText, "/api/none")).html : null;

  return (
    <main className="fb-page fb-chan fb-rm">
      <header className="fb-hero fb-hero-small fb-rm-hero">
        <div>
          <p className="fb-kicker">CH 06 · roadmap</p>
          <div className="fn-rm-titlerow">
            <h1 className="fb-title">roadmap</h1>
            {star ? <NorthStar html={star} /> : null}
          </div>
          {map.role && (
            <p className="fb-rm-roletitle">
              <span>toward</span> {map.role}
            </p>
          )}
          {map.motto && (
            <blockquote className="fb-rm-motto">
              <p>{map.motto}</p>
            </blockquote>
          )}
          <p className="fb-rm-goal">{map.goal}</p>
          <p className="fb-soft">{map.about}</p>
        </div>
        <ol className="fb-rm-objs" aria-label="The five objectives">
          {map.objectives.map((o) => (
            <li key={o.id} style={{ ["--light" as string]: LIGHT[o.id] }}>
              <span className="fb-rm-dot" aria-hidden="true" />
              <b>{o.title}</b>
              <span>{o.line}</span>
            </li>
          ))}
        </ol>
      </header>
      <Strip />

      <div className="fb-c fb-rm-body">
        <section aria-labelledby="rm-map">
          <h2 id="rm-map" className="fb-h">
            the whole journey
          </h2>
          <Journey map={map} woven={woven} hrefs={hrefs} frac={phaseFrac} ticked={Object.keys(progress.milestones)} held={Object.keys(have)} />
          <ul className="fb-rm-tracks">
            {map.tracks.map((t) => (
              <li key={t.id} style={{ ["--track" as string]: TRACK[t.id] }}>
                <b>{t.title.replace(/^Side track: /, "")}</b> <span className="fb-dim">· {t.share}</span>
                {t.id !== "ai" && <p>{t.phases[0].why}</p>}
              </li>
            ))}
          </ul>
        </section>

        <section className="fb-rm-next" aria-labelledby="rm-next">
          <h2 id="rm-next" className="fb-h">
            send me these next
          </h2>
          <p className="fb-dim">
            The core of the first phases not yet in your library: {all.filter((r) => have[r.id]).length} of {all.length} resources are sources
            already. Add one from <Link href="/new">a new source</Link>, or hand it to me.
          </p>
          <ul>
            {next.map((r) => (
              <li key={r.id}>
                <span className="fb-rm-kind">{r.kind}</span> {r.title} <span className="fb-dim">· {INTAKE[r.kind]}</span>
                {r.url && (
                  <a href={r.url} target="_blank" rel="noreferrer">
                    open ↗
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>

        <section className="fb-rm-track" aria-labelledby="rm-journey">
          <header className="fb-rm-track-head">
            <h2 id="rm-journey" className="fb-h">
              the journey, phase by phase
            </h2>
            <span className="fb-dim">the main track, with the side tracks woven in beside each phase</span>
            <RoadmapOpen scope="rm-phases" />
          </header>
          <ol className="fb-rm-phases" id="rm-phases">
            {woven.map(({ phase: p, side, sideMilestones }, pi) => {
              const pc = Math.round(phaseFrac[p.id] * 100);
              const ticks = p.milestones.filter((m) => progress.milestones[m.id]).length;
              return (
                <li key={p.id} className="fb-rm-phase">
                  <details id={`rm-${p.id}`} open={p.id === current}>
                    <summary className="fb-rm-sum">
                      <span className="fb-rm-rail" aria-hidden="true">
                        <span>{String(pi + 1).padStart(2, "0")}</span>
                      </span>
                      <span className="fb-rm-sumtext">
                        <span className="fb-rm-phase-title">{p.title}</span>
                        <span className="fb-rm-when">{p.when}</span>
                      </span>
                      <span className="fb-rm-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pc}
                        aria-label={`${p.title}: ${pc}% done`}>
                        <i style={{ width: `${pc}%` }} />
                        <span>
                          {pc}% · {ticks} of {p.milestones.length} milestones
                        </span>
                      </span>
                      <span className="fb-rm-counts">
                        {p.items.length} resources{side.length > 0 ? ` · ${side.length} beside` : ""}
                      </span>
                    </summary>
                    <div className="fb-rm-phase-body">
                      <p className="fb-soft">{p.why}</p>
                      <ul className="fb-rm-items">
                        {p.items.map((r) => (
                          <Item key={r.id} r={r} h={have[r.id]} st={st[r.id]} names={names} />
                        ))}
                      </ul>

                      {side.length > 0 && (
                        <div className="fb-rm-beside">
                          <p className="fb-kicker">alongside · {sides.filter((t) => side.some((s) => s.track.id === t.id)).map((t) => t.title.replace(/^Side track: /, "").split(" (")[0]).join(" · ")}</p>
                          <ul className="fb-rm-items">
                            {side.map(({ track, item }) => (
                              <Item key={item.id} r={item} h={have[item.id]} st={st[item.id]} names={names} track={track} />
                            ))}
                          </ul>
                        </div>
                      )}

                      <div className="fb-rm-ms">
                        <p className="fb-kicker">milestones · how this phase is checked</p>
                        <ul>
                          {p.milestones.map((m) => (
                            <Check key={m.id} m={m} names={names} progress={progress} />
                          ))}
                          {sideMilestones.map(({ track, milestone }) => (
                            <Check key={milestone.id} m={milestone} names={names} track={track} progress={progress} />
                          ))}
                        </ul>
                      </div>
                    </div>
                  </details>
                </li>
              );
            })}
          </ol>
        </section>

        <section className="fb-rm-principles" aria-labelledby="rm-principles">
          <h2 id="rm-principles" className="fb-h">
            how to walk it
          </h2>
          <ol>
            {map.principles.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ol>
          <p className="fb-dim">Made {map.made}. The roadmap is data (packages/roadmap/roadmap.json): change it as you change.</p>
        </section>
      </div>
    </main>
  );
}
