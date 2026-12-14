"""Local assembly, end to end, from real MinerU output.

The fixture is one chapter of a real conversion, staged here the way a page
batch arrives: a directory named for its page range, holding the block list
and the figures MinerU extracted. Nothing in this file needs a GPU, which is
the property the rearrangement exists to get.
"""
import json
import re
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "pipeline"))

from pipeline.pageassemble import (assemble_pages, assign, collect,  # noqa: E402
                                   part_dirs, relink)

FIXTURE = ROOT / "tests/fixtures/mineru-vlm-chapter"
STEM = "020_chapter-viii-typographical-number-theory"
FIRST, LAST = 204, 230          # the printed folios the fixture covers
PART = "p0204-0230"

# A real book's conversion, kept as a fixture where that book may be kept; a public copy leaves it out.
if not FIXTURE.is_dir():
    print("skipped: the MinerU fixture (one chapter of a real book) is not in this copy")
    sys.exit(0)

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


def stage(root: Path) -> Path:
    """Lay the fixture out as a converted page batch."""
    part = root / "raw" / PART / "vlm"
    part.mkdir(parents=True)
    shutil.copy(FIXTURE / (STEM + "_content_list.json"),
                part / (PART + "_content_list.json"))
    src_images = FIXTURE / "images"
    if src_images.is_dir():
        shutil.copytree(src_images, part / "images")
    return root / "raw"


print("\n-- handing pages to chapters")


class P:
    def __init__(self, n):
        self.number = n


chs = [{"index": 1, "title": "One", "start_page": 1, "end_page": 2},
       {"index": 2, "title": "Two", "start_page": 3, "end_page": 4}]
rows = assign([P(1), P(2), P(3), P(4)], chs)
check("each page goes to the chapter whose range holds it",
      [[p.number for p in r["pages"]] for r in rows] == [[1, 2], [3, 4]],
      [[p.number for p in r["pages"]] for r in rows])

rows = assign([P(9)], chs)
check("a page past every range stays with the last chapter that starts before it",
      [p.number for p in rows[1]["pages"]] == [9],
      [[p.number for p in r["pages"]] for r in rows])

rows = assign([P(1), P(2)], chs)
check("a chapter the converter produced nothing for is kept, empty",
      rows[1]["pages"] == [])

rows = assign([P(5)], [{"index": 1, "title": "x", "start_page": 10, "end_page": 20}])
check("a page before the first chapter is still not dropped",
      len(rows[0]["pages"]) == 1, rows)

print("\n-- figure links")
# Angle-bracketed, because a book directory is named after its PDF and those
# names have spaces. A markdown URL ends at its first space, so the plain
# form stopped being an image link at all and lost a 541-page book every one
# of its 330 figures, silently.
check("a part's figures are addressed under the book",
      relink("![](images/ab.jpg)", "MacKay", "p0001-0025")
      == "![](<MacKay/p0001-0025_images/ab.jpg>)",
      relink("![](images/ab.jpg)", "MacKay", "p0001-0025"))
check("a dot-slash path too",
      relink("![](./images/ab.jpg)", "B", "p1") == "![](<B/p1_images/ab.jpg>)")
check("a name with spaces is bracketed so the url does not end early",
      relink("![](images/a.jpg)", "Deep Learning 02 09", "p1")
      == "![](<Deep Learning 02 09/p1_images/a.jpg>)",
      relink("![](images/a.jpg)", "Deep Learning 02 09", "p1"))
check("an already-absolute link is left alone",
      relink("![](http://x/y.jpg)", "B", "p1") == "![](http://x/y.jpg)")

tmp = Path(tempfile.mkdtemp())
try:
    raw = stage(tmp)

    print("\n-- reading the raw output")
    check("the part is found by its name", [d.name for d in part_dirs(raw)] == [PART],
          [d.name for d in part_dirs(raw)])
    pages, stats = collect(raw)
    check("every page of the part is read", len(pages) == 27, len(pages))
    check("numbered absolutely from the part's name",
          [p.number for p in pages] == list(range(FIRST, LAST + 1)),
          [p.number for p in pages][:4])
    check("one part counted", stats["parts"] == 1 and not stats["skipped"], stats)

    print("\n-- assembling the book")
    outline = {"pdf": "/somewhere/Godel Escher Bach.pdf", "page_count": LAST,
               "chapters": [
                   {"index": 1, "title": "Typographical Number Theory",
                    "start_page": FIRST, "end_page": 215},
                   {"index": 2, "title": "The Second Half",
                    "start_page": 216, "end_page": LAST}]}
    out = tmp / "GEB" / "book.md"
    info = assemble_pages(raw, outline, out, "GEB")
    book = out.read_text(encoding="utf-8")

    check("book.md was written", out.exists() and len(book) > 20_000, len(book))
    check("it reports the pages it stitched", info["pages"] == 27, info["pages"])
    check("and both chapters", info["chapters"] == 2 and not info["empty_chapters"], info)

    print("\n-- the page index, beside the book rather than inside it")
    # Inside it would cost 640 comment lines, which the chunker counts as
    # prose. Teaching it to skip them moves MacKay from 215 spans to 213,
    # and that chunker is pinned against the Rust one.
    check("book.md carries no page markers", "ke:page" not in book)
    idx = json.loads((out.parent / "page_index.json").read_text(encoding="utf-8"))
    marks = idx["pages"]
    check("one entry per page, none lost",
          [m["n"] for m in marks] == list(range(FIRST, LAST + 1)),
          [m["n"] for m in marks][:5])
    check("the printed folio rides along",
          marks[0]["printed"] == "204" and marks[-1]["printed"] == "230",
          (marks[0], marks[-1]))
    check("each entry says which chapter it fell in",
          marks[0]["chapter"] == 1 and marks[-1]["chapter"] == 2,
          (marks[0]["chapter"], marks[-1]["chapter"]))

    print("\n-- and its line numbers are usable")
    lines = book.split("\n")
    check("the guard matches the file it describes",
          idx["book_lines"] == len(lines) - 1
          and idx["book_bytes"] == len(book.encode("utf-8")),
          (idx["book_lines"], len(lines) - 1, idx["book_bytes"]))
    check("every range is inside the file and non-empty",
          all(1 <= m["line"] <= m["end_line"] <= idx["book_lines"] for m in marks),
          [m for m in marks if not (1 <= m["line"] <= m["end_line"])][:2])
    check("the ranges are in order and do not overlap",
          all(a["end_line"] < b["line"] for a, b in zip(marks, marks[1:])))
    check("a page's first line really is where its content starts",
          lines[marks[0]["line"] - 1].strip() == "## CHAPTER VIII",
          repr(lines[marks[0]["line"] - 1][:60]))
    check("and the prose of that page is inside its range",
          any("THREE EXAMPLES" in l
              for l in lines[marks[0]["line"] - 1:marks[0]["end_line"]]),
          lines[marks[0]["line"] - 1:marks[0]["end_line"]][:2])
    check("and no range starts on a blank line",
          all(lines[m["line"] - 1].strip() for m in marks))

    chapter_marks = re.findall(r"<!-- ke:chapter (\{.*?\}) -->", book)
    check("chapter markers stay in the book, as before",
          len(chapter_marks) == 2, chapter_marks)
    check("carrying the printed page range",
          json.loads(chapter_marks[0])["pages"] == "204-215", chapter_marks[0])

    print("\n-- the shape of the stitched book")
    h1 = [l for l in book.splitlines() if re.match(r"^# ", l)]
    check("only the chapter titles are top-level headings",
          h1 == ["# Typographical Number Theory", "# The Second Half"], h1)
    check("the converter's own headings became sub-headings",
          sum(1 for l in book.splitlines() if l.startswith("## ")) > 10,
          sum(1 for l in book.splitlines() if l.startswith("## ")))
    check("frontmatter records the page count",
          re.search(r"^pages: 27$", book, re.M) is not None)
    check("and a word count that is not zero",
          info["words"] > 5_000, info["words"])

    print("\n-- figures")
    img_dir = out.parent / (PART + "_images")
    check("figures were copied beside the book",
          img_dir.is_dir() and any(img_dir.iterdir()), str(img_dir))
    check("as many as the part had", stats["parts"] == 1 and info["images"] > 0, info["images"])
    links = [l.strip("<>") for l in re.findall(r"!\[\]\(([^)]*)\)", book)]
    check("every figure link points under the book directory",
          all(l.startswith("GEB/" + PART + "_images/") for l in links),
          [l for l in links if not l.startswith("GEB/")][:3])
    check("and every link resolves to a file that exists",
          all((out.parent.parent / l).exists() for l in links),
          [l for l in links if not (out.parent.parent / l).exists()][:3])

    print("\n-- re-running costs nothing and changes nothing")
    again = assemble_pages(raw, outline, out, "GEB")
    check("a second pass is identical",
          out.read_text(encoding="utf-8") == book and again["pages"] == info["pages"])
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
