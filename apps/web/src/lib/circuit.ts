/**
 * MORPHE's own circuit, for the machine: every file of the app and what depends on what, from
 * `selfgraph.py` (imports, a web file running a pipeline script, a module reading a prompt), over
 * the checkout the app runs from. Remembered until a file of the code changes, since building it
 * reads every file (about five seconds).
 */
import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import { pyJson } from "./pipeline.ts";
import { CODE_ROOT } from "./repo-view.ts";

import type { Circuit } from "./circuit-shape.ts";

export type { CEdge, CFile, Circuit } from "./circuit-shape.ts";

const WATCH = ["apps/web/src", "services/ingest/pipeline", "services/ingest/transcribe", "packages/tutor/config/harness"];

/** Every file under the watched folders with its size and time: changes when any of them does. */
async function fingerprint(): Promise<string> {
  const parts: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    for (const d of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (d.name === "__pycache__" || d.name === "node_modules") continue;
      const p = path.join(dir, d.name);
      if (d.isDirectory()) await walk(p);
      else {
        const s = await stat(p).catch(() => null);
        if (s) parts.push(`${p}:${s.size}:${s.mtimeMs}`);
      }
    }
  };
  await Promise.all(WATCH.map((w) => walk(path.join(CODE_ROOT, w))));
  return parts.sort().join("|");
}

let memo: { sig: string; value: Promise<Circuit> } | null = null;

export async function readCircuit(): Promise<Circuit> {
  const sig = await fingerprint();
  if (!memo || memo.sig !== sig) {
    const value = pyJson<Circuit>("selfgraph.py", [CODE_ROOT], 120_000);
    memo = { sig, value };
    value.catch(() => {
      if (memo?.value === value) memo = null;
    });
  }
  return memo.value;
}
