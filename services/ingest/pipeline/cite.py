"""The citation stage: a paper's references, and who in the library cites it.

This is the one thing a paper has that a book does not. A book is a closed
world -- it carries its own scaffolding, and what it refers to is mostly
itself. Papers are a graph, and the point of holding several is the edges
between them.

Nothing here touches the network. The reference list is parsed out of the
PDF's own back matter, and matching is against sources already on this disk.
A resolver that asked arXiv or Semantic Scholar would give canonical titles
and DOIs for references not held -- and would also tell a third party what is
being read. That trade is the reader's to make, not this module's, so the
offline half is what exists.

**Both directions are recorded**, because they are found differently. What
this paper cites is parsed from its bibliography. What cites this paper is
found by searching the stitched markdown of every other source, and it is the
direction that pays: the only mention of the self-consistency paper anywhere
in the AI Engineering book is a footnote, and footnotes were being discarded
until the stage that assembles them was fixed. An edge that exists in the
material is worth nothing if the material never reached disk.
"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
# The library the app was pointed at, as every other stage finds it; this checkout's own otherwise.
LIBRARY = Path(os.environ["KE_LIBRARY"]) if os.environ.get("KE_LIBRARY") else ROOT / "library"

# A reference carries a year, and that is the most reliable thing about it.
_YEAR = re.compile(r"\b(19|20)\d{2}[a-z]?\b")
# An entry opens with a surname: a capitalised word, then a comma or initial.
_OPENS = re.compile(r"^[A-Z][A-Za-zÀ-ɏ'\-]+,")
_WS = re.compile(r"\s+")


def _flat(s: str) -> str:
    return _WS.sub(" ", s).strip()


def _norm(s: str) -> str:
    """Lowercase alphanumerics, single-spaced -- for comparing a heading."""
    out: list[str] = []
    for c in s:
        if c.isalnum():
            out.append(c.lower())
        elif out and out[-1] != " ":
            out.append(" ")
    return "".join(out).strip()


def _key(s: str) -> str:
    """Comparison form: lowercase alphanumerics only.

    Titles cross between a bibliography and a book's prose with different
    punctuation, casing and line breaks. Stripping all of it is crude and is
    the only thing that survives the trip.
    """
    return "".join(c.lower() for c in s if c.isalnum())


def split_entries(text: str) -> list[str]:
    """One string per reference.

    A bibliography is one hanging-indented block per entry, but indentation
    does not survive text extraction. What does survive is that an entry
    opens with a surname and contains exactly one year, so a line that opens
    like a surname *after* a year has already been seen starts a new entry.
    """
    entries: list[str] = []
    buf: list[str] = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line:
            continue
        starts = _OPENS.match(line) and buf and _YEAR.search(" ".join(buf))
        if starts:
            entries.append(_flat(" ".join(buf)))
            buf = [line]
        else:
            buf.append(line)
    if buf:
        entries.append(_flat(" ".join(buf)))
    return [e for e in entries if len(e) > 30 and _YEAR.search(e)]


def parse_entry(raw: str) -> dict:
    """Authors, year and title out of one reference string.

    The sentence boundary is the anchor, not the year. Styles disagree about
    where the year goes -- after the authors in one, at the very end in
    another -- but every style puts the author list first, then the title,
    both ended by a full stop. Anchoring on the year instead reported
    "ISSN 0364-0213" as a paper's title.

    A full stop after a single capital is an initial, not a sentence end:
    "David H. Ackley" must not split after "H".

    Deliberately shallow all the same. The fields that must be right are the
    year and enough of the title to match on, and `raw` is kept so nothing is
    lost to this function's limits.
    """
    year_m = _YEAR.search(raw)
    year = year_m.group(0) if year_m else None

    bound = re.compile(r"(?<![A-Z])\.\s+")
    first = bound.search(raw)
    authors = _flat(raw[: first.start()]) if first else ""
    rest = raw[first.end():] if first else raw
    second = bound.search(rest)
    title = _flat(rest[: second.start()] if second else rest)[:300]

    # "Brown, T." and "Tom Brown" are both first authors; the surname is the
    # capitalised word before the first comma or "and".
    head = re.split(r",| and ", authors)[0].strip() if authors else ""
    return {"raw": raw[:600], "authors": authors[:300], "first_author": head,
            "year": year, "title": title}


def entries_by_layout(doc, start_page: int, end_page: int) -> list[str]:
    """Split a bibliography on its hanging indent rather than on its words.

    A bibliography sets each entry's first line at the margin and indents its
    continuations. That geometry survives extraction -- in the paper this was
    built against, entry lines sit at x0=108 and continuations at x0=118 --
    and it is far steadier than reading the words, because citation styles
    disagree about whether an entry opens with a surname ("Brown, T.") or a
    given name ("Tom Brown"), and a regex for one misses the other entirely.
    The indent means the same thing in both. Reading the words found 18
    entries here; reading the indent finds 65.

    The running header shares the margin, so repeated lines go first --
    otherwise every page would begin a phantom entry.
    """
    rows: list[tuple[int, float, str]] = []
    for i in range(start_page - 1, min(end_page, doc.page_count)):
        for b in doc[i].get_text("dict")["blocks"]:
            if b["type"]:
                continue
            for line in b["lines"]:
                text = _flat("".join(sp["text"] for sp in line["spans"]))
                if text:
                    rows.append((i, round(line["bbox"][0], 1), text))
    if not rows:
        return []

    pages = len({r[0] for r in rows})
    seen: dict[str, set[int]] = {}
    for page, _x, text in rows:
        seen.setdefault(text, set()).add(page)
    repeated = {t for t, ps in seen.items() if pages > 2 and len(ps) > pages / 2}
    rows = [r for r in rows if r[2] not in repeated]

    # Begin at the heading itself: the span's first page may also carry the
    # statements that preceded the bibliography.
    for n, (_p, _x, text) in enumerate(rows):
        if _norm(text) in ("references", "bibliography"):
            rows = rows[n + 1:]
            break

    margin = min((x for _p, x, _t in rows), default=0.0)
    entries: list[str] = []
    for _page, x, text in rows:
        if x <= margin + 2.0 or not entries:
            entries.append(text)
        else:
            entries[-1] += " " + text
    return [e for e in entries if len(e) > 30 and _YEAR.search(e)]


def references(pdf_path, outline: dict) -> list[dict]:
    """Every reference in the paper's own bibliography.

    The page range comes from the outline rather than being re-detected, so
    this and the partitioner cannot disagree about where the body stops.
    """
    try:
        import pymupdf as fitz
    except ImportError:
        import fitz
    span = next((c for c in outline.get("chapters", [])
                 if c["title"].strip().lower() in ("references", "bibliography")), None)
    if not span:
        return []
    doc = fitz.open(str(pdf_path))
    entries = entries_by_layout(doc, span["start_page"], span["end_page"])
    if not entries:
        # No usable geometry (a scan, or a one-column dump). Fall back to
        # reading the words, which is weaker but better than nothing.
        text = "\n".join(doc[i].get_text()
                         for i in range(span["start_page"] - 1,
                                        min(span["end_page"], doc.page_count)))
        entries = split_entries(text)
    return [parse_entry(e) for e in entries]


def library_titles() -> list[dict]:
    """Every source on this disk that has a title and a stitched markdown."""
    out: list[dict] = []
    for src in sorted(LIBRARY.glob("*/*/source.json")):
        try:
            meta = json.loads(src.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        book = src.parent / "book.md"
        out.append({"slug": src.parent.name, "kind": meta.get("kind", ""),
                    "title": meta.get("title", ""),
                    "book_md": str(book) if book.exists() else None})
    return out


def link_out(refs: list[dict], held: list[dict]) -> list[dict]:
    """References that are themselves sources in this library."""
    index = {_key(h["title"]): h for h in held if h.get("title")}
    hits = []
    for r in refs:
        k = _key(r.get("title") or "")
        if not k:
            continue
        if len(k) < 25:
            # "pp" is a key. It occurs inside "...buildingapplications...",
            # which is how a page-range abbreviation matched a whole book.
            continue
        for title_key, h in index.items():
            if len(title_key) > 25 and (title_key in k or k in title_key):
                hits.append({"reference": r["title"], "slug": h["slug"], "kind": h["kind"]})
                break
    return hits


def distinctive(title: str) -> tuple[list[str], list[str]]:
    """A title's rare words, and its merely long ones.

    Length is not rarity. In this domain "language", "reasoning" and
    "improves" are all long and all ambient -- corroborating on them matched
    "SuperGLUE (Wang et al., 2019)" in a deep-learning textbook as though it
    cited this paper. A hyphenated compound or a genuinely long word is the
    thing that only its own paper says: "self-consistency".

    So: one strong mark is enough, and failing that it takes two weak ones.
    """
    words = re.findall(r"[A-Za-z][A-Za-z\-]{5,}", title)
    strong = {w.lower() for w in words if "-" in w or len(w) >= 12}
    weak = {w.lower() for w in words if w.lower() not in strong and len(w) >= 8}
    return (sorted(strong, key=len, reverse=True)[:4],
            sorted(weak, key=len, reverse=True)[:5])


def cited_by(title: str, first_author: str, held: list[dict],
             exclude: str = "") -> list[dict]:
    """Sources in the library whose text refers to this paper.

    Two probes, because prose cites two ways: by title, and by the
    "Surname et al." form that carries no title at all. The second is what
    footnotes use, and footnotes are where this kind of mention lives.

    The surname alone is not enough and must be corroborated. "Wang et al."
    appears in two unrelated sources on this shelf, neither of them citing
    this paper -- one is about Super-NaturalInstructions. So a surname
    counts only when a distinctive word of the title stands near it, which
    is exactly the shape a real citation has: "Wang et al. (2023) called
    this approach self-consistency."
    """
    needle = _key(title)
    strong, weak = distinctive(title)
    hits: list[dict] = []
    for h in held:
        if not h["book_md"] or h["slug"] == exclude:
            continue
        try:
            text = Path(h["book_md"]).read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        where: list[str] = []
        if len(needle) > 25 and needle in _key(text):
            where.append("title in full")
        surname = first_author.split()[-1] if first_author else ""
        if surname and (strong or len(weak) > 1):
            pat = re.compile(r"%s\s+et\s+al\.?" % re.escape(surname), re.I)
            for m in pat.finditer(text):
                window = text[max(0, m.start() - 200): m.end() + 200].lower()
                ok = (any(k in window for k in strong) if strong
                      else sum(k in window for k in weak) >= 2)
                if ok:
                    where.append(_flat(text[max(0, m.start() - 110): m.end() + 110]))
                    break
        if where:
            hits.append({"slug": h["slug"], "kind": h["kind"], "evidence": where[:2]})
    return hits


def build(pdf_path, outline_path, out_path=None, slug: str = "") -> dict:
    """The paper's citation record, both directions."""
    outline = json.loads(Path(outline_path).read_text(encoding="utf-8"))
    refs = references(pdf_path, outline)
    held = library_titles()
    meta = outline.get("meta", {})
    title = meta.get("title", "")
    first = meta.get("first_author", "")
    result = {
        "title": title,
        "first_author": first,
        "references": refs,
        "references_found": len(refs),
        "links_out": link_out(refs, held),
        "cited_by": cited_by(title, first, held, exclude=slug),
    }
    if out_path:
        Path(out_path).parent.mkdir(parents=True, exist_ok=True)
        Path(out_path).write_text(json.dumps(result, indent=2, ensure_ascii=False),
                                  encoding="utf-8")
    return result


def for_book(book_md) -> dict:
    """A paper's citation record, found from its stitched text: the outline and the PDF beside it.

    Read-only: nothing is written. A source with no outline, or an outline with no references
    section, has no references, and its cited-by is still searched.
    """
    here = Path(book_md).parent
    outline = here / "outline.json"
    if not outline.exists():
        return {"title": "", "first_author": "", "references": [], "references_found": 0,
                "links_out": [], "cited_by": [], "why": "no outline.json beside the text"}
    pdf = json.loads(outline.read_text(encoding="utf-8")).get("pdf") or ""
    if not pdf or not Path(pdf).exists():
        pdfs = sorted(here.glob("*.pdf"))
        pdf = str(pdfs[0]) if pdfs else ""
    if not pdf:
        doc = json.loads(outline.read_text(encoding="utf-8"))
        meta = doc.get("meta", {})
        return {"title": meta.get("title", ""), "first_author": meta.get("first_author", ""),
                "references": [], "references_found": 0, "links_out": [],
                "cited_by": cited_by(meta.get("title", ""), meta.get("first_author", ""),
                                     library_titles(), exclude=here.name),
                "why": "the PDF could not be found"}
    return build(pdf, outline, None, slug=here.name)


def main(argv: list[str] | None = None) -> int:
    import argparse

    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description="A paper's references, and what in the library cites it.")
    ap.add_argument("book", help="the paper's stitched book.md")
    ap.add_argument("--json", action="store_true", help="print the record as JSON")
    args = ap.parse_args(argv)
    r = for_book(args.book)
    if args.json:
        print(json.dumps(r, ensure_ascii=False))
    else:
        print("%d references, %d held here, cited by %d" % (r["references_found"], len(r["links_out"]), len(r["cited_by"])))
    return 0


if __name__ == "__main__":
    sys.exit(main())
