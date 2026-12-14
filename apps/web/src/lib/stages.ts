/**
 * Where a book has got to.
 *
 * Four stages, each the input to the next: the conversion makes a book.md,
 * the partition cuts it into units, the map reads each unit, and the tutor
 * teaches one. They were built one at a time and the desk showed them as
 * three unrelated pages with links between them, which made a sequence
 * look like a menu.
 *
 * Each stage reports what is actually on disk rather than what was
 * attempted, so a half-finished map says 52 of 58 instead of done.
 *
 * The stages after the partition follow the flow the source runs (`lib/sourceflow.ts`, 2026-12-05):
 * a stage whose blocks the flow leaves out is not shown, and the Tutor opens when what the flow's
 * tutor takes is there (the one-shot tutor the partition, the ideas tutor the plan, the segment
 * tutors the segments).
 */
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";

import { bookSlug, stateDir } from "./state.ts";
import { REPO } from "./library.ts";
import { readPartition } from "./partition.ts";
import { sourceFlow, type SourceFlow } from "./sourceflow.ts";

/** The flow a source runs, or null when it cannot be read (the stages then show as they always did). */
async function flowOf(id: string): Promise<SourceFlow | null> {
  return sourceFlow(id).catch(() => null);
}

const NEEDS: Record<string, string> = { partition: "the partition", segments: "segments", ideas: "the plan of ideas" };

export type StageId =
  | "convert"
  | "clean"
  | "partition"
  | "graph"
  | "plan"
  | "segments"
  | "tutor"
  | "pages"
  | "diagram"
  | "story"
  | "references"
  | "correspond"
  | "notes"
  | "prepare";

export interface Stage {
  id: StageId;
  n: number;
  name: string;
  /** Everything this stage needed to produce exists. */
  done: boolean;
  /** This stage can be opened — its own input exists. */
  ready: boolean;
  detail: string;
  href: string;
}

export const STAGE_NAMES: Record<StageId, string> = {
  convert: "Convert",
  clean: "Clean",
  partition: "Partition",
  graph: "Graph",
  plan: "Plan",
  segments: "Ideas",
  tutor: "Tutor",
  pages: "Pages",
  diagram: "Diagram",
  story: "Story",
  references: "References",
  correspond: "Correspondences",
  notes: "Notes",
  prepare: "Prepare",
};

/** How many of a source's units have notes written (`knowledge/notes/<source>/<unit>.json`, notes.py). */
export async function notesUnits(source: string): Promise<number> {
  const dir = path.join(REPO, "knowledge", "notes", source);
  return (await readdir(dir).catch(() => [] as string[])).filter((n) => /^\d{3}-\d{2}\.json$/.test(n)).length;
}

/**
 * How many of a source's units have kept what a sitting taught: one record each,
 * `knowledge/taught/<source>/<unit>.json`, written when the learner keeps a sitting.
 */
async function inDiagram(source: string): Promise<number> {
  const dir = path.join(REPO, "knowledge", "taught", source);
  return (await readdir(dir).catch(() => [] as string[])).filter((n) => n.endsWith(".json")).length;
}

/** How many correspondence runs started from one of this source's kept nodes (`from: node:<source>/...`). */
async function correspondRuns(source: string): Promise<number> {
  const dir = process.env.KE_DISCOVERIES || path.join(REPO, "discoveries");
  const names = (await readdir(dir).catch(() => [] as string[])).filter((n) => n.endsWith(".input.json"));
  const froms = await Promise.all(
    names.map(async (n) => {
      try {
        return (JSON.parse(await readFile(path.join(dir, n), "utf8")) as { from?: string }).from ?? "";
      } catch {
        return "";
      }
    }),
  );
  return froms.filter((f) => f.startsWith(`node:${source}/`)).length;
}

/** The last stage of every source: what else what was taught is, decided by Lean. */
async function correspondStage(source: string, n: number, kept: number, slug: string): Promise<Stage> {
  const runs = await correspondRuns(source);
  return {
    id: "correspond",
    n,
    name: STAGE_NAMES.correspond,
    done: runs > 0,
    ready: kept > 0,
    detail: runs ? `${runs} run${runs === 1 ? "" : "s"} from what was taught` : kept ? "no run yet" : "needs something kept from a sitting",
    href: `/books/${slug}?ch=correspond`,
  };
}

/**
 * The room's channels that are not stages of the pipeline: a unit told as a story, beside the
 * tutor, and a paper's references. Neither is a step the source must pass, so neither counts
 * towards how far it has got; they are channels only.
 */
export async function sideChannels(bookMd: string | null, slug: string, kind?: string): Promise<Stage[]> {
  // A repository has a story too: a grounded one's unit is told from its chapter (story.py).
  if (!bookMd) return [];
  const id = await bookSlug(bookMd);
  const told = (await readdir(path.join(stateDir(id), "story")).catch(() => [] as string[])).filter((n) => /^\d{3}-\d{2}\.json$/.test(n)).length;
  const cut = await readPartition(bookMd);
  // A flow that leaves the Story block out has no story channel (a repository's flow is the app's own).
  const flow = kind === "codebase" ? null : await flowOf(id);
  const out: Stage[] = flow && !flow.blocks.story ? [] : [
    {
      id: "story",
      n: 0,
      name: STAGE_NAMES.story,
      done: told > 0,
      ready: Boolean(cut && !cut.stale),
      detail: told ? `${told} unit${told === 1 ? "" : "s"} told as a story` : cut && !cut.stale ? "no story yet" : "needs the partition",
      href: `/books/${slug}?ch=story`,
    },
  ];
  if (kind === "paper")
    out.push({
      id: "references",
      n: 0,
      name: STAGE_NAMES.references,
      done: true,
      ready: true,
      detail: "what it cites, and what here cites it",
      href: `/books/${slug}?ch=references`,
    });
  return out;
}

/**
 * `kind` decides whether the codebase's own step is offered.
 *
 * It was not, and the decision graph was reachable only by typing its URL
 * or finding it on the architecture page -- a whole flow built and then
 * left with no door on the page its sources are opened from.
 */
export async function readStages(
  bookMd: string | null,
  slug: string,
  kind?: string,
): Promise<Stage[]> {
  const at = (id: StageId, n: number, done: boolean, ready: boolean, detail: string): Stage => ({
    id,
    n,
    name: STAGE_NAMES[id],
    done,
    ready,
    detail,
    href: id === "convert" ? `/books/${slug}` : `/books/${slug}?ch=${id}`,
  });

  if (kind === "codebase") return repositorySteps(slug);

  if (!bookMd) {
    return [
      at("convert", 1, false, true, "not converted"),
      at("clean", 2, false, false, "needs the conversion"),
      at("partition", 3, false, false, "needs the conversion"),
      at("segments", 4, false, false, "needs the partition"),
      at("tutor", 5, false, false, "needs segments"),
      at("diagram", 6, false, false, "needs a taught unit"),
      at("correspond", 7, false, false, "needs something kept from a sitting"),
    ];
  }

  const [cut, book] = await Promise.all([
    readPartition(bookMd),
    stat(bookMd).catch(() => null),
  ]);
  const converted = Boolean(book?.size);
  const partitioned = Boolean(cut && !cut.stale);

  const id = await bookSlug(bookMd);
  const dir = stateDir(id);
  const bodyUnits = cut?.units.filter((u) => u.role === "body").length ?? 0;
  const segmented = (await readdir(path.join(dir, "segments")).catch(() => [] as string[])).filter(
    (n) => n.endsWith(".seg.json"),
  ).length;
  // A crux-first sitting with questions off is taught by a plan of ideas (`plans/<unit>.json`;
  // an older plan may sit in sittings/ as `<unit>.plan.json`).
  const planned = new Set([
    ...(await readdir(path.join(dir, "plans")).catch(() => [] as string[])).filter((n) => n.endsWith(".json")).map((n) => n.slice(0, -5)),
    ...(await readdir(path.join(dir, "sittings")).catch(() => [] as string[])).filter((n) => n.endsWith(".plan.json")).map((n) => n.slice(0, -10)),
  ]).size;

  // The tutor has run when there is a state file for the book: that is
  // what a taught sitting writes, and it is the only durable trace.
  let taught = false;
  let taughtDetail = "no sitting yet";
  try {
    const text = await readFile(path.join(REPO, "packages", "tutor", "state", `${id}.md`), "utf8");
    taught = true;
    const m = /"stage":\s*"([a-z]+)"/.exec(text);
    taughtDetail = m ? `stage: ${m[1]}` : "state recorded";
  } catch {
    taught = false;
  }

  // What the source's flow makes of the stages after the partition.
  const flow = await flowOf(id);
  const has = (block: string) => !flow || Boolean(flow.blocks[block]);
  const tutorTakes = flow?.blocks.tutor?.takes ?? ["segments"];
  const present: Record<string, boolean> = { partition: partitioned, segments: segmented > 0, ideas: planned > 0 };
  const lacking = tutorTakes.filter((c) => !present[c]);
  const tutorReady = lacking.length === 0;
  const segmentsDone = has("segment") && has("ideas")
    ? (planned > 0 && planned >= bodyUnits) || (segmented > 0 && segmented >= bodyUnits)
    : has("ideas") ? planned > 0 && planned >= bodyUnits : segmented > 0 && segmented >= bodyUnits;

  const all = [
    at(
      "convert",
      1,
      converted,
      true,
      converted ? `${((book?.size ?? 0) / 1048576).toFixed(1)} MB of markdown` : "not converted",
    ),
    // What the pages repeat that is not the book, hidden from every stage after this one;
    // book.md itself is never changed. Optional: a book with nothing to hide is cut as it is.
    await (async () => {
      // A playlist has no pages, so nothing repeats on them: the stage does not apply, and a room
      // that resumed at it would open on a check of nothing.
      if (kind === "playlist") return at("clean", 2, true, converted, "not needed: a playlist has no pages");
      if (kind === "custom") return at("clean", 2, true, converted, "not needed: a document has no pages");
      const rec = await readFile(path.join(path.dirname(bookMd), "clean.json"), "utf8")
        .then((t) => JSON.parse(t) as { paragraphs?: number; words?: number })
        .catch(() => null);
      // Done once something was hidden, or once Partition has cut the source: by then the choice
      // between the clean text and book.md was made, and a source with nothing to hide never
      // writes clean.json (only hiding does), so it could not otherwise be done.
      return at(
        "clean",
        2,
        rec !== null || partitioned,
        converted,
        rec
          ? rec.paragraphs
            ? `${rec.paragraphs} repeated paragraphs hidden, ${(rec.words ?? 0).toLocaleString()} words`
            : "nothing repeated to hide"
          : partitioned
            ? "nothing hidden: cut as converted"
            : "page furniture not checked",
      );
    })(),
    at(
      "partition",
      3,
      partitioned,
      converted,
      partitioned
        ? `${cut!.summary.units} units, median ${cut!.summary.median.toLocaleString()} words`
        : cut?.stale
          ? "stale — the book changed"
          : "not cut yet",
    ),
    at(
      "segments",
      4,
      segmentsDone,
      partitioned,
      planned === 0 && segmented === 0
        ? "no unit planned"
        : `${planned}${bodyUnits ? ` of ${bodyUnits}` : ""} units planned into ideas, ${segmented} segmented`,
    ),
    at(
      "tutor",
      5,
      taught,
      tutorReady,
      taught ? taughtDetail : tutorReady ? "no sitting yet" : `needs ${lacking.map((c) => NEEDS[c] ?? c).join(" and ")}`,
    ),
    // After a unit is taught, what the sitting taught is kept; the two are side by side.
    await (async () => {
      const n = await inDiagram(id);
      return at(
        "diagram",
        6,
        n > 0 && n >= bodyUnits,
        tutorReady,
        n ? `${n}${bodyUnits ? ` of ${bodyUnits}` : ""} units with what was taught kept` : "nothing kept from a sitting yet",
      );
    })(),
    await correspondStage(id, 7, await inDiagram(id), slug),
    ...(await siteStep(slug, kind)),
  ];
  // A stage whose blocks the flow leaves out is not one of this source's stages; the rest are numbered again.
  const block: Partial<Record<StageId, boolean>> = {
    segments: has("segment") || has("ideas"),
    tutor: has("tutor"),
    diagram: has("keep"),
    correspond: has("correspond"),
  };
  return all.filter((s) => block[s.id] !== false).map((s, i) => ({ ...s, n: i + 1 }));
}

/**
 * A repository's steps: read it, decide the order, cut the units, teach them.
 *
 * Its own list, because the conversion and partition a book goes through do not
 * apply. The text the later stages read is written by the plan, and never shown.
 */
async function repositorySteps(slug: string): Promise<Stage[]> {
  const dir = path.join(REPO, "packages", "tutor", "state", decodeURIComponent(slug));
  const read = async <T,>(file: string): Promise<T | null> => {
    try {
      return JSON.parse(await readFile(path.join(dir, file), "utf8")) as T;
    } catch {
      return null;
    }
  };
  const count = async (sub: string, end: string) =>
    (await readdir(path.join(dir, sub)).catch(() => [] as string[])).filter((n) => n.endsWith(end))
      .length;

  const [graph, plan, segmented, sittings] = await Promise.all([
    read<{ summary?: { files?: number } }>("codegraph.json"),
    read<{ units?: unknown[] }>("codeplan.json"),
    count("segments", ".seg.json"),
    count("sittings", ".json"),
  ]);
  const files = graph?.summary?.files ?? 0;
  const units = plan?.units?.length ?? 0;
  const step = (id: StageId, n: number, done: boolean, ready: boolean, detail: string): Stage => ({
    id,
    n,
    name: STAGE_NAMES[id],
    done,
    ready,
    detail,
    href: `/books/${slug}?ch=${id}`,
  });
  return [
    step("graph", 1, Boolean(graph), true, files ? `${files} files` : "not built yet"),
    step("plan", 2, units > 0, Boolean(graph), units ? `${units} units` : "not planned yet"),
    step(
      "segments",
      3,
      units > 0 && segmented >= units,
      units > 0,
      units ? `${segmented} of ${units} units segmented` : "needs the plan",
    ),
    step(
      "tutor",
      4,
      sittings > 0,
      segmented > 0,
      sittings ? `${sittings} sittings` : segmented ? "no sitting yet" : "needs segments",
    ),
    await (async () => {
      const n = await inDiagram(decodeURIComponent(slug));
      return step(
        "diagram",
        5,
        n > 0 && n >= units,
        segmented > 0,
        n ? `${n}${units ? ` of ${units}` : ""} units with what was taught kept` : "nothing kept from a sitting yet",
      );
    })(),
    await correspondStage(decodeURIComponent(slug), 6, await inDiagram(decodeURIComponent(slug)), slug),
  ];
}

/**
 * The crawled site's own step, when the source is one.
 *
 * Appended for the same reason the codebase's is: a site runs the shared
 * tail as well, and what links to what is a thing it has in addition, not
 * a stage it swaps in.
 */
async function siteStep(slug: string, kind?: string): Promise<Stage[]> {
  if (kind !== "site") return [];
  const file = path.join(REPO, "library", "websites",
                         decodeURIComponent(slug), "pages.json");
  let n = 0;
  try {
    n = (JSON.parse(await readFile(file, "utf8")).pages ?? []).length;
  } catch {
    n = 0;
  }
  return [{
    id: "pages",
    n: 5,
    name: STAGE_NAMES.pages,
    done: n > 0,
    ready: true,
    detail: n ? `${n} pages crawled` : "not crawled yet",
    href: `/books/${slug}?ch=pages`,
  }];
}

