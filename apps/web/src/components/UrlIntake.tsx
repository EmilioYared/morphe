"use client";

/**
 * The way in for the two sources that are not a file you hand over.
 *
 * A repository and a playlist both start from something you paste rather
 * than something you drop, and for a long time this lane printed the
 * command and offered no field — so the only way to add either was a
 * terminal, while the page sat there looking like it took input. Both
 * scripts always accepted exactly this; what was missing was the door.
 *
 * The two kinds differ in one way that matters enough to say on the
 * page: reading a repository happens here, and transcribing a playlist
 * happens on a rented GPU and takes hours. A field that starts an
 * afternoon of someone else's compute should say so before it is
 * pressed, not after.
 */
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { linkRoadmap } from "@/lib/roadmapLink";

const SPEC = {
  codebase: {
    label: "A GitHub URL, or a folder on this machine",
    placeholder: "https://github.com/owner/repo  ·  D:\\projects\\thing",
    go: "Read the repository",
    note: "Read where it lies, on this machine. Nothing is copied into the library.",
    busy: "Reading…",
  },
  playlist: {
    label: "A YouTube playlist or video URL",
    placeholder: "https://www.youtube.com/playlist?list=…",
    go: "Fetch it",
    note: "From its captions: a few minutes, nothing rented. Transcribing is for videos with no captions: a rented GPU, hours; try a limit of 1 first.",
    busy: "Starting…",
  },
} as const;

export function UrlIntake({ kind, origin: startOrigin, title: startTitle, roadmap }: {
  kind: "codebase" | "playlist";
  origin?: string;
  title?: string;
  /** The roadmap resource this source is, when the page was opened from the roadmap. */
  roadmap?: string;
}) {
  const spec = SPEC[kind];
  const [origin, setOrigin] = useState(startOrigin ?? "");
  const [title, setTitle] = useState(startTitle ?? "");
  // A playlist comes in from its captions (minutes) unless transcribed on Kaggle (hours, a GPU),
  // which is for videos with no captions; only transcription is sized by trying one video first.
  const [method, setMethod] = useState<"captions" | "transcribe">("captions");
  const [limit, setLimit] = useState(0);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const router = useRouter();
  // The run started, followed until it ends: then to the new source's room, which opens at its next stage.
  const [run, setRun] = useState<{ id: string; slug: string } | null>(null);
  useEffect(() => {
    if (!run) return;
    const t = setInterval(async () => {
      try {
        const b = (await (await fetch(`/api/jobs/${run.id}`)).json()) as { job?: { state: string }; log?: string };
        const state = b.job?.state;
        if (state === "done") {
          clearInterval(t);
          router.push(`/books/${encodeURIComponent(run.slug)}`);
        } else if (state && state !== "running") {
          clearInterval(t);
          setRun(null);
          setFailed(true);
          setSaid(`It stopped: ${(b.log ?? "").trim().split("\n").filter(Boolean).slice(-2).join(" ") || state}`);
        }
      } catch {
        // The next reading makes up for it.
      }
    }, 3000);
    return () => clearInterval(t);
  }, [run, router]);

  async function start() {
    setBusy(true);
    setSaid(null);
    setFailed(false);
    try {
      const res = await fetch("/api/fetch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kind,
          origin,
          title: title || undefined,
          limit: kind === "playlist" ? limit : undefined,
          method: kind === "playlist" ? method : undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        slug?: string;
        job?: { id: string };
        error?: string;
      };
      if (!res.ok) {
        setFailed(true);
        // The server's own words, because it knows what was wrong with
        // this particular input and a generic failure does not.
        setSaid(data.error ?? `The request failed (${res.status}).`);
        return;
      }
      await linkRoadmap(roadmap, data.slug);
      if (data.job?.id && data.slug && (kind === "codebase" || method === "captions")) setRun({ id: data.job.id, slug: data.slug });
      setSaid(
        kind === "codebase"
          ? `Reading it now; you will be taken to "${data.slug}" when the run finishes.`
          : method === "captions"
            ? `Reading its captions; you will be taken to "${data.slug}" when it is ready, in a few minutes.`
            : `Started. It will appear as "${data.slug}"; transcription takes hours.`,
      );
      setOrigin("");
    } catch (e) {
      setFailed(true);
      setSaid(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="urlin">
      <label className="urlin-row">
        <span className="ar-side-k">{spec.label}</span>
        <input
          className="field"
          value={origin}
          onChange={(e) => setOrigin(e.target.value)}
          placeholder={spec.placeholder}
          spellCheck={false}
          disabled={busy}
          onKeyDown={(e) => {
            if (e.key === "Enter" && origin.trim() && !busy) start();
          }}
        />
      </label>

      <div className="urlin-opts">
        <label className="urlin-row">
          <span className="ar-side-k">Call it (optional)</span>
          <input
            className="field"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="taken from the URL if left empty"
            disabled={busy}
          />
        </label>

        {kind === "playlist" ? (
          <label className="urlin-row urlin-narrow">
            <span className="ar-side-k">From</span>
            <select className="field" value={method} onChange={(e) => setMethod(e.target.value as "captions" | "transcribe")} disabled={busy}>
              <option value="captions">its captions (minutes)</option>
              <option value="transcribe">transcribing the audio on Kaggle (hours)</option>
            </select>
          </label>
        ) : null}
        {kind === "playlist" ? (
          <label className="urlin-row urlin-narrow">
            <span className="ar-side-k">Videos (0 = all)</span>
            <input
              className="field"
              type="number"
              min={0}
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
              disabled={busy}
            />
          </label>
        ) : null}
      </div>

      <p className="ar-cost">{spec.note}</p>

      <button
        type="button"
        className="tap"
        onClick={start}
        disabled={busy || !origin.trim()}
      >
        {busy ? spec.busy : spec.go}
      </button>

      {said ? (
        <p className={failed ? "urlin-said bad" : "urlin-said"} role="status">
          {said}
        </p>
      ) : null}
    </div>
  );
}
