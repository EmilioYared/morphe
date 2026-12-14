"""Stage 1: derive a chapter outline (title -> exact PDF page range) from a book PDF.

Preferred path: the PDF's embedded outline/bookmarks, whose destinations are exact
PDF page indices.

Fallback path (scans, DjVu conversions, anything with no bookmarks): parse the
printed table of contents *geometrically* -- titles sit in a left column, page
numbers right-aligned in the same text line, so they are paired by y-coordinate
rather than by reading order (reading order emits every title, then every number).
Those printed page numbers are then translated into PDF page indices through a
folio map built from the text layer, and each resulting start page is verified by
matching the title against the headings actually printed on nearby pages.

Either way the output is page ranges, never text offsets, so the split in stage 2
is exact and never depends on finding titles inside converted markdown.
"""

from __future__ import annotations

import json
import re
import unicodedata
from dataclasses import dataclass, asdict, replace
from difflib import SequenceMatcher
from pathlib import Path

try:  # PyMuPDF >= 1.24 ships the `pymupdf` name; `fitz` is deprecated
    import pymupdf as fitz
except ImportError:  # older PyMuPDF
    import fitz

_CHAPTER_PREFIX = re.compile(r"^(chapter|ch\.?|part|appendix)\s+[ivxlcdm0-9]+\s*[:.\-]?\s*", re.I)
_ARABIC = re.compile(r"^\d{1,4}$")
# OCR renders roman folios with digit lookalikes: VIII -> V111, II -> 1 1.
_ROMANISH = re.compile(r"^[ivxlcdm1l|0]{1,8}$", re.I)
_HEADER_NOISE = re.compile(r"^(contents|table of contents)\b", re.I)
_PART_LINE = re.compile(r"^part\s+[ivxlcdm0-9]+\b", re.I)
# The tail of a wrapped contents title: starts lowercase, or with a joining word.
_CONTINUATION = re.compile(r"^(and|or|of|the|in|to|for|an?|with|on)\b|^[a-z]")

_ROMAN_VALUES = {"i": 1, "v": 5, "x": 10, "l": 50, "c": 100, "d": 500, "m": 1000}


# --------------------------------------------------------------------------- #
# Text helpers
# --------------------------------------------------------------------------- #

def _norm(s: str) -> str:
    """Aggressively normalise text for OCR-tolerant comparison."""
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    for a, b in (("1", "l"), ("0", "o"), ("5", "s"), ("|", "l"), ("rn", "m")):
        s = s.replace(a, b)
    return re.sub(r"[^a-z]+", "", s)


def _similar(a: str, b: str) -> float:
    a, b = _norm(a), _norm(b)
    if not a or not b:
        return 0.0
    return SequenceMatcher(None, a, b).ratio()


def _title_core(title: str) -> str:
    """Drop a 'Chapter VII:' prefix. The descriptive part matches OCR far better
    than the numeral does -- OCR turns 'CHAPTER II' into 'CHAPTER 1 1'."""
    return _CHAPTER_PREFIX.sub("", title).strip() or title


def roman_to_int(s: str) -> int | None:
    s = s.lower().replace("1", "i").replace("l", "i").replace("|", "i").replace("0", "o")
    if not s or any(c not in _ROMAN_VALUES for c in s):
        return None
    total, prev = 0, 0
    for c in reversed(s):
        v = _ROMAN_VALUES[c]
        total = total - v if v < prev else total + v
        prev = max(prev, v)
    return total or None


def parse_folio(text: str) -> tuple[str, int] | None:
    """Classify a candidate folio line -> ('arabic'|'roman', value)."""
    c = text.replace(" ", "").strip(".")
    if _ARABIC.match(c):
        return ("arabic", int(c))
    if _ROMANISH.match(c):
        v = roman_to_int(c)
        if v:
            return ("roman", v)
    return None


# --------------------------------------------------------------------------- #
# Data model
# --------------------------------------------------------------------------- #

@dataclass
class Entry:
    index: int
    title: str
    printed_page: str | None      # e.g. "33" or "viii"
    start_page: int               # 1-based, inclusive, PDF page numbering
    end_page: int                 # 1-based, inclusive
    method: str
    confidence: float
    heading_seen: str = ""
    part: str = ""
    status: str = "verified"


# --------------------------------------------------------------------------- #
# Folio map: printed page number -> PDF page index
# --------------------------------------------------------------------------- #

def build_folio_map(doc: fitz.Document) -> dict[str, dict[int, int]]:
    """Map printed page number -> 0-based PDF page index, per numeral system.

    Reads the first and last text line of every page, keeps folio-looking
    candidates, then discards any whose implied printed-to-pdf offset disagrees
    with its neighbours. That filter is what makes this survive plates, inserts
    and stray numbers printed inside figures.
    """
    raw: dict[int, tuple[str, int]] = {}
    for i in range(doc.page_count):
        lines = [l.strip() for l in doc[i].get_text().splitlines() if l.strip()]
        if not lines:
            continue
        for cand in (lines[-1], lines[0]):
            hit = parse_folio(cand)
            if hit:
                raw[i] = hit
                break

    maps: dict[str, dict[int, int]] = {"arabic": {}, "roman": {}}
    for kind in maps:
        items = sorted((pg, n) for pg, (k, n) in raw.items() if k == kind)
        for idx, (pg, n) in enumerate(items):
            window = items[max(0, idx - 2): idx + 3]
            if any((m - n) == (q - pg) for q, m in window if q != pg):
                # First page wins: back matter can reprint a folio number.
                maps[kind].setdefault(n, pg)
    return maps


def resolve_printed(kind: str, printed: int, folio: dict[int, int],
                    doc: fitz.Document) -> tuple[int, str]:
    """Printed page -> 0-based PDF index, interpolating across undetected folios."""
    if printed in folio:
        return folio[printed], "folio"
    known = sorted(folio)
    below = [n for n in known if n < printed]
    above = [n for n in known if n > printed]
    if below:
        n = below[-1]
        return min(folio[n] + (printed - n), doc.page_count - 1), "interpolated"
    if above:
        n = above[0]
        return max(folio[n] - (n - printed), 0), "interpolated"
    return max(printed - 1, 0), "assumed"


# --------------------------------------------------------------------------- #
# Contents-page parsing (geometric)
# --------------------------------------------------------------------------- #

def _page_lines(doc: fitz.Document, index: int) -> list[tuple[float, float, float, str]]:
    """(y, x0, x1, text) for every text line on a page."""
    out = []
    for block in doc[index].get_text("dict")["blocks"]:
        if block.get("type") != 0:
            continue
        for line in block.get("lines", []):
            text = "".join(s["text"] for s in line["spans"]).strip()
            if text:
                x0, y0, x1, _ = line["bbox"]
                out.append((y0, x0, x1, text))
    return sorted(out)


def find_contents_pages(doc: fitz.Document, scan_limit: int = 30) -> list[int]:
    """Pages that look like a printed table of contents.

    A contents list longer than one page carries its heading only on the first
    page, so the heading cannot be required of every page: demanding it finds
    the first page alone, and every chapter listed after it is lost -- the last
    one detected then appears to run to the end of the book.

    So the heading starts a run, and the pages immediately after it join that run
    for as long as they still look like listings.
    """
    def looks_like_listing(i: int) -> bool:
        lines = [t for _, _, _, t in _page_lines(doc, i)]
        if len(lines) < 8:
            return False
        folios = sum(1 for line in lines if parse_folio(line))
        return 5 <= folios <= len(lines) * 0.6

    hits: list[int] = []
    limit = min(scan_limit, doc.page_count)
    for i in range(limit):
        lines = [t for _, _, _, t in _page_lines(doc, i)]
        titled = any(_HEADER_NOISE.match(line) for line in lines)
        if titled and looks_like_listing(i):
            hits.append(i)
            j = i + 1
            while j < limit and j not in hits and looks_like_listing(j):
                hits.append(j)
                j += 1
    return sorted(set(hits))


# A span of nothing but leader dots, and the trailing leader on a title span.
# Four or more is the threshold so that an ellipsis inside a real title survives.
_LEADER = re.compile(r"^[\s.·•‧∙…]{4,}$")
_TRAILING_LEADER = re.compile(r"[\s]*(?:[.·•‧∙]\s*){4,}$")


def _strip_leader(text: str) -> str:
    return _TRAILING_LEADER.sub("", text).strip()


def parse_contents_page(doc: fitz.Document, page_index: int,
                        y_tol: float = 5.0) -> list[tuple[str, str, int, str]]:
    """Return (title, kind, printed_value, part) from one contents page.

    Titles and their page numbers share a baseline, so they are paired by
    y-coordinate. A title line with no number on its baseline is a wrapped
    continuation of the title above it.
    """
    lines = _page_lines(doc, page_index)
    if not lines:
        return []
    page_width = doc[page_index].rect.width
    number_x = page_width * 0.6  # right-hand folio column

    numbers: list[tuple[float, str, int]] = []
    titles: list[tuple[float, float, str]] = []
    for y, x0, _x1, text in lines:
        # Leader dots are typography, not a title. Typeset contents pages often
        # put them in a span of their own on the same baseline as the entry, and
        # counting one as a title makes it look like a title whose page number
        # is missing -- which then gets glued onto the front of the next entry.
        if _LEADER.match(text):
            continue
        hit = parse_folio(text)
        if hit and x0 >= number_x:
            numbers.append((y, hit[0], hit[1]))
        elif not hit:
            titles.append((y, x0, _strip_leader(text)))

    out: list[tuple[str, str, int, str]] = []
    current_part = ""
    used: set[int] = set()
    pending = ""  # title whose page number sits on its *second* printed line
    for y, _x0, text in titles:
        if _HEADER_NOISE.match(text):
            continue
        if _PART_LINE.match(text):
            current_part = text
            continue
        match = None
        for i, (ny, kind, val) in enumerate(numbers):
            if i not in used and abs(ny - y) <= y_tol:
                match, used = (kind, val), used | {i}
                break
        if match:
            title = (pending + " " + text).strip() if pending else text
            pending = ""
            out.append((title, match[0], match[1], current_part))
        elif _CONTINUATION.match(text) and out:
            # Tail of a wrapped title whose number sat on the first line.
            title, kind, val, part = out[-1]
            out[-1] = (title + " " + text, kind, val, part)
        else:
            # Head of a wrapped title whose number sits on the next line.
            pending = (pending + " " + text).strip()
    return out


# --------------------------------------------------------------------------- #
# Verification
# --------------------------------------------------------------------------- #

def heading_candidates(doc: fitz.Document, index: int, lines: int = 6) -> list[str]:
    """Openings of a page, including consecutive-line joins, since printed
    headings routinely wrap ('Introduction:' / 'A Musico-Logical Offering')."""
    text = [l.strip() for l in doc[index].get_text().splitlines() if l.strip()][:lines]
    cands = list(text)
    for n in (2, 3):
        for i in range(len(text) - n + 1):
            cands.append(" ".join(text[i:i + n]))
    return cands


def verify_start(doc: fitz.Document, title: str, guess: int,
                 slack: int = 2) -> tuple[int, float, str]:
    """Nudge a start page by up to `slack` pages toward whichever nearby page's
    heading best matches the title. Returns (0-based index, confidence, heading)."""
    core = _title_core(title)
    best = (guess, 0.0, "")
    for delta in range(-slack, slack + 1):
        i = guess + delta
        if not 0 <= i < doc.page_count:
            continue
        for cand in heading_candidates(doc, i):
            score = _similar(core, cand) - abs(delta) * 0.03  # prefer no shift on ties
            if score > best[1]:
                best = (i, score, cand)
    return best


# --------------------------------------------------------------------------- #
# Public entry points
# --------------------------------------------------------------------------- #

def from_bookmarks(doc: fitz.Document, max_level: int = 1) -> list[Entry]:
    picked = [(lvl, t, p) for lvl, t, p in doc.get_toc() if lvl <= max_level and p > 0]
    entries: list[Entry] = []
    for i, (_lvl, title, page) in enumerate(picked):
        end = (picked[i + 1][2] - 1) if i + 1 < len(picked) else doc.page_count
        head = " ".join(heading_candidates(doc, page - 1, 3)[:1])
        entries.append(Entry(i + 1, title.strip(), None, page, max(end, page),
                             "bookmarks", 1.0, head[:120], "", "verified"))
    return entries


def rescue_start(doc: fitz.Document, title: str, lo: int, hi: int) -> tuple[int, float, str]:
    """Hunt for a chapter opening by heading text across a page window. Used when
    the folio lookup is untrustworthy -- duplicate printed numbers in back matter,
    or pages missing from the scan."""
    core = _title_core(title)
    best = (-1, 0.0, "")
    for i in range(max(0, lo), min(hi, doc.page_count)):
        for cand in heading_candidates(doc, i, 4):
            score = _similar(core, cand)
            if score > best[1]:
                best = (i, score, cand)
    return best


def from_printed_toc(doc: fitz.Document, rescue_threshold: float = 0.6) -> list[Entry]:
    folios = build_folio_map(doc)
    raw: list[tuple[str, str, int, str]] = []
    for p in find_contents_pages(doc):
        raw.extend(parse_contents_page(doc, p))

    # Pass 1: folio lookup plus a +/-2 page heading check.
    staged = []
    for title, kind, printed, part in raw:
        guess, how = resolve_printed(kind, printed, folios[kind], doc)
        start, conf, head = verify_start(doc, title, guess)
        staged.append({"title": title, "kind": kind, "printed": printed, "part": part,
                       "guess": guess, "start": start, "conf": conf, "head": head,
                       "how": how})

    # Pass 2: rescue weak entries by searching between their confident neighbours.
    for i, s in enumerate(staged):
        if s["conf"] >= rescue_threshold:
            continue
        prev = next((staged[j]["start"] for j in range(i - 1, -1, -1)
                     if staged[j]["conf"] >= rescue_threshold), -1)
        nxt = next((staged[j]["guess"] for j in range(i + 1, len(staged))
                    if staged[j]["conf"] >= rescue_threshold), doc.page_count)
        page, conf, head = rescue_start(doc, s["title"], prev + 1, nxt + 30)
        if page >= 0 and conf > s["conf"]:
            s.update(start=page, conf=conf, head=head, how=s["how"] + "/rescued")

    # Pass 3: anchor on verified entries. A weak entry never displaces a verified
    # one -- it gets clamped between its neighbouring anchors, or marked missing
    # when the scan simply has no pages for it.
    anchors = [i for i, s in enumerate(staged) if s["conf"] >= rescue_threshold]
    kept: list[int] = []
    for i in anchors:
        if kept and staged[i]["start"] <= staged[kept[-1]]["start"]:
            # Two anchors disagree about order; keep the more confident one.
            if staged[i]["conf"] > staged[kept[-1]]["conf"]:
                kept.pop()
            else:
                continue
        kept.append(i)
    anchor_set = set(kept)

    for i, s in enumerate(staged):
        if i in anchor_set:
            s["status"] = "verified"
            continue
        prev = max((staged[j]["start"] for j in kept if j < i), default=-1)
        nxt = min((staged[j]["start"] for j in kept if j > i), default=doc.page_count)
        if prev + 1 <= nxt - 1:
            s["start"] = max(prev + 1, min(s["start"], nxt - 1))
            s["status"] = "estimated"
        else:
            s["start"] = nxt  # no pages available: the scan is missing them
            s["status"] = "missing"
            s["how"] += "/no-pages-in-scan"

    entries: list[Entry] = []
    for s in staged:
        label = str(s["printed"]) if s["kind"] == "arabic" else "r" + str(s["printed"])
        entries.append(Entry(len(entries) + 1, s["title"], label, s["start"] + 1, 0,
                             "printed-toc/" + s["how"], round(s["conf"], 3),
                             s["head"][:120], s["part"], s["status"]))

    for i, e in enumerate(entries):
        nxt = next((n.start_page for n in entries[i + 1:] if n.status != "missing"), None)
        e.end_page = (nxt - 1) if nxt else doc.page_count
        if e.status == "missing":
            e.end_page = e.start_page - 1  # zero pages; stage 2 skips it
        elif e.end_page < e.start_page:
            e.end_page = e.start_page
    return entries


def partition_quality(entries: list[Entry], page_count: int) -> dict:
    """How well a set of entries divides a book into chapters.

    Judged on the shape of the split rather than on where it came from, so the
    same rule applies to any book: a usable outline yields several chapters and
    none of them swallows the volume. A PDF can carry a stub outline -- two
    bookmarks for a 640-page textbook -- and trusting it because it exists gives
    one "chapter" spanning the whole book, which defeats the entire point of
    splitting before conversion.
    """
    usable_entries = [e for e in entries if e.status != "missing"]
    if not usable_entries or page_count <= 0:
        return {"chapters": 0, "largest_share": 1.0, "usable": False,
                "why": "no chapters found"}
    spans = [max(e.end_page - e.start_page + 1, 1) for e in usable_entries]
    largest = max(spans) / page_count
    if len(usable_entries) < 3:
        why = "only %d chapter(s)" % len(usable_entries)
    elif largest > 0.5:
        why = "one chapter covers %.0f%% of the book" % (largest * 100)
    else:
        why = ""
    return {"chapters": len(usable_entries), "largest_share": round(largest, 3),
            "usable": not why, "why": why}


_STRUCTURAL_HEADING = re.compile(
    r"^(book|part|chapter|section|canto|letter|volume|discourse)\s+"
    r"(\d{1,3}|[ivxlcdm]{1,7})\s*$", re.I)


def structural_headings(doc: fitz.Document, start_page: int,
                        end_page: int) -> list[tuple[int, str]]:
    """Pages in [start_page, end_page] carrying a standalone numbered heading.

    Standalone is the whole test: a line that is *only* "BOOK 7" is a division
    of the text, whereas "as he says in Book 7" is a sentence. Requiring the
    line to contain nothing else is what separates them without needing to know
    the book.
    """
    hits = []
    for pg in range(start_page, end_page + 1):
        for line in doc[pg - 1].get_text().splitlines():
            s = line.strip()
            if _STRUCTURAL_HEADING.match(s):
                hits.append((pg, s))
                break          # one division per page is enough to split on
    return hits


def subdivide_oversized(doc: fitz.Document, entries: list[Entry],
                        min_pages: int = 40, min_share: float = 0.15,
                        min_parts: int = 3) -> list[Entry]:
    """Split an entry that is really a container of chapters.

    A bookmark outline often names a whole inner work as a single entry --
    "MEDITATIONS", covering all twelve books of it -- which passes every quality
    check while defeating the point of splitting: the converter still sees 122
    pages in one go, and whatever reads the markdown still gets one enormous
    file instead of the chapter it asked for.

    The trigger is deliberately shape, not vocabulary: a span both long in
    absolute pages and large as a share of the book, which visibly contains
    several numbered headings of its own. Nothing here recognises a title.

    Headings are filtered to the commonest keyword found, so a run of "BOOK
    1..12" is not cut short by one stray "PART II" in a footnote.
    """
    out: list[Entry] = []
    for e in entries:
        span = e.end_page - e.start_page + 1
        if (e.status == "missing" or span < min_pages
                or span / max(doc.page_count, 1) < min_share):
            out.append(e)
            continue

        hits = structural_headings(doc, e.start_page, e.end_page)
        if len(hits) >= min_parts:
            counts: dict[str, int] = {}
            for _, text in hits:
                kw = text.split()[0].lower()
                counts[kw] = counts.get(kw, 0) + 1
            kw = max(counts, key=lambda k: (counts[k], k))
            hits = [h for h in hits if h[1].split()[0].lower() == kw]
        if len(hits) < min_parts:
            out.append(e)
            continue

        # Anything before the first division belongs to the parent, not to the
        # first child: a translator's note on the opening page is not Book 1.
        if hits[0][0] > e.start_page:
            head = replace(e, end_page=hits[0][0] - 1)
            out.append(head)

        for i, (pg, text) in enumerate(hits):
            end = hits[i + 1][0] - 1 if i + 1 < len(hits) else e.end_page
            out.append(replace(
                e,
                title="%s: %s" % (e.title, text),
                printed_page=None,
                start_page=pg,
                end_page=end,
                method="subdivided",
                heading_seen=text,
                part=e.title,
            ))

    for i, e in enumerate(out, 1):
        e.index = i
    return out


def cover_front_matter(entries: list[Entry]) -> list[Entry]:
    """Give the pages before the first chapter a chapter of their own.

    Ranges were only ever closed at one end. The last entry runs to the last
    page of the PDF, but a table of contents begins at the first thing it
    lists, and the cover, the title page, the copyright page and the printed
    contents itself are not things it lists. Those pages therefore belonged
    to no chapter, stage 2 never wrote them into a part, and the converted
    book began at its preface with nothing to say why.

    Four pages of MacKay, one of most trade books. Cheap to convert and the
    only place the title, the author and the edition are printed.
    """
    usable = [e for e in entries if e.status != "missing"]
    if not usable:
        return entries

    first = min(e.start_page for e in usable)
    if first <= 1:
        return entries

    front = Entry(0, "Front Matter", None, 1, first - 1,
                  "front-matter/implied", 1.0, "", "", "verified")
    out = [front, *entries]
    for i, e in enumerate(out):
        e.index = i + 1
    return out


def build(pdf_path, out_path=None, force_printed_toc: bool = False,
          subdivide: bool = True) -> dict:
    pdf_path = Path(pdf_path)
    doc = fitz.open(pdf_path)
    bookmarks = doc.get_toc()
    rejected = ""
    if bookmarks and not force_printed_toc:
        entries, source = from_bookmarks(doc), "bookmarks"
        q = partition_quality(entries, doc.page_count)
        if not q["usable"]:
            # The bookmarks exist but do not describe chapters. Try the printed
            # contents and keep whichever splits the book better; the bookmarks
            # are only preferred when they are worth preferring.
            printed = from_printed_toc(doc)
            qp = partition_quality(printed, doc.page_count)
            # Not "usable or nothing": when neither source is clean, the one
            # that finds more chapters is still the better of the two, and
            # falling back to a stub outline because the alternative was also
            # imperfect is how a 640-page book ends up as one chapter.
            if qp["usable"] or qp["chapters"] > q["chapters"]:
                rejected = "bookmarks rejected: " + q["why"]
                entries, source = printed, "printed-toc"
    else:
        entries, source = from_printed_toc(doc), "printed-toc"

    if subdivide:
        before = len(entries)
        entries = subdivide_oversized(doc, entries)
        if len(entries) != before:
            source += " + subdivided"

    # After the choice between bookmarks and printed contents, and after
    # subdividing: the front matter is not evidence about which outline is
    # better, so it must not be able to influence that decision.
    entries = cover_front_matter(entries)

    result = {
        "pdf": str(pdf_path),
        "page_count": doc.page_count,
        "outline_source": source + ((" (%s)" % rejected) if rejected else ""),
        "bookmark_count": len(bookmarks),
        "partition": partition_quality(entries, doc.page_count),
        "chapters": [asdict(e) for e in entries],
    }
    if out_path:
        Path(out_path).parent.mkdir(parents=True, exist_ok=True)
        Path(out_path).write_text(json.dumps(result, indent=2, ensure_ascii=False),
                                  encoding="utf-8")
    return result


def report(result: dict, threshold: float = 0.6) -> str:
    lines = ["%s: %d chapters over %d pages" % (result["outline_source"],
                                                len(result["chapters"]), result["page_count"])]
    for c in result["chapters"]:
        flag = {"verified": " ", "estimated": "~", "missing": "x"}.get(c.get("status", ""), "?")
        lines.append("%s%3d. p%4d-%-4d (%3dpp) conf=%.2f  %-52s | %s"
                     % (flag, c["index"], c["start_page"], c["end_page"],
                        c["end_page"] - c["start_page"] + 1, c["confidence"],
                        c["title"][:52], c["heading_seen"][:44]))
    low = sum(1 for c in result["chapters"] if c["confidence"] < threshold)
    lines.append("%d/%d entries below confidence %.2f" % (low, len(result["chapters"]), threshold))
    return "\n".join(lines)


if __name__ == "__main__":
    import argparse

    ap = argparse.ArgumentParser(description="Build a chapter outline from a book PDF.")
    ap.add_argument("pdf")
    ap.add_argument("-o", "--out", default=None)
    ap.add_argument("--force-printed-toc", action="store_true",
                    help="Ignore embedded bookmarks and parse the printed contents.")
    a = ap.parse_args()
    print(report(build(a.pdf, a.out, a.force_printed_toc)))
