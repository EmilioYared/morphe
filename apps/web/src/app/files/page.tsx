import type { Metadata } from "next";

import { FileMan } from "@/components/c/FileMan";
import { daysSince, lastTended } from "@/lib/commons";
import { readShelf } from "@/lib/shelf";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "File Manager" };

/** Every source with its details, as File Manager lists a disk. */
export default async function Files() {
  const shelf = await readShelf();
  const tended = Object.fromEntries(
    await Promise.all(shelf.sources.map(async (s) => [s.slug, daysSince(await lastTended(s.slug))] as const)),
  );
  return <FileMan sources={shelf.sources} kinds={shelf.kinds} tended={tended} />;
}
