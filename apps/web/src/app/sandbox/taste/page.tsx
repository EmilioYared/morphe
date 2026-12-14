import type { Metadata } from "next";
import Link from "next/link";

import { Taste } from "@/components/b/Taste";
import { readRound, tasteRuns } from "@/lib/taste";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Taste" };

/** Taste rounds: two runs' openings, blind, and which got the idea into you faster. */
export default async function TastePage({ searchParams }: { searchParams: Promise<{ a?: string; b?: string }> }) {
  const { a, b } = await searchParams;
  const round = a && b ? await readRound(a, b) : null;
  const runs = round ? [] : await tasteRuns();
  return (
    <main className="fb-page fb-chan fb-sbx">
      <header className="fb-hero fb-hero-small">
        <div>
          <p className="fb-kicker">
            <Link href="/sandbox">sandbox</Link> · taste
          </p>
          <h1 className="fb-title">taste</h1>
          <p className="fb-soft">
            two versions of the same opening, unlabelled. Pick the one that got the idea into you faster and explained it
            better.
          </p>
        </div>
      </header>
      <div className="fb-c">
        {round ? (
          <Taste round={round} />
        ) : (
          <TastePick runs={runs} missing={Boolean(a && b)} />
        )}
      </div>
    </main>
  );
}

function TastePick({ runs, missing }: { runs: Awaited<ReturnType<typeof tasteRuns>>; missing: boolean }) {
  const bySet = new Map<string, typeof runs>();
  for (const r of runs) bySet.set(r.set, [...(bySet.get(r.set) ?? []), r]);
  return (
    <div className="taste-pick">
      {missing && <p className="rwarn">One of those runs is not in the sandbox. Choose two below.</p>}
      {!runs.length && <p>No tutoring runs yet. Run a tutoring set in the sandbox, then come back to compare two of them.</p>}
      {[...bySet].map(([set, rs]) => (
        <form key={set} action="/sandbox/taste" className="taste-pick-set">
          <h2>{set}</h2>
          <label>
            first{" "}
            <select name="a" defaultValue={rs[1]?.id ?? rs[0].id}>
              {rs.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.workflow ?? "tutor"} on {r.model}, {r.started.replace("T", " ").slice(0, 16)}
                </option>
              ))}
            </select>
          </label>
          <label>
            second{" "}
            <select name="b" defaultValue={rs[0].id}>
              {rs.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.workflow ?? "tutor"} on {r.model}, {r.started.replace("T", " ").slice(0, 16)}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="taste-go">
            Compare
          </button>
        </form>
      ))}
    </div>
  );
}
