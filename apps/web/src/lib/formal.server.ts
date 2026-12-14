/**
 * Reading and rebuilding the formal graph, and starting a draft. Server only, for the
 * reason `sitegraph.server.ts` gives.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

import { bookSlug } from "./state";
import type { FormalGraph } from "./formal";
import { REPO } from "./library";
import { readPartition } from "./partition";
import { pyJson } from "./pipeline";
import { listSources } from "./sources";

const FORMAL = process.env.KE_FORMAL ?? path.join(REPO, "services", "formal");

/**
 * The pipeline names a source by its slug (`understandingdeeplearning-02-09-26-c`),
 * the app by its folder (`UnderstandingDeepLearning%2002%2009%2026%20C`). A Lean file
 * says the first; a link needs the second.
 */
async function appSlugs(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const s of await listSources()) {
    if (!s.bookMd) continue;
    try {
      out.set(await bookSlug(s.bookMd), s.slug);
    } catch {
      /* A source whose slug cannot be read is not linked. */
    }
  }
  return out;
}

/** The Lean library's graph as last built, each module's source linked to its page; null when
 *  no library has been built yet. */
export async function readFormal(): Promise<FormalGraph | null> {
  let graph: FormalGraph;
  try {
    graph = JSON.parse(await readFile(path.join(FORMAL, "graph.json"), "utf8")) as FormalGraph;
  } catch {
    return null;
  }
  const slugs = await appSlugs();
  for (const m of graph.modules ?? []) {
    const app = m.source ? slugs.get(m.source) : undefined;
    m.href = app ? `/books/${app}` : null;
  }
  return graph;
}

/**
 * Build the Lean library and list what it holds. The first build after Mathlib
 * changes takes minutes; later ones take seconds unless a file changed.
 */
export async function rebuildFormal(): Promise<{ error?: string }> {
  const out = await pyJson<{ error?: string }>("formalgraph.py", ["--json"], 3_600_000);
  return out.error ? { error: out.error } : {};
}

export interface Draftable {
  slug: string;
  title: string;
  bookMd: string;
  units: { id: string; title: string; words: number; drafted: boolean; module: string }[];
}

/** A Lean identifier for a source, as `autoformal.py` makes one: its slug's words, capitalized. */
export function sourceIdent(slug: string): string {
  const id = slug
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join("");
  return !id ? "Source" : /^[A-Za-z]/.test(id) ? id : `S${id}`;
}

/** The module a unit's draft goes in. */
export function draftModule(slug: string, unit: string): string {
  return `Formal.Auto.${sourceIdent(slug)}.U${unit.replace(/[^A-Za-z0-9]/g, "_")}`;
}

/** Every source with a cut into units, and which of its units have a draft. */
export async function draftable(graph: FormalGraph | null): Promise<Draftable[]> {
  const drafted = new Set(
    (graph?.modules ?? []).filter((m) => m.unit && m.source).map((m) => `${m.source}/${m.unit}`),
  );
  const out: Draftable[] = [];
  for (const s of await listSources()) {
    if (!s.bookMd) continue;
    const partition = await readPartition(s.bookMd).catch(() => null);
    if (!partition) continue;
    const pslug = await bookSlug(s.bookMd).catch(() => s.slug);
    out.push({
      slug: s.slug,
      title: s.title,
      bookMd: s.bookMd,
      units: partition.units
        .filter((u) => u.role === "body")
        .map((u) => ({
          id: u.id,
          title: u.title,
          words: u.words,
          drafted: drafted.has(`${pslug}/${u.id}`),
          module: draftModule(pslug, u.id),
        })),
    });
  }
  return out;
}
