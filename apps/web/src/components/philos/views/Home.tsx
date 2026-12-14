import Link from "next/link";

import { STAGE_COLOUR } from "@/components/philos/colours";
import { Today } from "@/components/Today";
import { homeData, type HomeSource } from "@/lib/philos";

const STAGES = [
  { n: 101, name: "Convert", line: "readable text" },
  { n: 102, name: "Prepare", line: "cut into units" },
  { n: 103, name: "Tutor", line: "taught, unit by unit" },
  { n: 104, name: "Notes", line: "what was learnt, kept" },
];

const ago = (ms: number) => {
  const d = Math.floor((Date.now() - ms) / 86_400_000);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : d < 30 ? `${d} days ago` : `${Math.floor(d / 30)} mo ago`;
};

/** Home, on one screen: where every source stands, what to pick up, cards due, and the day's list. */
/** Philos's home (the route `app/page.tsx` draws it when Philos is chosen). */
export async function PhilosHome() {
  // Totals over every source; rows for only the few worth picking up, whatever the library's size.
  const { total, reached, started, recent, ready, due, cards, notes } = await homeData();

  return (
    <main className="ph-home">
      <section className="ph-panel ph-home-flow" aria-label="Where every source stands">
        <div className="ph-panel-head"><span className="ph-n">FIG. 1</span> Where every source stands</div>
        <div className="ph-funnel">
          {STAGES.map((st, i) => (
            <div key={st.n} className="ph-funnel-st" style={{ "--c": STAGE_COLOUR[i] } as React.CSSProperties}>
              <span className="ph-funnel-n">{st.n}</span>
              <b>{st.name}</b>
              <span className="ph-funnel-count">{reached[i].toLocaleString()}<small>/{total.toLocaleString()}</small></span>
              <span className="ph-funnel-bar"><i style={{ width: `${(reached[i] / Math.max(1, total)) * 100}%` }} /></span>
              <span className="ph-funnel-line">{st.line}</span>
              {i < STAGES.length - 1 && <span className="ph-arrow" aria-hidden>→</span>}
            </div>
          ))}
        </div>
      </section>

      <section className="ph-panel ph-home-cards" aria-label="Cards">
        <div className="ph-panel-head"><span className="ph-n">105</span> Review</div>
        <Link href="/cards" className="ph-due">
          <span className="ph-due-n" style={{ color: due ? "var(--ph-orange)" : undefined }}>{due}</span>
          <span>
            <b>{due === 1 ? "card is" : "cards are"} due</b>
            <small>of {cards} · asked again before you forget</small>
          </span>
          <span className="ph-go">{due ? "Review →" : "Look →"}</span>
        </Link>
        <Link href="/graph" className="ph-due">
          <span className="ph-due-n" style={{ color: "var(--ph-green)" }}>{notes}</span>
          <span>
            <b>notes kept</b>
            <small>across every source · the graph</small>
          </span>
          <span className="ph-go ph-go-quiet">Graph →</span>
        </Link>
      </section>

      <section className="ph-panel ph-home-continue" aria-label="Pick up where you left off">
        <div className="ph-panel-head">
          <span className="ph-n">103</span> Pick up where you left off
          <span className="ph-panel-meta">{started.toLocaleString()} in progress · {(total - started).toLocaleString()} not started</span>
          <Link href="/sources" className="ph-go ph-go-quiet ph-head-act">every source →</Link>
          <Link href="/new" className="ph-go ph-go-quiet ph-head-act">+ add</Link>
        </div>
        <ol className="ph-continue">
          {recent.map((s) => <Row key={s.slug} s={s} />)}
          {started > recent.length && (
            <li className="ph-continue-rule"><Link href="/sources?stage=started" className="ph-label">ALL {started.toLocaleString()} IN PROGRESS →</Link></li>
          )}
          {ready.length > 0 && <li className="ph-continue-rule"><Link href="/sources?stage=new&sort=progress" className="ph-label">READY TO START · {(total - started).toLocaleString()} →</Link></li>}
          {ready.map((s) => <Row key={s.slug} s={s} />)}
        </ol>
      </section>

      <section className="ph-panel ph-home-today" aria-label="Today">
        <div className="ph-panel-head">
          <span className="ph-n">106</span> Today
          <Link href="/today" className="ph-panel-meta">open the day →</Link>
        </div>
        <div className="ph-home-today-body">
          <Today titled={false} />
        </div>
      </section>
    </main>
  );
}

function Row({ s }: { s: HomeSource }) {
  const frac = s.units ? s.sat / s.units : 0;
  return (
    <li className="ph-row">
      <span className="ph-pips" aria-label="convert, prepare, tutor, notes">
        {s.stages.map((on, i) => <i key={i} style={on ? { background: STAGE_COLOUR[i] } : undefined} />)}
      </span>
      <Link href={`/books/${s.slug}`} className="ph-row-title">
        <b>{s.title}</b>
        <small>{s.kind}{s.last ? ` · sat ${ago(s.last)}` : ""}{s.stages[3] ? " · notes kept" : ""}</small>
      </Link>
      <span className="ph-row-prog" title={`${s.sat} of ${s.units} units sat`}>
        <span className="ph-row-bar"><i style={{ width: `${frac * 100}%` }} /></span>
        <small>{s.units ? `${s.sat}/${s.units}` : "not cut"}</small>
      </span>
      <Link href={s.units ? `/books/${s.slug}?ch=tutor` : `/books/${s.slug}?ch=prepare`} className={s.last ? "ph-go" : "ph-go ph-go-quiet"}>
        {s.last ? "Continue" : s.units ? "Start" : "Prepare"}
      </Link>
    </li>
  );
}
