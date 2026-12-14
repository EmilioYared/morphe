import type { Metadata } from "next";
import Link from "next/link";

import { Correspond } from "@/components/b/Correspond";
import { Diagrams } from "@/components/c/Diagrams";
import { NHead } from "@/components/n/NHead";
import { NotesGraph } from "@/components/n/NotesGraph";
import { listDiscoveries, readDiscovery, startables } from "@/lib/discover";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Graph" };

const VIEWS = [
  { id: "notes", label: "Notes", line: "What each sitting taught, written down and linked to what it builds on, source by source." },
  { id: "diagrams", label: "Diagrams", line: "What was kept as nodes: in the tutor's words, as mathematics, in its shape, and checked in Lean or Agda." },
  { id: "correspondences", label: "Correspondences", line: "What else a structure is, in another field: the same thing under another name, its dual, an equivalent form; Lean decides." },
] as const;
type View = (typeof VIEWS)[number]["id"];

/** The graph area: the notes (the first layer), the diagrams of what was kept, and the correspondences between fields. */
export default async function GraphPage({ searchParams }: { searchParams: Promise<{ view?: string; run?: string }> }) {
  const { view: asked, run } = await searchParams;
  const view: View = VIEWS.some((v) => v.id === asked) ? (asked as View) : "notes";
  const here = VIEWS.find((v) => v.id === view)!;

  let body: React.ReactNode;
  if (view === "notes") body = <NotesGraph />;
  else if (view === "diagrams") body = <Diagrams />;
  else {
    const [listing, nodes] = await Promise.all([listDiscoveries().catch(() => ({ runs: [], running: null })), startables().catch(() => [])]);
    const pick = run ?? listing.runs.find((r) => !r.running)?.id;
    const open = pick ? await readDiscovery(pick) : null;
    body = (
      <>
        <NHead title="Correspondences" line={here.line} />
        <div className="fb-cr-page">
          <Correspond listing={listing} nodes={nodes} open={open} base="/graph?view=correspondences" />
        </div>
      </>
    );
  }

  return (
    <main className={`fb-page fb-chan fn-graph-page view-${view}`}>
      <nav className="fn-graph-tabs" aria-label="Graph views">
        {VIEWS.map((v) => (
          <Link key={v.id} href={`/graph?view=${v.id}`} className={v.id === view ? "on" : ""} aria-current={v.id === view ? "page" : undefined}>
            {v.label}
          </Link>
        ))}
      </nav>
      {body}
    </main>
  );
}
