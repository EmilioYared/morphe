"""Weave slide text and spoken text into one document per lecture.

The transcript says what was said; the slides say what was shown. Separately
each is half a lecture -- a transcript full of "as you can see here" with no
here, and a deck of bullet points with no argument connecting them. Together,
and in order, they are the lecture.

The document is built for something that will read it without having watched
the video, so two properties matter more than looks:

  * **Every sentence appears exactly once.** A transcript window that straddles
    a slide change goes to the slide it spent most of its time on, not to both.
    Duplicated speech would read as the lecturer repeating themselves.
  * **Shown and said are never blended.** Slide text was read off the screen by
    a converter; spoken text came from an audio model. They have different
    failure modes, so they stay in separate labelled blocks and whatever reads
    this can weigh them differently.

Note this assigns differently from `keyframes.attach`, on purpose. `attach`
gives a slide *context* and is happy to include a straddling window twice;
this builds the document of record, where exactly-once is the property that
matters.
"""

from __future__ import annotations

import re


def _norm(text: str) -> str:
    """Whitespace- and case-insensitive form, for spotting a repeated slide."""
    return re.sub(r"\s+", " ", (text or "").strip().lower())


def stamp(seconds: float) -> str:
    s = int(seconds)
    return "%02d:%02d:%02d" % (s // 3600, (s % 3600) // 60, s % 60)


def assign(segments, slides):
    """Give every transcript window to exactly one slide: the one it overlaps most.

    Ties, and windows overlapping nothing, fall to the last slide that had
    already started -- which is where the speech actually belongs, since a slide
    stays on screen until the next one replaces it.
    """
    if not slides:
        return {}
    bounds = []
    for i, s in enumerate(slides):
        end = slides[i + 1]["start"] if i + 1 < len(slides) else float("inf")
        bounds.append((s["start"], end))

    out = {}
    for seg in segments:
        best, best_ov = None, 0.0
        for i, (a, b) in enumerate(bounds):
            ov = min(seg["end"], b) - max(seg["start"], a)
            if ov > best_ov:
                best, best_ov = i, ov
        if best is None:
            started = [i for i, (a, _) in enumerate(bounds) if a <= seg["start"]]
            best = started[-1] if started else 0
        out.setdefault(best, []).append(seg)
    return out


def build(record, slides, title=None):
    """One markdown document: slide, then what was said over it, in order.

    `slides` may be empty, in which case this degrades to a timestamped
    transcript rather than failing -- a lecture with no slides is a lecture, and
    a slide pass that failed should not cost the transcript too.
    """
    segments = record.get("segments") or []
    title = title or record.get("title") or "Lecture"
    by_slide = assign(segments, slides)

    # A lecture camera cuts away to the room and back, so the same slide is
    # captured several times -- 87 text-bearing frames were 52 distinct slides
    # on the first real run. Counting the captures would overstate the deck, and
    # printing each one would have the reader work through the same bullets
    # three times looking for a difference that is not there.
    distinct = {_norm(s.get("text", "")) for s in slides
                if s.get("is_slide") and s.get("text", "").strip()}

    head = ["---",
            'title: "%s"' % title.replace('"', "'"),
            "duration: %s" % stamp(record.get("audio_seconds") or 0),
            "words: %d" % (record.get("words") or 0),
            "slides: %d" % len(distinct),
            "source: transcript + slide capture",
            "---", ""]
    body = ["# %s" % title, ""]

    if not slides:
        for seg in segments:
            body.append("## [%s]" % stamp(seg["start"]))
            body.append("")
            body.append(seg["text"].strip())
            body.append("")
        return "\n".join(head + body).rstrip() + "\n"

    first_seen = {}
    for i, s in enumerate(slides):
        said = " ".join(x["text"].strip() for x in by_slide.get(i, [])).strip()
        if not s.get("is_slide") and not said:
            continue          # a frame of the room with nothing said over it
        body.append("## [%s]" % stamp(s["start"]))
        body.append("")
        if s.get("is_slide") and s.get("text", "").strip():
            key = _norm(s["text"])
            if key in first_seen:
                # Back to a slide already shown. The timestamp still matters --
                # it anchors what was said here -- but the bullets do not need
                # repeating, and repeating them would read as a new slide that
                # happens to be identical.
                body.append("**On screen** — same slide as [%s]"
                            % stamp(first_seen[key]))
                body.append("")
            else:
                first_seen[key] = s["start"]
                body.append("**On screen**")
                body.append("")
                body.append(s["text"].strip())
                body.append("")
        if said:
            body.append("**Said**")
            body.append("")
            body.append(said)
            body.append("")
    return "\n".join(head + body).rstrip() + "\n"


def _main() -> None:
    """Rebuild the merged documents from files already on disk.

        python transcribe/merge.py --transcripts work/transcripts/transcripts.json \
                                   --slides work/slides/slides.json --out work/lectures

    Local and free: the document format can be changed and re-run without
    touching Kaggle, which is the point of keeping this step out of the kernel.
    """
    import argparse
    import json
    from pathlib import Path

    ap = argparse.ArgumentParser(description=_main.__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--transcripts", required=True)
    ap.add_argument("--slides", help="slides.json; omit for a plain transcript")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()

    recs = json.loads(Path(a.transcripts).read_text(encoding="utf-8"))
    slides = (json.loads(Path(a.slides).read_text(encoding="utf-8"))
              if a.slides and Path(a.slides).is_file() else [])
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)

    for rec in sorted(recs.values(), key=lambda r: r.get("index", 0)):
        if not rec.get("ok"):
            continue
        name = Path(rec.get("file") or ("%02d" % rec.get("index", 0))).stem + ".md"
        # Slides belong to one lecture only. With several transcripts and one
        # slide set, merging it into all of them would be silent fiction, so it
        # goes to the one it was made from and the rest stay plain.
        mine = slides if len(recs) == 1 else []
        (out / name).write_text(build(rec, mine, title=rec.get("title")),
                                encoding="utf-8")
        shown = {_norm(s.get("text", "")) for s in mine
                 if s.get("is_slide") and s.get("text", "").strip()}
        print("  %s (%d distinct slides)" % (name, len(shown)))
    print("written to %s" % out)


if __name__ == "__main__":
    _main()
