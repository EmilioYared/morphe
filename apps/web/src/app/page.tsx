import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { NShelf } from "@/components/n/NShelf";
import { Today } from "@/components/Today";
import { FLOWS } from "@/lib/architecture";
import { readDeck } from "@/lib/cards";
import { readMachine } from "@/lib/machine";
import { frontend } from "@/lib/frontend";
import { PhilosHome } from "@/components/philos/views/Home";
import { readShelf } from "@/lib/shelf";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: { absolute: "MORPHE" } };

/** Sources: every source as a card, the day's list and the cards due beside them. */
export default async function NHome({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const p = Number((await searchParams).p);
  // Philos draws its own home; a new machine starts at Setup in either.
  if ((await frontend()) === "philos") {
    if (!readMachine().setupDone && !(await readShelf()).sources.length) redirect("/setup");
    return <PhilosHome />;
  }
  const [shelf, deck] = await Promise.all([readShelf(), readDeck().catch(() => [])]);
  // A new machine (nothing on the shelf, Setup never finished) starts at Setup.
  if (!shelf.sources.length && !readMachine().setupDone) redirect("/setup");
  const now = Date.now();
  const due = deck.filter((c) => new Date(c.fsrs.due).getTime() <= now).length;
  const sittings = shelf.sources.reduce((n, x) => n + x.sittings, 0);

  return (
    <main className="fn-page fn-home">
      <header className="fn-head">
        <h1 className="fn-title">Sources</h1>
        <p className="fn-lede">
          Put in a book, several PDFs, a playlist or a repository. It is cut into pieces and a tutor teaches
          them to you, one at a time.
        </p>
        <dl className="fn-tally">
          <div>
            <dt>sources</dt>
            <dd>{shelf.sources.length}</dd>
          </div>
          <div>
            <dt>sittings</dt>
            <dd>{sittings}</dd>
          </div>
          <div>
            <dt>cards due</dt>
            <dd>{due}</dd>
          </div>
        </dl>
      </header>

      <div className="fn-home-grid">
        <NShelf
          sources={shelf.sources}
          page={Number.isInteger(p) && p > 0 ? p : 1}
          kinds={FLOWS.map((f) => ({
            kind: f.kind,
            title: f.title,
            from: f.from,
            to: f.to,
            line: f.line,
            stages: f.stages.length,
          }))}
        />
        <aside className="fn-side" aria-label="Today and cards">
          <div className="fn-pad" data-area="today">
            <Today />
          </div>
          <Link href="/cards" className="fn-due" data-area="cards">
            <span className="fn-due-n">{due}</span>
            <span className="fn-due-t">
              {due === 1 ? "card is" : "cards are"} due, of {deck.length}
            </span>
            <span className="fn-due-go">{due > 0 ? "Review them" : "Look through them"}</span>
          </Link>
        </aside>
      </div>
    </main>
  );
}
