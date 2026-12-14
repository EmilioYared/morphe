"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { isLocal, MODEL_LABELS, MODELS } from "@/lib/models";

/**
 * Run the partition stage.
 *
 * The page it sits on used to print a command to copy into a terminal, which
 * was wrong twice over: the command it printed re-converted a single PDF,
 * which for a course is the wrong stage on the wrong file, and the stage
 * itself is local and takes a second. Nothing about it needed a terminal.
 *
 * A model can read the headings first, to find the chapters inside a chapter
 * (a book whose top level is its parts). It names chapters and nothing else;
 * the cut stays code's (`partmodel.py`). "None" is the cut by headings alone.
 *
 * On success it refreshes rather than rendering the cut itself. The server
 * component beside it already knows how to draw a partition, and a client
 * copy of that would be a second answer to the same question.
 */
export function CutButton({
  slug,
  again,
}: {
  slug: string;
  /** Whether a cut already exists, which changes only what the button says. */
  again?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [model, setModel] = useState<string>("local");

  const aside =
    model === "none"
      ? "By the headings alone: local, about a second, and costs nothing."
      : isLocal(model)
        ? "The model on this machine reads each long chapter's headings: free, a few minutes."
        : `${model} reads each long chapter's headings for chapters inside it: about a cent, seconds.`;

  return (
    <div className="cut-run">
      <label className="cut-model">
        <span>Find chapters with</span>
        <select
          className="tap"
          value={model}
          disabled={busy}
          onChange={(e) => setModel(e.target.value)}
        >
          {MODELS.map((m) => (
            <option key={m} value={m}>
              {MODEL_LABELS[m]}
            </option>
          ))}
          <option value="none">none, headings only</option>
        </select>
      </label>
      <button
        className="tap"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setErr(null);
          try {
            const r = await fetch("/api/partition", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ slug, model }),
            });
            const body = (await r.json()) as { error?: string };
            if (!r.ok) throw new Error(body.error ?? r.statusText);
            router.refresh();
          } catch (e) {
            setErr(e instanceof Error ? e.message : String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? (model === "none" ? "Cutting…" : `Reading headings with ${model}…`) : again ? "Cut it again" : "Cut it into units"}
      </button>
      <span className="cut-aside">{aside}</span>
      {err && <div className="note bad">{err}</div>}
    </div>
  );
}
