"use client";

/**
 * Which flow this source runs, chosen in its room (2026-12-05): a flow is the blocks the source goes
 * through and the implementation filling each (the one-shot tutor, or one by the plan of ideas, or by
 * segments). Choosing another puts it in use for this source only, and the room's channels follow it.
 */
import { useRouter } from "next/navigation";
import { useState } from "react";

export function FlowPick({ slug, flow, own, flows }: {
  slug: string;
  flow: string;
  /** Whether this source was given the flow, rather than running the app's default. */
  own: boolean;
  flows: { id: string; about: string; ok: boolean }[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const about = flows.find((f) => f.id === flow)?.about ?? "";

  const choose = async (next: string) => {
    if (next === flow) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/books/${slug}/flow`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ flow: next }),
      });
      const d = (await r.json()) as { error?: string };
      if (!r.ok || d.error) throw new Error(d.error ?? `the flow could not be changed (${r.status})`);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fn-flowpick">
      <label>
        <span>Flow</span>
        <select value={flow} disabled={busy} onChange={(e) => void choose(e.target.value)} title={about}>
          {flows.filter((f) => f.ok).map((f) => (
            <option key={f.id} value={f.id}>
              {f.id.replace(/@v\d+$/, "")}
              {f.id === flow && !own ? " (the default)" : ""}
            </option>
          ))}
        </select>
      </label>
      {error && <span className="fn-flowpick-error" role="alert">{error}</span>}
    </div>
  );
}
