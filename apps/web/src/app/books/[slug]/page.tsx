import { readFile } from "node:fs/promises";
import path from "node:path";

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import type { CleanReport } from "@/app/api/books/[slug]/clean/route";
import { Dial } from "@/components/b/Dial";
import { FlowPick } from "@/components/n/FlowPick";
import { Correspond } from "@/components/b/Correspond";
import { References } from "@/components/b/References";
import { StoryChannel } from "@/components/b/Story";
import { DocumentAdd } from "@/components/n/DocumentAdd";
import { CleanStage } from "@/components/c/CleanStage";
import { SourceDiagram } from "@/components/c/SourceDiagram";
import { CodeGraphView } from "@/components/CodeGraph";
import { CodePlanView } from "@/components/CodePlan";
import { Compare } from "@/components/Compare";
import { CutButton } from "@/components/CutButton";
import { Segments } from "@/components/Segments";
import { plannedUnits } from "@/lib/ideaplan";
import { SiteMap } from "@/components/SiteMap";
import { Structure } from "@/components/Structure";
import { Tutor } from "@/components/Tutor";
import { Original } from "@/components/b/Original";
import { Waiting } from "@/components/Waiting";
import { readCodeGraph } from "@/lib/codegraph";
import { adoptableRuns, readCodePlan, readCodeStudy } from "@/lib/codeplan";
import { bookSlug } from "@/lib/state";
import { readFormal } from "@/lib/formal.server";
import { listDiscoveries, readDiscovery, startables } from "@/lib/discover";
import { findBook, listBooks } from "@/lib/library";
import { headingTree } from "@/lib/headingtree";
import { readPartition, taughtText } from "@/lib/partition";
import { readTocForView } from "@/lib/render";
import { latestRun, readSegments, segmentSummaries } from "@/lib/segments";
import { endedUnits } from "@/lib/sitting";
import { readSiteGraph } from "@/lib/sitegraph.server";
import { readStages, sideChannels, type Stage } from "@/lib/stages";
import { sourceFlow } from "@/lib/sourceflow";
import { readMaking, readStory, readTellings, storied, storyLengths } from "@/lib/story";

import { PhilosBookRoom } from "@/components/philos/views/BookRoom";
import { frontend } from "@/lib/frontend";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const book = await findBook((await params).slug);
  return { title: book?.title };
}

/** A soft empty state, with the one thing to do about it. */
function Hush({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="fb-hush">
      <h2 className="fb-h">{title}</h2>
      {children}
    </div>
  );
}

/**
 * A source's room. Frontend A gives each stage its own page; here they are
 * channels of one room, tuned with the dial or the number keys, and each channel
 * shows the same working view A does.
 */
/** A source's room, in the frontend this browser chose (Settings > Frontend). */
export default async function RoomPage(props: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ ch?: string; unit?: string; at?: string; run?: string }>;
}) {
  return (await frontend()) === "philos" ? <PhilosBookRoom {...props} /> : <Room {...props} />;
}

async function Room({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ ch?: string; unit?: string; at?: string; run?: string }>;
}) {
  const { slug } = await params;
  const { ch, unit, at: atNode, run } = await searchParams;
  const book = await findBook(slug);
  if (!book) notFound();

  const [stages, side]: Stage[][] = await Promise.all([
    readStages(book.bookMd, slug, book.kind),
    sideChannels(book.bookMd, slug, book.kind),
  ]);
  const pipeline = stages;
  // The flow this source runs, chosen in its header; a repository's steps are its own, with no flow to pick.
  const flow = book.kind === "codebase" || !book.bookMd ? null : await sourceFlow(await bookSlug(book.bookMd)).catch(() => null);
  // Unasked, tune to where the work stopped: the first open stage that can be opened.
  // The side channels (a story, a paper's references) are no step of the work, so never the resume.
  const resume =
    pipeline.find((s) => s.ready && !s.done) ??
    [...pipeline].reverse().find((s) => s.ready);
  // A unit's story comes just before its tutor: the whole picture first, then the sitting (the
  // learner's order, 2026-11-22). References sit beside what was kept, before the last stage.
  const story = side.filter((s) => s.id === "story");
  const refs = side.filter((s) => s.id === "references");
  const shown = pipeline.flatMap((s) =>
    s.id === "tutor" ? [...story, s] : s.id === "correspond" ? [...refs, s] : [s],
  );
  const at = shown.find((s) => s.id === ch && s.ready) ?? resume ?? shown[0];

  let body: ReactNode = null;
  // While learning (a story, a sitting), the unit's original is one key away.
  let original: string | null | undefined = undefined;
  const id = at?.id ?? "convert";

  if (id === "correspond") {
    // Only this source's: the nodes its sittings kept, and the runs started from them.
    const source = book.bookMd ? await bookSlug(book.bookMd) : decodeURIComponent(slug);
    const [listing, all] = await Promise.all([
      listDiscoveries().catch(() => ({ runs: [], running: null })),
      startables().catch(() => []),
    ]);
    const nodes = all.filter((n) => n.source === source);
    const mine = listing.runs.filter((r) => (r.from ?? "").startsWith(`node:${source}/`));
    const pick = run && mine.some((r) => r.id === run) ? run : mine.find((r) => !r.running)?.id;
    body = (
      <div className="fb-room-pad">
        <Correspond
          listing={{ ...listing, runs: mine }}
          nodes={nodes}
          open={pick ? await readDiscovery(pick) : null}
          base={`/books/${slug}?ch=correspond`}
          intro="what else the mathematics this source taught is, in another field. start from a node one of its sittings kept; lean decides what stands."
        />
      </div>
    );
  } else if (id === "graph" && book.kind === "codebase") {
    body = <CodeGraphView slug={slug} graph={await readCodeGraph(book.dir)} />;
  } else if (id === "plan" && book.kind === "codebase") {
    const [plan, graph, study, adoptable] = await Promise.all([
      readCodePlan(book.dir),
      readCodeGraph(book.dir),
      readCodeStudy(book.dir),
      adoptableRuns(path.basename(book.dir)),
    ]);
    body = (
      <CodePlanView
        slug={slug}
        plan={plan}
        files={graph?.summary.files ?? null}
        study={plan?.approach === "grounded" ? study : null}
        adoptable={adoptable}
      />
    );
  } else if (id === "pages") {
    const graph = await readSiteGraph(book.dir);
    body = graph ? (
      <div className="plan">
        <div className="plan-in">
          <SiteMap slug={slug} graph={graph} />
        </div>
      </div>
    ) : (
      <Hush title="Pages">
        <p>the pages were never fetched. nothing here is a result.</p>
      </Hush>
    );
  } else if (!book.bookMd) {
    body = (
      <Waiting
        slug={slug}
        title={book.title}
        hasPdf={Boolean(book.pdf)}
        kind={book.kind}
      />
    );
  } else if (id === "story") {
    const [cut, have, lengths] = await Promise.all([readPartition(book.bookMd), storied(book.bookMd), storyLengths(book.bookMd)]);
    const units = (cut && !cut.stale ? cut.units.filter((u) => u.role === "body") : []).map((u) => ({
      id: u.id,
      title: u.title,
      chapter: u.chapterTitle ?? "",
      storied: have.has(u.id),
      seconds: lengths.get(u.id) ?? null,
    }));
    const pickUnit = units.find((u) => u.id === unit)?.id ?? units.find((u) => u.storied)?.id ?? units[0]?.id ?? null;
    original = pickUnit;
    body = units.length ? (
      <StoryChannel
        slug={slug}
        units={units}
        at={pickUnit}
        story={pickUnit ? await readStory(book.bookMd, pickUnit) : null}
        making={pickUnit ? await readMaking(book.bookMd, pickUnit) : null}
        tellings={pickUnit ? await readTellings(book.bookMd, pickUnit) : []}
      />
    ) : (
      <Hush title="Story">
        <p>a story is told unit by unit. cut this source into units first.</p>
      </Hush>
    );
  } else if (id === "references") {
    // The library names a source by its folder; the room by its slug.
    const titles: Record<string, { title: string; slug: string }> = {};
    for (const x of await listBooks()) titles[decodeURIComponent(x.slug)] = { title: x.title, slug: x.slug };
    body = (
      <div className="fb-room-pad">
        <References slug={slug} titles={titles} />
      </div>
    );
  } else if (id === "clean") {
    // Applied, the record says what is hidden; otherwise the stage asks what would be.
    const applied = await readFile(
      path.join(path.dirname(book.bookMd), "clean.json"),
      "utf8",
    )
      .then((t) => JSON.parse(t) as CleanReport)
      .catch(() => null);
    body = <CleanStage slug={slug} applied={applied} />;
  } else if (id === "partition") {
    const [partition, taught] = await Promise.all([
      readPartition(book.bookMd),
      taughtText(book.bookMd),
    ]);
    const tree =
      partition && !partition.stale
        ? headingTree(
            taught,
            partition.units,
            partition.chapters.map((c) => ({
              startLine: c.startLine,
              role: c.role,
            })),
          )
        : undefined;
    body =
      !partition || partition.stale ? (
        <Hush title="Partition">
          <p>
            {partition?.stale
              ? "the cut was made from a different book.md, so its lines point nowhere. cut it again."
              : "it has been converted, but not yet cut into units. it's waiting for you."}
          </p>
          <CutButton slug={slug} again={Boolean(partition?.stale)} />
        </Hush>
      ) : (
        <>
          {book.kind === "custom" && <DocumentAdd slug={slug} />}
          <Structure
            slug={slug}
            title={book.title}
            partition={partition}
            stages={stages}
            tree={tree}
          />
        </>
      );
  } else if (id === "diagram") {
    const [cut, graph, source] = await Promise.all([
      readPartition(book.bookMd),
      readFormal().catch(() => null),
      bookSlug(book.bookMd),
    ]);
    const units = (
      cut && !cut.stale ? cut.units.filter((u) => u.role === "body") : []
    ).map((u) => ({
      id: u.id,
      title: u.title,
      chapterTitle:
        cut?.chapters.find((c) => c.index === u.chapter)?.title ?? "",
    }));
    const inIt = (u: string) =>
      graph?.modules.some((m) => m.id === `Knowledge.${source}.${u}`);
    const start =
      units.find((u) => u.id === unit) ??
      units.find((u) => inIt(u.id)) ??
      units[0];
    body = start ? (
      <SourceDiagram
        graph={graph}
        source={source}
        slug={slug}
        units={units}
        start={start.id}
        at={atNode}
      />
    ) : (
      <Hush title="Diagram">
        <p>
          the diagram is written unit by unit, after the tutor. cut this source
          into units first.
        </p>
      </Hush>
    );
  } else if (id === "segments" || id === "tutor") {
    const [cut, done] = await Promise.all([
      readPartition(book.bookMd),
      segmentSummaries(book.bookMd),
    ]);
    const units =
      cut && !cut.stale ? cut.units.filter((u) => u.role === "body") : [];
    if (!units.length) {
      body = (
        <Hush title="Ideas">
          <p>
            A unit&apos;s ideas are planned from the units of a current partition. Cut this
            source first.
          </p>
        </Hush>
      );
    } else if (id === "segments") {
      // The unit asked for; else the first with a plan of ideas, else the first with segments, else
      // the first: never an empty Cover, and chosen here so the page does not jump after it opens.
      const planned = await plannedUnits(book.bookMd);
      const chosen =
        units.find((u) => u.id === unit) ?? units.find((u) => planned.has(u.id)) ?? units.find((u) => done.has(u.id)) ?? units[0];
      body = (
        <div className="plan">
          <Segments
            slug={slug}
            units={units.map((u) => ({
              id: u.id,
              title: u.title,
              words: u.words,
              chapter: u.chapter,
              chapterTitle: u.chapterTitle,
              segmentWords: done.get(u.id)?.words ?? null,
              cost: done.get(u.id)?.cost ?? 0,
            }))}
            unit={chosen.id}
            result={await readSegments(book.bookMd, chosen)}
            initialRun={await latestRun(book.dir)}
          />
        </div>
      );
    } else {
      const ended = await endedUnits(book.bookMd);
      // Which units can be taught is what the flow's tutor takes (lib/sourceflow.ts): segments, a plan of
      // ideas, or only the partition (the classroom, the one-shot tutor), when every unit can.
      const takes = flow?.blocks.tutor?.takes ?? ["segments"];
      const ideasPlanned = takes.includes("ideas") ? await plannedUnits(book.bookMd) : null;
      const ready = (id: string) => (takes.includes("segments") ? done.has(id) : ideasPlanned ? ideasPlanned.has(id) : true);
      const taught = units
        .filter((u) => ready(u.id))
        .map((u) => ({
          id: u.id,
          title: u.title,
          ended: ended.has(u.id),
          chapter: u.chapter,
          chapterTitle:
            cut?.chapters.find((c) => c.index === u.chapter)?.title ?? "",
        }));
      const askedFor = unit && taught.some((u) => u.id === unit) ? unit : null;
      if (taught.length) original = askedFor ?? taught[0].id;
      body = taught.length ? (
        <div className="plan atlas tutor">
          <Tutor
            slug={slug}
            title={book.title}
            units={taught}
            start={askedFor ?? taught[0].id}
          />
        </div>
      ) : (
        <Hush title="Nothing to teach yet">
          <p>
            {takes.includes("ideas")
              ? "This flow's tutor teaches a unit by its plan of ideas, and no unit has been planned yet."
              : "This flow's tutor teaches one segment at a time, and no unit has been segmented yet."}
          </p>
          <p>
            <Link href={`/books/${slug}?ch=segments`} className="fb-key">
              {takes.includes("ideas") ? "Go to ideas" : "Go to segments"}
            </Link>
          </p>
        </Hush>
      );
    }
  } else {
    const [toc, graph] = await Promise.all([
      readTocForView(book.bookMd, book.title),
      book.kind === "site" ? readSiteGraph(book.dir) : Promise.resolve(null),
    ]);
    const sitePages = (graph?.nodes ?? [])
      .slice()
      .sort((a, b) => a.depth - b.depth || a.id.localeCompare(b.id))
      .map((n) => ({
        url: n.id,
        title: n.title,
        file: n.file,
        words: n.words,
      }));
    body = (
      <Compare
        slug={slug}
        toc={toc}
        hasPdf={Boolean(book.pdf) || book.kind === "course"}
        openUnit={unit}
        stages={stages}
        sitePages={sitePages.length ? sitePages : undefined}
      />
    );
  }

  return (
    <main className={`fb-room k-${book.kind}`}>
      <header className="fb-room-head">
        <Link href="/" className="fb-back" title="Every source">
          Sources
        </Link>
        <div className="fb-room-title">
          <span className="fb-kicker">{book.kind === "custom" || book.kind === "course" || book.kind === "paper" ? "hybrid" : book.kind}</span>
          <h1>{book.title}</h1>
        </div>
        {flow && <FlowPick slug={slug} flow={flow.flow} own={flow.own} flows={flow.flows} />}
        <Dial
          slug={slug}
          at={at?.id ?? ""}
          channels={shown.map((s) => ({
            id: s.id,
            name: s.name,
            done: s.done,
            ready: s.ready,
            detail: s.detail,
          }))}
        />
      </header>
      <div className="fb-room-body">{body}</div>
      {original !== undefined && <Original slug={slug} unit={original} />}
    </main>
  );
}
