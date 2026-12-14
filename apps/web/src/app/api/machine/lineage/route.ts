import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { NextResponse } from "next/server";

import { CHANGES, openChange } from "@/lib/change";
import { harnessLine, lineage, type ChangeLite } from "@/lib/lineage";
import { harnessFiles, harnessHistory, workflowBirths } from "@/lib/lineage-git";
import { readListing } from "@/lib/sandbox";

export const dynamic = "force-dynamic";

const ID = /^\d{12}-[a-z0-9]{4}$/;

/** Every change's record as saved, read and never brought up to date: for what ran under each harness. */
async function changeRecords(): Promise<{ id: string; state: string; prompt: string; started: string }[]> {
  const names = (await readdir(CHANGES).catch(() => [] as string[])).filter((n) => ID.test(n.slice(0, -5)) && n.endsWith(".json"));
  const out = await Promise.all(
    names.map(async (n) => {
      try {
        const r = JSON.parse(await readFile(path.join(CHANGES, n), "utf8")) as { id: string; state: string; prompt: string; started: string };
        return { id: r.id, state: r.state, prompt: r.prompt, started: r.started };
      } catch {
        return null;
      }
    }),
  );
  return out.filter((x): x is NonNullable<typeof x> => !!x);
}

/**
 * Development only: a past change's record shown as if it were open (`?change=<id>`), its files
 * replaced by `&touch=a,b` to preview where its buds would grow. Nothing is written.
 */
async function preview(url: URL): Promise<ChangeLite | null> {
  if (process.env.NODE_ENV === "production") return null;
  const id = url.searchParams.get("change");
  if (!id || !ID.test(id)) return null;
  try {
    const r = JSON.parse(await readFile(path.join(CHANGES, `${id}.json`), "utf8")) as ChangeLite;
    const touch = url.searchParams.get("touch");
    if (touch) {
      const files = touch.split(",").filter(Boolean).map((p) => ({ path: p }));
      if (r.candidates?.length) {
        r.candidates = r.candidates.map((c) => ({ ...c, files, probe: null }));
        r.files = [];
      } else r.files = files;
    }
    return { ...r, state: `${r.state}, previewed` };
  } catch {
    return null;
  }
}

/** The lineage: every workflow's versions from git and the Sandbox, the harness's from git, and the buds of a change in flight. */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const [listing, born, commits, records, open, shown] = await Promise.all([
      readListing(),
      workflowBirths().catch(() => ({})),
      harnessHistory().catch(() => []),
      changeRecords(),
      openChange().catch(() => null),
      preview(url),
    ]);
    const change: ChangeLite | null = shown ?? open;
    const { files, components } = harnessFiles();
    const harness = harnessLine(commits, components, records, change, files);
    const inUse = listing.inUse ?? {};
    const tasks = lineage(listing, { ...(inUse["tutor.crux"] ? { tutor: inUse["tutor.crux"] } : {}) }, { born, change }, harness);
    return NextResponse.json({
      tasks,
      change: change ? { id: change.id, state: change.state, prompt: change.prompt, preview: !!shown } : null,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
