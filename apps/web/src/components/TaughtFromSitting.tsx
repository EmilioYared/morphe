"use client";

/**
 * At the end of a unit: keep what it taught, every sitting read as one (`taught.py --whole-unit`), shown
 * under the unit's latest sitting. Its nodes are the unit's own entry, `sittings["0"]`. Pressed by the learner, never on its own, since it
 * is model calls and Lean checks (`taught.py`). It reads this sitting only: what the tutor taught,
 * in the tutor's words, each mathematical thing a node, then its mathematics, its form in homotopy
 * type theory in the shape it was taught, and its check in Lean or Agda.
 */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { Bloom } from "@/components/b/Bloom";
import { ModelPick } from "@/components/ModelPick";
import { isLocal, MODELS, type ModelName } from "@/lib/models";

/** The model keeping uses, remembered in this browser across sittings. */
const MODEL_KEY = "ke.model.taught";

type Run = { id: string; state: "running" | "done" | "failed" | "unknown"; line: string } | null;

/** The record key of a whole unit's keeping (taught.py UNIT_SEQ). */
const UNIT_SEQ = "0";

export function TaughtFromSitting({ slug, unit, sittings }: { slug: string; unit: string; sittings: number }) {
  const [nodes, setNodes] = useState<number | null | undefined>(undefined);
  const [run, setRun] = useState<Run>(null);
  const [error, setError] = useState<string | null>(null);
  // The bloom, once, when a keeping this page started ends well.
  const [bloom, setBloom] = useState(false);
  const [model, setModelState] = useState<ModelName>("local");
  useEffect(() => {
    try {
      const m = localStorage.getItem(MODEL_KEY);
      if (m && (MODELS as readonly string[]).includes(m)) setModelState(m as ModelName);
    } catch {
      /* No storage: the local model, as before. */
    }
  }, []);
  const setModel = (m: ModelName) => {
    setModelState(m);
    try {
      localStorage.setItem(MODEL_KEY, m);
    } catch {
      /* Remembered for this page only. */
    }
  };

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/taught?slug=${encodeURIComponent(slug)}&unit=${encodeURIComponent(unit)}`, { cache: "no-store" });
      const b = (await r.json()) as { record: { sittings: Record<string, { nodes: unknown[] }> } | null };
      setNodes(b.record?.sittings[UNIT_SEQ]?.nodes.length ?? null);
    } catch {
      setNodes(null);
    }
  }, [slug, unit]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!run || run.state !== "running") return;
    const t = window.setInterval(async () => {
      try {
        const r = await fetch(`/api/jobs/${run.id}`);
        const b = (await r.json()) as { job: { state: NonNullable<Run>["state"] }; log: string };
        const lines = b.log.trim().split("\n").filter(Boolean);
        setRun({ id: run.id, state: b.job.state, line: lines[lines.length - 1] ?? "" });
        if (b.job.state !== "running") void load();
        if (b.job.state === "done") setBloom(true);
      } catch {
        /* The next tick tries again. */
      }
    }, 3000);
    return () => window.clearInterval(t);
  }, [run, load]);

  const start = async () => {
    setError(null);
    const r = await fetch("/api/taught", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ slug, unit, model, whole: true }),
    });
    const b = (await r.json()) as { job?: { id: string }; error?: string };
    if (!b.job) return setError(b.error ?? "It did not start.");
    setRun({ id: b.job.id, state: "running", line: "Starting…" });
  };

  if (nodes === undefined) return null;
  return (
    <section className="tograph" aria-label="What this sitting taught">
      {bloom && <Bloom seeds={nodes ?? 3} seed={`${slug}/${unit}`} onDone={() => setBloom(false)} />}
      <b>What this unit taught</b>
      <p>
        {nodes !== null
          ? `${nodes} thing${nodes === 1 ? " was" : "s were"} kept from this unit. Keeping it again replaces them.`
          : "When you have finished the unit, keep what it taught."}{" "}
        A model reads the tutor&apos;s explanations across {sittings === 1 ? "this sitting" : `all ${sittings} sittings`} as one
        lesson and keeps each piece of mathematics once, in the tutor&apos;s words, checking every segment is accounted
        for and judging each idea; then states it as mathematics, gives its form in homotopy type theory in the shape it
        was taught, and Lean or Agda checks it.{" "}
        {isLocal(model) ? "On the local model, on this machine, at no cost (Ollama must be running)." : "On a Claude model: a little for each step."}
      </p>
      <div className="tograph-row">
        <ModelPick value={model} onChange={setModel} disabled={run?.state === "running"} className="tap sit-model" label="Model that keeps it" />
        <button type="button" className="sgo" disabled={run?.state === "running"} onClick={start}>
          {run?.state === "running" ? "Keeping it…" : nodes !== null ? "Keep it again" : "Keep what was taught"}
        </button>
        {(nodes !== null || run?.state === "done") && (
          <Link href="/formal" className="slink">
            See it in Diagrams
          </Link>
        )}
      </div>
      {run && (
        <p className={`asub tograph-${run.state}`}>
          {run.state === "running" ? run.line : run.state === "done" ? "Kept." : `Nothing was kept: ${run.line}`}
        </p>
      )}
      {error && <p className="rwarn">{error}</p>}
    </section>
  );
}
