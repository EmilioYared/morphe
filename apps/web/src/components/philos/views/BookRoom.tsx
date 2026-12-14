import { readFile } from "node:fs/promises";
import path from "node:path";

import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import type { CleanReport } from "@/app/api/books/[slug]/clean/route";
import { Overview, type PocUnit } from "@/components/philos/Overview";
import { StageFlow, type FlowStage } from "@/components/philos/StageFlow";
import { RoomInfo } from "@/components/philos/RoomInfo";
import { readNotes } from "@/lib/notes";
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
import { Tutor } from "@/components/philos/views/Tutor";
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
import { notesUnits, readStages, sideChannels, type Stage, type StageId } from "@/lib/stages";
import { NotesGraph } from "@/components/n/NotesGraph";
import { sourceFlow } from "@/lib/sourceflow";
import { readMaking, readStory, readTellings, storied, storyLengths } from "@/lib/story";

/** A soft empty state, with the one thing to do about it. */
function Hush({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="fb-hush">
      <h2 className="fb-h">{title}</h2>
      {children}
    </div>
  );
}

/** The four stages every source goes through, from material to information. */
type Group = "convert" | "prepare" | "tutor" | "notes";
const GROUPS: { id: Group; name: string }[] = [
  { id: "convert", name: "Convert" },
  { id: "prepare", name: "Prepare" },
  { id: "tutor", name: "Tutor" },
  { id: "notes", name: "Notes" },
];

/**
 * A source's room. Frontend A gives each stage its own page; here they are
 * channels of one room, tuned with the dial or the number keys, and each channel
 * shows the same working view A does.
 */
/** Philos's room for a source (the route `app/books/[slug]/page.tsx` draws it when Philos is chosen). */
export async function PhilosBookRoom({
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
  // A source goes to information in four stages, the same for every kind (2026-12-12): Convert (readable
  // text), Prepare (units: cleaning, the cut, a plan of ideas or segments when the flow wants them),
  // Tutor (a lesson from a unit, the sitting or the classroom), and Notes (what was
  // learnt, saved for the source). Diagrams and correspondences are above sources, in the Graph area.
  void side;
  const noteSource = book.bookMd ? await bookSlug(book.bookMd) : decodeURIComponent(slug);
  const noted = await notesUnits(noteSource);
  const tutorStage = pipeline.find((s) => s.id === "tutor");
  const notesStage: Stage = {
    id: "notes",
    n: 0,
    name: "Notes",
    done: noted > 0,
    ready: noted > 0 || Boolean(tutorStage?.ready),
    detail: noted ? `${noted} unit${noted === 1 ? "" : "s"} with notes` : "no notes yet",
    href: `/books/${slug}?ch=notes`,
  };
  const steps = [...pipeline.filter((s) => s.id !== "diagram" && s.id !== "correspond"), notesStage];
  const groupOf = (s: StageId): Group =>
    s === "convert" || s === "graph" || s === "pages" ? "convert" : s === "tutor" ? "tutor" : s === "notes" ? "notes" : "prepare";
  const shown: Stage[] = GROUPS.flatMap(({ id: g, name }, i) => {
    const in_ = steps.filter((s) => groupOf(s.id) === g);
    if (!in_.length) return [];
    const open = in_.find((s) => s.ready && !s.done);
    return [{
      id: g as StageId,
      n: i + 1,
      name,
      done: in_.every((s) => s.done),
      ready: in_.some((s) => s.ready),
      detail: in_.length === 1 ? in_[0].detail : in_.map((s) => `${s.name}: ${s.detail}`).join(" · "),
      href: `/books/${slug}?ch=${open?.id ?? in_[0].id}`,
    }];
  }).map((s, i) => ({ ...s, n: i + 1 }));
  // The step asked for (an old step address, `?ch=partition`, still lands on it), else where the work stopped.
  const asked = steps.find((s) => s.id === ch && s.ready) ?? (GROUPS.some((g) => g.id === ch)
    ? steps.filter((s) => groupOf(s.id) === ch).find((s) => s.ready && !s.done) ?? steps.find((s) => groupOf(s.id) === ch && s.ready)
    : undefined);
  const step = asked ?? steps.find((s) => s.ready && !s.done) ?? [...steps].reverse().find((s) => s.ready) ?? steps[0];
  // Philos: with no stage asked for, a source opens on its overview, the figure of all of it.
  const overview = !ch || ch === "overview";
  const at = overview ? null : shown.find((g) => g.id === groupOf(step.id)) ?? shown[0];
  const teachWith = book.kind !== "codebase" && Boolean(book.bookMd);
  const flowStages: FlowStage[] = shown.map((g) => {
    const own = steps.filter((s) => groupOf(s.id) === g.id);
    const list = own.map((s) => ({
      id: s.id,
      name: s.id === "tutor" && teachWith ? "Sitting" : s.name,
      href: `/books/${slug}?ch=${s.id}`,
      done: s.done,
      ready: s.ready,
      detail: s.detail,
    }));
    return { id: g.id, name: g.name, done: g.done, ready: g.ready, href: g.href, steps: list };
  });
  const roomCut = book.bookMd ? await readPartition(book.bookMd).catch(() => null) : null;
  const flowStep = overview ? null : step.id;

  let body: ReactNode = null;
  // While learning (a story, a sitting), the unit's original is one key away.
  let original: string | null | undefined = undefined;
  const id = overview ? "overview" : step?.id ?? "convert";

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
  } else if (id === "overview") {
    const [cut, ended, records] = await Promise.all([readPartition(book.bookMd), endedUnits(book.bookMd), readNotes(noteSource)]);
    const count = new Map(records.map((r) => [r.unit, r.notes.length]));
    const units: PocUnit[] = (cut && !cut.stale ? cut.units.filter((u) => u.role === "body") : []).map((u) => ({
      id: u.id,
      title: u.title,
      words: u.words,
      ended: ended.has(u.id),
      notes: count.get(u.id) ?? 0,
    }));
    body = <Overview slug={slug} units={units} records={records} />;
  } else if (id === "notes") {
    body = (
      <div className="fb-room-pad">
        <NotesGraph source={noteSource} />
      </div>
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
    <main className={`fb-room ph-room k-${book.kind}`}>
      <RoomInfo
        slug={slug}
        title={book.title}
        stage={at?.id ?? null}
        step={flowStep}
        steps={flowStages.flatMap((g) => g.steps.map((x) => ({ id: x.id, name: x.name, stage: g.name, href: x.href, ready: x.ready })))}
        units={(roomCut && !roomCut.stale ? roomCut.units.filter((u) => u.role === "body") : []).map((u) => ({ id: u.id, title: u.title }))}
      />
      <header className="ph-room-head">
        <Link href={`/books/${slug}`} className="ph-room-title" aria-current={overview ? "page" : undefined} title={`${book.title}: the whole source at a glance (0)`}>
          <h1>{book.title}</h1>
        </Link>
        <StageFlow stages={flowStages} at={at?.id ?? null} step={flowStep} overview={`/books/${slug}`} />
        {flow && <FlowPick slug={slug} flow={flow.flow} own={flow.own} flows={flow.flows} />}
      </header>
      <div className="fb-room-body">{body}</div>
      {original !== undefined && <Original slug={slug} unit={original} />}
    </main>
  );
}
