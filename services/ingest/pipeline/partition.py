"""Cut a stitched book into units a model can be given whole.

The rule in one sentence: **a chapter is a unit, and a chapter too big to be
one is cut on its own sub-chapter headings until the pieces fit.**

That is the opposite of walking the text accumulating words toward a target.
It matters because the two disagree about what a boundary is for. A size
walk produces even pieces and arbitrary edges -- every cut lands wherever the
counter ran out, which is usually mid-argument. This produces slightly less
even pieces and *no* arbitrary edges: every boundary in the output is one the
author wrote, either a chapter or a section inside one.

What stops it fragmenting is that a sub-chapter is a cut POINT, not a unit.
Prince's Transformers chapter has thirty-four `##` sections averaging 385
words; one unit each would be thirty-four scraps. So consecutive sections are
packed together until the next one would not fit, and the cut falls at the
last section boundary that does. At 4,000 words his twenty-four body chapters
come out as fifty-eight units with a median of 3,523 and nothing above the
threshold -- because on a real textbook, a section large enough to overflow
on its own is rare.

Front and back matter are recorded but never cut. A bibliography is 29,349
words with no sub-headings at all, so there is nothing authored to cut it on,
and it is not something anyone is taught from -- but a citation still has to
be able to point at it.

Everything here is local, reads only files already on disk, and takes about a
second on a 540-page book. Re-running it after changing the threshold costs
nothing, which is the whole reason the semantic work was moved off the GPUs.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import clean
from pageassemble import prose_words

# How many words a chapter may hold and still be one unit.
#
# Measured on Prince rather than chosen: at 3,000 two sub-chapters overflow on
# their own, so the rule cannot be met by cutting on authored boundaries
# alone. At 8,000 thirteen of twenty-four chapters stay whole but the pieces
# run 525 to 7,880 words. 4,000 is the largest threshold whose spread is still
# tight (525 to 3,995) and the smallest at which nothing overflows.
MAX_WORDS = 4000

# Below this a chapter is matter whatever it is called, by position: a
# hundred-word chapter at the front is a dedication, at the back a colophon.
TINY_CHAPTER_WORDS = 120

# Ported from `chapter_role` in `enroll.rs`, deliberately to the letter, so
# the two agree about what a book's body is. Exact for the names that are
# also ordinary words -- a chapter called "Notes on Prediction" is content,
# one called "Notes" is the endnotes -- and `*_CONTAINS` for the phrases that
# only ever appear as matter.
FRONT_EXACT = frozenset({
    "title page", "half title", "copyright", "dedication", "epigraph",
    "contents", "table of contents", "frontispiece", "front matter", "preface",
    # A scanned book's first page: its cover, often with the blurb, long enough not to be tiny.
    "cover", "front cover",
})
BACK_EXACT = frozenset({
    "notes", "endnotes", "index", "bibliography", "references",
    "further reading", "acknowledgments", "acknowledgements", "credits",
    "colophon", "back cover",
    # A paper's back matter. An appendix is supplementary by definition --
    # the claim stands without it -- and across papers it is usually proofs,
    # hyperparameter tables or prompt listings: things to cite, not to be
    # taught from. Back by default, promotable when one carries results.
    #
    # `limitations`, `discussion` and `conclusion` are deliberately not here.
    # Several venues mandate a Limitations section and it is often the most
    # honest part of the paper. That is argument, and it is taught.
    "appendix", "appendices", "supplementary material", "supplemental material",
    "reproducibility statement", "ethics statement", "broader impact",
    "broader impact statement", "author contributions", "funding", "checklist",
})
FRONT_CONTAINS = ("also by", "praise for", "list of illustrations",
                  "list of figures", "list of tables")
BACK_CONTAINS = ("about the author", "illustration credits", "photo credits",
                 "permissions",
                 # `A Appendix`, `Appendix A`, `Appendix B: Proofs` -- the
                 # word is carried but the exact string varies by venue.
                 "appendix", "supplementary material")

HEADING = re.compile(r"^(#{1,6})\s+(.*)$")
# A heading that says what kind of text follows, not what it is about. A unit starting at one is
# named after the chapter it belongs to as well, or two units would both be called "Exercises".
GENERIC = re.compile(r"^(exercises?|problems?|notes?|summary|further reading|references|"
                     r"key (points|takeaways)|conclusions?|questions)\b", re.I)
# A sub-heading numbered as a whole chapter ("4 More inductive types", "Chapter 3 Loss"): what a
# book with parts at its top level puts one level down.
CHAPTERISH = re.compile(r"^(chapter\s+\d+\s+\S|\d+\.?\s+[^\d\s.])", re.I)
MARKER = re.compile(r"^<!--\s*ke:chapter\s*(\{.*\})\s*-->\s*$")


def normalise(title: str) -> str:
    """Lowercase, alphanumerics only, single-spaced."""
    out: list[str] = []
    for c in title:
        if c.isalnum():
            out.append(c.lower())
        elif out and out[-1] != " ":
            out.append(" ")
    return "".join(out).strip()


ROLES = frozenset({"front", "body", "back"})


def chapter_role(title: str, words: int, index: int, total: int,
                 stated: str | None = None) -> str:
    """Which part of the book a chapter is: `front`, `body` or `back`.

    `stated` wins when the stage that wrote the chapter already knows. The
    rules below are a book's: a chapter called `Preface` is front matter, a
    chapter called `Bibliography` is back matter, and a chapter of under
    `TINY_CHAPTER_WORDS` is a title page or a colophon rather than an
    argument.

    All three are wrong about a course. A course has no preface and no
    bibliography -- it is lectures end to end, and `Lecture 00 -
    Introduction` is the first lecture rather than a book's introduction.
    The tiny-chapter rule is the one that actually bit: nine short decks
    came out four `front` and four `back` with `body_units: 0`, so nothing
    would have been mapped or taught. A short lecture is still a lecture.

    So `course.stitch` states `body` on every lecture it writes, and this
    believes it. The stage holding the lecturer's own ordering knows more
    about what these chapters are than a heuristic built from book
    furniture.
    """
    if stated in ROLES:
        return stated
    t = normalise(title)
    if t in FRONT_EXACT or any(c in t for c in FRONT_CONTAINS):
        return "front"
    if t in BACK_EXACT or any(c in t for c in BACK_CONTAINS):
        return "back"
    if words < TINY_CHAPTER_WORDS:
        return "front" if index * 2 <= total else "back"
    return "body"


def headings(lines: list[str]) -> list[tuple[int, int, str]]:
    """Every heading outside a code fence, as `(line index, level, text)`.

    Fence-aware because a `#` inside a listing is a comment. Prince has eight
    PyTorch listings whose comments begin a line, and counting them as
    chapters turns his twenty-nine into thirty-seven, each phantom one
    slicing a real chapter in half.
    """
    found: list[tuple[int, int, str]] = []
    fence: str | None = None
    for i, line in enumerate(lines):
        t = line.strip()
        mark = "```" if t.startswith("```") else "~~~" if t.startswith("~~~") else None
        if fence is None:
            if mark:
                fence = mark
                continue
        else:
            # Closed only by a line of nothing but the character that opened
            # it: GEB writes a horizontal rule as `~~~~P`, not a close.
            if mark == fence and len(set(t)) <= 1:
                fence = None
            continue
        m = HEADING.match(line)
        if m:
            found.append((i, len(m.group(1)), m.group(2).strip()))
    return found


def read_chapters(lines: list[str]) -> list[dict]:
    """The book's chapters, with the pages the stitcher recorded for each.

    The `ke:chapter` marker sits directly below its own `#`, so the outline's
    index and page range arrive without reading the outline again.
    """
    heads = headings(lines)
    tops = [(i, t) for i, level, t in heads if level == 1]
    out: list[dict] = []

    for k, (start, title) in enumerate(tops):
        end = tops[k + 1][0] if k + 1 < len(tops) else len(lines)
        marker: dict = {}
        for line in lines[start + 1:min(start + 4, end)]:
            m = MARKER.match(line.strip())
            if m:
                try:
                    marker = json.loads(m.group(1))
                except json.JSONDecodeError:
                    marker = {}
                break
        out.append({
            "index": marker.get("i", k + 1),
            "title": title,
            "pages": marker.get("pages"),
            # The whole marker, so a key the writing stage added is
            # available to the reader without this function having to
            # know it exists. `role` is the first such key.
            "meta": marker,
            "start": start,
            "end": end,
            "words": prose_words(lines[start:end]),
            "subs": [i for i, level, _ in heads if start < i < end and level == 2],
            "sub_titles": {i: t for i, level, t in heads if start < i < end and level == 2},
        })
    return out


def _pack(bounds: list[int], cum: list[int], threshold: int) -> list[tuple[int, int]]:
    """Fill each piece to the brim. The fewest pieces, and the least even."""
    pieces: list[tuple[int, int]] = []
    start = 0
    for b in range(1, len(bounds)):
        if b + 1 < len(bounds) and cum[b + 1] - cum[start] <= threshold:
            continue
        pieces.append((bounds[start], bounds[b]))
        start = b
    return pieces


def cut_points(chapter: dict, lines: list[str], threshold: int) -> list[tuple[int, int]]:
    """Where a chapter breaks, as half-open `(start, end)` line indices.

    One pair for a chapter that fits whole. Otherwise its sub-chapters are
    grouped, so every edge returned is a heading the author wrote.

    Which grouping, though, is not obvious, and filling each piece to the
    brim is the wrong one. That leaves whatever is left over in a stub:
    Prince's Transformers chapter comes out 3976, 3904, **691**, 3982, 559,
    and his Reinforcement learning chapter 3662, 3981, 3835, **961**. The
    stub is an artefact of the arithmetic, not of the book.

    So the number of pieces is settled first -- by filling, which uses the
    fewest -- and then that many pieces are arranged as evenly as the
    headings allow. Minimising the sum of the squares does it, since with
    the total and the count both fixed that is the same as minimising the
    variance. Transformers becomes 2871, 3031, 2669, 3982, 559 and
    Reinforcement learning 3178, 3029, 3033, 3199, with no piece added and
    none lost. Across the book the spread halves.

    The 3982 and the 559 survive because they are single `##` sections, and
    a section is the smallest thing this will cut: `Notes` really is a
    four-thousand-word run with no heading inside it. A section bigger than
    the threshold on its own comes back as one oversized piece, flagged,
    rather than being cut somewhere its author did not.
    """
    if chapter["words"] <= threshold or not chapter["subs"]:
        return [(chapter["start"], chapter["end"])]

    bounds = [chapter["start"], *chapter["subs"], chapter["end"]]
    cum = [prose_words(lines[bounds[0]:b]) for b in bounds]
    plain = _pack(bounds, cum, threshold)

    segments, wanted = len(bounds) - 1, len(plain)
    if wanted <= 1 or wanted > segments:
        return plain

    # dp[i][k]: least sum of squares covering the first i segments with k
    # pieces, each piece within the threshold.
    inf = float("inf")
    dp = [[inf] * (wanted + 1) for _ in range(segments + 1)]
    back = [[-1] * (wanted + 1) for _ in range(segments + 1)]
    dp[0][0] = 0.0
    for i in range(1, segments + 1):
        for k in range(1, wanted + 1):
            for j in range(k - 1, i):
                piece = cum[i] - cum[j]
                if piece > threshold or dp[j][k - 1] == inf:
                    continue
                cost = dp[j][k - 1] + piece * piece
                if cost < dp[i][k]:
                    dp[i][k] = cost
                    back[i][k] = j

    # Infeasible only when some single section exceeds the threshold, and
    # then filling is the honest answer: it puts that section alone.
    if dp[segments][wanted] == inf:
        return plain

    edges, i, k = [segments], segments, wanted
    while k > 0:
        i = back[i][k]
        k -= 1
        edges.append(i)
    edges.reverse()
    return [(bounds[edges[t]], bounds[edges[t + 1]]) for t in range(len(edges) - 1)]


def page_span(pages: list[dict], start: int, end: int) -> dict:
    """The printed pages a line range covers.

    What makes a unit checkable against the paper rather than only against
    itself. A range the index does not cover comes back empty rather than
    guessed -- MinerU merges a long bibliography's list blocks across a batch,
    so forty-eight of Prince's pages have no entry of their own.
    """
    hit = [p for p in pages if p["line"] <= end and p["end_line"] >= start]
    if not hit:
        return {"pdf": None, "printed": None}
    folios = [p["printed"] for p in hit if p.get("printed")]
    return {
        "pdf": [hit[0]["n"], hit[-1]["n"]],
        "printed": [folios[0], folios[-1]] if folios else None,
    }


def read_cuts(book_md: Path) -> dict:
    """Cuts a person made by hand, from `cuts.json` beside the book.

    The automatic cut is good and occasionally wrong -- it lands a boundary
    mid-argument, or splits an exercise from its setup -- and the person
    reading the chapter is the one who can see it. So the rule is overridable
    per chapter, and the override is expressed in the only vocabulary that
    means anything here: which of the author's own headings to cut at.

    Kept in its own file rather than edited into `partition.json`, because
    that file is generated. Hand-editing it would be undone by the next cut,
    which is the same trap `ontology.json` sets elsewhere in this repo.

    Each entry records the heading's index among the chapter's sub-headings
    *and* its text. The index is what is used; the text is what makes the
    entry survive the book being re-stitched. If they disagree, the text
    wins and the index is corrected -- a heading that moved is still the
    heading the person chose, while a heading that vanished means the
    override no longer describes this book and is dropped with a word.
    """
    at = Path(book_md).parent / "cuts.json"
    try:
        raw = json.loads(at.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    if not isinstance(raw, dict):
        return {}
    out = {}
    chapters = raw.get("chapters")
    if not isinstance(chapters, dict):
        return {}
    for k, v in chapters.items():
        # Anything malformed is skipped rather than raised on. This file is
        # written by the desk but edited by hand, and a typo in it should
        # cost the override, not the whole cut.
        if not isinstance(v, list):
            continue
        try:
            out[int(k)] = [
                {"at": int(e.get("at", -1)), "title": str(e.get("title", ""))}
                for e in v
                if isinstance(e, dict)
            ]
        except (TypeError, ValueError, AttributeError):
            continue
    return out


def manual_points(chapter: dict, lines: list[str], picks: list[dict]) -> tuple:
    """Turn a chapter's chosen headings into pieces, and say what was lost.

    Returns the `(start, end)` pairs and a list of entries that no longer
    match anything in the chapter -- reported rather than silently ignored,
    because an override that quietly stops applying looks exactly like the
    automatic cut having changed its mind.
    """
    subs = chapter["subs"]
    titles = [heading_text(lines[i]) for i in subs]
    chosen: list[int] = []
    lost: list[str] = []

    for e in picks:
        i = e["at"]
        want = e["title"]
        # The index, if it still names the same heading.
        if 0 <= i < len(subs) and (not want or titles[i] == want):
            chosen.append(subs[i])
            continue
        # Otherwise the text, wherever it has moved to.
        if want and want in titles:
            chosen.append(subs[titles.index(want)])
            continue
        lost.append(want or "heading %d" % (i + 1))

    chosen = sorted(set(chosen))
    bounds = [chapter["start"], *chosen, chapter["end"]]
    return [(bounds[k], bounds[k + 1]) for k in range(len(bounds) - 1)], lost


def divided_points(chapter: dict, lines: list[str], threshold: int, starts: list[int]) -> list[tuple[int, int]]:
    """A chapter cut first at the chapters it holds, then each of those by the rule.

    `starts` are line indices of the chapter's sub-headings that begin a chapter of their own.
    One not among its sub-headings is ignored rather than trusted, since it came from a model.
    """
    subs = set(chapter["subs"])
    edges = [chapter["start"], *sorted(i for i in set(starts) if i in subs), chapter["end"]]
    pieces: list[tuple[int, int]] = []
    for a, b in zip(edges, edges[1:]):
        if b <= a:
            continue
        inner = [i for i in chapter["subs"] if a < i < b]
        pieces += cut_points({"start": a, "end": b, "words": prose_words(lines[a:b]), "subs": inner},
                             lines, threshold)
    return pieces


def fold_empty(pieces: list[tuple[int, int]], lines: list[str]) -> list[tuple[int, int]]:
    """Fold a piece with no words into the next one (the last into the one before).

    A part that opens straight into its first chapter has nothing above that chapter but its
    own heading, and a cut there would make a unit of a title alone.
    """
    out: list[tuple[int, int]] = []
    carry: int | None = None
    for k, (a, b) in enumerate(pieces):
        if carry is not None:
            a, carry = carry, None
        if prose_words(lines[a:b]) == 0 and len(pieces) > 1:
            if k + 1 < len(pieces):
                carry = a
                continue
            if out:
                out[-1] = (out[-1][0], b)
                continue
        out.append((a, b))
    return out


def unit_title(chapter: dict, start: int, inside: list[str], part: int) -> str:
    """A unit's name: the chapter's for its first piece, else the heading it starts at.

    A heading that only says what kind of text follows ("Exercises", "Notes") is prefixed with
    what it belongs to: the nearest heading above it numbered as a whole chapter, or the chapter.
    """
    if part == 1 or not inside:
        return chapter["title"]
    first = inside[0]
    if not GENERIC.match(first):
        return first
    above = [t for i, t in sorted(chapter["sub_titles"].items())
             if i < start and CHAPTERISH.match(t) and not GENERIC.match(t)]
    return "%s: %s" % (above[-1] if above else chapter["title"], first)


def heading_text(line: str) -> str:
    """The words of a markdown heading, without its hashes."""
    return line.lstrip("#").strip()


def summarize(units: list[dict], shape: list[dict], chapters: int) -> dict:
    """The cut in numbers: how many units and chapters, how big, how many cut, by role."""
    body = [u for u in units if u["role"] == "body"]
    sizes = sorted(u["words"] for u in body)
    mid = len(sizes) // 2
    return {
        "chapters": chapters,
        "units": len(units),
        "body_units": len(body),
        "body_words": sum(u["words"] for u in body),
        # Chapters, not units: the question is how many chapters a reader
        # still gets whole, and counting units answers a different one.
        "body_chapters": len({u["chapter"] for u in body}),
        "whole_chapters": sum(1 for u in body if u["parts"] == 1),
        "median_words": (sizes[mid] if len(sizes) % 2
                         else (sizes[mid - 1] + sizes[mid]) // 2) if sizes else 0,
        "smallest": sizes[0] if sizes else 0,
        "largest": sizes[-1] if sizes else 0,
        "oversized": sum(1 for u in units if "oversized" in u["flags"]),
        "sections": sum(len(c["sections"]) for c in shape),
        "chapters_by_role": {
            r: len({u["chapter"] for u in units if u["role"] == r})
            for r in ("front", "body", "back")},
        "units_by_role": {r: sum(1 for u in units if u["role"] == r)
                          for r in ("front", "body", "back")},
    }


def partition(book_md, out_path=None, threshold: int = MAX_WORDS, cuts: dict | None = None,
              divisions: dict | None = None, model_record: dict | None = None) -> dict:
    """Cut `book.md` into units and write `partition.json` beside it.

    Body chapters are cut by the rule. Front and back matter are recorded
    whole, flagged, and never taught from -- so the index covers the entire
    book and nothing has to guess later what it is looking at.

    `divisions` names, per chapter index, the line indices of sub-headings that begin a chapter
    of their own (a part's chapters), as `partmodel.find` reads them: a unit starts at each, and
    each is cut by the rule on its own. `model_record` is how they were found, kept in the output.
    A hand cut still wins over both.
    """
    divisions = divisions or {}
    # The clean view, when the book has one: page furniture hidden, `book.md` untouched. What
    # is cut is recorded below as `book`, and every later stage reads that text.
    book_md = clean.teaching_text(Path(book_md))
    text = book_md.read_text(encoding="utf-8").replace("\r\n", "\n")
    lines = text.split("\n")
    # The stitcher counts the lines it wrote, and a file ending in a newline
    # splits into one more piece than it has lines. Counting the pieces made
    # every freshly written index look stale by exactly one.
    line_count = len(lines) - 1 if lines and lines[-1] == "" else len(lines)

    index_path = book_md.parent / (clean.CLEAN_INDEX if book_md.name == clean.CLEAN_MD else "page_index.json")
    pages: list[dict] = []
    stale = False
    if index_path.exists():
        raw = json.loads(index_path.read_text(encoding="utf-8"))
        pages = raw.get("pages") or []
        stale = (raw.get("book_lines") != line_count
                 or raw.get("book_bytes") != len(text.encode("utf-8")))
        if stale:
            pages = []

    chapters = read_chapters(lines)
    total = len(chapters)
    # Cuts passed in are used instead of `cuts.json`: how an experiment tries other cut points
    # without writing beside the book.
    cuts = read_cuts(book_md) if cuts is None else cuts
    dropped: list[dict] = []
    units: list[dict] = []
    shape: list[dict] = []

    for n, c in enumerate(chapters, 1):
        # A role carried in the chapter marker is the writing stage's own,
        # and is trusted over the book heuristics. See `chapter_role`.
        role = chapter_role(c["title"], c["words"], n, total,
                            (c.get("meta") or {}).get("role"))
        # Matter is recorded, never cut: there is rarely anything authored to
        # cut it on, and it is not what anyone is taught from.
        by_hand = cuts.get(c["index"]) if role == "body" else None
        if by_hand:
            pieces, lost = manual_points(c, lines, by_hand)
            if lost:
                dropped.append({"chapter": c["index"], "headings": lost})
        elif role == "body" and divisions.get(c["index"]):
            pieces = divided_points(c, lines, threshold, divisions[c["index"]])
        else:
            pieces = ([(c["start"], c["end"])] if role != "body"
                      else cut_points(c, lines, threshold))
        pieces = fold_empty(pieces, lines)

        # The structure the cut was made over, kept beside the cut itself.
        # A reader looking at a unit can only ask whether it is the right
        # size; a reader looking at the sub-chapters it covers can ask
        # whether it is in the right place, which is the better question and
        # the one nothing could answer from the units alone.
        edges = [c["start"], *c["subs"], c["end"]]
        sections: list[dict] = []
        for k in range(len(edges) - 1):
            a, b = edges[k], edges[k + 1]
            if b <= a:
                continue
            run = prose_words(lines[a:b])
            # The run before the first sub-chapter is usually just the `#`
            # and its marker. An opening with no prose and no heading of its
            # own is not a section, it is the gap above one.
            if run == 0 and c["sub_titles"].get(a) is None:
                continue
            sections.append({
                # The run before the first sub-chapter is the chapter's own
                # opening, and has no heading of its own.
                "title": c["sub_titles"].get(a),
                # Which of the chapter's sub-headings begins this run, as an
                # index into `subs`, or null for the opening.
                #
                # Stated rather than inferred: the loop above skips a run
                # that is empty and unheaded, so a reader counting sections
                # would be off by however many were skipped -- and a cut
                # placed on that count lands in the wrong place. This is the
                # number `cuts.json` means by `at`.
                "sub": k - 1 if k > 0 else None,
                "start_line": a + 1,
                "end_line": b,
                "words": run,
                "pages": page_span(pages, a + 1, b) if pages else
                         {"pdf": None, "printed": None},
                "unit": None,
            })
        shape.append({
            "index": c["index"],
            "title": c["title"],
            "role": role,
            "start_line": c["start"] + 1,
            "end_line": c["end"],
            "words": c["words"],
            "pages": (page_span(pages, c["start"] + 1, c["end"]) if pages else
                      {"pdf": None, "printed": None}),
            "units": ["%03d-%02d" % (c["index"], i) for i in range(1, len(pieces) + 1)],
            "sections": sections,
        })

        for part, (start, end) in enumerate(pieces, 1):
            # Which unit each sub-chapter landed in: the whole point of
            # drawing the two together.
            for sec in sections:
                if start + 1 <= sec["start_line"] and sec["end_line"] <= end:
                    sec["unit"] = "%03d-%02d" % (c["index"], part)
            inside = [t for i, t in c["sub_titles"].items() if start <= i < end]
            words = prose_words(lines[start:end])
            flags: list[str] = []
            if words > threshold:
                flags.append("oversized")
                if not c["subs"]:
                    flags.append("no-subheadings")
            units.append({
                "id": "%03d-%02d" % (c["index"], part),
                "chapter": c["index"],
                "chapter_title": c["title"],
                "role": role,
                # A piece that starts at a sub-chapter is named by it; the
                # one that opens a chapter is named by the chapter.
                "title": unit_title(c, start, inside, part),
                "part": part,
                "parts": len(pieces),
                "start_line": start + 1,
                "end_line": end,
                "words": words,
                "cut": ("chapter" if len(pieces) == 1
                        else "end" if part == len(pieces) else "sub"),
                "headings": inside,
                "pages": page_span(pages, start + 1, end) if pages else
                         {"pdf": None, "printed": None},
                "flags": flags,
            })

    result = {
        "book": book_md.name,
        # What a reader checks before trusting the line numbers below, the
        # same guard `page_index.json` carries.
        "book_lines": line_count,
        "book_bytes": len(text.encode("utf-8")),
        "threshold_words": threshold,
        "page_index": "stale" if stale else ("read" if pages else "missing"),
        # Which chapters a person cut by hand, and any chosen heading that
        # no longer exists. Both belong in the output: the first so the desk
        # can say a chapter is not following the rule, the second so an
        # override that stopped applying is visible rather than looking like
        # the automatic cut having changed its mind.
        "hand_cut": sorted(cuts),
        "cuts_dropped": dropped,
        # Chapters inside chapters, when a model was asked for them (`partmodel.py`): which
        # model, what each chapter's answer named and kept, and what it cost. None when the cut
        # was made without one.
        "chapters_inside": model_record,
        "summary": summarize(units, shape, total),
        "chapters": shape,
        "units": units,
    }

    out = Path(out_path) if out_path else book_md.parent / "partition.json"
    out.write_text(json.dumps(result, indent=1, ensure_ascii=False),
                   encoding="utf-8", newline="")
    result["file"] = str(out)
    return result


def extend(book_md, text: str, title: str | None = None) -> dict:
    """Add text to a document that is already partitioned, as new units after its last (2026-12-10).

    Nothing already there moves: the text is appended to `book.md` after a blank line, so every
    existing unit keeps its lines, its text, its id and its chapter, and with them its segments, sittings,
    classrooms and kept nodes. The new text alone is cut by the same rule, as a document of its own, and
    its chapters are numbered after the last one. `partition.json` gains them, its counts are made again,
    and its guard (`book_lines`, `book_bytes`) is the longer book's, so the cut stays current. Each addition
    is recorded under `added`.

    Only a document (`document.json`), cut from `book.md` itself: a converted book's clean view and page
    index are the converter's, and a repository's text is its plan's.
    """
    import tempfile
    from datetime import datetime, timezone

    book_md = Path(book_md)
    if not (book_md.parent / "document.json").exists():
        raise ValueError("only a document can be added to")
    part_path = book_md.parent / "partition.json"
    if not part_path.exists():
        raise ValueError("cut the document into units first")
    old = json.loads(part_path.read_text(encoding="utf-8"))
    if old.get("book", "book.md") != "book.md":
        raise ValueError("this document is cut from its clean view, which cannot be added to")
    current = book_md.read_text(encoding="utf-8").replace("\r\n", "\n")
    lines = current.split("\n")
    count = len(lines) - 1 if lines and lines[-1] == "" else len(lines)
    if old.get("book_lines") != count or old.get("book_bytes") != len(current.encode("utf-8")):
        raise ValueError("the document changed since it was cut: partition it again before adding to it")

    new = text.replace("\r\n", "\n").strip("\n")
    if not new.strip():
        raise ValueError("there is nothing to add")
    # The added text begins a chapter of its own: a top-level heading, its title when it has none.
    if not re.match(r"^#\s", new):
        new = "# %s\n\n%s" % ((title or "Added").strip(), new)

    # Cut the addition alone, as the whole document would be cut, beside nothing.
    with tempfile.TemporaryDirectory() as tmp:
        piece = Path(tmp) / "book.md"
        piece.write_text(new + "\n", encoding="utf-8", newline="")
        cut = partition(piece, Path(tmp) / "partition.json", int(old.get("threshold_words") or MAX_WORDS), cuts={})

    # The old text is kept byte for byte; only a missing final newline is supplied, which adds no line.
    base = current if current.endswith("\n") else current + "\n"
    offset = count + 1  # the blank line between the old text and the new
    first = max((c["index"] for c in old.get("chapters") or []), default=0)
    ids: dict[str, str] = {}
    for c in cut["chapters"]:
        for k, uid in enumerate(c["units"], 1):
            ids[uid] = "%03d-%02d" % (c["index"] + first, k)
    units = [{**u, "id": ids[u["id"]], "chapter": u["chapter"] + first,
              "start_line": u["start_line"] + offset, "end_line": u["end_line"] + offset} for u in cut["units"]]
    shape = [{**c, "index": c["index"] + first, "start_line": c["start_line"] + offset, "end_line": c["end_line"] + offset,
              "units": [ids[x] for x in c["units"]],
              "sections": [{**sec, "start_line": sec["start_line"] + offset, "end_line": sec["end_line"] + offset,
                            "unit": ids.get(sec["unit"]) if sec.get("unit") else None} for sec in c["sections"]]}
             for c in cut["chapters"]]

    whole = base + "\n" + new + "\n"
    book_md.write_text(whole, encoding="utf-8", newline="")
    all_units = (old.get("units") or []) + units
    all_chapters = (old.get("chapters") or []) + shape
    added = {"at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
             "title": title or new.split("\n", 1)[0].lstrip("# ").strip(),
             "start_line": offset + 1, "chapters": [c["index"] for c in shape], "units": [u["id"] for u in units]}
    out = {**old,
           "book_lines": count + 1 + len(new.split("\n")),
           "book_bytes": len(whole.encode("utf-8")),
           "summary": summarize(all_units, all_chapters, len(all_chapters)),
           "chapters": all_chapters,
           "units": all_units,
           "added": (old.get("added") or []) + [added]}
    part_path.write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8", newline="")
    doc_path = book_md.parent / "document.json"
    doc = json.loads(doc_path.read_text(encoding="utf-8"))
    doc.update(added=len(out["added"]), last_added=added["at"])
    doc_path.write_text(json.dumps(doc, indent=1), encoding="utf-8")
    return {"added": added["units"], "chapters": added["chapters"], "units": len(all_units), "file": str(part_path)}


def report(result: dict) -> str:
    """One screen saying whether the cut is sound."""
    s = result["summary"]
    ch, un = s["chapters_by_role"], s["units_by_role"]
    out = [
        "%s" % result.get("file", result["book"]),
        "  %d chapters -- %d body, %d front, %d back -- give %d units"
        % (s["chapters"], ch["body"], ch["front"], ch["back"], s["units"]),
        "  body: %d units from %d chapters, %d words, median %d, %d-%d"
        % (un["body"], ch["body"], s["body_words"], s["median_words"],
           s["smallest"], s["largest"]),
        "  %d of %d body chapters kept whole, threshold %d words, page index %s"
        % (s["whole_chapters"], ch["body"], result["threshold_words"],
           result["page_index"]),
    ]
    over = [u for u in result["units"] if "oversized" in u["flags"]]
    for u in over:
        out.append("  oversized %s %s -- %d words%s"
                   % (u["id"], u["title"][:40], u["words"],
                      ", no sub-headings to cut on"
                      if "no-subheadings" in u["flags"] else ""))
    return "\n".join(out)


def main() -> None:
    import argparse
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("book", help="a stitched book.md")
    ap.add_argument("--out", help="where to write partition.json")
    ap.add_argument("--threshold", type=int, default=MAX_WORDS,
                    help="words a chapter may hold and still be one unit")
    ap.add_argument("--json", action="store_true",
                    help="the cut as JSON instead of the report, for callers "
                         "that are not people -- the desk runs this stage too")
    ap.add_argument("--model", default=None,
                    help="a model that finds the chapters inside a chapter first (haiku, sonnet, "
                         "opus, local); without one the cut uses the headings alone")
    ap.add_argument("--add", metavar="FILE",
                    help="add this text to a document already cut, as new units after its last (`extend`)")
    ap.add_argument("--title", help="with --add: the added text's title, when it has no heading of its own")
    args = ap.parse_args()
    if args.add:
        print(json.dumps(extend(args.book, Path(args.add).read_text(encoding="utf-8"), args.title)))
        return
    divisions, record = None, None
    if args.model and args.model != "none":
        import partmodel
        divisions, record = partmodel.find(args.book, args.model, args.threshold)
    cut = partition(args.book, args.out, args.threshold, divisions=divisions, model_record=record)
    if args.json:
        # `report` is prose about the cut; this is the cut. Separate streams
        # would be neater still, but a caller parsing stdout wants one thing
        # on it and nothing else.
        #
        # Escaped rather than raw UTF-8: this goes to stdout, and a Windows
        # console is cp1252, which cannot encode the arrows in a unit title.
        # A reader parses the escapes back; a crash here would look like the
        # partition itself having failed.
        print(json.dumps(cut))
    else:
        print(report(cut))


if __name__ == "__main__":
    main()
