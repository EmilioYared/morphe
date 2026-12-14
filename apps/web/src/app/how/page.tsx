import type { Metadata } from "next";
import { existsSync } from "node:fs";
import path from "node:path";

import { Wiring } from "@/components/b/Wiring";
import { FLOWS, PARTS } from "@/lib/architecture";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "How it works" };

/** The page's soundtrack, when a copy is on this machine (`public/how/`, never committed). */
const TRACK = path.join(process.cwd(), "public", "how", "soundtrack.m4a");

/** How it works: the system as one circuit, a source's journey through it scrolled. */
export default async function BHow({ searchParams }: { searchParams: Promise<{ topic?: string }> }) {
  const { topic } = await searchParams;
  return (
    <main className="fbw-main">
      <Wiring
        flows={[...FLOWS, ...PARTS]}
        pipelines={FLOWS.length}
        topic={topic ?? "contents"}
        track={existsSync(TRACK) ? { src: "/how/soundtrack.m4a", title: "two faced", by: "purc" } : null}
      />
    </main>
  );
}
