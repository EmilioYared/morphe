/**
 * What this system does to each kind of source, declared once.
 *
 * Three flows, drawn apart. A book, a lecture course and a repository do
 * share their last stages -- segmenting and teaching are the same code --
 * and an earlier version of this drew that as one converging
 * diagram. It was wrong for the job: somebody who wants to know what
 * happens to a repository had to read three lanes, a junction and a
 * shared spine, and assemble their own flow out of it. So each kind gets
 * its whole flow, start to finish, even where that repeats a stage that
 * is literally the same file. Where it is the same file, the stage says
 * so in `sharedWith` -- a sentence rather than a line on a drawing.
 *
 * This file is a functional description and holds no measurements. It
 * says what a stage does, what it guarantees, what it refuses and what
 * implements it -- never how many chapters some particular book came out
 * as. Numbers about actual sources belong on the pages that read those
 * sources; mixing them in here produced prose that explained one course
 * instead of explaining transcription.
 *
 * `gate` ties a stage to `pipelines.ts`, so a test can check the two
 * agree: add a gate there without a stage here and the suite fails,
 * which is the only way a diagram stays true without anybody remembering
 * to update it.
 *
 * Beside the flows, `PARTS` describes the rest of the system in the same shape: the
 * knowledge graph (Lean, drafting, export, Diagrams) and what stands around the
 * sources (the Librarian, the lesson assistant, the local model, Today, the
 * frontends). The Librarian reads all of it, through `archbrief.ts`.
 *
 * Pure, and free of `node:` imports, because the page runs in a browser.
 */
import { PIPELINES, type PipelineDef } from "./pipelines.ts";
import type { SourceKind } from "./sources.ts";

export interface Door {
  href: string;
  label: string;
  /** True when the route needs a source slug substituted in. */
  perSource?: boolean;
  /** What is behind it, for a door listed away from its stage. */
  line?: string;
}

/**
 * Where the work happens, which is what decides the cost of re-running it.
 *
 * `cpu` and `gpu` are both rented and are deliberately not one value. The
 * GPU quota is weekly, measured in hours, and is what converts a 500-page
 * book; the CPU is not drawn from it. Telling a reader that embedding
 * "runs on a rented GPU" would make a stage that costs nothing look like
 * one that spends the scarcest thing in the system.
 */
export type Where = "local" | "cpu" | "gpu" | "model" | "person" | "off";

export const WHERE: Record<Where, string> = {
  local: "on this machine",
  cpu: "on a rented CPU",
  gpu: "on a rented GPU",
  model: "a model call",
  person: "with a person",
  off: "off for now",
};

/** The parts of the system that are not a source's pipeline. */
export type PartKind = "graph" | "around" | "machine";

export interface Stage<K extends string = SourceKind> {
  /** Unique across every flow: `<kind>:<name>`. */
  id: string;
  name: string;
  kind: K;
  /** Position in its own flow, from 1. */
  n: number;
  /** The gate in `pipelines.ts` this implements, when it is one. */
  gate?: string;
  /** One sentence: what goes in and what comes out. */
  line: string;
  reads: string;
  writes: string;
  where: Where;
  /** What running it actually costs, in the terms that matter. */
  cost: string;
  /** What it does, in the order it does it. */
  steps: string[];
  /** What it guarantees and what it refuses: the part to know before
   *  changing it. */
  rules: string[];
  /** Why it is built this way. */
  detail: string[];
  /** The kinds whose flow runs this same code. Said, not drawn. */
  sharedWith?: SourceKind[];
  doors: Door[];
  /**
   * What implements this stage, so the page can answer the question it
   * is really for: *I want to change this -- where do I go, and what
   * else moves?* A stage with no files is one that exists only as a
   * prompt, which is itself worth seeing.
   */
  files: string[];
}

export interface Flow<K extends string = SourceKind> {
  kind: K;
  /** What this flow is, in the reader's words. */
  title: string;
  /** Where it starts and where it ends. */
  from: string;
  to: string;
  /** One sentence on what is hard about this kind specifically. */
  line: string;
  stages: Stage<K>[];
}

/** A pipeline or a part: anything Help draws as a flow of stages. */
export type AnyFlow = Flow<SourceKind | PartKind>;
export type AnyStage = Stage<SourceKind | PartKind>;

/**
 * The words a kind uses for the same structure.
 *
 * Every flow ends in the same stages running the same code, but they are
 * not reading the same thing: a chapter of a book is a lecture of a course
 * and a unit of a repository's plan. Writing those
 * stages once and lending each flow its own nouns keeps all three
 * descriptions true without keeping three copies that would drift.
 */
interface Dialect {
  kind: SourceKind;
  chapter: string;
  section: string;
  /** Other kinds running these same stages. */
  shared: SourceKind[];
}

/**
 * The stages every flow ends with, in that flow's own words. A repository
 * takes them without the partition, because its plan makes its units.
 *
 * One definition, three instances. Where the page says the same thing
 * three times, that is the honest report: it is the same code.
 */
function tail(d: Dialect, from: number): Stage[] {
  const s = (
    n: number,
    name: string,
    gate: string | undefined,
    rest: Omit<Stage, "id" | "name" | "kind" | "n" | "gate" | "sharedWith">,
  ): Stage => ({
    id: `${d.kind}:${name.toLowerCase().replace(/[^a-z]+/g, "-")}`,
    name,
    kind: d.kind,
    n,
    gate,
    // A repository has no partition, so nothing can claim to share one with it.
    sharedWith: name === "Partition" ? d.shared.filter((k) => k !== "codebase") : d.shared,
    ...rest,
  });

  return [
    s(from, "Partition", "partition", {
      line: `Each ${d.chapter} is cut into units small enough to teach.`,
      reads: "book.md, and page_index.json where there is one",
      writes: "partition.json",
      where: "model",
      cost: "About a second by the headings alone, and free. With a model, a call for each long chapter: about a cent on Haiku, or free and slower on the local model.",
      steps: [
        "Scan the file for headings, fence-aware, and read the chapter markers the stitch left behind.",
        `Classify each ${d.chapter} by its name, and by its size and position: front matter, body, or back matter.`,
        "Count prose words, skipping blank lines, headings, table rules, image links, HTML comments and raw tables, so only the text a person would read is counted.",
        `A ${d.chapter} under the threshold is one unit, whole.`,
        `With a model chosen, each ${d.chapter} over the threshold has its headings read first, one ${d.chapter} at a time, for the ${d.chapter}s it holds of its own: a book whose top level is its parts puts every chapter one level down. The model names headings and nothing else; a unit starts at each one kept, and each is cut by the rule below.`,
        `A ${d.chapter} over it is cut on its own ${d.section} headings, in two moves. First *how many* pieces: fill each one to the brim, which uses the fewest. Then *where* they fall: arrange that many pieces as evenly as the headings allow, by minimising the sum of their squared sizes.`,
        `Record the ${d.section}s beside the units, and which unit each one landed in.`,
        "Record each unit's line range, word count, headings and page span, and flag any unit still over the threshold.",
      ],
      rules: [
        "**Every boundary in the output is one the author wrote.** Nothing is ever cut at an arbitrary word count.",
        "**A model finds chapters; code makes the cut.** A model asked for the cuts as well got the word sums wrong, so it is asked only which headings begin a chapter. A heading that names a kind of text (exercises, notes) or a numbered statement (a definition, a theorem) is refused whatever it says, and a chapter whose answer cannot be used is cut by its headings alone, so the worst a model can do is the cut there was without one. What it named and what was kept is recorded in partition.json.",
        `A ${d.section} heading is a cut *point*, not a unit. Otherwise a long ${d.chapter} of many short ${d.section}s becomes a pile of scraps.`,
        "Front and back matter are recorded whole and never cut. There is nothing authored to cut a bibliography on and nobody is taught from one, but a citation still has to be able to point at it.",
        `A ${d.section} bigger than the threshold on its own comes back as one oversized piece, flagged, rather than cut somewhere its author did not. A ${d.chapter} with no sub-headings at all is flagged twice over.`,
        "The index records the file's line and byte count, so a reader can tell whether its line numbers still describe the file rather than quietly pointing at the wrong lines.",
      ],
      detail: [
        "This is the opposite of walking the text accumulating words toward a target, and the two disagree about what a boundary is *for*. A size walk gives even pieces and arbitrary edges -- every cut lands wherever the counter ran out, which is usually mid-argument. This gives no arbitrary edges at all.",
        "Filling each piece to the brim is the obvious way to do that and it is **not** what happens, because it strands the remainder in a stub -- a long chapter comes out as three full pieces and one short one, and the short one is an artefact of the arithmetic rather than anything in the text. So filling is used only to settle how many pieces there should be, and then that many are arranged as evenly as the authored boundaries permit. Nothing is added or lost by the rearrangement; the spread just halves.",
        `The ${d.section}s are recorded next to the cut, which answers a question the units alone cannot. Looking at a unit you can only ask whether it is the right size. Looking at the ${d.section}s it covers you can ask whether it is in the right *place*, which is the better question.`,
        "The threshold is a measurement rather than a preference. Set it too low and sub-headings overflow on their own, so the rule cannot be satisfied by cutting on authored boundaries at all; set it too high and the pieces run from a page to a chapter. It sits at the largest value whose spread is still tight and the smallest at which nothing overflows.",
        "It is local and cheap on purpose. Every decision about how to divide a source was deliberately moved off the stage that costs GPU time, so that getting one wrong costs seconds.",
      ],
      doors: [{ href: "/books/{slug}?ch=partition", label: "see the cut", perSource: true }],
      files: ["services/ingest/pipeline/partition.py", "services/ingest/pipeline/partmodel.py"],
    }),

    s(from + 1, "Segment", "segment", {
      line: "Each unit is cut into contiguous teachable segments, at the points where its explanation stops, and may be planned into its ideas ahead of a sitting. The channel is called Ideas.",
      reads: d.kind === "codebase" ? "one unit of the plan, and the graph's call links inside it" : "one unit of book.md",
      writes: "segments/<unit>.seg.json; a unit planned into ideas, packages/tutor/state/<source>/plans/<unit>.json",
      where: "model",
      cost: "One call per unit, on the cheapest model by default, with every tool off. A second only when the first answer is refused.",
      steps: [
        d.kind === "codebase"
          ? "Take the unit's code and number its entries in order, where one function, or the code around the functions, is one entry."
          : "Slice the unit's line range out of the stitched file and number its sentences in their original order.",
        ...(d.kind === "codebase"
          ? ["Add which entries call which, from the graph, as evidence for where a job begins and ends."]
          : []),
        "Ask one question: at which points does the explanation reach a natural stopping point before another instructional progression begins?",
        "Check that the answer is a rising list of sentence numbers inside the unit.",
        "Turn the numbers into character offsets, so each segment is a slice of the original text.",
        "Write the segments only if the answer passes. A refused answer leaves the unit as it was.",
        "Planned into ideas (for a sitting read straight through, crux first): the unit's sentences are numbered and a model plans its ideas, each the sentences that teach it and the ideas it needs; code checks the plan, it is repaired twice at most, settled so every sentence belongs to an idea or is furniture, and grouped into sittings. The learner can read the plan before any sitting; the sitting that starts later reads it instead of planning again.",
      ],
      rules: [
        "**The model names positions and nothing else.** No concepts, no summaries and no titles.",
        "**Joined in order, the segments are the unit exactly.** Nothing is dropped, moved or rewritten, so a gap or an overlap cannot be written down.",
        "A display equation, code block, table or image counts as one sentence, and a heading stays with what follows it, so a cut can never split one or end on one.",
        d.kind === "codebase"
          ? "**A cut falls between functions, never inside one,** however long the function is. A call link is evidence and not a rule, because a widely used helper can stand on its own."
          : "Exercises, notes and captions are material for the tutor, and stay where the book placed them.",
        "A result remembers the text it was cut from. If that text changes, the page says the segments are out of date and the tutor will not teach from them.",
        "Segmenting a whole source skips the units already done, so a failed run only has the rest to do.",
      ],
      detail: [
        d.kind === "codebase"
          ? "Keeping the order is the point. The plan set the order of the files and the source set the order of the functions, and this only decides where to stop."
          : "Keeping the original order is the point. A segment is taught from its full text, and the author's progression survives because nothing was reordered to make the cut.",
      ],
      doors: [{ href: "/books/{slug}?ch=segments", label: "see the segments", perSource: true }],
      files: ["services/ingest/pipeline/teachable.py", "services/ingest/pipeline/planideas.py", "services/ingest/pipeline/unitplan.py"],
    }),

    s(from + 2, "Teach", "tutor", {
      line: "The segments are taught one at a time, in the author's order, after the unit's story has given the whole picture.",
      reads: "the unit's segments, with their complete text; for a repository planned the grounded way, the unit's chapter in the study too",
      writes: "packages/tutor/state/<source>/sittings/",
      where: "person",
      cost: "A call per turn. The transcript is kept on disk as it goes.",
      steps: [
        d.kind === "codebase"
          ? "**Build.** Assemble the prompt from the tutor's config, with the unit's code marked into its segments, and tell the tutor to read it as a program. When the repository was planned the grounded way, the unit's chapter follows as the tutor's teaching plan: start from its use case, reuse its analogies, follow its order, and quote only the unit's own code."
          : "**Build.** Assemble the prompt from the tutor's config, with the unit's text marked into its segments.",
        "**Teach.** Run one segment per beat, in order, with its whole text, including its exercises and captions.",
        "**Check.** Ask a checkpoint at the end of each segment, before the next begins, with a hint ladder that starts by asking rather than telling.",
        "**Continue.** A unit with more segments than one sitting allows carries on in the next, from the segment the last one named.",
        "**Ask.** Beside the sitting, an assistant answers questions about the lesson from Wikipedia or the official Python documentation, choosing which to look in, and each quote it relies on is looked for in the excerpt it came from.",
      ],
      rules: [
        "**The story comes first.** The unit's story channel sits just before the tutor's, and every sitting opens with a link to it: the whole picture, then the detail.",
        "**Each segment is taught from its complete text.** Nothing is reordered, and an exercise is set as work for the learner rather than solved for them.",
        "A grounded repository's chapter is given whole to every sitting of its unit; it is not yet cut along the segments. Measured in the Sandbox on fly-in's first three units: the sitting's own checks 47% without it, 75% with it.",
        "**Difficulty bands are off.** Every unit is taught at a default level, and the tutor says so.",
        "`pace` bounds how many segments one sitting teaches. A unit that needs another sitting gets one rather than a faster first one.",
        "**Never state the answer to a question that is still open.** A pattern match cannot decide that, so the audit beside each turn is mechanical and lists what it did not check. The separate scaffold auditor runs only in the terminal skill.",
        "A sitting is not a measurement. Reading a transcript tells you whether the tutor is any good; it does not tell you what the learner knows.",
        "A unit with no figures is told so in as many words. The section used to be omitted when it was empty, which left no way to tell an empty list from one that failed to load.",
      ],
      detail: [
        "The file is the conversation. There is no session to lose: every turn replays the unit's material and the transcript so far, which costs input tokens and buys a sitting that survives a restart of anything.",
      ],
      doors: [{ href: "/books/{slug}?ch=tutor", label: "sit a unit", perSource: true }],
      files: [
        "services/ingest/pipeline/teach.py",
        "services/ingest/pipeline/sitting.py",
        "services/ingest/pipeline/assistant.py",
        "packages/tutor/config/",
      ],
    }),

    s(from + 3, "Diagram", "diagram", {
      line: "What each sitting taught, kept as nodes and read beside the tutor.",
      reads: "a sitting's transcript and the unit it taught",
      writes: "knowledge/taught/<source>/<unit>.json, and services/formal/Formal/Taught/ for each node's Lean",
      where: "model",
      cost: "Nothing to read. Keeping a sitting is a few model calls a node and a Lean check a round, minutes and up to a dollar or two on Claude Sonnet; the learner presses it at the end of a sitting, never the system on its own.",
      steps: [
        "At the end of a sitting, the learner keeps what it taught: each piece of mathematics the tutor taught becomes a node, in the tutor's words, then as mathematics, then in homotopy type theory in the shape it was taught, checked in Lean or Agda.",
        "This stage shows this source's nodes, opening on the unit the tutor is on; Diagrams shows every source's.",
        "The tutor and this stage follow each other: the unit open in one is the unit the other opens on.",
      ],
      rules: [
        "**A node represents what was taught, not the whole unit.** Keeping a sitting reads that sitting's transcript; what the tutor did not teach is not kept.",
        "A sitting is kept when the learner says so, because it costs model calls and is theirs to decide.",
      ],
      detail: [
        "The stage counts the units that have kept something from a sitting.",
      ],
      doors: [{ href: "/books/{slug}?ch=diagram", label: "see what this source's sittings taught", perSource: true }],
      files: ["apps/web/src/components/c/SourceDiagram.tsx", "apps/web/src/components/TaughtFromSitting.tsx", "services/ingest/pipeline/taught.py"],
    }),
    s(from + 4, "Correspondences", "correspond", {
      line: "The last stage: what else the mathematics this source taught is, in another field, each correspondence decided by Lean.",
      reads: "a kept node's checked Lean (knowledge/taught/, services/formal/Formal/Taught/), and Mathlib's index",
      writes: "discoveries/<id>.json, a run started from the node (`from: node:<source>/<unit>/<seq>/<node>`)",
      where: "model",
      cost: "A run is roughly 50 cents to a dollar on Sonnet and 10 to 15 minutes, Lean checking every claim; the learner starts it, one node at a time.",
      steps: [
        "Pick a node kept from one of this source's sittings whose Lean was checked; its Lean is the structure a run starts from.",
        "The run is the Correspondences engine's own: properties derived and checked, partners found by how they behave, analogies tested law by law, correspondences proposed and checked in Lean, the best grown in a second round.",
        "What it proves is what the source's mathematics also is elsewhere: a bijection with binary trees, a ring isomorphism, a group it represents.",
      ],
      rules: [
        "**Lean decides what stands**, as on the Correspondences page; a restatement of what was given is marked and never counted as found.",
        "It is the last stage because it needs what every stage before it made: a unit taught, a node kept, its Lean checked.",
        "The engine is measured in the sandbox on blind structures (set `discover-core`), so a change to it is judged before it is trusted here.",
      ],
      detail: ["The stage counts the runs started from this source's nodes; the page lists only those, beside the source's nodes that can start one."],
      doors: [{ href: "/books/{slug}?ch=correspond", label: "find what this source's mathematics also is", perSource: true }],
      files: ["apps/web/src/app/books/[slug]/page.tsx", "apps/web/src/components/b/Correspond.tsx", "services/ingest/pipeline/discover.py"],
    }),

  ];
}

/* ------------------------------------------------------------- a book */

const BOOK: Flow = {
  kind: "book",
  title: "A book",
  from: "a PDF on this machine",
  to: "lessons with a tutor",
  line:
    "A PDF is pictures of pages. Everything before the stitch exists to turn those pictures into text without losing where on the page anything was.",
  stages: [
    {
      id: "book:bound",
      name: "Bound",
      kind: "book",
      n: 1,
      line: "The book's own table of contents becomes a page range per chapter.",
      reads: "a PDF on this machine",
      writes: "outline.json",
      where: "local",
      cost: "Seconds, and free to re-run. It is deliberately the cheapest stage in the flow.",
      steps: [
        "Read the PDF's embedded bookmarks, which most published books carry.",
        "Fall back to the printed table of contents when there are none, matching its entries to the pages they name.",
        "Turn each entry into a start page, and each chapter's end into the page before the next one starts.",
        "Record how each boundary was found, so a chapter resting on a guess is visible as one.",
      ],
      rules: [
        "**This runs before any GPU time is spent.** A book whose structure cannot be read is worth knowing about for the price of three seconds, not after hours of conversion.",
        "An outline is a claim about page ranges and nothing else. It never decides what a unit is; that happens after the conversion, locally, where a mistake is free.",
        "A chapter the outline misses is not lost. The assembler gives an unclaimed page to the last chapter that starts before it, so a thin outline costs accuracy rather than text.",
      ],
      detail: [
        "Keeping the bounding out of the converter is the same principle the whole flow is built on: nothing that can be decided locally is decided on a rented machine. Getting the outline wrong costs one re-run of a local file.",
      ],
      doors: [{ href: "/", label: "add a book" }],
      files: ["services/ingest/pipeline/outline.py"],
    },
    {
      id: "book:split",
      name: "Split",
      kind: "book",
      n: 2,
      // sharedWith: ["paper"],
      line: "The PDF is cut into flat batches of pages.",
      reads: "a PDF on this machine",
      writes: "p0001-0025.pdf, p0026-0050.pdf, …",
      where: "local",
      cost: "Seconds. It only slices the file.",
      steps: [
        "Read the page count.",
        "Cut it into fixed page ranges covering every page exactly once.",
        "Name each part for its own first and last page.",
      ],
      rules: [
        "**A batch is a page range and nothing else** -- never a chapter. The converter renders one page at a time with no context beyond it, so a boundary drawn on chapters tells the model nothing.",
        "Every page is in exactly one batch, including pages no outline mentions.",
        "The part's filename carries its own first page, so the absolute page of any block is recoverable from the output alone, with no manifest to lose.",
      ],
      detail: [
        "Chapter-shaped parts were the first design, and cost three things worth naming. Page numbers came back relative to the part, so absolute pages had to be rebuilt from the outline -- which put the outline inside the GPU stage. Anything the outline failed to list was never converted at all. And the result arrived pre-partitioned, so every later idea about how to divide the book meant paying for the GPU again.",
        "The batch size is chosen so that per-part overhead is noise, a failure costs minutes rather than a book, and the shard balancer has enough units to spread across the GPUs.",
      ],
      doors: [{ href: "/", label: "add a book" }],
      files: ["services/ingest/pipeline/pagesplit.py"],
    },
    {
      id: "book:convert",
      name: "Convert",
      kind: "book",
      n: 3,
      // sharedWith: ["paper"],
      gate: "convert",
      line: "A vision model reads the page images and returns text.",
      reads: "the page batches",
      writes: "one output directory per batch: blocks, and an images folder",
      where: "gpu",
      cost: "Hours per book. The slowest stage in the system, and the only one that leaves this machine.",
      steps: [
        "Upload the batches as a dataset.",
        "Run the converter on rented GPUs, one page at a time, with batches spread across the available devices.",
        "Download the raw output untouched: per batch, a list of blocks each carrying the page it was found on, plus the images lifted off those pages.",
      ],
      rules: [
        "A failed batch is retried on its own. A failure never costs the whole book.",
        "The raw output is kept exactly as the converter wrote it. Everything after this is re-runnable against it without spending GPU again.",
        "This stage makes no decision about structure. It reads pages and returns blocks; what counts as a chapter is decided afterwards, locally.",
      ],
      detail: [
        "This is the only stage that leaves the machine and the only one measured in hours. Everything that does not strictly need a GPU was deliberately moved off it, so that every semantic decision -- where chapters begin, how the book is cut, what a unit is -- happens afterwards, where getting it wrong is free.",
      ],
      doors: [],
      files: [
        "services/ingest/pipeline/kaggle_convert.ipynb",
        "services/ingest/pipeline/kaggle_notebook.py",
        "services/ingest/pipeline/mineru_import.py",
      ],
    },
    {
      id: "book:assemble",
      name: "Assemble",
      kind: "book",
      n: 4,
      // sharedWith: ["paper"],
      gate: "intake",
      line: "The converted pages become one book file with chapters.",
      reads: "the raw converter output, and the book's outline",
      writes: "library/Books/<book>/book.md, and page_index.json beside it",
      where: "local",
      cost: "Seconds, and re-runnable on output already downloaded.",
      steps: [
        "Collect the parts in page order, recovering each block's absolute page from its part's name.",
        "Assign every page to a chapter by page number, using the outline.",
        "Copy the images out and rewrite their links to point at their new home.",
        "Demote every heading inside a chapter body by one level, fence-aware, so the chapter title is the only heading at its level.",
        "Drop a chapter title the converter emitted twice.",
        "Write frontmatter, then each chapter as a heading followed by a machine-readable marker, then its pages.",
        "Write the page index as a separate file, recording which lines of the book each printed page became.",
      ],
      rules: [
        "Chapters are applied by **page range**, after the conversion rather than before it. A mistake in the outline costs a re-run of this file, never a re-run of the GPUs.",
        "**No page is dropped on the floor.** A page no chapter's range claims goes to the last chapter that starts before it, rather than being discarded for not being in the outline.",
        "A chapter the converter produced nothing for is kept, empty and named, so the gap is recorded instead of closing silently.",
        "A fence is closed only by the character that opened it, on a line of nothing but that character. The loose rule mis-closes on rules and ornaments that merely look like fences.",
        "**The page index is a separate file, not markers in the text.** One marker per chapter is affordable; one per page is not.",
      ],
      detail: [
        "Headings inside the content are the trap this stage exists to handle. Converters emit the printed page heading as a top-level heading of its own, which would otherwise sit at the same level as the chapter containing it; and a code listing is full of comment characters that, counted as headings, invent chapters that were never there.",
        "Keeping the page index outside the book is a decision with an arithmetic behind it, and the arithmetic is the opposite of what it looks like. The partitioner's word count skips comments, so a chapter marker costs it nothing -- but the chunker, whose output is pinned against an older implementation, counts every line that is not blank, a table rule or a figure, and an HTML comment is none of those. The chapter markers a book already carries are therefore phantom words to it, and a marker per page would add hundreds more lines of them. Teaching the chunker to skip comments would move its output, which is not a change worth making for bookkeeping. So the bookkeeping goes outside, and carries the book's line and byte count so a reader can tell whether it still describes the same file.",
        "The result lives beside the PDF in the write-denied library, because it can always be rebuilt from the PDF. That is what the library is for: material safe to overwrite, because something more primitive is still held.",
      ],
      doors: [{ href: "/books/{slug}", label: "read the stitched source", perSource: true }],
      files: [
        "services/ingest/pipeline/pageassemble.py",
        "services/ingest/pipeline/pagebook.py",
        "services/ingest/pipeline/assemble.py",
      ],
    },
    {
      id: "book:clean",
      name: "Clean",
      kind: "book",
      n: 5,
      line: "What a PDF repeats on its pages that is not the book is hidden from every stage after this one.",
      reads: "book.md and its page index",
      writes: "library/Books/<book>/book.clean.md, page_index.clean.json and clean.json beside book.md, which is never changed",
      where: "local",
      cost: "A second or two, and nothing to undo but a file.",
      steps: [
        "Split the converted book into paragraphs, leaving out maths, code, headings and the frontmatter, which are never furniture.",
        "Compare them by their words alone, so copies that differ in how the converter read an icon on each page are one block; in a paragraph of a dozen words or fewer, numbers count as wild, for running headers and date lines.",
        "Call a block furniture when it recurs on more than a fifth of the pages: prose does not repeat like that, and a notice on every page does.",
        "Show what was found, each block with how often it repeats and the words it holds, and hide it only when asked.",
        "Write the clean view beside book.md, renumber the page index to its lines, and cut the book again from it.",
      ],
      rules: [
        "**book.md is never changed.** It is what the conversion produced, and the reader compares it with the scan; the clean view is derived from it and can be dropped at any time.",
        "**Every stage after this one reads the text Partition cut,** which partition.json names, so they all agree on what line 120 is. A clean view made from an older book.md is not used.",
        "**Sections are not hidden here.** An appendix or a bibliography is the book's own text; Partition marks front and back matter, and only body units are taught.",
      ],
      detail: [
        "The first book it met carried a pre-publication notice on every page, about a fifth of everything the converted text said, between the paragraphs of its proofs. Partition counted it, segments would have cut around it, and the tutor would have read it out.",
      ],
      doors: [{ href: "/books/{slug}?ch=clean", label: "see what a book's pages repeat", perSource: true }],
      files: ["services/ingest/pipeline/clean.py", "apps/web/src/components/c/CleanStage.tsx"],
    },
    ...tail({ kind: "book", chapter: "chapter", section: "section", shared: ["course", "playlist", "codebase", "custom"] }, 6),
  ],
};

/* ------------------------------------------------------------ a paper */

const PAPER: Flow = {
  kind: "paper",
  title: "A research paper",
  from: "a paper PDF on this machine",
  to: "the knowledge graph",
  line:
    "A paper has no table of contents, no chapter numbers, and a bibliography longer than some of its sections. Everything before the stitch exists to find where the argument stops and the apparatus begins.",
  stages: [
    {
      id: "paper:bound",
      name: "Bound",
      kind: "paper",
      n: 1,
      line: "The bookmarks give the argument; the printed back matter gives where it ends.",
      reads: "a paper PDF on this machine",
      writes: "outline.json",
      where: "local",
      cost: "Seconds, and free to re-run. It runs before any GPU time is committed.",
      steps: [
        "Read the PDF's bookmarks, which a paper emits only for its numbered sections.",
        "Find where the body stops, by looking for a back-matter heading printed on the page -- references, appendix, a reproducibility or ethics statement.",
        "Fall back to citation density when no such heading is printed, bounded so it cannot land inside a related-work section thick with years.",
        "Clip every body section so none runs into the back matter, and give each run of back-matter pages a chapter of its own.",
        "Read the title, the authors and the abstract off the first page.",
      ],
      rules: [
        "**The bookmarks are the body and nothing else.** A paper emits a bookmark from each section command and from nothing else, so there is none for the title block, the abstract or the bibliography. An outline built from them alone ends with a one-page conclusion claiming six pages of references.",
        "**A printed heading always beats a density estimate.** Density is the fallback for papers that print no back-matter heading at all, and it is bounded below by the last body section so it cannot cut the paper in half.",
        "**The names are the interface.** Back matter is named what the paper printed -- References, Appendix -- so the partitioner classifies it from the vocabulary it already has. There is no paper-specific role logic anywhere downstream.",
        "The last heading on a page owns the run that follows it. A page is the smallest thing the conversion can address, and three back-matter headings routinely share one.",
      ],
      detail: [
        "This stage exists because of one failure a book never produces. A paper's structure is real but covers only the middle of the document, so both ends -- the title block, and everything after the conclusion -- have to be found another way.",
        "Back matter is kept, not discarded. Nobody is taught from a bibliography, but a citation has to be able to point at one, and the stage after this reads it.",
      ],
      doors: [{ href: "/", label: "the drop on this pipeline" }],
      files: ["services/ingest/pipeline/paper.py"],
    },
    {
      id: "paper:split",
      name: "Split",
      kind: "paper",
      n: 2,
      sharedWith: ["book"],
      line: "The PDF is cut into flat batches of pages.",
      reads: "a paper PDF on this machine",
      writes: "p0001-0024.pdf, and more where the paper is long",
      where: "local",
      cost: "Seconds. It only slices the file.",
      steps: [
        "Read the page count.",
        "Cut it into fixed page ranges covering every page exactly once.",
        "Name each part for its own first and last page.",
      ],
      rules: [
        "**A batch is a page range and nothing else** -- never a section. The converter renders one page at a time with no context beyond it.",
        "Every page is in exactly one batch, including the bibliography and the appendices.",
        "The part's filename carries its own first page, so the absolute page of any block is recoverable from the output alone.",
      ],
      detail: [
        "Most papers come out as a single batch, which makes this look like a stage that does nothing. It is here because the one that does not fit -- a long paper with a forty-page appendix -- is exactly the one where a per-part retry is worth having, and because the page arithmetic downstream reads the part name rather than assuming there was only ever one.",
      ],
      doors: [],
      files: ["services/ingest/pipeline/pagesplit.py"],
    },
    {
      id: "paper:convert",
      name: "Convert",
      kind: "paper",
      n: 3,
      gate: "convert",
      sharedWith: ["book"],
      line: "A vision model reads the page images and returns text.",
      reads: "the page batches",
      writes: "one output directory per batch: blocks, and an images folder",
      where: "gpu",
      cost: "Minutes rather than hours, and mostly setup. A paper is a fraction of a book and the kernel costs the same to start.",
      steps: [
        "Upload the batches as a dataset.",
        "Run the converter on rented GPUs, one page at a time.",
        "Download the raw output untouched: per batch, a list of blocks each carrying the page it was found on, plus the images lifted off those pages.",
      ],
      rules: [
        "A failed batch is retried on its own. A failure never costs the whole source.",
        "The raw output is kept exactly as the converter wrote it. Everything after this is re-runnable against it without spending GPU again.",
        "This stage makes no decision about structure. Two columns, floated figures and a bibliography all arrive as blocks in reading order, and what they mean is decided locally.",
      ],
      detail: [
        "The same kernel as a book's, with the economics upside down: a short paper spends more time starting the machine than using it. One paper per kernel is the current shape, and batching several into one run is the obvious saving and is not built.",
      ],
      doors: [],
      files: [
        "services/ingest/pipeline/kaggle_convert.ipynb",
        "services/ingest/pipeline/kaggle_notebook.py",
        "services/ingest/pipeline/mineru_import.py",
      ],
    },
    {
      id: "paper:assemble",
      name: "Assemble",
      kind: "paper",
      n: 4,
      gate: "intake",
      sharedWith: ["book"],
      line: "The converted pages become one file with sections.",
      reads: "the raw converter output, and the paper's outline",
      writes: "library/Papers/<paper>/book.md, and page_index.json beside it",
      where: "local",
      cost: "Seconds, and re-runnable on output already downloaded.",
      steps: [
        "Collect the parts in page order, recovering each block's absolute page from its part's name.",
        "Assign every page to a section by page number, using the outline.",
        "Copy the images out and rewrite their links to point at their new home.",
        "Demote every heading inside a section body by one level, fence-aware.",
        "Write frontmatter, then each section as a heading followed by a machine-readable marker, then its pages.",
        "Write the page index as a separate file, recording which lines of the file each printed page became.",
      ],
      rules: [
        "Sections are applied by **page range**, after the conversion rather than before it. A mistake in the bounding costs a re-run of this file, never a re-run of the GPUs.",
        "**No page is dropped on the floor.** A page no section's range claims goes to the last section that starts before it.",
        "**A footnote is text, not furniture.** Running heads and folios are dropped; a footnote is written once, for one page, and is often the densest line on it. Treating them alike discards every one of them, and in a paper that is where the citations live.",
        "The same assembler as a book's, byte for byte. Only the outline feeding it was built differently.",
      ],
      detail: [
        "Papers are where the furniture rule was found to be wrong. A footnote looks like page furniture to a classifier -- small type, bottom of the page, same position every time -- and is the opposite: the only thing on the page written for that page alone.",
        "A figure is addressed relative to the folder holding this source, so the route that serves it has to resolve against the shelf the source actually sits on. Resolving every source under the books directory found nothing for a paper, and its figures were extracted, written to disk, linked correctly and served as missing.",
        "The result lives beside the PDF in the write-denied library, because it can always be rebuilt from the PDF.",
      ],
      doors: [{ href: "/books/{slug}", label: "read the stitched source", perSource: true }],
      files: [
        "services/ingest/pipeline/pageassemble.py",
        "services/ingest/pipeline/pagebook.py",
        "services/ingest/pipeline/assemble.py",
      ],
    },
    {
      id: "paper:cite",
      name: "Cite",
      kind: "paper",
      n: 5,
      line: "The bibliography becomes references, and the library is searched for both ends of every edge.",
      reads: "the paper's back matter, and every other source's stitched markdown",
      writes: "a citation record: references, links out, cited by",
      where: "local",
      cost: "Seconds, and nothing leaves this machine.",
      steps: [
        "Take the bibliography's page range from the outline rather than detecting it a second time.",
        "Split it on its hanging indent: entry lines sit at the margin and their continuations are indented.",
        "Drop the running header, which shares the margin and would otherwise begin a phantom entry on every page.",
        "Parse each entry into authors, year and title, anchored on the first sentence boundary rather than on the year.",
        "Match each reference against the titles of sources already held, and search every other source's text for mentions of this paper.",
      ],
      rules: [
        "**Nothing touches the network.** A resolver would give canonical titles and identifiers for references not held, and would also tell a third party what is being read. The offline half is what exists.",
        "**Reading the indent beats reading the words.** Citation styles disagree about whether an entry opens with a surname or a given name, and a pattern for one misses the other entirely; the indent means the same thing in both. Reading the words found a fraction of the entries that reading the indent did.",
        "A title must be long enough to be a title before it may match. A two-letter key matched a whole book, because it occurred inside one of that book's own words.",
        "**A surname alone is never a citation.** The same surname appears in two unrelated sources on this shelf citing other people entirely, so it counts only when a distinctive word of the title stands near it.",
        "Both directions are recorded, because they are found differently: what this paper cites comes out of its bibliography, and what cites this paper comes out of searching everything else.",
      ],
      detail: [
        "This is the one stage a book does not have, and it is most of the reason for holding papers at all. A book is a closed world that mostly refers to itself; papers are a graph, and the edges between them are the point of having more than one.",
        "The direction that pays is the one that costs more to find. The only mention anywhere else on this shelf of the first paper taken in was a footnote in a book -- and footnotes were being discarded by the assembler until that was fixed. An edge that exists in the material is worth nothing if the material never reached disk.",
        "Read on the paper's References channel: what it cites, those held here marked, and what in the library cites it with the sentence that does. It runs when the channel is opened and is remembered until the paper's text or outline changes.",
      ],
      doors: [{ href: "/books/{slug}?ch=references", label: "see what it cites, and what cites it", perSource: true }],
      files: ["services/ingest/pipeline/cite.py", "apps/web/src/app/api/books/[slug]/references/route.ts", "apps/web/src/components/b/References.tsx"],
    },
    ...tail(
      {
        kind: "paper",
        chapter: "section",
        section: "sub-section",
        shared: ["book", "playlist", "codebase", "site"],
      },
      6,
    ),
  ],
};

/* --------------------------------------------------- a hybrid source */

const COURSE: Flow = {
  kind: "course",
  title: "Hybrid: Markdown, PDFs and folders, in order",
  from: "Markdown files, PDFs and folders of them, in the order you give (notes, a guide with its figures, lecture decks, papers)",
  to: "lessons with a tutor",
  line:
    "Anything in any order becomes one source: each file a chapter, in the order you give. Markdown is read as it is, the pictures it shows copied beside it; PDFs are converted on Kaggle in one job. Everything is stitched into one book.md, and from the stitch on it is taught as a book is. It replaced the paper, the several PDFs and the document.",
  stages: [
    {
      id: "course:order",
      name: "Order",
      kind: "course",
      n: 1,
      line: "The files are put in the order you give, before anything is spent.",
      reads: "Markdown files, PDFs and folders of them, in the order you give (notes, a guide with its figures, lecture decks, papers)",
      writes: "course.json (kind hybrid): the chapters in order, each a Markdown file or a PDF",
      where: "person",
      cost: "Nothing.",
      steps: [
        "Whatever is added goes at the end of the list: a typed path, chosen files, a chosen folder or dropped files. A folder stands for its own Markdown and PDF files, by their paths inside it, numbers read as numbers (hybridsource.py expand).",
        "Files chosen in the browser are copied to this machine first, a folder with its own layout, so a Markdown file still finds the pictures beside it.",
        "Each entry is one chapter, named by its first heading or its file name; drag it, or move it with its arrows, and rename it.",
        "Making the source records the order; it is never re-read from the names. Its Markdown is read at once (course.prepare_md), every picture it shows on this machine copied beside its chapter; one that is not there becomes a note saying so.",
      ],
      rules: [
        "**The order is the learner's.** Nothing is sorted after the list is made.",
        "**A source of Markdown alone needs no Kaggle**: it is stitched when it is made and can be cut and taught at once.",
      ],
      detail: [
        "Kept under the course's name inside (library/Courses, course.json), so everything that serves a course (its PDF beside a chapter, its page index) serves a hybrid source too; a Markdown chapter simply has no PDF.",
      ],
      doors: [{ href: "/new?kind=course", label: "add a hybrid source" }],
      files: ["services/ingest/pipeline/hybridsource.py", "services/ingest/pipeline/course.py", "apps/web/src/components/HybridIntake.tsx", "apps/web/src/app/api/hybrid/route.ts", "apps/web/src/app/api/hybrid/upload/route.ts"],
    },
    {
      id: "course:convert",
      name: "Convert",
      kind: "course",
      n: 2,
      gate: "convert",
      line: "Its PDFs are converted on Kaggle in one job, as a book's pages are; its Markdown is already read.",
      reads: "course.json and the PDFs",
      writes: "one book.md a part, under the course's folder",
      where: "gpu",
      cost: "Kaggle GPU time, as for a book of the same pages; parts run one at a time.",
      steps: [
        "Take each part in order; skip one already converted, so a run that stops resumes where it stopped.",
        "Convert it with the book converter (run.py, MinerU on Kaggle) as a plain run of pages: a deck has no contents page, so no outline is looked for.",
        "Record a part that fails, with why, and go on to the next; stitch what did convert at the end either way.",
      ],
      rules: [
        "Each PDF converts separately, so where one ends and the next begins is exact rather than found again in the text.",
        "Parts run in sequence, not at once, so a course does not race itself for the GPU quota.",
      ],
      detail: [
        "Converting the PDFs one by one, rather than stitching the PDFs into one first, keeps each chapter's edges exact: stitched first, the converter would have to find again where one deck ends and the next begins, and nothing in the pages says so reliably.",
      ],
      doors: [],
      files: ["services/ingest/pipeline/course.py", "services/ingest/pipeline/run.py"],
    },
    {
      id: "course:stitch",
      name: "Stitch",
      kind: "course",
      n: 3,
      gate: "intake",
      line: "The parts' markdown is joined into the one book.md every later stage reads, each lecture a chapter.",
      reads: "the parts' book.md files, in course order",
      writes: "book.md with a ke:chapter marker naming each lecture, and the page index",
      where: "local",
      cost: "Seconds.",
      steps: [
        "Join each lecture's parts in part order into one chapter, its figures renamed so they cannot collide.",
        "Mark each chapter with its lecture number, so the reader can show the PDF it came from.",
        "Report any part that did not convert rather than leave a silent gap.",
        "From here the source is a book: Clean, Partition, Segments, the tutor and keeping run on it unchanged.",
      ],
      rules: [
        "**Every later stage is the book's.** Nothing downstream has a course case: the stitch writes what a book's stitch writes.",
        "A part missing from the stitch is named in its report, never left as a silent gap between lectures.",
      ],
      detail: [
        "Because each lecture becomes a marked chapter, no contents page or outline is needed: Partition reads the chapter markers the stitch left, the way it reads a book's.",
      ],
      doors: [{ href: "/books/{slug}", label: "read the stitched source", perSource: true }],
      files: ["services/ingest/pipeline/course.py"],
    },
    ...tail({ kind: "course", chapter: "lecture", section: "section", shared: ["book", "playlist", "codebase", "custom"] }, 4),
  ],
};

const PLAYLIST: Flow = {
  kind: "playlist",
  title: "A lecture course",
  from: "a playlist or video URL",
  to: "lessons with a tutor",
  line:
    "A course arrives as speech, in pieces somebody else chose. The work before the stitch is turning sound into text; the work of the stitch is finding where the real chapters are, because a video is not one.",
  stages: [
    {
      id: "playlist:fetch",
      name: "Fetch",
      kind: "playlist",
      n: 1,
      line: "The audio is downloaded, here.",
      reads: "a playlist or video URL",
      writes: "one audio file per video, and a record of what each is",
      where: "local",
      cost: "Network time. Resumable, and it skips what it already has.",
      steps: [
        "Resolve the URL to a list of entries. A playlist and a single video are both lists, so there is no second code path.",
        "Ask for the **original** audio track, then any English one, and only then whatever is on offer.",
        "Ask for a low bitrate while doing it.",
        "Download each entry's audio, resuming a partial file and skipping any already finished.",
        "Record the title, duration and identity of each, numbered in playlist order.",
      ],
      rules: [
        "**The audio is fetched from this machine, not from the GPU.** The host serves a couple of requests to a datacentre and then refuses with a bot check, so the download has to come from somewhere that looks like a person.",
        "**The original audio track is demanded by name.** Asking for the best audio is not the same thing and is actively wrong here.",
        "A low bitrate is asked for deliberately. Speech recognition resamples to 16 kHz mono on arrival, so anything much above that is bytes thrown away, and asking for less roughly halves the upload.",
        "The download resumes rather than restarting, and never deletes a part file on failure, so a dropped connection costs only the file it was on.",
        "Playlist order is recorded here and used everywhere downstream. It is the one ordering that is actually authored.",
      ],
      detail: [
        "Fetching on the kernel would have been better and was tried first. The probe found the host serving two requests and then refusing three in a row with a bot check, which is why this stage exists separately on the near side of the network.",
        "**The track selection is the expensive lesson in this flow.** The host auto-dubs videos into other languages and offers each dub as its own audio track, and the obvious request -- best audio -- takes whichever sorts first. On one playlist that silently delivered a different language for half the videos. The transcripts were not hallucinated: the model correctly transcribed a dub, and nothing in the word count, the coverage or the window statistics looked wrong. A failure that every downstream number agrees with is the kind you only catch by reading the output, so the fix is in the request rather than in a check afterwards.",
        "No audio processing happens here. The stream is taken as served and the resampling is done where there is already an ffmpeg, which keeps this stage to a network call and a file.",
      ],
      doors: [],
      files: ["services/ingest/transcribe/fetch.py", "services/ingest/transcribe/run.py"],
    },
    {
      id: "playlist:window",
      name: "Window",
      kind: "playlist",
      n: 2,
      line: "Each recording is cut into windows, in silence.",
      reads: "the uploaded audio",
      writes: "a list of window boundaries per recording",
      where: "gpu",
      cost: "Part of the same kernel run as the transcription. Its arithmetic is testable here without spending any.",
      steps: [
        "Resample the audio and run a silence detector over it, collecting the quiet intervals.",
        "Turn those into window boundaries, preferring a cut in a silence near the target length.",
        "Fall back to a hard cut only where speech genuinely runs past the maximum window.",
      ],
      rules: [
        "**Cuts land in silence, never on a clock.** A blind cut eventually falls mid-word, and the two halves are then transcribed as two different plausible words.",
        "That failure is invisible in the output -- it reads as a perfectly ordinary sentence -- which is why the rule is structural rather than something checked afterwards.",
        "A window has a maximum as well as a target, because the model is trained on utterances of a few tens of seconds and silently stops early on much more than that.",
      ],
      detail: [
        "This runs on the kernel, with the transcription, because that is where the audio and the ffmpeg are. It is written as a module of its own anyway, and the notebook embeds its source verbatim at build time -- so there is one copy of the arithmetic, and it can be tested on this machine rather than by spending GPU quota to find out it is wrong.",
      ],
      doors: [],
      files: ["services/ingest/transcribe/segment.py"],
    },
    {
      id: "playlist:transcribe",
      name: "Transcribe",
      kind: "playlist",
      n: 3,
      gate: "transcribe",
      line: "Speech becomes text, window by window.",
      reads: "the audio and its windows",
      writes: "a plain-text transcript per video, and a record of each window's start",
      where: "gpu",
      cost: "The expensive stage of this flow. It and the windowing are the same kernel run, and the only work that leaves this machine.",
      steps: [
        "Ship the audio to a rented GPU as a dataset, with the video list beside it so the kernel needs no lookup of its own.",
        "Transcribe each window with a speech model, a batch of windows at a time.",
        "Stitch the window texts back into one transcript, keeping the time each window started.",
        "Measure how English the result reads, and flag any transcript that comes back far below the rest.",
        "Download the results into an emptied directory, and copy out only the files this run's manifest names.",
      ],
      rules: [
        "Window starts are kept because they are the only provenance a transcript has. There is no page number to cite.",
        "**A transcript that does not read as the expected language is flagged, not dropped.** It is the signature of an auto-dub that got through the track selection, and the model transcribing a dub correctly looks like success everywhere else.",
        "The download goes into a directory emptied first, and only files named in this run's manifest are promoted. Fetching into a directory that already has results keeps the previous run's and reports them as this one's.",
        "The server-side time cap is never left off: it is the only cancel this side has.",
      ],
      detail: [
        "A transcript is a weaker source than a converted page: no typography, no emphasis, and no structure beyond the clock. Everything the rest of this flow does to it is an attempt to recover structure the medium never carried.",
        "The audio is not thrown away -- it stays in the working directory, which is what lets a re-run skip what it already has. It is working material rather than source: the transcript is what every later stage reads, and it is the transcript that is kept under the library.",
      ],
      doors: [],
      files: [
        "services/ingest/transcribe/run.py",
        "services/ingest/transcribe/notebook.py",
        "services/ingest/transcribe/lang_probe.py",
      ],
    },
    {
      id: "playlist:merge",
      name: "Merge",
      kind: "playlist",
      n: 4,
      line: "Each transcript becomes a markdown document the rest of the desk can read.",
      reads: "the transcripts, and slide text where a stage produces any",
      writes: "NN-<title>.md — frontmatter, and a timestamp heading per window",
      where: "local",
      cost: "Seconds. Off by default, which is a trap: without it a wholly successful run leaves only plain text.",
      steps: [
        "Take each successful transcript and give it frontmatter: title, duration, word count.",
        "Write a heading at each window's start time, then what was said in it.",
        "Where slide text exists, assign each window to the slide it spent most of its time on and write the two as separate labelled blocks.",
        "Where a slide is shown again, reference the first time rather than reprinting it.",
      ],
      rules: [
        "**Every sentence appears exactly once.** A window straddling a slide change goes to the slide it spent most of its time on, not to both -- duplicated speech reads as the speaker repeating themselves.",
        "**Shown and said are never blended.** Slide text was read off a screen by a converter and spoken text came from an audio model; they have different failure modes, so they stay in separate labelled blocks and whatever reads this can weigh them differently.",
        "No slides is not a failure. The document degrades to a timestamped transcript, because a lecture with no slides is still a lecture and a failed slide pass should not cost the transcript too.",
        "A repeated slide is counted once. A lecture camera cuts to the room and back, so the same slide is captured many times, and counting the captures would overstate the deck.",
      ],
      detail: [
        "**As the pipeline stands, this always runs without slides**, because nothing upstream captures any yet. So in practice it is the stage that turns a plain transcript into a document with frontmatter and timestamps -- and that frontmatter is what every consumer downstream actually globs for. It is off by default, which is why a transcription can succeed completely and still leave nothing the next stage will pick up.",
        "The slide weave is written and waiting. Separately each half is half a lecture: a transcript full of “as you can see here” with no here, and a deck of bullet points with no argument connecting them. Together and in order they are the lecture.",
        "The document is built for something that will read it without having watched the video, so exactly-once and never-blended matter more than how it looks.",
      ],
      doors: [],
      files: ["services/ingest/transcribe/merge.py"],
    },
    {
      id: "playlist:stitch",
      name: "Stitch",
      kind: "playlist",
      n: 5,
      gate: "intake",
      line: "The per-video files become one book with real chapters.",
      reads: "library/Playlists/<course>/*.md",
      writes: "packages/tutor/state/<course>/book.md",
      where: "local",
      cost: "Seconds. It reads what the transcription already wrote and downloads nothing.",
      steps: [
        "Read the videos in playlist order.",
        "Read the numbering out of the titles, and group consecutive videos into chapters on it.",
        "Fold each video's timestamp headings into comments.",
        "Keep the timestamps as headings in any video too long to cut another way, because there they are the only structure that exists.",
        "Write the result as one file: frontmatter, a chapter per lecture, a section per video.",
      ],
      rules: [
        "**Order comes from the playlist, never from the parsed numbers.** Numbering in the wild repeats, skips, and collides with hands-on sessions that share a lecture's number. A parsed number only decides *whether a new chapter starts*, and only when it is the next one up.",
        "**A timestamp is not a section.** Left as headings they are cut points named after a clock, and the partitioner would faithfully produce units called by the time of day. They are provenance, so they become comments -- skipped by every word count, still readable by anything that wants to jump to the moment.",
        "Where a source has no numbering at all, every video becomes its own chapter. That is a worse shape, and it is the honest one.",
      ],
      detail: [
        "**A video is not a chapter**, and that is the whole difficulty of this flow. A course of short videos is a pile of short chapters, and the partitioner -- which exists to cut a chapter down to something teachable -- has nothing left to do with them. The titles usually already say where the real chapters are, so the grouping reads that, and the file comes out with a book's shape: the shape every later stage was built for.",
        "Nothing here downloads, transcribes or spends GPU. It is pure restructuring of text already on disk, so getting the grouping wrong costs a re-run of one local file.",
      ],
      doors: [{ href: "/books/{slug}", label: "read the stitched source", perSource: true }],
      files: ["services/ingest/pipeline/playlist.py"],
    },
    ...tail({ kind: "playlist", chapter: "lecture", section: "video", shared: ["book", "course", "codebase", "custom"] }, 6),
  ],
};

/* ------------------------------------------------------- a repository */

const CODEBASE: Flow = {
  kind: "codebase",
  title: "A repository",
  from: "a local path or a repository URL",
  to: "lessons with a tutor",
  line:
    "A repository is already text, so nothing is converted. Its code is read into a graph of what depends on what, a model plans where to start and which files make up each unit, and those units are segmented and taught like any other source.",
  stages: [
    {
      id: "codebase:resolve",
      name: "Resolve",
      kind: "codebase",
      n: 1,
      gate: "intake",
      line: "The repository is located, and cloned only if it is not already here.",
      reads: "a local path or a repository URL",
      writes: "nothing, when it is already on disk",
      where: "local",
      cost: "Nothing for a local path; one shallow clone otherwise.",
      steps: [
        "A path is used where it lies.",
        "A URL is cloned at depth one, with no tags, no submodules and the hooks path pointed at nothing.",
        "A clone that is already there is reused rather than fetched again.",
      ],
      rules: [
        "A clone is shallow, takes no submodules and runs with hooks disabled. A repository is untrusted input, and a hook is executable.",
        "Only a recognised repository URL is cloned. Anything else has to be a directory that already exists, or the stage stops.",
        "Nothing is copied into the library. The repository is already on the machine, so everything derived lands in the state directory beside the other artefacts.",
      ],
      detail: [
        "The library exists for material that cannot be recovered -- a converted book beside its PDF, a transcript whose audio is gone. A repository is neither: it has its own origin and its own history, so copying it in would mean storing a worse copy of something that already versions itself.",
      ],
      doors: [],
      files: ["services/ingest/pipeline/codebase.py"],
    },
    {
      id: "codebase:survey",
      name: "Survey",
      kind: "codebase",
      n: 2,
      line: "What the system is: its stack, its entry points, its areas and its commands.",
      reads: "the repository, for reading only",
      writes: "packages/tutor/state/<repo>/survey.json and codebase.json",
      where: "local",
      cost: "Seconds. It opens files and closes them.",
      steps: [
        "Walk the tree, skipping everything that is not source: version control, virtual environments, caches, build output, lockfiles, minified bundles and binaries.",
        "Mark anything over the size cap as oversized, rather than dropping it.",
        "Classify what is left as prose, code or data, and count the languages.",
        "Name the stack from whichever manifests are present.",
        "Find the entry points: files named like one, or a top-level module that runs itself.",
        "Lift the commands a person would run out of the make targets and the package scripts.",
        "Group the files by top-level directory into areas, heaviest first, and ask git for the branch and commit.",
      ],
      rules: [
        "**Nothing in a repository is ever executed.** Not a build, not a test, not a hook, not a script. The survey records the test command as *text* so a person can run it.",
        "The one command this stage runs is git, read-only, and only where there is a checkout to ask. Never a fetch, never a write: a survey that mutated the thing it surveyed would be a bug.",
        "A file over the size cap is marked, not dropped, so the shape of the area stays honest.",
        "Everything here is read off the tree and the manifests, so it costs nothing and **cannot invent**. The judgements -- where to begin, what a design is for -- belong to the plan and the tutor.",
      ],
      detail: [
        "Skipping the environment is most of the work. A checkout can be hundreds of megabytes on disk and a fraction of a percent of that in actual source; the difference is a virtual environment, a type-checker cache and compiled files. Reading those would bury the thing being learned under machine output.",
        "A repository is untrusted input, and the one safe thing to do with untrusted input is read it.",
        "The survey deliberately stops short of understanding. It is the structural half -- stack, entry points, areas, tests, commands -- and it is separate precisely because it is the half that cannot be wrong in an interesting way.",
      ],
      doors: [],
      files: ["services/ingest/pipeline/codebase.py"],
    },
    {
      id: "codebase:graph",
      name: "Graph",
      kind: "codebase",
      n: 3,
      gate: "graph",
      line: "What depends on what, read from the code: between files, inside a file, and along one function's path.",
      reads: "every source file in the repository, for reading only",
      writes: "packages/tutor/state/<repo>/codegraph.json",
      where: "local",
      cost: "Seconds, with no model and nothing executed. It is built when the repository is added, and can be built again from its page.",
      steps: [
        "Find what each file imports, and resolve each import to a file in the repository where it names one.",
        "Find each file's functions, classes and methods: with Python's own parser for Python, and by pattern for JavaScript and TypeScript.",
        "For each function, find which other functions it refers to, in its own file and through its imports.",
        "Name the groups of files that depend on each other.",
      ],
      rules: [
        "**Nothing in the repository is run.** A parser builds a tree of the code and does not execute it.",
        "**Each file says how far it can be trusted:** read by a parser, found by pattern, or imports only.",
        "A method called on an object cannot be followed without running type inference, so it is not drawn. A missing link means not found, not absent.",
        "Tests are left out, because they import everything and would crowd out the real structure.",
      ],
      detail: [
        "Foundations sit on the left and what depends on them on the right, so the order to read a repository in can be seen from the drawing.",
      ],
      doors: [{ href: "/books/{slug}?ch=graph", label: "see what depends on what", perSource: true }],
      files: ["services/ingest/pipeline/codegraph.py", "services/ingest/pipeline/imports.py"],
    },
    {
      id: "codebase:plan",
      name: "Plan",
      kind: "codebase",
      n: 4,
      gate: "plan",
      line: "A model reads the graph and decides where to start, and what to teach in what order.",
      reads: "codegraph.json, the survey's entry points, and the README",
      writes: "codeplan.json, and the text and units the later stages read",
      where: "model",
      cost: "One call for the whole repository, and a second only when the first answer is refused.",
      steps: [
        "List every source file so that it follows what it depends on, with its size, functions and links.",
        "Ask for the one file a newcomer should read first, and an ordered list of units, each a group of files teaching one idea.",
        "Check that every file is in exactly one unit or is skipped with a reason, and send any faults back for one retry.",
        "Write the units as hidden text, with each function as its own block so a segment can end at a function.",
        "**Grounded, the other approach** (after PocketFlow-Tutorial-Codebase-Knowledge, tried first in the sandbox's codestudy task): a model finds the repository's core abstractions, ideas that may span files, relates them and orders them for a newcomer, and writes a chapter on each. Each abstraction becomes a unit, split into parts when it is longer than a sitting. Every relationship is checked against the graph, every chapter's code is quoted as written or labelled simplified, and the study is kept in codestudy.json and shown under the plan. A study reviewed in the sandbox can be adopted as it is, with no model asked.",
      ],
      rules: [
        "**The model decides and the code checks.** A plan that loses a file or invents one is refused, and the last good plan stays in place.",
        "A unit too large to learn in one go is refused, unless it is a single large file.",
        "Nobody reads the text it writes. A repository is logically readable already, so the Convert and Partition pages redirect here.",
        "A file taught before something it depends on is allowed and shown, since starting from the entry point can be the clearer way in.",
        "A new plan changes what each unit holds, so all segments are discarded and any sittings are moved aside rather than deleted.",
      ],
      detail: [
        "The graph can say what depends on what. It cannot say where a person should begin, which is a judgement about what makes the rest make sense.",
      ],
      doors: [{ href: "/books/{slug}?ch=plan", label: "see the teaching order", perSource: true }],
      files: ["services/ingest/pipeline/codeplan.py", "services/ingest/pipeline/codestudy.py", "apps/web/src/components/CodePlan.tsx"],
    },
    // A repository's units come from its plan, so it has no partition stage.
    ...tail({ kind: "codebase", chapter: "unit", section: "function", shared: ["book", "course", "playlist", "custom"] }, 4).filter(
      (t) => t.name !== "Partition",
    ),
  ],
};

const SITE: Flow = {
  kind: "site",
  title: "A website",
  from: "one URL",
  to: "the knowledge graph",
  line:
    "A site is the only source that is not a file somebody hands over: it has to be found, one page at a time, from somebody else's server. So the crawl is a separate stage from reading the pages, and it writes the bytes down before it reads them — a PDF converts the same way tomorrow and a page does not.",
  stages: [
    {
      id: "site:intake",
      name: "Intake",
      kind: "site",
      n: 1,
      gate: "intake",
      line: "A URL is accepted and a folder is made for what comes back.",
      reads: "one URL",
      writes: "library/websites/<site>/",
      where: "local",
      cost: "Nothing. One request, to read robots.txt and see that the host answers.",
      steps: [
        "Check the URL parses and names a host.",
        "Make the source folder, named from the domain.",
        "Read robots.txt, so a site that refuses is refused here rather than after a folder exists.",
      ],
      rules: [
        "**What robots.txt says is found out at the intake, while there is still nothing to undo.** It is followed by default and can be turned off, because the two are different questions: that file tells crawlers what is worth indexing as much as what is off limits, and a page listed in it is still one the server hands to anyone who asks.",
        "The folder is named from the domain, not from the page title: a title changes and a folder name is a slug that other things remember.",
      ],
      detail: [
        "Separate from the crawl because the crawl is the long, interruptible, partly-remote part and this is a parse and a mkdir. Keeping them apart is what lets the crawl be resumed without re-deciding what the source is.",
      ],
      doors: [],
      files: ["apps/web/src/app/api/sites/route.ts"],
    },
    {
      id: "site:crawl",
      name: "Crawl",
      kind: "site",
      n: 2,
      gate: "crawl",
      line: "Every page under the domain is fetched once and written to disk.",
      reads: "a start URL",
      writes: "library/websites/<site>/pages/*.html, and pages.json",
      where: "local",
      cost:
        "One request at a time, with a pause between them. Network time, and somebody else's server capacity — which is the cost that constrains the design.",
      steps: [
        "Read robots.txt and follow it by default. A site that cannot be asked is treated as having said nothing.",
        "Seed the queue from sitemap.xml where there is one, and from the start URL.",
        "Fetch breadth first, saving each page's HTML verbatim before anything is read out of it.",
        "Follow links that stay under the same registrable domain, including its subdomains, and no others.",
        "Rewrite pages.json after every page, so an interrupted crawl never claims more than the folder holds.",
      ],
      rules: [
        "**The saved bytes are the artefact.** Every later question — what is the text, what does it link to, what changed — is answered from the file. A fetch that was not saved cannot be repeated, because the site will have moved on.",
        "**The scope is the domain, not the host.** A site can be spread across subdomains, and scoping to the exact host would fetch one page and call that a website. A link off the domain is recorded and not followed — a source is one site, and a crawl that wanders is no longer a source of anything in particular.",
        "**The sitemap is a hint, not an inventory.** The site this was built against omits from its sitemap a subdomain its own homepage links to, so the sitemap seeds the queue and the links extend it.",
        "Requests are sequential and separated by a delay, raised to whatever a Crawl-delay asks for. This is self-interest as much as courtesy: requests from one address with no gap between them is what gets the address rate-limited, and a blocked crawl has not read what you wanted. The page cap bounds the cost of a misread link pattern for the same reason.",
        "A fragment is a position within a page, not a page. Normalising them away is what keeps one document from being fetched under several names.",
        "Only HTML is a page. A PDF or an image behind a link is a file the site serves, and fetching it here would quietly turn a crawl into a download.",
      ],
      detail: [
        "Breadth first because depth means something here: the pages one click from the entry are what the site is about, while a depth-first walk spends the page budget deep inside a paginated list before it has seen the second section.",
        "**Boilerplate removal is attempted and then checked, never simply done.** The first version stripped nav, header and footer before taking the text, and the first site it met keeps its entire homepage inside a header element — which was reported as having no words at all, with an empty main element sitting there as a fallback that agreed. Now the removal happens on a copy and is kept only if what remains is still most of the page. A heuristic that can empty a document has to be allowed to fail.",
        "That bug cost no requests to fix. The HTML was already on disk, so the correction was a local re-read rather than a second crawl — which is the whole argument for saving the bytes first.",
      ],
      doors: [{ href: "/books/{slug}?ch=pages", label: "the pages and their links", perSource: true }],
      files: ["services/ingest/pipeline/crawl.py"],
    },
    {
      id: "site:stitch",
      name: "Stitch",
      kind: "site",
      n: 3,
      line: "The saved pages become the one book.md the rest of the desk reads.",
      reads: "the saved HTML",
      writes: "library/websites/<site>/book.md",
      where: "local",
      cost: "Seconds. No network, and repeatable.",
      steps: [
        "Re-read the text out of each saved page.",
        "Write one chapter per page, in crawl order, so the entry page comes first.",
        "Record each page's URL in a comment above its chapter.",
        "State the chapter's role as body.",
      ],
      rules: [
        "**Every chapter states its role.** A site has no preface and no bibliography, and the partition's rule that a very short chapter is a title page would drop real pages out of the body. The stage that knows these are pages says so, and the partition believes it.",
        "The URL is a comment, not a heading. Word counts skip a comment line, so provenance costs nothing and a later stage can still say which page a passage came from.",
        "A page whose saved HTML yields no text is left out rather than written as an empty chapter.",
      ],
      detail: [
        "This is the same move the course flow makes, for the same reason: both are many documents that have to arrive as one, and both have an order that the book heuristics cannot see. The alternative was a second partitioner, which is a great deal of machinery to avoid writing a role into a comment.",
      ],
      doors: [{ href: "/books/{slug}", label: "read the stitched source", perSource: true }],
      files: ["services/ingest/pipeline/crawl.py", "services/ingest/pipeline/partition.py"],
    },
    ...tail({ kind: "site", chapter: "page", section: "heading",
           shared: ["book", "paper", "playlist", "codebase"] }, 4),
  ],
};

// Off for now: the focus is books and playlists.
/* ------------------------------------------------------- a document */

const DOCUMENT: Flow = {
  kind: "custom",
  title: "A document (before hybrid)",
  from: "a Markdown file",
  to: "lessons with a tutor",
  line:
    "Text that is already text: notes, a paper written in Markdown, or this system's own manual given back to it to be taught. Nothing to convert; its headings are its chapters. New Markdown comes in as a hybrid source; documents made before it, and the manual, still work this way.",
  stages: [
    {
      id: "custom:put-in",
      name: "Put in",
      kind: "custom",
      n: 1,
      gate: "intake",
      line: "A Markdown file becomes a source: its text kept as it is, registered so the shelf lists it.",
      reads: "a Markdown file",
      writes: "packages/tutor/state/<slug>/book.md (the text, under a short header) and document.json (its registration)",
      where: "local",
      cost: "Nothing.",
      steps: [
        "Add a source, A document: choose a .md or .txt file and give it a title. Or, in the machine's How it works, Learn this system gives the system its own manual (docs/MORPHE.md).",
        "The title becomes the source's name (lower case, words joined by hyphens); a header of its own frontmatter is dropped, and the text is kept as it is under a header naming the source.",
        "document.json registers it, so the shelf lists it as a document and its room opens at Partition: there is nothing to convert, and Clean does not apply to text with no pages.",
      ],
      rules: [
        "A name another kind of source already holds is refused, so a document never writes over a playlist or a repository.",
        "Putting in a document of the same name refreshes it: the stages after it see their outputs are out of date, and sittings already taught stay as they were.",
        "At most 4 MB of text.",
      ],
      detail: [
        "It was made so the system could be taught itself: its manual, generated from this same map, goes in as a document and comes out as sittings, the way any book does.",
      ],
      doors: [{ href: "/new", label: "add a document" }, { href: "/books/{slug}", label: "read it", perSource: true }],
      files: ["apps/web/src/app/api/sources/document/route.ts"],
    },
    ...tail({ kind: "custom", chapter: "chapter", section: "section", shared: ["book", "course", "playlist", "codebase"] }, 2),
  ],
};

export const FLOWS: Flow[] = [BOOK, COURSE, PLAYLIST, CODEBASE, DOCUMENT /*, PAPER, SITE */];

/** The kinds that have a flow, in drawing order. */
export const LANES: SourceKind[] = FLOWS.map((f) => f.kind);

export const STAGES: Stage[] = FLOWS.flatMap((f) => f.stages);

export function flow(kind: SourceKind): Flow | undefined {
  return FLOWS.find((f) => f.kind === kind);
}

export function stage(id: string): AnyStage | undefined {
  return ALL_STAGES.find((s) => s.id === id);
}

/* ------------------------------------------------ the rest of the system */

/**
 * The parts that are not a source's pipeline: the knowledge graph, and what stands
 * around the sources. Drawn in the same shape as a flow, so Help can browse and
 * search them the same way, and so the Librarian can answer from them.
 */
function part(kind: PartKind, n: number, name: string, rest: Omit<Stage<PartKind>, "id" | "name" | "kind" | "n">): Stage<PartKind> {
  return { id: `${kind}:${name.toLowerCase().replace(/[^a-z]+/g, "-")}`, name, kind, n, ...rest };
}

const GRAPH: Flow<PartKind> = {
  kind: "graph",
  title: "The knowledge graph",
  from: "what a sitting taught",
  to: "nodes in four layers: the tutor's words, mathematics, its form in homotopy type theory as it was taught, and its check in Lean or Agda",
  line:
    "Only what mathematics can state is kept, each piece as it was taught, then stated and checked. What a sitting taught that cannot be stated is listed apart, with why.",
  stages: [
    part("graph", 1, "What was taught", {
      line: "Each piece of mathematics a sitting taught, kept as a node: in the tutor's words, as mathematics, in homotopy type theory in the shape it was taught, and checked in Lean or Agda.",
      reads: "one sitting's transcript and the unit it taught",
      writes: "knowledge/taught/<source>/<unit>.json, and services/formal/Formal/Taught/ for each node's Lean",
      where: "model",
      cost: "A few model calls a node, Claude Sonnet by default, and a Lean check a round: minutes, and cents to a dollar or two a sitting. Only when the learner presses Keep what was taught.",
      steps: [
        "At the end of a sitting, the learner keeps what it taught. A model reads the tutor's turns and the unit and lists each piece of mathematics taught: its words are the tutor's own, an excerpt located in the transcript, beside the book's sentence they explain, located in the unit. What was taught that mathematics cannot state is listed apart, with why.",
        "A node is mathematics as the book states it, or structure: not stated as mathematics but meaningful with a mathematical shape, a few types and one law in one of four shapes: a decision (a rule choosing by a condition), an order (one thing rises or falls with another), a decomposition (every thing of a kind splits into given parts) or a correspondence (a map between two domains that keeps a named relation). Its form names the shape and the law that states it. What needs prose to state is not a node.",
        "Step one: the node as mathematics, in notation and read in plain English, each symbol said.",
        "Step two: its form in homotopy type theory: a context, types and type families each with a level (prop, set, higher), the maps and elements taught, and laws written as types, each pointing at the sentence that states it by its number. The shape it was taught in is part of the form: composites (maps in order), squares (two composites joined by one of its laws), recursions (the map, what it recurses on, the laws that are its base and step). Code checks that maps compose, a square's sides meet, a step has its map on both sides, and that a composite, commutative or recursive framing shows its shape.",
        "A type is higher only when what was taught shows it: a need for higher paths takes a law about paths between paths, univalence an equivalence. A claim no law shows is taken back by code (the need dropped, the type a set) and recorded, so the node is not lost over it.",
        "Step three: the route is code's. Lean's equality is a proposition, so a form goes to Lean with Mathlib, as a translation in which every law must arrive under its own name, only when every type is a set or a proposition and it needs no univalence or higher inductive types; anything else stays in HoTT and Cubical Agda checks it. Both go through lint, check and repair rounds; a last round may admit proofs (sorry, or a postulate), never statements.",
        "Each law is then marked: proved; true by definition, when its proof only unfolds what the draft defined (right for a book's definition, empty for a claim); admitted; or missing.",
        "Diagrams opens on them: each node in its four layers, its form drawn. `taught.py --redo S1-N4,...` runs steps two and three again for chosen nodes alone; `--reconsider` reads again only what was set aside as not mathematics, keeping what is structure and splitting what was bundled.",
      ],
      rules: [
        "**Represent how it was taught, not the thing.** The same idea can be put together many ways; the node holds the one the book used, as structure in the form rather than a label beside it.",
        "**Step two is measured.** The sandbox's Form task scores it on frozen nodes against keys: the facts taught, the shape, the checker.",
        "**Every word is located.** The tutor's words are found in the transcript and the book's sentence in the unit; a node whose quotes cannot be found is dropped and recorded.",
        "**Only what is meaningful.** Structure is kept sparingly: a shape the lesson leans on, not every sentence that could be written as a law.",
        "Nothing that mathematics cannot state becomes a node. Nodes connect in the knowledge graph built from them (the next stages), not in their records.",
        "Extracting a sitting again replaces only the nodes from that sitting.",
      ],
      detail: [
        "It replaced a knowledge base of unit ologs and a central graph, cleared on 2026-11-13: those read whole units into concepts and relations, much of it noise and hard to read. A node here starts from what was actually taught, in words the learner has already read.",
      ],
      doors: [{ href: "/formal", label: "open Diagrams" }],
      files: [
        "services/ingest/pipeline/taught.py",
        "services/ingest/tests/test_taught.py",
        "services/agda/taught.agda-lib",
        "services/ingest/pipeline/workflows/form.py",
        "services/ingest/pipeline/sandbox_tasks/form.py",
        "apps/web/src/components/TaughtFromSitting.tsx",
        "apps/web/src/components/c/Taught.tsx",
        "apps/web/src/lib/taught.ts",
        "apps/web/src/lib/taughttypes.ts",
        "apps/web/src/app/api/taught/route.ts",
      ],
    }),
    part("graph", 2, "The Lean library", {
      line: "Formalizations of what the sources teach, written in Lean 4 with Mathlib, in `services/formal/`.",
      reads: "the sources, read by whoever writes the Lean",
      writes: "services/formal/Formal/*.lean",
      where: "person",
      cost: "Nothing to run. Lean and Mathlib's prebuilt files take about 6 GB on D:.",
      steps: [
        "A file names the source it formalizes in its first lines: `-- source: <slug>` and `-- reads: <where in the source>`.",
        "`Formal/Learn.lean` holds the category of learners from *Backprop as Functor* (Fong, Spivak, Tuyéras): a learner is parameters, a forward pass, an update and a request, and learners compose. Associativity and identity are proved, up to relabelling the parameters, and gradient descent is a learner.",
        "`Formal/GAN.lean` holds the GAN game: the optimal discriminator at a point and the game's value when the generator matches the data are proved, and the two players are learners, the generator trained through the discriminator by composition.",
        "`Formal/Auto/` holds what a model drafted, one module per unit, and `Formal/Auto.lean` imports them all.",
      ],
      rules: [
        "**A `sorry` may be committed; a false statement may not.** A theorem is stated with the hypotheses it needs to be true, and says where in the literature it comes from.",
        "Two theorems are stated and admitted for now: backpropagation is composition (Theorem 3.2 of *Backprop as Functor*, for the request), and Goodfellow's Theorem 1.",
        "The project pins Lean and Mathlib together (`lean-toolchain`, `lakefile.toml`); moving one means moving both and fetching Mathlib's cache again.",
      ],
      detail: [
        "Formal and not general, on purpose. Representing everything a source says would mean drawing edges nobody can check; restricting the graph to what Lean accepts means an edge is a fact, a node says exactly how far it is proved, and two topics meet where their definitions really do. GANs connect to backpropagation because the generator's learner is a composition of learners, not because both mention gradients.",
      ],
      doors: [{ href: "/formal", label: "open Diagrams" }],
      files: ["services/formal/Formal/Learn.lean", "services/formal/Formal/GAN.lean", "services/formal/lakefile.toml", "services/formal/README.md"],
    }),
    part("graph", 3, "Check", {
      line: "Lean builds the library, and only what it accepts is kept.",
      reads: "services/formal/",
      writes: "services/formal/.lake/ (compiled, git-ignored)",
      where: "local",
      cost: "About a minute for the library; about half a minute to check one draft, most of it loading Mathlib.",
      steps: [
        "`lake build` compiles every module against Mathlib's prebuilt files.",
        "A draft is checked on its own with `lake env lean`, in `services/formal/.drafts/`, before it joins the library.",
        "Errors are read from Lean's and Lake's output, file and line, with the lines that follow them.",
      ],
      rules: [
        "A build that fails keeps the last good graph, marked as stale, with the errors beside it.",
        "Elan lives in `D:\\lean\\elan`; the stage finds `lake` through `KE_ELAN_HOME`, `ELAN_HOME`, then that folder, then PATH.",
      ],
      detail: [
        "Lean is the referee and the only one. Nothing about a declaration's status comes from a model or from the page: it is what the kernel accepted.",
      ],
      doors: [],
      files: ["services/formal/lean-toolchain", "services/formal/lakefile.toml", "services/ingest/pipeline/formalgraph.py"],
    }),
    part("graph", 4, "Export", {
      line: "Lean lists every declaration: its statement, its lines, what it uses, and whether anything beneath it is admitted.",
      reads: "the built library",
      writes: "services/formal/graph.json (git-ignored)",
      where: "local",
      cost: "About thirty seconds, most of it importing Mathlib.",
      steps: [
        "`Export.lean` imports the library with Mathlib's extensions loaded, so statements print in Lean's notation.",
        "For each declaration: its kind, its type, its statement as the infoview shows a goal (the explicit hypotheses, then `⊢` and what is to be shown), its docstring and its lines.",
        "What it uses is read from its elaborated term. Uses inside the library are edges; uses in Mathlib are kept as names, without instances, type classes, structure projections or tactics' inner workings.",
        "Which axioms it rests on, at any depth. An admitted proof is the axiom `sorryAx`.",
        "`formalgraph.py` folds structure fields into their structure, drops what Lean generated for itself, and marks each node proved, defined, `sorry`, or resting on a `sorry`.",
      ],
      rules: [
        "**Every edge is a use Lean found in a finished term.** A missing edge means no use.",
        "**Any axiom past Lean's standard three (`propext`, `Classical.choice`, `Quot.sound`) is a gap, exactly as `sorry` is.**",
        "A drafted module's names are shown without their long namespace, and its sidecar adds its informal list.",
      ],
      detail: [
        "Status comes from the axioms and not from searching proofs for the word `sorry`, because the axioms are Lean's own answer and they reach through every use: a theorem proved on an admitted lemma is marked as resting on it.",
      ],
      doors: [],
      files: ["services/formal/Export.lean", "services/ingest/pipeline/formalgraph.py", "services/ingest/tests/test_formalgraph.py"],
    }),
    part("graph", 5, "Diagrams", {
      line: "What sittings taught, a node at a time in its four layers; and the Lean library beneath, files and their definitions and theorems as categories.",
      reads: "knowledge/taught/ and services/formal/graph.json",
      writes: "nothing",
      where: "local",
      cost: "Nothing.",
      steps: [
        "It opens on what was taught: the nodes on the left, by source and unit, and the picked one on the right in the order it was made. The tutor's words beside the book's sentence; the mathematics, set by KaTeX, read in plain English with each symbol said; its form in homotopy type theory, with the types' levels, the shape it was taught in, a drawing ELK places and the laws as types beside their sentences; and its check in Lean or Agda, each law marked proved, true by definition or admitted.",
        "What a sitting taught that mathematics cannot state is listed apart, with why.",
        "A second view, The graph they make, draws the knowledge graph (the next stages): taught nodes, the ideas that join them and the structures above, links by how sure they are, with what waits for the learner's say beneath; above both, Ask what you were taught.",
        "A third, In 3D, draws it two ways (graph3d.py lays it out). Abstraction: each piece a pillar of its levels, the tutor's words, the mathematics, its HoTT form, its proof, the structures above; pieces about the same thing stand together on the floor, by meaning; a correspondence is an arc between pillars at proof height, labelled with its claim. Composition: parts on the floor, each composite a storey above its parts. Clicking anything shows only it and its connections; the source filter is one for both views. three.js draws; the panel beside reads a level in full, each law beside its proof.",
        "The Lean library is one crumb along: a card catalogue of its files, or one diagram of them. Inside a file each definition is an object and a theorem an arrow between the definitions its statement names, labelled with its relation (`=`, `≤`, `↔`) and its status, printed as a 1-bit seal: solid proved, outline defined, checker admitted.",
        "Beside a declaration: the statement as an infoview goal, the Lean source, the sentence it quotes, and what it takes from Mathlib.",
      ],
      rules: [
        "Which definitions a theorem relates is what Lean found it uses; the arrow's direction is only the order its statement names them in. The exact statement is always beside it.",
        "Lean's text is set in the app's one mono, JetBrains Mono, which has Greek and logic in it, so a statement reads in one hand.",
      ],
      detail: [
        "An earlier drawing made every declaration a box and every use an arrow, and thirty declarations were already a thicket. Reading definitions as objects and theorems as morphisms halves the boxes and makes the picture say what the theorems say.",
      ],
      doors: [{ href: "/formal", label: "open Diagrams" }],
      files: [
        "apps/web/src/components/c/Diagrams.tsx",
        "apps/web/src/components/n/Graph3D.tsx",
        "apps/web/src/app/api/graph/3d/route.ts",
        "services/ingest/pipeline/graph3d.py",
        "apps/web/src/components/c/Taught.tsx",
        "apps/web/src/lib/taught.ts",
        "apps/web/src/lib/formal.ts",
        "apps/web/src/lib/formal.server.ts",
        "apps/web/src/app/api/taught/route.ts",
        "apps/web/src/app/api/formal/route.ts",
      ],
    }),
    part("graph", 6, "The graph of what was taught", {
      line: "Every kept node in one graph, per source a filter of it: the ideas they are, what each needs, the structures they are instances of, what combines into what, and what corresponds to what.",
      reads: "knowledge/taught/, the plans' ideas and needs, discoveries/, and the learner's decisions (knowledge/graph/identity.json, compositions.json)",
      writes: "knowledge/graph/graph.json, the record; knowledge/graph/graph.db, its index (words, meanings, links)",
      where: "local",
      cost: "Seconds, and the embedding model on this machine (Models.md, embedding) for a node not embedded before. Rebuilt from Diagrams when something was kept since.",
      steps: [
        "Every taught node is read with where and when it was taught, its form and its check.",
        "**Ideas.** Nodes are joined into one idea when the learner, or a model the learner has not overruled, decided they are the same; candidates are pairs with an equal signature (the form with its names numbered by kind) or close meanings. One idea can also be a case of another.",
        "**Needs.** What a unit's plan of ideas says each idea needs becomes a link, matched by title.",
        "**Structures.** Each idea is an instance of the structures its form shows (morphism, composite, commutative, functor, universal...), each link as sure as the form: proved, checked, or proposed when only a model's note says it also fits.",
        "**Compositions.** A record with three ends or more, a composite and its parts in order: built from, when code finds the composite's form using a map each part declares, within a source; proposed, when a model names it.",
        "**Correspondences.** Each finding of a correspondence run started from a kept node, to a kept node (by title), a Mathlib declaration or a structure of its own; Lean's proved stays proved, stated is checked, an analogy is proposed, refused is left out.",
        "The index: SQLite full-text search (BM25) over each node's words, vectors of its meaning, and every link, for search to spread along.",
      ],
      rules: [
        "**One graph.** A source's graph is the whole one filtered, never a second copy.",
        "**Every link says how sure it is:** proved, checked, located or proposed, and the view draws it so: solid, dashed, dotted.",
        "Nothing a model decided stands above the learner's say; a rejected proposal stays rejected when proposed again.",
        "A composition is proved only by a Lean theorem that the composite is the combination of its parts: not yet, since kept nodes are checked alone and none imports another.",
      ],
      detail: [
        "Composition is a record and not two links, because 'A is part of C' and 'B is part of C' lose that A and B combine. Abstraction is the structures, and correspondences join structures and ideas across sources: what makes the graph one graph.",
      ],
      doors: [{ href: "/formal", label: "open Diagrams, The graph they make" }],
      files: [
        "services/ingest/pipeline/graph.py",
        "services/ingest/pipeline/identity.py",
        "services/ingest/pipeline/compose.py",
        "services/ingest/pipeline/workflows/identity.py",
        "services/ingest/pipeline/workflows/compose.py",
        "services/ingest/tests/test_graph.py",
        "apps/web/src/components/n/GraphView.tsx",
        "apps/web/src/app/api/graph/route.ts",
      ],
    }),
    part("graph", 7, "The learner's say", {
      line: "What a model proposed about the graph waits for the learner: one idea or two, a case of another, a composition kept or rejected.",
      reads: "knowledge/graph/graph.json and the decisions so far",
      writes: "knowledge/graph/identity.json or compositions.json, then the graph built again",
      where: "person",
      cost: "Nothing but the rebuild, seconds.",
      steps: [
        "Under the graph in Diagrams, To decide lists a model's decision that two taught nodes are one idea (or one a case of the other), a pair close enough that no one has decided, and a composition a model proposed.",
        "One idea, a case of either, or different; keep or reject. The say is recorded and the graph built and redrawn.",
      ],
      rules: [
        "A model's decision is used, marked proposed, until the learner makes it their own; the learner's is checked.",
      ],
      detail: [],
      doors: [{ href: "/formal", label: "open Diagrams, To decide" }],
      files: ["services/ingest/pipeline/graphreview.py", "apps/web/src/app/api/graph/review/route.ts"],
    }),
    part("graph", 8, "Asking the graph", {
      line: "An agent answers what was taught, from the graph alone: where and when, citing the nodes, and says so plainly when something was not taught.",
      reads: "the graph and its index, and a question",
      writes: "nothing",
      where: "model",
      cost: "The local model by default (Models.md, graph_agent), free and a minute or two; on Haiku about a tenth of a cent a question.",
      steps: [
        "Code looks up first: the sources, the nodes the question is about (words, meaning and the links, fused), what a source it names taught, a prerequisite's needs, a structure it names.",
        "The model may look further, a few rounds of at most three calls: find, neighbours, path, taught, show, structures.",
        "Then it answers, citing node ids; code checks the answer before it is shown.",
      ],
      rules: [
        "**Only from what the tools returned.** A cited node must have been returned; 'taught' needs a citation and 'not taught' cites none; a neighbouring idea is named apart, as related.",
        "**Every quote is located** in the nodes it cites, or the answer is refused and asked again once.",
        "A prerequisite is said only when a needs link was returned; a node is an instance of a structure only when that link was returned, with its status.",
        "**Measured before it changes.** It runs a versioned workflow (graphqa@v4 in use); a new version is benchmarked in the Sandbox against questions with keys first.",
      ],
      detail: [
        "The pattern is HippoRAG 2's: link the question to nodes, spread along the graph's links (Personalized PageRank), fuse with plain search, and answer from what was retrieved, through a few typed tools rather than a query language.",
      ],
      doors: [{ href: "/formal", label: "open Diagrams, Ask what you were taught" }],
      files: [
        "services/ingest/pipeline/graphqa.py",
        "services/ingest/pipeline/workflows/graphqa.py",
        "services/ingest/pipeline/sandbox_tasks/graphqa.py",
        "services/ingest/tests/test_graphqa.py",
        "apps/web/src/components/n/AskGraph.tsx",
        "apps/web/src/app/api/graph/ask/route.ts",
      ],
    }),
  ],
};

const AROUND: Flow<PartKind> = {
  kind: "around",
  title: "Around the sources",
  from: "your shelf",
  to: "the help beside it",
  line: "What stands beside the pipelines: someone to ask about your shelf, someone to ask about a lesson, a model that runs here, and the day's list.",
  stages: [
    part("around", 1, "The Librarian", {
      line: "The figure on the desktop you can talk to: it answers from what it can see of your shelf, of this architecture, and of what your sittings taught.",
      reads: "a brief the app writes: each source and how far it has gone, today's list, how many nodes have been kept; this architecture, with the parts a question is about in full; and the kept nodes a question is about, with the tutor's words, the mathematics, the framing and the Lean status",
      writes: "nothing; a reply may offer doors to open",
      where: "model",
      cost: "One call per message, on the model Control Panel names, Claude Haiku by default.",
      steps: [
        "Write the brief in plain lines: the sources with their finished and next stages, today's tasks and streak, and how many nodes have been kept from sittings.",
        "Add the architecture: every pipeline and part, one line per stage, and in full the few stages whose words match the question best.",
        "Add the kept nodes the question is most about: what the tutor taught, as mathematics, how the book framed it, and how far Lean accepted it.",
        "Ask the model, with the last eight turns of the conversation.",
        "Turn any closing `OPEN: <address> | <label>` lines into buttons, keeping only addresses inside the app.",
      ],
      rules: [
        "**It answers from the brief and nothing else.** It never invents a source, a count or a date, and about how the system works it answers from the architecture, naming the stage, or says the architecture does not say.",
        "It does not teach the material; that is the tutor's work.",
        "Its voice is dreamcore and Borges: brief, gentle, a little uncanny, and it names a thought experiment only when one fits.",
      ],
      detail: [
        "The architecture it reads is this page's own data, so what it says about the system cannot drift from what Help says.",
      ],
      doors: [],
      files: ["apps/web/src/lib/librarian.ts", "apps/web/src/lib/archbrief.ts", "services/ingest/pipeline/librarian.py", "apps/web/src/components/c/Librarian.tsx"],
    }),
    part("around", 2, "Stories", {
      line: "A unit told story first, then in Manim: a protagonist and one question held to the end, the script written in order and edited, each scene animated and voiced, and a narrated map of its sections.",
      reads: "the unit's text, as Partition cut it and the tutor reads it, and its figures; for a repository planned the grounded way, the unit's chapter in the study",
      writes: "packages/tutor/state/<source>/story/<unit>.json",
      where: "model",
      cost: "A few dollars a unit on Sonnet, its length what the ideas need (the LeJEPA lecture in the Sandbox: every scene drawn, $6.66 with the script reused). Stories are made on Sonnet; Haiku looks at the frames.",
      steps: [
        "Read the unit for its ideas: each the question it answers, the exact sentences it rests on wherever they sit in the unit, the ideas it needs first, and the confusion a newcomer will have.",
        "Tell them in an arc: a hook (a concrete puzzle with stakes), the obvious attempt and why it falls short, the insight, the mechanism on real numbers, the payoff, a recap.",
        "Give each scene two to five spoken sentences and one visual that changes with them: an equation step by step, a diagram built up, a table of real values, the book's own figure, one sentence held large, or a live plot to drag; some scenes ask the learner to predict first.",
        "Check every scene before keeping it: each quoted sentence found in the unit, each visual well formed, live figures by the app's own check.",
        "**Story first, in Manim (`story.py --mode video`, the default; `videolab.py`):** a spine (a protagonist, one question, beats in the order the problems arise), the script written in order with a ledger of what was said, an editor pass that removes repetition and checks every claim against the unit, then each scene voiced by Kokoro and animated in Manim, paced to its narration, and the map of sections narrated. The earlier beats in Manim stay as `--mode manim`.",
      ],
      rules: [
        "**Honesty is checked, not spoken.** A sentence that cannot be found marks its idea and the scenes on it; the narration never hedges or says what it checked.",
        "What comes from outside the unit (what a newcomer already knows, an analogy) is allowed and marked as background on its scene.",
        "It answers why the tutor is good but not great (`services/ingest/story/PLAN.md`): the tutor teaches the author's text in the author's order, may not reach outside the unit, and speaks its doubts.",
        "**The story comes before the tutor**, for every source: its channel sits just before the tutor's, every sitting opens with a link to the unit's story, and the story ends on one to the tutor.",
        "**The pictures are checked by looking at them.** Measured in the Sandbox (`explain`, a quiz answered from the pictures alone): 88% with the look and repair, 51% without; Manim beat the checked scenes in a head-to-head vote on two units of three.",
        "**Manim is the visual mode everywhere** (the learner's choice, 2026-11-22): a unit's story, and a finding explained (`explain.py --mode manim`).",
        "A repository planned the grounded way is told from the unit's chapter (its use case, analogies and walk through a call), not from its raw code.",
        "The voice is Kokoro's fp16 model on the CPU: a beat's narration in about 8 seconds (int8 took 47). DirectML could not run Kokoro on the GPU.",
      ],
      detail: ["A Manim story plays beat by beat: each beat's video with its voice, the sentence being said lit from the voice's own timings, play-through, the arrows and space; a beat that would not render keeps its words and voice (`components/b/ManimStory.tsx`). Older stories of drawn scenes are watched on a source's Story channel, just before the tutor's: the scenes along the top, the picture large, the sentences one at a time (→, space), read aloud by the browser's own voice on request (V), the assistant one key away (A). Reaching the last sentence marks it watched (`story.py --seen`), so stories made later from the sources linked by citation build on it."],
      doors: [{ href: "/books/{slug}?ch=story", label: "watch a unit as a story", perSource: true }],
      files: ["services/ingest/pipeline/story.py", "services/ingest/pipeline/explainlab.py", "services/ingest/story/PLAN.md", "apps/web/src/components/b/Story.tsx", "apps/web/src/lib/storytypes.ts", "apps/web/src/lib/story.ts"],
    }),
    part("around", 3, "The lesson assistant", {
      line: "Beside a sitting, it answers questions about the lesson from what it looks up, or not at all.",
      reads: "the question, the lesson, Wikipedia, and the official Python documentation",
      writes: "packages/tutor/state/<source>/chats/",
      where: "model",
      cost: "A few calls per question: one to choose where to look, then as many lookups as the topic needs, within limits.",
      steps: [
        "Choose where to look: Wikipedia for ideas, or the Python documentation for how Python behaves.",
        "Find names in the documentation's own index (`objects.inv`, cached a week) and read only the section an entry points at.",
        "Keep asking for lookups until every part of the question is explained, within limits on rounds and excerpts.",
        "Look for each quote in the answer in the excerpt it names.",
      ],
      rules: [
        "**When nothing matches or a source is unreachable, nothing is answered from the model's memory.**",
        "Chats are kept per source and run across its units; the tutor never sees them. A new sitting opens a new chat.",
      ],
      detail: [],
      doors: [{ href: "/books/{slug}?ch=tutor", label: "sit a unit", perSource: true }],
      files: ["services/ingest/pipeline/assistant.py", "services/ingest/pipeline/pydocs.py", "services/ingest/tests/test_assistant.py"],
    }),
    part("around", 4, "The local model", {
      line: "A model that runs on this machine, as one more choice in every model menu.",
      reads: "a prompt",
      writes: "a reply, streamed to a draft file while it grows",
      where: "local",
      cost: "Nothing but this machine's GPU; Qwen 3.5 4B answers at about 35 tokens a second on a 4 GB GPU.",
      steps: [
        "Every stage asks its model through `claude_cli.complete`, which hands a model named `local` to `local_llm.py` and Ollama.",
        "A sitting turn on the local model is written to `sittings/<unit>.draft.txt` as it grows, and the page reads it about once a second.",
        "When the `claude` CLI is not on this machine, a step written for Claude runs on the local model with its local prompt, and its reply records which Claude model it stood in for (`claude_cli.stand_in`). Setup can turn this off.",
      ],
      rules: [
        "The local model is the default everywhere; a Claude model is one more choice in each menu.",
        "`local` means `KE_LOCAL_MODEL`, else the Qwen3.5 chosen in Setup (`morphe.local.json` at the repository's root, git-ignored), else Qwen3.5 4B.",
      ],
      detail: [],
      doors: [{ href: "/setup", label: "choose and download a Qwen" }],
      files: ["services/ingest/pipeline/local_llm.py", "services/ingest/pipeline/claude_cli.py"],
    }),
    part("around", 4, "Setup", {
      line: "What a new machine needs before every stage runs: a Qwen3.5 of the size it can hold, and Kaggle for conversion; shown first while the shelf is empty.",
      reads: "Ollama's models, the Kaggle client's sign-in, whether the `claude` CLI is here",
      writes: "morphe.local.json at the repository's root (the model `local` means, whether Claude steps run locally, Setup finished); the Kaggle session in ~/.kaggle",
      where: "local",
      cost: "Free. A model download is 1 to 22 GB, by size; Kaggle lends about 30 GPU hours a week.",
      steps: [
        "Python: the pipeline's environment, `services/ingest/.venv`, made by the setup script at the repository's root.",
        "A model: Qwen3.5 from 0.8B to 35B, each with its download and the machine it fits; Download pulls it through Ollama's API with its progress shown, and the first one pulled becomes what `local` means.",
        "Kaggle: Sign in runs `kaggle auth login`, which opens Kaggle's page in the browser and waits on this machine for the answer; no key is copied. Once signed in, the account and the GPU hours left this week are shown.",
        "Claude Code, optional: found or not, and whether Claude's steps run on the local model without it.",
      ],
      rules: [
        "**No API key anywhere**: the local model needs Ollama, Kaggle a browser sign-in, and Claude, if used, Claude Code's own sign-in.",
        "A pull and a sign-in outlive the page that started them.",
      ],
      detail: [],
      doors: [{ href: "/setup", label: "open Setup" }],
      files: ["apps/web/src/lib/setup.ts", "apps/web/src/lib/machine.ts", "apps/web/src/components/n/Setup.tsx", "apps/web/src/app/api/setup/route.ts", "setup.ps1", "setup.sh"],
    }),
    part("around", 5, "The sandbox", {
      line: "Where the local model is measured: a workflow run over frozen pieces of real books and scored against an answer key, before it is used for real.",
      reads: "services/ingest/sandbox/sets/<set>.json, pieces of books frozen with their answer keys",
      writes: "services/ingest/sandbox/runs/<run>.json, every piece's answer, score and every step's trace (git-ignored); nothing else",
      where: "local",
      cost: "Free on the local model, minutes for a set. A run on Claude, for a line to measure against, costs a few cents.",
      steps: [
        "A task asked of the local model is a workflow: named, versioned steps (build the question, ask, read the reply, check it, perhaps ask again), each recorded as it runs (`workflow.py`, `workflows/<task>.py`).",
        "A set freezes pieces of converted books, each with its own copy of the text, so re-cutting a book never changes what is measured. Convert is not part of it: the sandbox starts from text already converted.",
        "Each piece carries an answer key. For segmentation it lists where a tutor must pause and where it may; a cut counts within a couple of sentences of a pause. For a node's form it lists the facts taught, each as the sentences that may carry its law, the shape it was taught in and where it must be checked.",
        "A run puts a set through one workflow version, or through Claude, and scores each piece: recall of the musts, precision of the cuts, the longest segment.",
        "Two runs are compared piece by piece on a strip of each piece's sentences, the key above the line and each run's cuts below it, with every step of every call one click away.",
      ],
      rules: [
        "**A version in use is never edited.** A change is a new version, measured against the one in use; `workflows/active.json` names the version the app runs, and moves only when the new one is measured better.",
        "A run that cannot reach the local model is not started, so the history holds only runs that measured something.",
        "The keys were written by Claude reading each piece sentence by sentence, and say why in a note beside each one.",
      ],
      detail: [],
      doors: [{ href: "/sandbox", label: "open the Sandbox" }],
      files: ["services/ingest/pipeline/sandbox.py", "services/ingest/pipeline/workflow.py", "services/ingest/pipeline/workflows/segment.py", "services/ingest/pipeline/sandbox_tasks/form.py", "apps/web/src/components/c/Sandbox.tsx"],
    }),
    part("around", 6, "Today", {
      line: "A daily list, a JSON file a day, and a field that each finished task plants a pattern in.",
      reads: "today/<date>.json",
      writes: "today/<date>.json (git-ignored)",
      where: "local",
      cost: "Nothing.",
      steps: ["Add, size and tick off tasks; a task left unfinished is offered again the next day.", "A streak counts the days in a row with something done."],
      rules: ["`KE_TODAY` points it somewhere else."],
      detail: [],
      doors: [{ href: "/today", label: "open Today" }],
      files: ["apps/web/src/lib/today.ts", "apps/web/src/lib/todaygame.ts"],
    }),
    part("around", 7, "Correspondences", {
      line: "A structure goes in as Lean, under any names and with no question; what comes out is what else it is, in another field, each correspondence decided by Lean.",
      reads: "Lean declarations, pasted or a kept node's checked Lean; Mathlib's index (services/ingest/.cache/), its property profiles and its shape index; LeanSearch for meaning",
      writes: "discoveries/<id>.input.json and discoveries/<id>.json (git-ignored; KE_DISCOVERIES moves them); Lean's scratch file in services/formal/.drafts/",
      where: "model",
      cost: "About 50 cents to a dollar on Sonnet and 10 to 15 minutes a run: two rounds of proposals, each checked in Lean, Mathlib loaded for each check.",
      steps: [
        "**Properties.** The structure is checked alone, then a model proposes the laws its parts obey (sends sums to products, reverses order, is injective, satisfies a triangle law) and Lean keeps the ones it proves.",
        "**Behaviour.** Each part's proved laws, with the part blanked out, are its profile; Mathlib's constants have profiles built the same way from the theorems they appear in. A part and a constant that behave alike are candidate partners, found by how they behave and not by name or topic (after Gauthier and Kaliszyk).",
        "**Analogies.** A candidate's own laws are carried across as conjectures about the structure, each tested in Lean: an analogy that holds law by law is evidence, one that fails is dropped (structure mapping, after Gentner).",
        "**Retrieval.** Mathlib is also searched by words (a small model turns the structure into Mathlib's vocabulary), by meaning (LeanSearch) and by the shape of statements.",
        "**Proposals.** A model proposes correspondences from all of it, each classified (isomorphism, equivalence, embedding, duality, adjunction, representation, shared structure or analogy) with its map, what it preserves and Lean that states and proves it.",
        "**Obligations.** Each is checked in Lean, errors sent back to the hypothesis they fall in for two rounds of repair. A kind is granted only when the correspondence's own type shows it; a restatement of what was given is marked; each further `claim_` is checked beside it; Mathlib is asked (`exact?`) whether a proved claim is already one of its theorems.",
        "**Transport.** Along a proved equivalence the partner's theorems are carried across and checked, so one correspondence becomes many theorems about the structure.",
        "**A scored loop.** Proposals are scored on proved, new to Mathlib, not a restatement, and how much they explain; the best are grown in a second round.",
        "**Explanation.** On request, one claim is told as a short story in scenes (`explain.py`): the two things, the map between them drawn, a case worked by hand, what it keeps and what it buys, ending on what Lean decided. It is written beside the record as `<id>.explain-<n>.json` and played like a unit's story. One model call, about 5 to 15 cents on Sonnet.",
      ],
      rules: [
        "**Lean decides what stands.** A claim is never called proved because the model says so, and an analogy states nothing and is never counted.",
        "A repair may admit a proof with `sorry` but never weaken the statement.",
        "**It is measured blind.** `discover/blind*.json` and `hard.json` hold structures under innocent names that are secretly one side of a known bridge (the Chinese remainder theorem, Catalan numbers and binary trees, compression and prediction); a run finds the partner when a statement Lean proved names it, and a restatement never counts. The sandbox runs them as task `discover`.",
        "It is every source's last stage, from a kept node's Lean, and channel 05, discover, for Lean pasted in.",
        "The same lint as drafting refuses anything that runs code at compile time or assumes what it proves.",
        "**An explanation answers from the record alone.** Every line it quotes is found in the record or dropped; what Lean decided is written by code from the record, never by the model; a sentence calling an unproved claim proved is taken out and said; a table of worked numbers is marked as not checked by Lean.",
      ],
      detail: [
        "On 2026-11-19 it found all eight of `blind3.json` in one run each, and from Kraft's inequality alone proved Gibbs' bound, that no lengths that fit average below the entropy of the weights: compression bounded by prediction, with no logarithm in the input. Mathlib holds most of the others; what it shows is that the engine finds which one a disguised definition is, and proves the tie.",
        "On the page, the structure and the other one are two bodies in four dimensions, whose kind names their shapes (two tesseracts for an isomorphism, a tesseract and its dual 16-cell for a duality, two simplices touching at a corner for an adjunction), closing as far as Lean lets them: one body when proved, flickering when only stated, dashed when refused, loose for an analogy.",
      ],
      doors: [{ href: "/discover", label: "open discover" }],
      files: [
        "services/ingest/pipeline/discover.py",
        "services/ingest/pipeline/explore.py",
        "services/ingest/pipeline/profiles.py",
        "services/ingest/pipeline/shapes.py",
        "services/ingest/pipeline/leansearch.py",
        "services/ingest/pipeline/discover_bench.py",
        "services/ingest/pipeline/explain.py",
        "services/ingest/discover/PLAN.md",
        "apps/web/src/lib/discover.ts",
        "apps/web/src/components/b/Correspond.tsx",
        "apps/web/src/components/b/Shadows.tsx",
        "apps/web/src/components/b/Explain.tsx",
        "apps/web/src/lib/explain.ts",
      ],
    }),
    part("around", 8, "The frontends", {
      line: "Two frontends draw the same app, chosen in Settings: the stationery (MORPHE's neo-brutalist sheet on a desk, light or dark) and Philos (the whole window, dark, driven from a console).",
      reads: "the same files and the same pipeline scripts; which one this browser chose, from a cookie",
      writes: "nothing of their own: what one frontend writes, the other reads; the choice itself in the cookie `morphe.frontend`",
      where: "local",
      cost: "Nothing.",
      steps: [
        "The root layout reads the choice (`lib/frontend.ts`) and mounts that frontend's shell, the stationery's binder rail (`NShell`) or Philos's frame and console (`PhilosShell`), with its stylesheet scoped to it.",
        "Pages Philos draws differently choose by it too: the home page, a source's room (`components/philos/views/`, with Philos's own Tutor and sitting) and Settings; every other page is shared and simply recoloured.",
        "Settings > Frontend shows both, each as a small drawing of itself; choosing one sets the cookie (`/api/frontend`) and redraws the app. Philos's console has `stationery` to switch back.",
        "A source is one room at `/books/<slug>` in both; in Philos it opens on an overview and its stages are four: Convert, Prepare, Tutor, Notes.",
      ],
      rules: [
        "Switching never moves data: sources, sittings, notes and settings are the same in both.",
        "A control one frontend draws in its own way (Philos's console for the original, start over, raw) is still reachable in the other.",
      ],
      detail: ["Frontends were explored side by side to find how the system should feel; the stationery and Philos were kept."],
      doors: [{ href: "/control", label: "switch frontend" }],
      files: ["apps/web/src/lib/frontend.ts", "apps/web/src/lib/frontends.ts", "apps/web/src/components/FrontendSwitch.tsx", "apps/web/src/components/n/NShell.tsx",
        "apps/web/src/components/philos/PhilosShell.tsx", "apps/web/src/app/n.css", "apps/web/src/app/philos.css"],
    }),
    part("around", 9, "Cards", {
      line: "What you were taught, brought back before you forget it: every kept node is a card, scheduled by FSRS.",
      reads: "knowledge/taught/ (each card built from its node every time it is shown)",
      writes: "packages/tutor/state/cards.json: each card's schedule and history, nothing else",
      where: "model",
      cost: "A model reads your answer and grades it (the local model by default, free); the grade is yours to change.",
      steps: [
        "A card's front names a node and asks for it in your own words; its back is the tutor's words and the book's sentence, quoted, with the mathematics.",
        "Write your answer and press Check: a model compares it with the back and proposes a grade, hard, good or easy, with what you missed.",
        "The next review falls where the chance of still remembering it drops to nine in ten (FSRS, `ts-fsrs`).",
        "The next card shows what is due first; Every card lists them all.",
      ],
      rules: [
        "Every node is a card: every node came from a sitting, so it was studied.",
        "Keeping a sitting again refreshes its cards, since a card is built from its node each time.",
      ],
      detail: [],
      doors: [{ href: "/cards", label: "open Cards" }],
      files: ["apps/web/src/lib/cards.ts", "apps/web/src/app/cards/page.tsx"],
    }),
    part("around", 10, "Roadmap", {
      line: "Where this is going: the learner's goal, five objectives, and tracks of phases, each with its resources and the milestones that check it.",
      reads: "packages/roadmap/roadmap.json, and the library, to mark the resources it holds",
      writes: "packages/tutor/state/roadmap-progress.json when a milestone is ticked",
      where: "local",
      cost: "Nothing.",
      steps: [
        "The journey on one sheet: a row a phase on a timeline of months, its progress filled and its milestones as diamonds, and beside it what is read alongside.",
        "Each phase folds open on its resources (marked when the library already holds them) and its milestones, ticked as they are reached.",
      ],
      rules: ["It is also the benchmark for the system itself: a change is better if it moves these milestones sooner or deeper."],
      detail: [],
      doors: [{ href: "/roadmap", label: "open the Roadmap" }],
      files: ["apps/web/src/lib/roadmap.ts", "apps/web/src/components/b/Journey.tsx", "apps/web/src/app/roadmap/page.tsx"],
    }),
    part("around", 11, "Blocks and flows", {
      line: "The pipeline as blocks you can swap: each way of filling a block declares what it needs and gives, a flow is the blocks a source goes through and what fills each, every source runs a flow (the app's default unless given its own), and two flows are compared end to end on frozen units.",
      reads: "a source's artifacts, as the stages wrote them; services/ingest/pipeline/flows/; services/ingest/sandbox/flowsets/",
      writes: "a flow's outputs where the stages write them; services/ingest/pipeline/flows/<name>@v<n>.json when one is saved; .cache/blocks/ (remembered outputs) and sandbox/runs/flows/ (benchmarks), both git-ignored",
      where: "local",
      cost: "Nothing to describe or check. Running a flow costs what its blocks cost; a benchmark adds Sonnet judging the tutor's openings, about ten cents each.",
      steps: [
        "**Connectors.** Each artifact a stage takes or gives (partition, segments, ideas, story, sitting, taught, discovery, graph) is declared with where it lives and a checker in its stage's own terms: segments still the unit's text and contiguous to its end, every idea in one sitting's group, a graph not older than what it reads.",
        "**Blocks.** Each stage is a block: what it needs, what it uses when there, what it gives, and the implementations that can fill it: code, a local-model workflow, a Claude model asked, or an agent (a model with tools and a check loop, as the graph's agent).",
        "**Flows.** A flow is the blocks a source goes through and the implementation filling each, with its settings; a block it does not name is not part of it (the one-shot flow has no Segment and no Ideas). Each implementation says what it takes when it differs from its block: the one-shot tutor the partition, the ideas tutor the plan of ideas, the crux and plain tutors the segments. A flow is refused when one of its blocks needs what none of its blocks, nor the intake, gives. Running one goes block by block: kept when its output passes, blocked when its input is missing, otherwise run with the app's own arguments, its output checked before anything after it reads it.",
        "**A flow for each source.** `flows/active.json` is the app's default (one-shot@v1); a source can be given its own, chosen at the top of its room (`flow.py use`, `<state>/<source>/flow.json`). The room follows it: a stage whose blocks the flow leaves out is not shown, the Tutor opens when what the flow's tutor takes is there, and Start opens the flow's tutor (`sitting.py --way`).",
        "**The benchmark.** Two flows run on a frozen set, each in a copy of the pipeline of its own, so the learner's sources are never touched; at every connector their outputs are compared, and the tutor's openings scored by the Sandbox's own measures. The report names the first block where they part.",
        "In the machine, Flows draws the blocks (ELK places them), lets a block's implementation be swapped as a draft, saves it as a new version, benchmarks it against the flow in use, and puts it in use on the learner's press.",
      ],
      rules: [
        "**A flow in use is never edited:** a change is a new version, and only the learner puts one in use.",
        "A replacement fits a block when it gives the same connectors; it may take fewer or others, which the flow must give. Its output is checked before anything reads it.",
        "Only blocks whose connectors are all they write are cached.",
        "**The buttons go through the flow in use** (`flow.py exec`): a unit's Segment, Ideas and Story, Keep what was taught, and the graph's Rebuild. The flow decides the implementation, the button's own choices (its model, a story's style) are laid over it, the script's output reaches the page unchanged, and the output is checked: a connector that fails makes the run fail. Every unit at once still runs each script's own loop.",
      ],
      detail: [
        "Built in order of value: connectors, the runner, the cache and the benchmark before the canvas, so the canvas edits something that already runs. A benchmark of three units judged once each cannot yet tell two flows apart; a larger set or repeated judging can.",
      ],
      doors: [],
      files: [
        "services/ingest/pipeline/blocks.py",
        "services/ingest/pipeline/flow.py",
        "services/ingest/pipeline/flowbench.py",
        "services/ingest/pipeline/agent.py",
        "services/ingest/pipeline/correspond.py",
        "services/ingest/tests/test_blocks.py",
        "services/ingest/tests/test_agent.py",
        "apps/web/src/components/machine/FlowsTab.tsx",
        "apps/web/src/components/n/FlowPick.tsx",
        "apps/web/src/lib/sourceflow.ts",
        "apps/web/src/app/api/flows/route.ts",
      ],
    }),
    part("around", 12, "The big picture", {
      line: "A whole source at a glance before its details: every unit's crux, a map of how they connect anchored on the source's root (an offer, a syllabus), and a whole-source classroom taught from that map.",
      reads: "a partitioned source: every body unit, and its root unit in full",
      writes: "packages/tutor/state/<source>/overview/: cruxes.json, map.json, OVERVIEW.md (for reading, with a diagram), big-picture.md (the document the tour teaches)",
      where: "model",
      cost: "About one Claude Sonnet call a unit for the cruxes (four at a time), one for the map; a few minutes and cents for a 20-unit source. Then one classroom of the big picture.",
      steps: [
        "Each unit's crux: the one idea the rest rests on, a sentence of the unit carrying it (looked for in the unit, asked again when missing), its key ideas and its kind (core, support, reference).",
        "The map, from the cruxes and the root in full: the root's anchors, each quoted from it; 6 to 12 big ideas naming their units; labelled links (answers, builds on, measures, tool for, contrasts with...); an order to teach them in. Code checks every unit is in an idea, every link joins things that exist and every anchor's quote is in the root, and sends what fails back once.",
        "The big picture, written from the map alone with the sources' own sentences, becomes a small hybrid source of its own; its classroom is the tour: every idea and link, in teaching order, with quizzes between.",
      ],
      rules: [
        "Level one of three: the map, then each part in its context, then the unit's own tutor for depth.",
        "Nothing on the map is the model's word alone: each crux carries a quote found in its unit, each anchor a quote found in the root.",
      ],
      detail: [],
      doors: [],
      files: ["services/ingest/pipeline/overview.py", "services/ingest/tests/test_overview.py"],
    }),
    part("around", 12, "Classrooms", {
      line: "A unit taught as a classroom, the default tutor (flow classroom@v1): slides whose parts the narration reveals and lights, with quizzes between ideas, taught the model's own way and checked to cover every sentence of the unit (unit@v5, workflows/classroom.py), played in the Tutor channel (components/n/ClassroomPlayer.tsx).",
      reads: "the unit's text, as Partition cut it and the tutor reads it",
      writes: "the unit's sitting (way classroom), its scenes kept whole; while it is made, packages/tutor/state/<source>/classroom-making/<unit>.json names its job",
      where: "model",
      cost: "Written for Claude Sonnet through Claude Code: an outline, scenes four at a time, a coverage check and any scenes it adds, two to three minutes a unit. Without Claude Code it runs on the local Qwen, slower and plainer.",
      steps: [
        "An outline in which every sentence of the unit is placed in a scene or set aside with a reason, checked by code.",
        "Scenes written four at a time, each a slide of parts (text, bullets, maths, a table, a figure, code) with the script that reveals and lights them, or a quiz.",
        "A last check of everything taught against every sentence; scenes are added for whatever was missed.",
        "Made in the background, so several units can be made at once; the player shows the slide, its narration phrase by phrase, full screen and up to twice the speed.",
        "A natural voice when asked: the player's Make the natural voice records every phrase with Kokoro-82M on this machine (classroom_voice.py, about a second a phrase, in the background) into the sitting's voice folder; then Voice: Kokoro plays each phrase's clip at the chosen speed, the reveals and highlights in step as with the browser's voice.",
      ],
      rules: [
        "**Coverage is held, not the book's order**: the model teaches in its own order and with its own examples, and every sentence must be taught or set aside with a reason.",
        "Narration is the browser's own voice unless the learner has the classroom voiced; nothing is voiced unasked.",
      ],
      detail: ["The shape (slides narrated as they are revealed, quizzes between ideas) is after THU-MAIC's OpenMAIC (MIT); the writing and the coverage check are MORPHE's own."],
      doors: [{ href: "/books/{slug}?ch=tutor", label: "open a unit's classroom", perSource: true }],
      files: ["services/ingest/pipeline/workflows/classroom.py", "services/ingest/pipeline/classroom_player.py", "services/ingest/pipeline/flows/classroom@v1.json",
        "apps/web/src/components/n/ClassroomPlayer.tsx", "apps/web/src/lib/classroom.ts",
        "services/ingest/pipeline/classroom_voice.py", "services/ingest/pipeline/voice.py", "apps/web/src/app/api/books/[slug]/voice/[unit]/route.ts"],
    }),
  ],
};

/** The parts that are not a source's pipeline, in the order Help lists them. */
const MACHINE: Flow<PartKind> = {
  kind: "machine",
  title: "The machine",
  from: "what the learner wants to be different",
  to: "a change measured, then kept or reverted by the learner",
  line:
    "Behind the room is the machine that makes it: its code and prompts, open to read and change, an agent that changes them in a copy of its own, and every change measured before the learner keeps it. The system improves itself, and the learner decides every step.",
  stages: [
    part("machine", 1, "The machine's frame", {
      line: "The outer app around the room: the repository's explorer, an editor, the machine's tabs in four groups, the change panel and a status bar.",
      reads: "the repository's files, its git history, the jobs running",
      writes: "a file you save from its editor, into the working tree (never committed)",
      where: "local",
      cost: "Nothing.",
      steps: [
        "` (or the Machine button) opens it around the room, which stays mounted, so a lesson in progress is never lost; ` or Close folds it away.",
        "Its tabs come in four groups, Alt+1 to Alt+4: The room; Changes (the agent, the change, preview, lineage); Measure (Sandbox, Taste, Flows); System (Circuit, Models, How it works). Files you open are a fifth group, Files (n), Alt+5. Each group reopens on the tab last used in it; arrow keys move along a row.",
        "The explorer is the repository as a tree, each file marked with the colour of what it carries: yellow code, green prompts and models, blue data and runs, red a change on the move.",
        "The editor is Monaco: Ctrl+S saves into the working tree; a file the open change touched opens on its diff, the main checkout beside the change's copy.",
      ],
      rules: ["Nothing in the frame spends or changes anything without a press."],
      detail: [],
      doors: [],
      files: ["apps/web/src/components/machine/Machine.tsx", "apps/web/src/components/machine/Explorer.tsx", "apps/web/src/components/machine/FileView.tsx", "apps/web/src/app/machine.css"],
    }),
    part("machine", 2, "A change", {
      line: "Say what the system should do differently; an agent makes the change in its own copy of the app; you see it, measure it, and keep or revert it.",
      reads: "what you asked, the files it is aimed at, the agent's harness and library",
      writes: "a copy of the app for the change (its own worktree); on Accept, commits to the app and, for the pipeline, to the backend; a lesson for the agent's library when you keep one",
      where: "model",
      cost: "Claude through the claude CLI, with file tools only (no shell, no web): a small change costs cents, shown when it ends. Two candidates cost about three times one.",
      steps: [
        "Aim it: Inspect a part of the page and choose Aim a change here, or let the agent find where it lives.",
        "Start: the agent works in its own copy; its steps arrive as it works. With Two candidates, then compose, one candidate takes the general way and one the narrow, each in its own copy; you compare them and compose or take one.",
        "When it is done: what it says it changed, its files (the diff opens in the editor), Preview to try it, and a probe in the Sandbox when it touches the tutor's prompts.",
        "Accept commits it; Revert throws the copy away. Either way a lesson is drafted for the agent's library, kept only if you keep it.",
      ],
      rules: ["Nothing you use changes until you accept.", "Every step that spends or changes anything happens only when pressed."],
      detail: ["After Harness² (arXiv 2610.14224): a frozen model improved by the harness around it, the lessons its changes leave."],
      doors: [],
      files: ["apps/web/src/components/machine/ChangePanel.tsx", "apps/web/src/lib/change.ts", "apps/web/src/components/machine/DiffView.tsx"],
    }),
    part("machine", 3, "Preview", {
      line: "A change seen before it is accepted: its own copy of the app, served on its own port, shown in a frame at the widths it must hold at.",
      reads: "the change's copy of the code, over the same sources and state as the app you use",
      writes: "nothing",
      where: "local",
      cost: "A dev server for the copy while it is shown.",
      steps: ["Preview starts the copy (or one candidate's) and shows it; only its code differs from the app you use."],
      rules: [],
      detail: [],
      doors: [],
      files: ["apps/web/src/components/machine/PreviewTab.tsx"],
    }),
    part("machine", 4, "Lineage", {
      line: "Every part the machine can change, as a line of versions: what was kept, what was tried and dropped, what is in flight.",
      reads: "git's history of the agent's harness and of each task's workflows, and the Sandbox's runs",
      writes: "nothing",
      where: "local",
      cost: "Nothing.",
      steps: [
        "The agent's own harness is the first line, a version for each commit to its files; then each task's workflow, a version for each one git saw registered, placed by the score it earned.",
        "The white line is what was kept up to the version in use; dashed branches were tried and not kept; red rings are candidates a change probed; a red dashed bud is a change still in flight.",
        "A version opens a card with where it came from and every run that measured it; a run opens in the Sandbox.",
      ],
      rules: [],
      detail: [],
      doors: [],
      files: ["apps/web/src/components/machine/Lineage.tsx", "apps/web/src/lib/lineage.ts"],
    }),
    part("machine", 5, "Taste", {
      line: "Two tutoring runs of the same set, their openings unlabelled, and your vote for the one that got the idea in faster.",
      reads: "two Sandbox runs of the tutor",
      writes: "your votes, the Sandbox's",
      where: "person",
      cost: "Nothing.",
      steps: ["Choose a set and two runs, press Compare blind, and vote piece by piece; the votes stand beside the judge's scores in the Sandbox."],
      rules: ["Where there is no answer key, the learner's blind vote decides."],
      detail: [],
      doors: [],
      files: ["apps/web/src/components/machine/TasteTab.tsx"],
    }),
    part("machine", 6, "The agent's harness", {
      line: "What the change agent is made of: eight components, each a file it reads or code it runs under, and its library of lessons.",
      reads: "the harness's files and their versions in git; the lessons kept",
      writes: "nothing here; a change to the harness is a change like any other",
      where: "local",
      cost: "Nothing.",
      steps: [
        "Two recursions: every change leaves a lesson (task level), and every decision you make about a change is a verdict the next change reads (harnessing level).",
        "Its components: the system prompt, guardrails, memory (the library's index), skills, tool guidance, scripts (the probe), subagents, and the evaluation.",
      ],
      rules: ["A lesson is kept only when you keep it."],
      detail: [],
      doors: [],
      files: ["apps/web/src/components/machine/AgentTab.tsx", "apps/web/src/lib/agent-harness.ts"],
    }),
    part("machine", 7, "Circuit", {
      line: "What a file depends on and what depends on it, drawn as a board, followed until every chain reaches a page on screen.",
      reads: "the repository's imports, the scripts the web runs and the prompts modules read",
      writes: "nothing",
      where: "local",
      cost: "Nothing.",
      steps: [
        "The picked file in the middle; to its left what it uses (imports, scripts it runs, prompts it reads), to its right what uses it, column by column.",
        "Wires carry the colour of what passes: yellow an import, blue a web file running a pipeline script, green a module reading a prompt. A file re-centres the board; the middle one opens in the editor.",
      ],
      rules: [],
      detail: [],
      doors: [],
      files: ["apps/web/src/components/machine/Circuit.tsx", "apps/web/src/lib/circuit.ts"],
    }),
    part("machine", 8, "Inspect", {
      line: "From any part of the running app to what made it, the way a browser's DevTools picks an element.",
      reads: "the components React drew, where each is declared, and for a tutor's turn the prompts and workflow that wrote it",
      writes: "nothing",
      where: "local",
      cost: "Nothing.",
      steps: [
        "Alt+I or Inspect turns it on: the part under the pointer is outlined and labelled with the component and its file.",
        "A click pins a card listing everything that made that part, innermost first; a line opens its file in the machine, and Aim a change here aims the next change at it. Esc turns it off.",
      ],
      rules: ["Only the room is inspected."],
      detail: [],
      doors: [],
      files: ["apps/web/src/components/machine/Inspect.tsx", "apps/web/src/lib/inspect.ts", "apps/web/src/lib/turnmade.ts"],
    }),
  ],
};

export const PARTS: Flow<PartKind>[] = [GRAPH, AROUND, MACHINE];

/** Every stage, of every pipeline and part. */
export const ALL_STAGES: AnyStage[] = [...FLOWS, ...PARTS].flatMap((f): AnyStage[] => f.stages);

/** The longest flow, which is what the rails have to fit. */
export const LONGEST = Math.max(...FLOWS.map((f) => f.stages.length));

/**
 * Every gate declared in `pipelines.ts`, and the stage of that kind's
 * flow which explains it. A gate with no stage is a step nobody
 * documented; a stage claiming a gate its kind does not have describes a
 * pipeline that is gone. The test checks both.
 */
export function gateCoverage(): { kind: SourceKind; gate: string; stage?: Stage }[] {
  const out: { kind: SourceKind; gate: string; stage?: Stage }[] = [];
  for (const p of PIPELINES as PipelineDef[]) {
    for (const gate of p.gates) {
      out.push({ kind: p.kind, gate, stage: flow(p.kind)?.stages.find((s) => s.gate === gate) });
    }
  }
  return out;
}

/**
 * The pages that are not a stage.
 *
 * A stage's door opens onto one source's artefact. These are the rest of
 * the routes, declared here for the same reason the stages are: so a test
 * can fail when a route exists that nothing points at.
 */
export const PAGES: Door[] = [
  // The per-source pages are not listed here. They are reached from the
  // search, and from the `doors` their own stages declare, which is the
  // relationship the test checks -- a page nothing points at fails, and a
  // door onto a page that is gone fails too.
  //
  // Nothing renders this list any more. It was a router between four
  // front doors; the hub replaced three of them and the surviving entry
  // was the hub itself, so the section it drew was a link to the page
  // you were already on. The data stays because the orphan check needs
  // every route declared somewhere, and `/` is the one route no station
  // opens -- but it is a registry now, not a menu.
  {
    href: "/",
    label: "The engine",
    line: "Your sources, the ways to add one, each pipeline stage by stage, and the graph.",
  },
  {
    href: "/cards",
    label: "Cards",
    line: "What was taught, asked again when you are about to forget it, scheduled by FSRS.",
  },
  {
    href: "/librarian",
    label: "Singularity",
    line: "The Librarian, on the first channel: what is on the shelf, what to read next, how it works.",
  },
  {
    href: "/today",
    label: "Today",
    line: "A daily list. Each finished task plants a pattern in the day's field.",
  },
  {
    href: "/sources",
    label: "Every source",
    line: "Every source, however many: searched by name, filtered by kind and stage, sorted, drawn a screen at a time.",
  },
  {
    href: "/graph",
    label: "Graph",
    line: "Above the sources: every source's notes as one tree, the formal diagrams, and correspondences.",
  },
  {
    href: "/notes",
    label: "Notes",
    line: "What sittings taught, written down with the idea, its explanation and what it builds on (opens the Graph).",
  },
  // Pages whose only doors were on flows that are off for now.
  {
    href: "/books/{slug}?ch=pages",
    label: "The pages and their links",
    line: "A crawled site's pages. Parked while only books and playlists are on.",
  },
  { href: "/how", label: "How it works", line: "Each pipeline stage by stage, and the graph." },
  { href: "/new", label: "New Source", line: "The ways to add a book, a course or a repository." },
  { href: "/formal", label: "Diagrams", line: "What each sitting taught, kept as nodes: in the tutor's words, as mathematics, in its shape, and checked in Lean or Agda." },
  { href: "/books/{slug}?ch=references", label: "References", line: "A paper's channel: what it cites, and what in the library cites it." },
  { href: "/discover", label: "Discover", line: "Channel 05: a structure in Lean, and what else it is, each correspondence classified and decided by Lean." },
  { href: "/files", label: "File Manager", line: "Every source with its size, stages and sittings, by kind." },
  { href: "/sandbox/taste", label: "Taste", line: "Two tutoring runs' openings compared blind: pick the one that got the idea into you faster." },
  { href: "/sandbox/figures", label: "Figures", line: "Every explorable picture a lesson can hold, to try by hand: numbers dragged in a formula or a sentence, a distribution, a derivation, a network of formulas." },
  { href: "/roadmap", label: "Roadmap", line: "Channel 06: the learner's goal, its five objectives, and the tracks toward it, each resource marked as in the library or still to add, each phase closed by milestones that can be checked; the benchmark the system is measured against." },
  { href: "/control", label: "Control Panel", line: "Colour scheme (day or night), wallpaper, mouse trails and screen saver." },
];

/** Every per-source route some stage or part opens, without repeats. A part such as Stories
 *  has a channel in every source's room, so its door is one of them. */
export function perSourceDoors(): { stage: AnyStage; door: Door }[] {
  const seen = new Set<string>();
  const out: { stage: AnyStage; door: Door }[] = [];
  for (const s of ALL_STAGES) {
    for (const door of s.doors) {
      if (!door.perSource || seen.has(door.href)) continue;
      seen.add(door.href);
      out.push({ stage: s, door });
    }
  }
  return out;
}

/** Every route this page can reach, with the slug left in. */
/** The pages every door opens, without the channel or unit a door may add (`?ch=tutor`). */
export function routes(): string[] {
  return [
    ...new Set([...PAGES.map((d) => d.href), ...ALL_STAGES.flatMap((s) => s.doors.map((d) => d.href))].map((h) => h.split("?")[0])),
  ];
}
