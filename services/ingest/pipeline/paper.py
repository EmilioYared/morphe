"""Stage 1, for a research paper: bound the argument, and name what is not it.

A paper is run through the book flow and comes out as the same `book.md`, so
everything downstream -- partition, map, global map, teach, the vault -- is
inherited unchanged. Only the intake differs, and it differs for one
structural reason.

**Bookmarks in a LaTeX paper cover the numbered body and nothing else.**
`\\section` emits a bookmark; `\\maketitle`, `\\begin{abstract}` and
`\\bibliography` do not. So the title block and abstract sit before the first
bookmark with no entry of their own, and the references sit after the last one
with none either. That is a fact about the toolchain, not about any one paper.

The book flow's rule for a page no chapter claims is to give it to the last
chapter that starts before it, so that no page is dropped. On a book that is
right. On a paper it is always wrong, because a paper's unclaimed pages are
always matter -- and it fails loudly: on the paper this was built against,
`5 Conclusion and Discussion` ran p9-15 and swallowed the reproducibility
statement and six pages of bibliography, reporting 3,594 words for a section
that is 750. Mapped, that would have cost a model call to read a bibliography.

So this module does three things the book outline cannot:

  * finds where the back matter starts, by the heading printed on the page,
    since there is no bookmark to ask;
  * clips every body section so none runs past that point;
  * gives each run of back matter a chapter of its own, named with the word
    the paper itself printed -- `References`, `Appendix` -- so that
    `partition.chapter_role` classifies it from the vocabulary it already
    has, rather than needing a second notion of role.

The last point is why there is no paper-specific role logic anywhere else.
The names are the interface.
"""

from __future__ import annotations

import json
import re
from dataclasses import asdict
from pathlib import Path

try:  # PyMuPDF >= 1.24 ships the `pymupdf` name; `fitz` is deprecated
    import pymupdf as fitz
except ImportError:  # older PyMuPDF
    import fitz

from outline import Entry, heading_candidates, partition_quality

# Back matter, in the words papers actually print. Ordered by how reliably
# the word means back matter and nothing else: `references` is never a body
# section, while `appendix` could in principle head one, so the scan takes
# the earliest match rather than the strongest.
#
# `limitations`, `discussion` and `conclusion` are deliberately absent. Some
# venues mandate a Limitations section and it is often the most honest part
# of the paper; it is argument, and it is taught.
BACK_HEADINGS = (
    "references",
    "bibliography",
    "appendix",
    "appendices",
    "supplementary material",
    "supplemental material",
    "reproducibility statement",
    "ethics statement",
    "broader impact",
    "broader impact statement",
    "author contributions",
    "acknowledgments",
    "acknowledgements",
    "funding",
    "checklist",
)

# A heading is a short line, alone, that is the word and little else. Papers
# set these in caps or title case; `A APPENDIX`, `A. Appendix`, and `A` on
# its own line above `APPENDIX` all occur -- the last because the section
# number and its title are separate text spans.
#
# The trailing `\s+` is load-bearing. Without it the label is optional *and*
# unanchored, so `[A-Z]` ate the `R` of `REPRODUCIBILITY STATEMENT` and the
# line stopped matching anything. Requiring a space after the label means a
# word is only ever stripped when it really is a label.
_SECTION_LABEL = re.compile(r"^\s*(?:[A-Z]|\d{1,2}|[IVXLC]{1,5})(?:\.\d+)*[.:)]?\s+", re.I)
_UPPERISH = re.compile(r"[A-Z]")
_LOWER = re.compile(r"[a-z]")

# A reference line carries a year, and a page of them carries many.
_YEAR = re.compile(r"\b(?:19|20)\d{2}[a-z]?\b")


def _norm(s: str) -> str:
    """Lowercase, alphanumerics and single spaces -- `partition.normalise`'s
    rule, repeated here so this module does not import the partitioner."""
    out: list[str] = []
    for c in s:
        if c.isalnum():
            out.append(c.lower())
        elif out and out[-1] != " ":
            out.append(" ")
    return "".join(out).strip()


def headings_on(doc, page_index: int) -> list[str]:
    """Every back-matter heading printed on this page, in printed order.

    A paper often stacks them: `REPRODUCIBILITY STATEMENT`, `ETHICS
    STATEMENT` and `REFERENCES` all appear on one page of the paper this was
    built against. A page is the smallest thing the conversion addresses, so
    they cannot become separate chapters -- but which one *names* the run
    matters, and that is decided in `back_sections`.
    """
    found: list[str] = []
    for raw in doc[page_index].get_text().splitlines()[:40]:
        line = raw.strip()
        if not line or len(line) > 60:
            continue
        # The bare line first, then with a section label stripped. Both,
        # because `APPENDIX` arrives alone and `A.2 Details` arrives labelled.
        core = _norm(line)
        if core not in BACK_HEADINGS:
            core = _norm(_SECTION_LABEL.sub("", line, count=1))
        if core in BACK_HEADINGS and (not found or found[-1] != core):
            found.append(core)
    return found


def heading_on(doc, page_index: int) -> str | None:
    """The back-matter heading printed on this page, or None.

    Reads the page's own short lines rather than the bookmarks, because the
    whole problem is that these sections have no bookmark. A line qualifies
    if, once a leading `A.` or `1.` is stripped, it *is* one of the known
    words -- not merely contains it, or every page citing "our appendix"
    would start the back matter.
    """
    found = headings_on(doc, page_index)
    return found[0] if found else None


def reference_density(doc, page_index: int) -> float:
    """Years per line on a page: high on a bibliography, low in prose.

    The fallback for a paper that prints no heading at all. Measured rather
    than assumed: on the paper this was built against, the reference pages
    run above 0.5 and every body page sits below 0.15.
    """
    lines = [l for l in doc[page_index].get_text().splitlines() if l.strip()]
    if not lines:
        return 0.0
    return len(_YEAR.findall("\n".join(lines))) / len(lines)


def back_matter_start(doc, after_page: int, not_before: int = 1,
                      density: float = 0.5) -> tuple[int | None, str]:
    """The 1-based page where back matter begins, and how it was found.

    The printed heading first, because it is what the author wrote, and it
    may be looked for anywhere after the opening section. Density only if no
    heading was printed at all -- a heuristic should never overrule a
    statement -- and only from the last numbered section on, because a body
    page dense with citations is a related-work section, not a bibliography.
    That mistake put the back matter on page 4 of a 24-page paper.
    """
    for i in range(max(after_page - 1, 0), doc.page_count):
        found = heading_on(doc, i)
        if found:
            return i + 1, found
    for i in range(max(not_before - 1, 0), doc.page_count):
        if reference_density(doc, i) >= density:
            return i + 1, "references"
    return None, ""


def back_sections(doc, start_page: int) -> list[tuple[int, str]]:
    """Each run of back matter from `start_page` on, as (page, name).

    One paper's back matter is several things in a row -- a reproducibility
    statement, then acknowledgments, then the bibliography, then an appendix.
    Each gets its own chapter so a citation can point at the right one.
    """
    out: list[tuple[int, str]] = []
    for i in range(start_page - 1, doc.page_count):
        found = headings_on(doc, i)
        if not found:
            continue
        # The *last* heading on the page owns the run. The ones above it
        # began and ended on this page; the last is the one that carries on
        # to the pages that follow, and so is what those pages are.
        name = found[-1]
        if not out or out[-1][1] != name:
            out.append((i + 1, name))
    return out


def body_entries(doc, max_level: int = 1) -> list[Entry]:
    """The numbered sections, from the bookmarks, unclipped."""
    picked = [(lvl, t, p) for lvl, t, p in doc.get_toc() if lvl <= max_level and p > 0]
    entries: list[Entry] = []
    for i, (_lvl, title, page) in enumerate(picked):
        end = (picked[i + 1][2] - 1) if i + 1 < len(picked) else doc.page_count
        head = " ".join(heading_candidates(doc, page - 1, 3)[:1])
        entries.append(Entry(i + 1, title.strip(), None, page, max(end, page),
                             "bookmarks", 1.0, head[:120], "", "verified"))
    return entries


def metadata(doc) -> dict:
    """Title and abstract, from the page the bookmarks do not cover.

    The abstract is recorded here and *not* removed from the body: a page is
    the smallest thing the conversion addresses, and on nearly every paper
    the abstract shares page 1 with the start of the introduction. So it is
    carried as metadata for the shelf card and for matching citations, and
    read once more as the head of the first unit, which is where it sits on
    the page anyway.
    """
    text = doc[0].get_text()
    lines = [l.strip() for l in text.splitlines() if l.strip()]
    # A paper's title is set in caps or large type and runs over as many
    # lines as it needs, with the authors beneath it. So: skip the venue
    # banner, then take the run of title-ish lines and stop at the first
    # line that reads like a name.
    title_lines: list[str] = []
    for line in lines[:14]:
        low = line.lower()
        if "conference paper at" in low or "preprint" in low or "arxiv:" in low:
            continue
        caps = bool(_UPPERISH.search(line)) and not _LOWER.search(line)
        if caps or (not title_lines and len(line) > 20):
            title_lines.append(line)
            continue
        if title_lines:
            break
    title = " ".join(title_lines)

    # Authors sit between the title and the abstract, one per line or
    # comma-joined, usually carrying affiliation daggers. Only the first is
    # load-bearing -- prose cites a paper as "Surname et al." -- but the rest
    # are cheap to keep and are what a shelf card shows.
    authors: list[str] = []
    # Start after the *last* title line, not the first: a two-line title
    # otherwise donates its second line to the author list.
    start = (lines.index(title_lines[-1]) + 1) if title_lines else 0
    for line in lines[start:start + 30]:
        if _norm(line).startswith("abstract"):
            break
        candidate = re.sub(r"[†-⁒\*\d]", "", line).strip(" ,")
        words = candidate.split()
        if 1 < len(words) <= 4 and all(w[:1].isupper() for w in words if w):
            authors.append(candidate)
        elif authors:
            break
    low = text.lower()
    a = low.find("abstract")
    abstract = ""
    if a >= 0:
        rest = text[a + len("abstract"):]
        stop = re.search(r"\n\s*(?:1\s|I\s)?\s*INTRODUCTION", rest, re.I)
        abstract = rest[: stop.start()] if stop else rest[:2000]
    return {
        "title": title.strip(),
        "authors": authors[:24],
        "first_author": authors[0] if authors else "",
        "abstract": " ".join(abstract.split())[:4000],
    }


def build(pdf_path, out_path=None) -> dict:
    """A paper's outline: the body clipped, the back matter named.

    Returns the same shape `outline.build` does, because `pageassemble` and
    `partition` read it and must not know which produced it.
    """
    pdf_path = Path(pdf_path)
    doc = fitz.open(pdf_path)
    entries = body_entries(doc)

    # Headings are scanned from just after the opening section -- they are
    # statements and can be trusted anywhere. The density fallback inside
    # `back_matter_start` is the risky one, and it is bounded there.
    after = (entries[0].end_page + 1) if entries else 1
    last_body = entries[-1].start_page if entries else 1
    start, how = back_matter_start(doc, after_page=after, not_before=last_body)

    if start:
        # R3: no body section may run into the back matter. This is the clip
        # that stops a one-page conclusion reporting six pages of citations.
        entries = [e for e in entries if e.start_page < start]
        for e in entries:
            e.end_page = min(e.end_page, start - 1)

        runs = back_sections(doc, start)
        for i, (page, name) in enumerate(runs):
            end = (runs[i + 1][0] - 1) if i + 1 < len(runs) else doc.page_count
            entries.append(Entry(
                len(entries) + 1,
                name.title(),              # the name is the interface: see module docstring
                None, page, max(end, page),
                "paper-backmatter", 1.0, name.title(), "", "verified",
            ))

    for i, e in enumerate(entries, 1):
        e.index = i

    result = {
        "pdf": str(pdf_path),
        "page_count": doc.page_count,
        "outline_source": "bookmarks + printed back matter" if start else "bookmarks",
        "bookmark_count": len(doc.get_toc()),
        "kind": "paper",
        "back_matter": {"starts": start, "found_by": how},
        "meta": metadata(doc),
        "partition": partition_quality(entries, doc.page_count),
        "chapters": [asdict(e) for e in entries],
    }
    if out_path:
        Path(out_path).parent.mkdir(parents=True, exist_ok=True)
        Path(out_path).write_text(json.dumps(result, indent=2, ensure_ascii=False),
                                  encoding="utf-8")
    return result
