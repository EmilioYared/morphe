"use client";

/**
 * A milestone's box on the roadmap: ticking it records it as done (with, if you like, a link to the
 * evidence: a repository, a write-up, a sitting), unticking takes it back. Kept in the engine's state.
 */
import { useRouter } from "next/navigation";
import { useState } from "react";

export function RoadmapTick({ id, done, evidence, title }: { id: string; done: boolean; evidence?: string; title: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [link, setLink] = useState(evidence ?? "");

  async function save(next: boolean, proof?: string) {
    setBusy(true);
    try {
      await fetch("/api/roadmap", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ milestone: { id, done: next, evidence: proof || undefined } }),
      });
      setAsking(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="fb-rm-tick">
      <input type="checkbox" checked={done} disabled={busy} aria-label={`${title}: ${done ? "done" : "not done"}`}
        onChange={(e) => (e.target.checked ? setAsking(true) : void save(false))} />
      {asking && (
        <span className="fb-rm-tick-ask">
          <input type="url" placeholder="Evidence: a link (optional)" value={link} onChange={(e) => setLink(e.target.value)} aria-label="A link to the evidence" />
          <button type="button" className="fb-key" disabled={busy} onClick={() => void save(true, link)}>
            Done
          </button>
          <button type="button" className="fb-key" onClick={() => setAsking(false)}>
            Not yet
          </button>
        </span>
      )}
      {done && evidence && (
        <a href={evidence} target="_blank" rel="noreferrer" className="fb-rm-evidence">
          evidence ↗
        </a>
      )}
    </span>
  );
}
