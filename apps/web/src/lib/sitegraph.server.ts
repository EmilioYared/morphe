/**
 * Reading a crawled site's graph. Server only.
 *
 * Split from `sitegraph.ts` because the figure that draws this is a client
 * component, and a client component importing anything that reaches
 * `pyJson` pulls `node:child_process` into the browser bundle. The page
 * answered 500 with an empty body, and the import that caused it was three
 * hops from the one that failed — which is the argument for keeping the
 * reader in a file whose name says it cannot be imported from the browser.
 */
import { pyJson } from "./pipeline";
import type { SiteGraph } from "./sitegraph";

/** The graph, or null when this source has not been crawled. */
export async function readSiteGraph(dir: string): Promise<SiteGraph | null> {
  try {
    return await pyJson<SiteGraph>(
      "crawl.py",
      ["--out", dir, "--graph", "--json"],
      60_000,
    );
  } catch {
    return null;
  }
}
