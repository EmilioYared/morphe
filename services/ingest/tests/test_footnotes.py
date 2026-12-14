"""A footnote is content, and it survives the trip into `book.md`.

`page_footnote` sat in `pagebook.FURNITURE` alongside the running head, the
running foot and the printed folio. Those three repeat on every page and are
part of no sentence. A footnote is none of that: written once, for one page,
and frequently the densest line on it -- the term's other name, the claim's
source, the caveat that qualifies the paragraph above.

It cost the AI Engineering conversion 249 blocks and 8,175 words, about 5% of
the book, and nothing in the output marked the loss. The text was never
missing from the pipeline: MinerU typed it correctly and shipped it in
`_content_list.json`. It was read, recognised and thrown away locally.

The fixture is a real excerpt -- three pages of MinerU's own output for pages
326-350 of that book, carrying a page with no footnotes, one with two, and one
with four.

MinerU's own markdown discards footnotes too, so `test_pagebook`'s parity
check cannot cover this type; its fixture happens to contain none. That is why
these live in a file of their own.
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from pipeline.pagebook import FURNITURE, read_part  # noqa: E402

FIXTURE = (Path(__file__).parent / "fixtures" / "mineru-vlm-footnotes"
           / "p0326-0350_content_list.json")
FIRST_PAGE = 326

# An excerpt of a real book, kept where that book may be kept; a public copy leaves it out.
if not FIXTURE.is_file():
    try:
        import pytest
    except ImportError:
        print("skipped: the footnotes fixture (pages of a real book) is not in this copy")
        sys.exit(0)
    pytest.skip("the footnotes fixture (pages of a real book) is not in this copy", allow_module_level=True)

BLOCKS = json.loads(FIXTURE.read_text(encoding="utf-8"))
PAGES = {p.number: p for p in read_part(BLOCKS, first_page=FIRST_PAGE)}

# page_idx 0, 2 and 24 of the part -> absolute pages 326, 328 and 350.
PLAIN, TWO, FOUR = 326, 328, 350


def test_the_fixture_is_what_it_claims():
    assert sorted(PAGES) == [PLAIN, TWO, FOUR]
    kinds = [b.get("type") for b in BLOCKS]
    assert kinds.count("page_footnote") == 6
    assert "footer" in kinds and "page_number" in kinds


def test_a_footnote_reaches_the_page():
    assert "natural language inference" not in PAGES[FOUR].markdown  # other book
    assert "BFloat16" in PAGES[FOUR].markdown


def test_every_footnote_reaches_the_page():
    want = [b["text"].strip() for b in BLOCKS
            if b.get("type") == "page_footnote" and b["page_idx"] == 24]
    assert len(want) == 4
    md = PAGES[FOUR].markdown
    assert all(t[:40] in md for t in want)


def test_they_land_at_the_foot_of_the_page():
    """The whole of the decision: footnotes trail the prose, as printed."""
    chunks = PAGES[FOUR].chunks
    notes = [b["text"].strip() for b in BLOCKS
             if b.get("type") == "page_footnote" and b["page_idx"] == 24]
    assert chunks[-len(notes):] == notes


def test_they_keep_their_printed_order():
    notes = [c for c in PAGES[FOUR].chunks if c.startswith(("11 ", "12 ", "13 ", "14 "))]
    assert [c.split()[0] for c in notes] == ["11", "12", "13", "14"]


def test_a_page_with_two_footnotes_keeps_both():
    want = [b["text"].strip() for b in BLOCKS
            if b.get("type") == "page_footnote" and b["page_idx"] == 2]
    assert len(want) == 2
    assert PAGES[TWO].chunks[-2:] == want


def test_a_page_with_no_footnotes_is_unaffected():
    assert PAGES[PLAIN].markdown
    assert not any(b.get("type") == "page_footnote"
                   for b in BLOCKS if b["page_idx"] == 0)


def test_real_furniture_is_still_dropped():
    """The fix must not readmit the running foot or the folio with it."""
    assert FURNITURE == frozenset({"page_number", "footer", "header"})
    for page in PAGES.values():
        assert "Chapter 7: Finetuning" not in page.markdown


def test_the_folio_is_still_recovered_as_a_label():
    assert PAGES[PLAIN].printed == "302"
    assert PAGES[FOUR].printed == "326"


def test_a_footnote_is_counted_as_a_block():
    """A page's block count is what the proof desk shows; a kept footnote
    must be visible there rather than arriving uncounted."""
    on_page = sum(1 for b in BLOCKS
                  if b["page_idx"] == 24 and b.get("type") not in FURNITURE)
    assert PAGES[FOUR].blocks == on_page
