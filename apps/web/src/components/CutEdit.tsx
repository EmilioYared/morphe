"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import type { Section } from "@/lib/partition";

/**
 * Choose where a chapter breaks, by its own headings.
 *
 * The automatic cut fills pieces to the threshold and then evens them out.
 * It is good, and it is occasionally wrong in a way only a reader can see —
 * a boundary falls between a worked example and the exercise that depends on
 * it, and the two halves are taught a sitting apart. This is the override
 * for that, and it speaks the one vocabulary that means anything here: the
 * sub-headings the author wrote.
 *
 * Choosing does not re-cut. The picks are saved, and the cut is re-run from
 * the button on the page above — because a cut rewrites every unit id in the
 * chapter, and doing that silently while someone is still deciding would
 * invalidate the maps under them without a word.
 */
export function CutEdit({
  slug,
  chapter,
  sections,
  threshold,
}: {
  slug: string;
  chapter: number;
  sections: Section[];
  /** Words a unit may hold before the cut calls it oversized. */
  threshold: number;
}) {
  const router = useRouter();
  const [picks, setPicks] = useState<Set<number> | null>(null);
  const [saved, setSaved] = useState<Set<number> | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // A heading is a possible cut point. The chapter's opening run is not: a
  // cut there would make an empty first piece.
  const points = sections.filter((s) => s.sub !== null && s.title !== null);

  useEffect(() => {
    let dead = false;
    void (async () => {
      try {
        const r = await fetch(`/api/partition/cuts?slug=${encodeURIComponent(slug)}`);
        const body = (await r.json()) as { chapters?: Record<string, { at: number }[]> };
        if (dead) return;
        const mine = new Set((body.chapters?.[String(chapter)] ?? []).map((p) => p.at));
        setPicks(mine);
        setSaved(new Set(mine));
      } catch {
        if (!dead) {
          setPicks(new Set());
          setSaved(new Set());
        }
      }
    })();
    return () => {
      dead = true;
    };
  }, [slug, chapter]);

  if (picks === null || saved === null) {
    return <div className="cut-edit cut-edit-wait">Reading the cuts…</div>;
  }

  const same =
    picks.size === saved.size && [...picks].every((p) => saved.has(p));

  const flip = (at: number) =>
    setPicks((p) => {
      const next = new Set(p);
      if (next.has(at)) next.delete(at);
      else next.add(at);
      return next;
    });

  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      const body = {
        slug,
        chapter,
        picks: [...picks]
          .sort((a, b) => a - b)
          .map((at) => ({
            at,
            // The text travels with the index so the choice survives the
            // book being re-stitched: a heading that moved is still the
            // heading that was chosen.
            title: points.find((s) => s.sub === at)?.title ?? "",
          })),
      };
      const r = await fetch("/api/partition/cuts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const out = (await r.json()) as { error?: string };
      if (!r.ok) throw new Error(out.error ?? r.statusText);
      setSaved(new Set(picks));
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (points.length === 0) {
    return (
      <div className="cut-edit cut-edit-wait">
        This chapter has no sub-headings, so there is nothing authored to cut it on.
      </div>
    );
  }

  const empties = points.filter((s) => s.words === 0).length;

  // What the chosen cuts would actually produce.
  //
  // A hand cut replaces the rule for the chapter entirely -- it does not
  // then re-apply the threshold -- so a single cut on a long chapter can
  // leave a piece well over it. That is legitimate and sometimes wanted,
  // but finding out after re-cutting is a poor way to learn it.
  const pieces: number[] = [];
  let run = 0;
  for (const sec of sections) {
    if (sec.sub !== null && picks.has(sec.sub) && pieces.length + 1 <= picks.size) {
      pieces.push(run);
      run = 0;
    }
    run += sec.words;
  }
  pieces.push(run);
  const over = pieces.filter((w) => w > threshold);

  return (
    <div className="cut-edit">
      <h4 className="cut-edit-head">Cut this chapter by hand</h4>
      <p className="cut-edit-lede">
        Tick a heading to start a new unit there. Ticking none hands the chapter back to the
        automatic rule.
        {empties > 0 && (
          <>
            {" "}
            <b>{empties} of these {points.length} headings have no prose of their own</b> — in a
            converted slide deck the headings are per-slide furniture rather than the author&rsquo;s
            argument, which is why the automatic cut has little to land on here. They are dimmed
            below.
          </>
        )}
      </p>

      <ul className="cut-points">
        {points.map((s) => (
          <li key={s.sub!} className={s.words === 0 ? "bare" : ""}>
            <label>
              <input
                type="checkbox"
                checked={picks.has(s.sub!)}
                onChange={() => flip(s.sub!)}
              />
              <span className="cut-point-title">{s.title}</span>
              <span className="mono cut-point-words">
                {s.words === 0 ? "—" : `${s.words.toLocaleString()}w`}
              </span>
            </label>
          </li>
        ))}
      </ul>

      {over.length > 0 && (
        <p className="cut-warn">
          {over.length === 1 ? "One piece would be" : `${over.length} pieces would be`}{" "}
          <b>{over.map((w) => w.toLocaleString()).join(", ")} words</b>, over the{" "}
          {threshold.toLocaleString()}-word threshold. A hand cut replaces the rule for this
          chapter rather than adding to it, so nothing will break those up further.
        </p>
      )}

      <div className="cut-edit-foot">
        <button className="tap" disabled={busy || same} onClick={save}>
          {busy ? "Saving…" : same ? "Saved" : `Save ${picks.size} cut${picks.size === 1 ? "" : "s"}`}
        </button>
        <span className="cut-edit-note">
          {same && saved.size > 0
            ? "Re-cut above to apply, then re-run the map."
            : "Saving records the choice; the cut above applies it."}
        </span>
      </div>

      {err && <div className="note bad">{err}</div>}
    </div>
  );
}
