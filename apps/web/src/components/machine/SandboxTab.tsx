"use client";

/**
 * The Sandbox, in the machine: where a change is measured before it is accepted (Harness²'s Probe).
 * The same Sandbox the workshop's page drew, on paper inside the frame; a run picked in the Lineage
 * opens here. Comparing two tutoring runs blind is a page of the room, a link away.
 */
import { useEffect, useState } from "react";

import { Sandbox } from "@/components/c/Sandbox";
import type { Listing } from "@/lib/sandboxtypes";

export function SandboxTab({ run }: { run: string | null }) {
  const [listing, setListing] = useState<Listing | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    void fetch("/api/sandbox", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: Listing & { error?: string }) => (d.error ? setErr(d.error) : setListing(d)))
      .catch((e) => setErr(String(e)));
  }, []);
  return (
    <div className="mc-paper">
      <div className="mc-paper-head">
        <p>
          <b>Sandbox.</b> A change is tried here first: a workflow or a model, run over pieces frozen with their answers, and scored, before
          anything reaches a source.
        </p>
        <button type="button" className="fn-btn" onClick={() => window.dispatchEvent(new Event("machine:taste"))}>
          Compare two tutoring runs blind
        </button>
      </div>
      {err ? <p className="mc-note">Could not read the Sandbox: {err}</p> : !listing ? <p className="mc-note">reading the Sandbox…</p> : <Sandbox initial={listing} openRun={run} />}
    </div>
  );
}
