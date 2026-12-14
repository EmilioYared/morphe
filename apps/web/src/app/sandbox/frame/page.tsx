import { readFile } from "node:fs/promises";
import path from "node:path";

import { FrameStage } from "@/components/c/FrameStage";
import { INGEST } from "@/lib/pipeline";
import type { Scene } from "@/lib/storytypes";

export const dynamic = "force-dynamic";

/** One scene's picture alone, as the story player draws it with every sentence said: what the
 *  sandbox's critic and judge look at (`sandbox_tasks/explain.py` writes the scene, a headless
 *  browser photographs `#frame`). */
export default async function Frame({ searchParams }: { searchParams: Promise<{ f?: string }> }) {
  const { f } = await searchParams;
  if (!f || !/^[\w.-]+$/.test(f)) return <p style={{ color: "var(--n-text, #111)" }}>no such frame</p>;
  let scene: Scene | null = null;
  try {
    scene = JSON.parse(await readFile(path.join(INGEST, "sandbox", "runs", "frames", `${f}.json`), "utf8")) as Scene;
  } catch {
    return <p style={{ color: "var(--n-text, #111)" }}>no such frame</p>;
  }
  return <FrameStage scene={scene} />;
}
