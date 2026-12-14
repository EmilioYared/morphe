import { NHead } from "@/components/n/NHead";
import type { Metadata } from "next";


import { NewSource, type Prefill } from "@/components/c/NewSource";
import { readRoadmap } from "@/lib/roadmap";
import type { SourceKind } from "@/lib/sources";
import { FLOWS } from "@/lib/architecture";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Add a source" };

/** Channel 01: tune in. */
export default async function BNew({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const prefill: Prefill = { kind: q.kind as SourceKind | undefined, url: q.url, title: q.title, roadmap: q.roadmap };
  // From the roadmap: the resource, so the page can say what it is and what it is for.
  const map = prefill.roadmap ? await readRoadmap().catch(() => null) : null;
  const from = map?.tracks.flatMap((t) => t.phases.flatMap((p) => p.items)).find((r) => r.id === prefill.roadmap);
  return (
    <main className="fb-page fb-chan">
      <NHead title="Add a source" line={"A book, a hybrid of Markdown, PDFs and folders in your order, a YouTube playlist or a code repository."} />
      <div className="fb-c">
        {from && (
          <div className="fb-from-roadmap nsrc-card">
            <p className="fb-kicker">from your roadmap</p>
            <p>
              <b>{from.title}</b> · {from.by}
            </p>
            <p className="fb-dim">
              {from.why} {from.url && (
                <a href={from.url} target="_blank" rel="noreferrer">
                  open the original ↗
                </a>
              )}
            </p>
            {(prefill.kind === "book" || prefill.kind === "paper") && (
              <p className="fb-dim">
                A PDF comes in by upload: {from.free && from.url ? "save it from the link above, then drop it below." : "drop your copy below."}
              </p>
            )}
          </div>
        )}
        <NewSource prefill={prefill}
          kinds={FLOWS.map((f) => ({
            kind: f.kind,
            title: f.title,
            from: f.from,
            to: f.to,
            line: f.line,
            stages: f.stages.length,
          }))}
        />
      </div>
    </main>
  );
}
