"""Splitting an entry that is really a container of chapters.

Meditations is the case that prompted it: the PDF's bookmarks name the whole
inner work "MEDITATIONS" as one 122-page entry, which passes every quality
check -- fourteen chapters, none over half the book -- while leaving the actual
text as a single file and handing the converter 122 pages at once.

The trigger has to be shape rather than vocabulary, or it is a hack for one
book. These tests pin that: a long span containing repeated numbered headings
splits, and a long span without them does not.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from pipeline.outline import (Entry, structural_headings,  # noqa: E402
                              subdivide_oversized)


class FakePage:
    def __init__(self, text):
        self._text = text

    def get_text(self):
        return self._text


class FakeDoc:
    """Enough of a PyMuPDF document for the page-text scan, and no more."""

    def __init__(self, pages):
        self._pages = [FakePage(t) for t in pages]
        self.page_count = len(pages)

    def __getitem__(self, i):
        return self._pages[i]


def entry(start, end, title="WORK", **kw):
    return Entry(index=1, title=title, printed_page=None, start_page=start,
                 end_page=end, method="bookmark", confidence=1.0, **kw)


def book_doc(total=200, first=10, every=15, n=12, keyword="BOOK"):
    """A document with `n` numbered divisions inside one long stretch."""
    pages = ["body text\npage filler"] * total
    for k in range(n):
        pages[first - 1 + k * every] = "%s %d\nsome opening line" % (keyword, k + 1)
    return FakeDoc(pages)


def test_standalone_heading_is_found():
    doc = FakeDoc(["intro", "BOOK 3\nand then", "more"])
    assert structural_headings(doc, 1, 3) == [(2, "BOOK 3")]


def test_a_heading_inside_a_sentence_is_not_a_division():
    doc = FakeDoc(["as he says in Book 7 the soul is", "plain text"])
    assert structural_headings(doc, 1, 2) == []


def test_roman_and_arabic_both_count():
    doc = FakeDoc(["PART IV", "CHAPTER 12", "SECTION xi"])
    got = [t for _, t in structural_headings(doc, 1, 3)]
    assert got == ["PART IV", "CHAPTER 12", "SECTION xi"]


def test_a_container_entry_becomes_one_entry_per_division():
    doc = book_doc()
    out = subdivide_oversized(doc, [entry(10, 190)])
    assert len(out) == 12
    assert out[0].title == "WORK: BOOK 1"
    assert out[-1].title == "WORK: BOOK 12"
    assert out[0].start_page == 10
    assert out[-1].end_page == 190


def test_divisions_tile_the_parent_range_without_gaps():
    doc = book_doc()
    out = subdivide_oversized(doc, [entry(10, 190)])
    for a, b in zip(out, out[1:]):
        assert b.start_page == a.end_page + 1


def test_indices_are_renumbered_across_the_whole_outline():
    doc = book_doc()
    entries = [entry(1, 9, "Preface"), entry(10, 190), entry(191, 200, "Index")]
    out = subdivide_oversized(doc, entries)
    assert [e.index for e in out] == list(range(1, len(out) + 1))


def test_material_before_the_first_division_stays_with_the_parent():
    # The divisions start at page 20, but the entry starts at 10.
    doc = book_doc(first=20)
    out = subdivide_oversized(doc, [entry(10, 190)])
    assert out[0].title == "WORK" and out[0].start_page == 10
    assert out[0].end_page == 19
    assert out[1].title == "WORK: BOOK 1" and out[1].start_page == 20


def test_a_short_entry_is_left_alone_however_many_headings_it_has():
    doc = book_doc(total=200, first=1, every=2, n=12)
    out = subdivide_oversized(doc, [entry(1, 25)])   # 25 pages < min_pages
    assert len(out) == 1 and out[0].method == "bookmark"


def test_a_small_share_of_a_big_book_is_left_alone():
    doc = book_doc(total=2000, first=10, every=4, n=12)
    out = subdivide_oversized(doc, [entry(10, 60)])   # 51 pages of 2000
    assert len(out) == 1


def test_a_long_entry_with_no_divisions_is_left_alone():
    doc = FakeDoc(["just prose"] * 200)
    out = subdivide_oversized(doc, [entry(10, 190)])
    assert len(out) == 1


def test_too_few_divisions_is_left_alone():
    doc = book_doc(n=2)
    out = subdivide_oversized(doc, [entry(10, 190)])
    assert len(out) == 1


def test_the_commonest_keyword_wins_so_one_stray_does_not_split_the_run():
    doc = book_doc(n=12)
    # A single stray PART line in the middle must not become a division.
    doc._pages[100] = FakePage("PART II\nfootnote")
    out = subdivide_oversized(doc, [entry(10, 190)])
    assert len(out) == 12
    assert all("BOOK" in e.title for e in out)


def test_a_missing_entry_is_never_subdivided():
    doc = book_doc()
    out = subdivide_oversized(doc, [entry(10, 190, status="missing")])
    assert len(out) == 1


def test_provenance_is_recorded():
    doc = book_doc()
    out = subdivide_oversized(doc, [entry(10, 190)])
    assert all(e.method == "subdivided" for e in out)
    assert all(e.part == "WORK" for e in out)
    assert out[3].heading_seen == "BOOK 4"
    # A printed page number inherited from the parent would be wrong for a child.
    assert all(e.printed_page is None for e in out)
