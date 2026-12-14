/**
 * The learner's roadmap (`packages/roadmap/roadmap.json`): the goal, the five objectives, and tracks of
 * phases, each with its resources and the milestones that check it. It is also the benchmark for the
 * system itself: a change is better if it moves these milestones sooner or deeper. Each resource is
 * marked as in the library when a source's title or folder matches it.
 */
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import { COURSES_DIR, findBook, listBooks, REPO, type BookSource } from "@/lib/library";
import { readPartition } from "@/lib/partition";
import { STATE } from "@/lib/pipeline";
import { bookSlug } from "@/lib/state";

export type Kind = "book" | "playlist" | "course" | "codebase" | "paper" | "essay";
export type Role = "core" | "companion" | "on-ramp" | "optional";

export interface Resource {
  id: string;
  kind: Kind;
  title: string;
  by: string;
  free: boolean;
  url?: string;
  role: Role;
  objectives: string[];
  hours: number;
  why: string;
  do: string;
  /** Words that, found in a library source's title or folder, mean it is already there. */
  match?: string[];
  /** For a side-track resource: the main phase it is read beside. */
  alongside?: string;
  /** How it comes into the engine, when not the default for its kind (a playlist whose best way in is its website). */
  intake?: { kind: string; url?: string };
}

export interface Milestone { id: string; title: string; check: string; objectives: string[]; alongside?: string }
export interface Phase {
  id: string; title: string; when: string; why: string; items: Resource[]; milestones: Milestone[];
  /** Months on the journey's timeline (main phases). */
  start?: number; end?: number;
}
export interface Track { id: string; title: string; share: string; phases: Phase[] }
export interface Objective { id: string; title: string; line: string }
export interface Roadmap {
  /** The role the roadmap leads to, named at the top of the page. */
  role?: string;
  goal: string;
  made: string;
  /** The learner's own words, the epigraph at the top of the page. */
  motto?: string;
  about: string;
  objectives: Objective[];
  principles: string[];
  tracks: Track[];
}

/** Where a resource stands: in the library (and which source, when it has a page), or still to be
 *  added. A course in `library/Courses` is not yet a source the app lists, so it has no `slug`. */
export interface Held { slug: string; title: string; kind: BookSource["kind"]; bookMd?: string | null }

export const ROADMAP_FILE = path.join(REPO, "packages", "roadmap", "roadmap.json");

export async function readRoadmap(): Promise<Roadmap> {
  return JSON.parse(await readFile(ROADMAP_FILE, "utf8")) as Roadmap;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Which roadmap resources are already sources, by their `match` words against titles and folders. */
export async function held(map: Roadmap): Promise<Record<string, Held>> {
  const books = await listBooks().catch(() => [] as BookSource[]);
  const { links } = await readProgress();
  const courses = (await readdir(COURSES_DIR, { withFileTypes: true }).catch(() => []))
    .filter((d) => d.isDirectory() && !d.name.startsWith("_"))
    .map((d) => ({ slug: "", title: d.name, kind: "course" as const }));
  const out: Record<string, Held> = {};
  for (const t of map.tracks)
    for (const p of t.phases)
      for (const r of p.items) {
        // The intake's own record first: the source this resource became.
        // A registered source (a repository, a playlist from its captions) is not on the shelves
        // `listBooks` reads, so the link is resolved the way its room is.
        const linked = links[r.id] ? (books.find((b) => decodeURIComponent(b.slug) === links[r.id]) ?? (await findBook(links[r.id]))) : undefined;
        if (linked) {
          out[r.id] = { slug: linked.slug, title: linked.title, kind: linked.kind, bookMd: linked.bookMd };
          continue;
        }
        const words = (r.match ?? []).map(norm).filter(Boolean);
        if (!words.length) continue;
        const b = [...books, ...courses].find((x) => {
          const hay = `${norm(x.title)} ${norm(decodeURIComponent(x.slug))}`;
          return words.some((w) => hay.includes(w));
        });
        if (b) out[r.id] = { slug: b.slug, title: b.title, kind: b.kind, bookMd: "bookMd" in b ? b.bookMd : null };
      }
  return out;
}

/** What to send next: the core and on-ramp resources of the first phases that are not yet sources. */
export function wanted(map: Roadmap, have: Record<string, Held>, phases = 2): Resource[] {
  const main = map.tracks[0];
  return main.phases
    .slice(0, phases)
    .flatMap((p) => p.items)
    .filter((r) => (r.role === "core" || r.role === "on-ramp") && !have[r.id]);
}

/** What a resource is when it reaches the system: the intake it would take. */
export const INTAKE: Record<Kind, string> = {
  book: "a PDF",
  paper: "a PDF",
  essay: "a link or a PDF",
  playlist: "a playlist",
  course: "the course's pages or videos",
  codebase: "a repository",
};

/** A main phase with what runs beside it: the side tracks' resources and milestones, by track. */
export interface Woven {
  phase: Phase;
  side: { track: Track; item: Resource }[];
  sideMilestones: { track: Track; milestone: Milestone }[];
}

/** The journey as one: the main track's phases in the order they start, each carrying the side tracks'
 *  resources and milestones that run alongside it. */
export function weave(map: Roadmap): Woven[] {
  const [main, ...sides] = map.tracks;
  const phases = [...main.phases].sort((a, b) => (a.start ?? 0) - (b.start ?? 0) || (a.end ?? 0) - (b.end ?? 0));
  return phases.map((phase) => ({
    phase,
    side: sides.flatMap((track) => track.phases.flatMap((p) => p.items.filter((i) => i.alongside === phase.id).map((item) => ({ track, item })))),
    sideMilestones: sides.flatMap((track) =>
      track.phases.flatMap((p) => p.milestones.filter((m) => m.alongside === phase.id).map((milestone) => ({ track, milestone }))),
    ),
  }));
}

/** A resource's name short enough for a label on the map. */
export function short(title: string, max = 26): string {
  const t = title.split(/[:(]| — /)[0].trim();
  return t.length <= max ? t : t.slice(0, max - 1).trimEnd() + "…";
}

// ---------------------------------------------------------------------------------------------
// The tracker's link to the engine. The roadmap is curated data; what you did with it lives in the
// engine's state (`packages/tutor/state/roadmap-progress.json`): which source each resource became
// (recorded by the intake page when it was opened from the roadmap) and which milestones you ticked.
// ---------------------------------------------------------------------------------------------

export interface Progress {
  /** roadmap resource id -> the source's slug in the engine */
  links: Record<string, string>;
  milestones: Record<string, { done: boolean; at: string; evidence?: string }>;
}

export const PROGRESS_FILE = path.join(STATE, "roadmap-progress.json");

export async function readProgress(): Promise<Progress> {
  try {
    const p = JSON.parse(await readFile(PROGRESS_FILE, "utf8")) as Partial<Progress>;
    return { links: p.links ?? {}, milestones: p.milestones ?? {} };
  } catch {
    return { links: {}, milestones: {} };
  }
}

async function writeProgress(p: Progress): Promise<void> {
  await mkdir(path.dirname(PROGRESS_FILE), { recursive: true });
  const tmp = `${PROGRESS_FILE}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(p, null, 1), "utf8");
  await rename(tmp, PROGRESS_FILE);
}

const ids = (map: Roadmap) => ({
  resources: new Set(map.tracks.flatMap((t) => t.phases.flatMap((p) => p.items.map((i) => i.id)))),
  milestones: new Set(map.tracks.flatMap((t) => t.phases.flatMap((p) => p.milestones.map((m) => m.id)))),
});

/** Record that a roadmap resource became this source. */
export async function linkResource(id: string, slug: string): Promise<void> {
  const map = await readRoadmap();
  if (!ids(map).resources.has(id)) throw new Error("no such resource on the roadmap");
  const name = decodeURIComponent(slug);
  if (!name || name.length > 300 || /[\\/]|\.\./.test(name)) throw new Error("not a source");
  const p = await readProgress();
  p.links[id] = name;
  await writeProgress(p);
}

/** Tick or untick a milestone, with an optional link to its evidence. */
export async function tickMilestone(id: string, done: boolean, evidence?: string): Promise<void> {
  const map = await readRoadmap();
  if (!ids(map).milestones.has(id)) throw new Error("no such milestone on the roadmap");
  const p = await readProgress();
  if (done) p.milestones[id] = { done: true, at: new Date().toISOString(), ...(evidence ? { evidence: evidence.slice(0, 500) } : {}) };
  else delete p.milestones[id];
  await writeProgress(p);
}

/** How far a source has come in the engine: 1 added, 2 being studied, 3 every body unit taught. */
export interface Standing { level: 1 | 2 | 3; units: number; taught: number; nodes: number }

const SITTING = /^\d{3}-\d{2}(-\d+)?\.json$/;

export async function standing(h: Held): Promise<Standing> {
  if (!h.bookMd) return { level: 1, units: 0, taught: 0, nodes: 0 };
  const cut = await readPartition(h.bookMd).catch(() => null);
  const body = (cut?.units ?? []).filter((u) => (u.role ?? "body") === "body").map((u) => u.id);
  const id = await bookSlug(h.bookMd);
  const files = await readdir(path.join(STATE, id, "sittings")).catch(() => [] as string[]);
  const sat = new Set(files.filter((f) => SITTING.test(f)).map((f) => f.slice(0, 6)));
  let nodes = 0;
  const kept = path.join(REPO, "knowledge", "taught", id);
  for (const f of await readdir(kept).catch(() => [] as string[])) {
    if (!f.endsWith(".json")) continue;
    try {
      const d = JSON.parse(await readFile(path.join(kept, f), "utf8")) as { sittings?: Record<string, { nodes?: unknown[] }> };
      nodes += Object.values(d.sittings ?? {}).reduce((n, s) => n + (s.nodes?.length ?? 0), 0);
    } catch {
      /* A file being written is counted next time. */
    }
  }
  const taught = body.filter((u) => sat.has(u)).length;
  return { level: body.length && taught >= body.length ? 3 : taught > 0 ? 2 : 1, units: body.length, taught, nodes };
}

/** The intake each kind of resource takes, unless the resource names its own. */
const INTAKE_KIND: Record<Kind, string> = { book: "book", paper: "paper", playlist: "playlist", codebase: "codebase", essay: "site", course: "site" };

/** Where clicking a resource that is not yet a source goes: the intake page, filled in. */
export function intakeHref(r: Resource): string {
  const q = new URLSearchParams({ kind: r.intake?.kind ?? INTAKE_KIND[r.kind], title: r.title, roadmap: r.id });
  const url = r.intake?.url ?? r.url;
  if (url) q.set("url", url);
  return `/new?${q.toString()}`;
}

/** Where clicking a resource goes: its room in the engine if it is a source, else intake. */
export function engineHref(r: Resource, h?: Held): string {
  return h?.slug ? `/books/${h.slug}` : intakeHref(r);
}
