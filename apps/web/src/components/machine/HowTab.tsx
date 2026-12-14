"use client";

/**
 * How it works, in the machine: the system as one circuit, a source's journey through it scrolled
 * (`components/b/Wiring.tsx`, fed by `lib/architecture.ts`). It describes the machine itself, so it
 * lives here rather than in the room; `/how` still opens it on its own, for Morphe's links.
 */
import { useCallback, useEffect, useState } from "react";

import { Wiring } from "@/components/b/Wiring";
import { ManualReader, type ManualAt } from "@/components/machine/ManualReader";
import { FLOWS, PARTS } from "@/lib/architecture";

interface ManualState {
  slug: string;
  exists: boolean;
  current?: boolean;
  partitioned?: boolean;
}

type View = "manual" | "circuit";
const VIEW_KEY = "mc.how.view";

export function HowTab() {
  const [view, setView] = useState<View>("manual");
  const [at, setAt] = useState<ManualAt | null>(null);
  const [manual, setManual] = useState<ManualState | null>(null);
  useEffect(() => {
    try {
      if (localStorage.getItem(VIEW_KEY) === "circuit") setView("circuit");
    } catch {
      /* no storage: the manual */
    }
  }, []);
  const show = useCallback((v: View) => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* no storage: for this visit */
    }
  }, []);
  const read = useCallback(async () => {
    try {
      setManual((await fetch("/api/sources/document", { cache: "no-store" }).then((r) => r.json())) as ManualState);
    } catch {
      setManual(null);
    }
  }, []);
  useEffect(() => void read(), [read]);
  // A stage card, to that stage in the manual: its flow's reference chapter, its numbered section.
  const onManual = useCallback(
    (stage: { name: string }, flow: { title: string; stages: { name: string }[] }) => {
      setAt({ chapter: `Reference: ${flow.title}`, section: `${flow.stages.indexOf(stage) + 1}. ${stage.name}` });
      show("manual");
    },
    [show],
  );
  return (
    <main className="fbw-main mc-how mc-how-split">
      <div className="mc-how-bar">
        <div className="mc-how-views" role="tablist" aria-label="How it works, shown as">
          <button type="button" role="tab" aria-selected={view === "manual"} onClick={() => show("manual")}>
            The manual
          </button>
          <button type="button" role="tab" aria-selected={view === "circuit"} onClick={() => show("circuit")}>
            The circuit
          </button>
        </div>
        <LearnThis manual={manual} onPut={read} />
      </div>
      <div className="mc-how-body">
        {view === "manual" ? (
          <ManualReader at={at} />
        ) : (
          <Wiring flows={[...FLOWS, ...PARTS]} pipelines={FLOWS.length} topic="contents" track={null} onManual={onManual} />
        )}
      </div>
    </main>
  );
}

/**
 * The system taught itself: its manual (docs/MORPHE.md, built from docs/manual/ and this same map by
 * `npm run manual`) put in as a document, to be partitioned and taught like any book. Pressed again
 * after the manual changes, it refreshes the document.
 */
function LearnThis({ manual, onPut }: { manual: ManualState | null; onPut: () => Promise<void> }) {
  const [state, setState] = useState<{ busy: boolean; slug?: string; refreshed?: boolean; changed?: boolean; error?: string }>({ busy: false });
  const go = async () => {
    setState({ busy: true });
    try {
      const r = await fetch("/api/sources/document", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ manual: true }) });
      const d = (await r.json()) as { slug?: string; refreshed?: boolean; changed?: boolean; error?: string };
      setState({ busy: false, ...d, error: r.ok ? undefined : d.error ?? "it could not be put in" });
      await onPut();
    } catch (e) {
      setState({ busy: false, error: String(e) });
    }
  };
  return (
    <div className="mc-learnthis">
      <b>Have the tutor teach it:</b>
      {manual?.exists && !state.slug && (
        <span>
          <a href={`/books/${manual.slug}${manual.partitioned ? "?ch=segments" : "?ch=partition"}`}>open it as a source</a>
          {manual.current ? ", up to date" : ": the manual has changed since it was put in"}
          {manual.partitioned ? "" : ", not yet cut into units"}
        </span>
      )}
      {(!manual?.exists || !manual.current || state.slug) && (
        <button type="button" className="mc-btn" disabled={state.busy} onClick={() => void go()}>
          {state.busy ? "Putting it in…" : manual?.exists || state.slug ? "Put the new manual in" : "Put it on the shelf"}
        </button>
      )}
      {state.slug && (
        <span>
          {state.refreshed ? (state.changed ? "Refreshed with the new manual: " : "Already up to date: ") : "Put in: "}
          <a href={`/books/${state.slug}?ch=partition`}>open it, ready to partition</a>
        </span>
      )}
      {state.error && <span className="mc-err">{state.error}</span>}
    </div>
  );
}
