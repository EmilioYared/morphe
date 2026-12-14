import { NHead } from "@/components/n/NHead";
import type { Metadata } from "next";

import { Correspond } from "@/components/b/Correspond";
import { listDiscoveries, readDiscovery, startables } from "@/lib/discover";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Discover" };

/** Channel 05: discover. A structure in, what else it is out, each claim decided by Lean. */
export default async function BDiscover({ searchParams }: { searchParams: Promise<{ run?: string }> }) {
  const { run } = await searchParams;
  const [listing, nodes] = await Promise.all([listDiscoveries().catch(() => ({ runs: [], running: null })), startables().catch(() => [])]);
  const pick = run ?? listing.runs.find((r) => !r.running)?.id;
  const open = pick ? await readDiscovery(pick) : null;
  return (
    <main className="fb-page fb-chan">
      <NHead title="Discover" line={"Give it a structure in Lean and it looks for what else that structure is: the same thing under another name, its dual, an equivalent form. Lean decides which claims stand."} />
      <div className="fb-cr-page">
        <Correspond listing={listing} nodes={nodes} open={open} base="/discover" />
      </div>
    </main>
  );
}
