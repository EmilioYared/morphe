"""A paper's intake: bounding the argument, and parsing what is not it.

Every case here is one that actually broke while building the stage against
a real ICLR paper, and each is a property of papers rather than of that one:

  * `REPRODUCIBILITY STATEMENT` stopped matching because an optional,
    unanchored section-label pattern ate its leading `R`;
  * citation density put the back matter on page 4 of 24, because a
    related-work section is dense with years too;
  * `A` and `APPENDIX` arrive as separate lines, since the section number
    and its title are separate text spans;
  * three back-matter headings shared one page, and a page is the smallest
    thing the conversion can address;
  * reading the bibliography's words found 18 entries where reading its
    hanging indent found 65;
  * anchoring a reference's title on its year reported `ISSN 0364-0213` as
    the title of a paper.

The fixture is built here rather than committed: a PDF is the input, and a
synthetic one states exactly which property each test depends on.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))

import pymupdf  # noqa: E402

import cite  # noqa: E402
import paper  # noqa: E402
from partition import chapter_role  # noqa: E402

MARGIN, INDENT = 108.0, 118.0


def _page(doc, lines):
    """One page: (x, text) pairs, laid out top down."""
    page = doc.new_page()
    y = 90.0
    for x, text in lines:
        page.insert_text((x, y), text, fontsize=10)
        y += 16.0
    return page


def build_pdf(path: Path) -> Path:
    doc = pymupdf.open()
    _page(doc, [(MARGIN, "Published as a conference paper at ICLR 2023"),
                (MARGIN, "A SHORT TITLE ABOUT SELF-CONSISTENCY"),
                (MARGIN, "IN LANGUAGE MODELS"),
                (MARGIN, "Xuezhi Wang"),
                (MARGIN, "Jason Wei"),
                (MARGIN, "ABSTRACT"),
                (MARGIN, "We study a decoding strategy and report gains."),
                (MARGIN, "1 INTRODUCTION"),
                (MARGIN, "Chain of thought prompting works well.")])
    _page(doc, [(MARGIN, "Published as a conference paper at ICLR 2023"),
                (MARGIN, "2 METHOD"),
                (MARGIN, "We sample many paths and take the majority, 2021."),
                (MARGIN, "Prior work (Brown et al., 2020) differs, 2019.")])
    _page(doc, [(MARGIN, "Published as a conference paper at ICLR 2023"),
                (MARGIN, "REPRODUCIBILITY STATEMENT"),
                (MARGIN, "Everything needed to reproduce is described."),
                (MARGIN, "ETHICS STATEMENT"),
                (MARGIN, "No human subjects were involved."),
                (MARGIN, "REFERENCES"),
                (MARGIN, "David H. Ackley, Geoffrey E. Hinton, and Terrence Sejnowski."),
                (INDENT, "A learning algorithm for boltzmann machines."),
                (INDENT, "Cognitive Science, 9(1):147-169, 1985. ISSN 0364-0213."),
                (MARGIN, "Tom Brown, Benjamin Mann, and Nick Ryder. Language models"),
                (INDENT, "are few-shot learners. In NeurIPS, 2020.")])
    _page(doc, [(MARGIN, "Published as a conference paper at ICLR 2023"),
                (MARGIN, "A"),
                (MARGIN, "APPENDIX"),
                (MARGIN, "A.1 FULL SETS OF PROMPTS"),
                (MARGIN, "Prompt text, verbatim.")])
    doc.set_toc([[1, "1 Introduction", 1], [1, "2 Method", 2]])
    doc.save(str(path))
    doc.close()
    return path


PDF = build_pdf(Path(__file__).parent / "fixtures" / "synthetic-paper.pdf")
OUT = paper.build(PDF)
CHAPTERS = OUT["chapters"]
BY_TITLE = {c["title"]: c for c in CHAPTERS}


# ----------------------------------------------------- finding the back matter

def test_a_label_is_only_stripped_when_it_is_a_label():
    """The `R` of REPRODUCIBILITY is not a section number."""
    assert paper._SECTION_LABEL.sub("", "REPRODUCIBILITY STATEMENT") == "REPRODUCIBILITY STATEMENT"
    assert paper._SECTION_LABEL.sub("", "A Appendix") == "Appendix"
    assert paper._SECTION_LABEL.sub("", "A.2 Details") == "Details"


def test_back_matter_is_found_by_the_printed_heading():
    assert OUT["back_matter"]["starts"] == 3
    assert OUT["back_matter"]["found_by"] == "reproducibility statement"


def test_a_heading_alone_on_a_line_is_still_a_heading():
    """`A` and `APPENDIX` are separate spans, so `APPENDIX` stands alone."""
    doc = pymupdf.open(str(PDF))
    assert "appendix" in paper.headings_on(doc, 3)


def test_the_last_heading_on_a_page_owns_the_run():
    """Three headings share page 3; References is the one that carries on."""
    doc = pymupdf.open(str(PDF))
    assert paper.headings_on(doc, 2) == [
        "reproducibility statement", "ethics statement", "references"]
    assert BY_TITLE["References"]["start_page"] == 3


def test_density_cannot_overrule_a_printed_heading():
    """Page 2 is thick with years and is still body."""
    doc = pymupdf.open(str(PDF))
    assert paper.reference_density(doc, 1) > 0
    assert BY_TITLE["2 Method"]["start_page"] == 2


# ------------------------------------------------------- clipping the body

def test_no_body_section_runs_into_the_back_matter():
    """The bug this stage exists for: a one-page conclusion reporting six
    pages of bibliography."""
    for c in CHAPTERS:
        if c["method"] == "bookmarks":
            assert c["end_page"] < OUT["back_matter"]["starts"]


def test_the_body_is_exactly_the_numbered_sections():
    assert [c["title"] for c in CHAPTERS if c["method"] == "bookmarks"] == [
        "1 Introduction", "2 Method"]


def test_back_matter_gets_a_chapter_of_its_own():
    assert "References" in BY_TITLE and "Appendix" in BY_TITLE
    assert BY_TITLE["Appendix"]["end_page"] == OUT["page_count"]


def test_the_names_are_the_interface():
    """No paper-specific role logic: the partitioner's own vocabulary
    classifies these because they are named what the paper printed."""
    for title in ("References", "Appendix"):
        assert chapter_role(title, 2000, 6, 7) == "back"
    for title in ("1 Introduction", "2 Method"):
        assert chapter_role(title, 2000, 1, 7) == "body"


def test_argument_sections_are_never_back_matter():
    """Some venues mandate a Limitations section; it is the honest part."""
    for title in ("Limitations", "Discussion", "Conclusion", "Related work"):
        assert chapter_role(title, 2000, 4, 7) == "body"


# ------------------------------------------------------------- the metadata

def test_the_title_survives_running_over_two_lines():
    assert OUT["meta"]["title"] == "A SHORT TITLE ABOUT SELF-CONSISTENCY IN LANGUAGE MODELS"


def test_the_second_title_line_is_not_an_author():
    assert OUT["meta"]["first_author"] == "Xuezhi Wang"
    assert "IN LANGUAGE MODELS" not in OUT["meta"]["authors"]


def test_the_abstract_is_recorded():
    assert "decoding strategy" in OUT["meta"]["abstract"]


# ------------------------------------------------------------ the references

REFS = cite.references(PDF, OUT)


def test_the_bibliography_is_split_on_its_indent():
    assert len(REFS) == 2


def test_the_running_header_is_not_an_entry():
    assert not any("conference paper at" in r["raw"] for r in REFS)


def test_a_title_is_not_anchored_on_the_year():
    """Year-at-the-end styles reported the ISSN as the title."""
    first = REFS[0]
    assert first["title"] == "A learning algorithm for boltzmann machines"
    assert first["year"] == "1985"
    assert first["first_author"] == "David H. Ackley"


def test_an_entry_opening_with_a_given_name_still_parses():
    assert REFS[1]["first_author"] == "Tom Brown"
    assert "few-shot learners" in REFS[1]["title"]


# -------------------------------------------------------------- the linking

def test_rarity_corroborates_a_citation_not_length():
    strong, weak = cite.distinctive("SELF-CONSISTENCY IMPROVES REASONING IN LANGUAGE MODELS")
    assert "self-consistency" in strong
    assert "language" in weak and "reasoning" in weak


def test_a_short_key_cannot_match_a_whole_book():
    """`pp` occurs inside `...buildingapplications...`."""
    held = [{"slug": "b", "kind": "book",
             "title": "AI Engineering Building Applications with Foundation Models",
             "book_md": None}]
    assert cite.link_out([{"title": "pp"}], held) == []


def test_a_real_title_still_links():
    held = [{"slug": "b", "kind": "book",
             "title": "AI Engineering Building Applications with Foundation Models",
             "book_md": None}]
    hit = cite.link_out(
        [{"title": "AI Engineering: Building Applications with Foundation Models"}], held)
    assert hit and hit[0]["slug"] == "b"
