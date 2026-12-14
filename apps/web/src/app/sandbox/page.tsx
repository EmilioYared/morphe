import { NHead } from "@/components/n/NHead";
import type { Metadata } from "next";
import Link from "next/link";


import { Sandbox } from "@/components/c/Sandbox";
import { readListing } from "@/lib/sandbox";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sandbox" };

/** Channel 03: sandbox. */
export default async function BSandbox() {
  const listing = await readListing();
  return (
    <main className="fb-page fb-chan fb-sbx">
      <NHead title="Sandbox" line={"A change is tried here first: a workflow or a model, run over pieces frozen with their answers, and scored, before it reaches a source."}>
        <Link href="/sandbox/taste" className="fn-btn">Compare two tutoring runs blind</Link>
      </NHead>
      <div className="fb-c">
        <Sandbox initial={listing} />
      </div>
    </main>
  );
}
