/**
 * The whole shelf, read once, in the shape both front doors want.
 *
 * `/` draws it as a press and `/ember` draws it as tracks; neither
 * should be the place this reading lives, because then there would be
 * two of it and they would drift. Everything here comes off disk when a
 * page is opened -- nothing is cached, nothing starts a stage, nothing
 * writes.
 */
import { readdir } from "node:fs/promises";
import path from "node:path";

import type { PlantUnit } from "./generative.ts";
import { REPO } from "./library.ts";
import { readPartition } from "./partition.ts";
import { bookSlug, sittingCount, stateDir } from "./state.ts";
import { KINDS, listSources, type SourceKind } from "./sources.ts";
import { readStages } from "./stages.ts";

/** One station of a source's pipeline, flattened for the client. */
export interface ShelfStation {
  id: string;
  n: number;
  name: string;
  done: boolean;
  ready: boolean;
  detail: string;
  href: string;
}

export interface ShelfSource {
  kind: SourceKind;
  slug: string;
  title: string;
  size: number;
  part: string;
  bytes: number;
  /** Has a stitched `book.md`: it clears the intake. */
  feeds: boolean;
  stations: ShelfStation[];
  /** Stations finished, as an unbroken run from the first. */
  done: number;
  sittings: number;
  /** Its body units by chapter, each sat with or not and with something kept or not: its plant. */
  growth: PlantUnit[][];
}

export interface Shelf {
  sources: ShelfSource[];
  kinds: { kind: SourceKind; label: string; count: number }[];
}

const names = async (dir: string): Promise<string[]> => {
  try {
    return await readdir(dir);
  } catch {
    return [];
  }
};

/** A source's body units by chapter: which were sat with (a sitting `<unit>.json` or `<unit>-<n>.json`)
 *  and which had something kept (`knowledge/taught/<source>/<unit>.json`). Nothing when it is not cut. */
async function growthOf(bookMd: string | null): Promise<PlantUnit[][]> {
  if (!bookMd) return [];
  const part = await readPartition(bookMd).catch(() => null);
  if (!part) return [];
  const slug = await bookSlug(bookMd);
  const sat = new Set((await names(path.join(stateDir(slug), "sittings"))).filter((n) => n.endsWith(".json")).map((n) => n.replace(/(-\d+)?\.json$/, "")));
  const kept = new Set((await names(path.join(REPO, "knowledge", "taught", slug))).filter((n) => n.endsWith(".json")).map((n) => n.replace(/\.json$/, "")));
  const byChapter = new Map<number, PlantUnit[]>();
  for (const u of part.units.filter((x) => x.role === "body")) {
    if (!byChapter.has(u.chapter)) byChapter.set(u.chapter, []);
    byChapter.get(u.chapter)!.push({ sat: sat.has(u.id), kept: kept.has(u.id) });
  }
  return [...byChapter.values()];
}

export async function readShelf(): Promise<Shelf> {
  const found = await listSources();

  const sources: ShelfSource[] = await Promise.all(
    found.map(async (s) => {
      const part = KINDS.find((k) => k.kind === s.kind)?.part ?? "files";
      // A repository is in from the moment it is registered: its stitched text
      // comes later, from its plan.
      const feeds = Boolean(s.bookMd) || s.kind === "codebase";
      const [stages, sittings, growth] = await Promise.all([
        feeds ? readStages(s.bookMd, s.slug, s.kind) : Promise.resolve([]),
        sittingCount(s.bookMd),
        growthOf(s.bookMd),
      ]);

      const stations: ShelfStation[] = stages.map((st) => {
        // The tutor stage looks for `state/<book>.md`, which the Claude
        // Code pipeline writes and this desk never does, so a book taught
        // entirely from the browser reads as untaught. Its sittings are
        // the trace this desk actually leaves.
        if (st.id === "tutor" && sittings) {
          return {
            id: st.id,
            n: st.n,
            name: st.name,
            done: true,
            ready: st.ready,
            detail: `${sittings} sitting${sittings === 1 ? "" : "s"}`,
            href: st.href,
          };
        }
        return {
          id: st.id,
          n: st.n,
          name: st.name,
          done: st.done,
          ready: st.ready,
          detail: st.detail,
          href: st.href,
        };
      });

      // The unbroken run from the first station, not the number of ticked
      // boxes: the stations are a sequence, and a map without a partition
      // under it is a map of something that has since been re-cut.
      let done = 0;
      for (const st of stations) {
        if (!st.done) break;
        done += 1;
      }

      return {
        kind: s.kind,
        slug: s.slug,
        title: s.title,
        size: s.size,
        part,
        bytes: s.bytes,
        feeds,
        stations,
        done,
        sittings,
        growth,
      };
    }),
  );

  return {
    sources,
    kinds: KINDS.map((k) => {
      const count = sources.filter((r) => r.kind === k.kind).length;
      return { kind: k.kind, label: count === 1 ? k.one : k.label, count };
    }),
  };
}
