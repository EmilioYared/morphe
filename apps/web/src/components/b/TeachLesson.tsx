"use client";

/**
 * "Teach me this": a kept node (Diagrams) or a correspondence (Discover) made a lesson (lessons.py: a
 * small source of its own, its layers the segments) and opened in the tutor, where crux first and no
 * questions work as on any unit. Building it calls no model; the sitting starts only when asked.
 */
import { useRouter } from "next/navigation";
import { useState } from "react";

export type LessonOf =
  | { kind: "node"; source: string; unit: string; seq: string; node: string }
  | { kind: "discovery"; run: string; claim: number };

export function TeachLesson({ of, className = "sgo" }: { of: LessonOf; className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/lessons", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(of) });
      const d = (await r.json()) as { slug?: string; unit?: string; error?: string };
      if (!r.ok || !d.slug) throw new Error(d.error ?? `the lesson could not be made (${r.status})`);
      router.push(`/books/${encodeURIComponent(d.slug)}?ch=tutor&unit=${encodeURIComponent(d.unit ?? "001-01")}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  return (
    <span className="teach-lesson">
      <button type="button" className={className} disabled={busy} onClick={open} title="Opened in the tutor: crux first, and no questions if you tick it">
        {busy ? "Making the lesson…" : "Teach me this"}
      </button>
      {error && <span className="rwarn">{error}</span>}
    </span>
  );
}
