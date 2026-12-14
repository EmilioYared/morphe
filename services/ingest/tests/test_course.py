"""A course's order: read from the names when it is there, asked for when it is not."""

import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from pipeline.course import (  # noqa: E402
    _body, _refigure, load, part_dir, propose, read, register, stitch,
)

ok = fails = 0


def check(name, cond, detail=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % name)
    else:
        fails += 1
        print("  FAIL %s%s" % (name, ("\n       " + str(detail)[:400]) if detail else ""))


# The folder this was built against, verbatim -- three separator styles and
# one lecture split in two.
REAL = [
    "Lecture 00-Introduction.pdf",
    "Lecture 01-Introduction to Machine Learning.pdf",
    "Lecture 02 - Neural Networks_part1_Introduction.pdf",
    "Lecture 02 - Neural Networks_part2_Perceptron.pdf",
    "Lecture 03 - MLP.pdf",
    "Lecture 04 - Cost and Optimization.pdf",
    "Lecture 05 - Transfer Learning.pdf",
    "Lecture 06 - CNN.pdf",
    "Lecture 07-RNN.pdf",
]

print("\n-- one filename at a time")

r = read(Path("Lecture 02 - Neural Networks_part1_Introduction.pdf"))
check("the lecture number is read through a spaced hyphen", r["lecture"] == 2, r)
# `\b` does not match between `1` and `_`, nor between `_` and `part`,
# because an underscore is a word character. Both ends cost a part number
# and left "part1 Introduction" in the chapter title.
check("the part number survives an underscore on both sides", r["part"] == 1, r)
check("the chapter title stops before the part", r["title"] == "Neural Networks", r)
check("and the part keeps its own subject", r["part_title"] == "Introduction", r)

check("a hyphen with no space still separates",
      read(Path("Lecture 07-RNN.pdf"))["title"] == "RNN")
check("lecture zero is a number, not a missing one",
      read(Path("Lecture 00-Introduction.pdf"))["lecture"] == 0)
check("an absent number is None, never a default of 1",
      read(Path("scan_final.pdf"))["lecture"] is None)

# `(?!\d)` closes the number so a date is not read as a lecture index.
check("a four-digit year is not a lecture number",
      read(Path("WhatsApp Image 2026-10-02.pdf"))["lecture"] is None,
      read(Path("WhatsApp Image 2026-10-02.pdf")))
# The letter-only lookbehind refuses `part` inside a longer word.
check("'part' inside another word is not a part marker",
      read(Path("Lecture 3 - Departments.pdf"))["part"] is None,
      read(Path("Lecture 3 - Departments.pdf")))
check("a trailing letter does not make a lecture number",
      read(Path("Model 3 results.pdf"))["lecture"] is None)

print("\n-- the whole folder")

p = propose(REAL)
check("every file is read", p["files"] == 9, p["files"])
check("nine files are eight lectures", len(p["lectures"]) == 8,
      [l["n"] for l in p["lectures"]])
check("the order is the lecture numbers", [l["n"] for l in p["lectures"]] == list(range(8)),
      [l["n"] for l in p["lectures"]])
check("the split lecture is one chapter of two parts",
      [len(l["parts"]) for l in p["lectures"]] == [1, 1, 2, 1, 1, 1, 1, 1],
      [len(l["parts"]) for l in p["lectures"]])
check("its parts are in part order",
      [x["part"] for x in p["lectures"][2]["parts"]] == [1, 2])
check("a fully read folder says so", p["inferred"] == "all", p["inferred"])
check("and nothing is left unplaced", p["unplaced"] == [])
check("no file is lost or duplicated",
      sorted(Path(x["pdf"]).name for l in p["lectures"] for x in l["parts"]) == sorted(REAL))

print("\n-- when the names do not say")

none = propose(["scan_final.pdf", "handout.pdf", "intro slides.pdf"])
check("a folder with no numbers is marked, not guessed",
      none["inferred"] == "none", none["inferred"])
check("the given order is kept as the proposal",
      [l["parts"][0]["pdf"] for l in none["lectures"]]
      == ["scan_final.pdf", "handout.pdf", "intro slides.pdf"])
check("the note says it is the caller's order, not the names'",
      "the order you gave" in none["note"], none["note"])
check("and every file is still accounted for", none["files"] == 3)

# The common real folder: numbered lectures plus a syllabus. Falling back to
# alphabetical over that one file would throw away every number.
part = propose(REAL + ["Course Syllabus.pdf"])
check("one unnumbered file does not discard the numbered ones",
      part["inferred"] == "partial", part["inferred"])
check("the numbered files keep their read order",
      [l["n"] for l in part["lectures"]] == list(range(8)))
check("the unnumbered one comes back unplaced rather than appended",
      [Path(r["pdf"]).name for r in part["unplaced"]] == ["Course Syllabus.pdf"],
      part["unplaced"])
check("the count does not claim every file landed in a lecture",
      "9 of 10 files" in part["note"], part["note"])
check("and it reads as one file, not 1 files",
      "1 file carries" in part["note"] and "it goes" in part["note"], part["note"])

two = propose(REAL + ["Course Syllabus.pdf", "Exam Review.pdf"])
check("two unplaced files read as plural",
      "2 files carry" in two["note"] and "they go" in two["note"], two["note"])

check("an empty folder is not an error", propose([])["files"] == 0)

print("\n-- the registration")

with tempfile.TemporaryDirectory() as td:
    rec = register(td, "Deep Learning", propose(REAL)["lectures"])
    check("it is written as a course", rec["kind"] == "course")
    check("the lectures are renumbered from one, contiguously",
          [l["n"] for l in rec["lectures"]] == list(range(1, 9)),
          [l["n"] for l in rec["lectures"]])
    check("the file count is every part, not every lecture", rec["files"] == 9)
    check("a label is never empty",
          all(l["label"] for l in rec["lectures"]))
    check("it reads back from disk", load(td)["title"] == "Deep Learning")

    # The order is the one the desk recorded, not one re-read from names:
    # a person who overruled the filenames must not be quietly undone.
    shuffled = list(reversed(propose(REAL)["lectures"]))
    rec2 = register(td, "Deep Learning", shuffled)
    check("a hand-set order is stored as given",
          rec2["lectures"][0]["label"] == "RNN", rec2["lectures"][0])
    check("and survives a reload",
          load(td)["lectures"][0]["label"] == "RNN")
    check("the file on disk is valid JSON",
          isinstance(json.loads((Path(td) / "course.json").read_text(encoding="utf-8")), dict))

check("each part converts into its own directory",
      part_dir("/x", 2, 1) != part_dir("/x", 2, 2),
      (str(part_dir("/x", 2, 1)), str(part_dir("/x", 2, 2))))
check("and the directory sorts in reading order",
      part_dir("/x", 2, 1).name < part_dir("/x", 10, 1).name,
      (part_dir("/x", 2, 1).name, part_dir("/x", 10, 1).name))


# --- what stitching keeps -------------------------------------------------
#
# All three of these were real faults in a stitched course: every figure
# path resolved to nothing, every slide title was deleted, and no page index
# was written at all -- so the desk showed broken images, one wall of prose,
# and a PDF that would not follow.

PART = "\n".join([
    "---",
    'book: "01-01"',
    'title: "01-01"',
    "pages: 2",
    "chapters: 2",
    "---",
    "",
    "# Slide 1",
    "",
    '<!-- ke:chapter {"i": 1, "pages": "1-1", "n_pages": 1, "stem": "slide-1"} -->',
    "",
    "The opening claim.",
    "",
    "![](<01-01/p0001_images/a.jpg>)",
    "",
    "",
    "",
    "# Slide 2: Activation functions",
    "",
    '<!-- ke:chapter {"i": 2, "pages": "2-2", "n_pages": 1, "stem": "slide-2"} -->',
    "",
    "## A subheading of its own",
    "",
    "The second claim.",
    "",
]) + "\n"

body, amap = _body(PART, "MIAI504/parts/")
lines = body.split("\n")

check("a slide title survives stitching",
      "## Slide 2: Activation functions" in lines, lines[:6])
check("demoted, so the lecture keeps the only h1",
      not any(l.startswith("# ") for l in lines), lines)
check("a subheading the part already had is left alone",
      "## A subheading of its own" in lines)
check("the part's own chapter markers are gone",
      not any("ke:chapter" in l for l in lines))
check("prose is kept verbatim",
      "The opening claim." in lines and "The second claim." in lines)

check("a figure path gains the course and parts",
      "![](<MIAI504/parts/01-01/p0001_images/a.jpg>)" in lines,
      [l for l in lines if "![" in l])
check("an absolute or remote target is left alone",
      _refigure("![](https://x/y.png) ![](/abs.png)", "P/") ==
      "![](https://x/y.png) ![](/abs.png)",
      _refigure("![](https://x/y.png) ![](/abs.png)", "P/"))

# The map is the whole point: every line it claims to have moved must still
# hold the same text at its new home, or a page index rebased through it
# aims the viewer at the wrong prose.
src = PART.split("\n")
moved = [(a, b) for a, b in sorted(amap.items())]
check("the line map is complete",
      len(moved) == len([l for l in lines if l.strip()]), (len(moved), len(lines)))
check("and every mapped line still holds its own text",
      all(src[a - 1] == lines[b - 1] or src[a - 1].startswith("#") or "![" in src[a - 1]
          for a, b in moved),
      [(src[a - 1], lines[b - 1]) for a, b in moved if src[a - 1] != lines[b - 1]][:3])


# --- stitch writes an index the desk will trust ---------------------------

with tempfile.TemporaryDirectory() as td:
    root = Path(td)
    register(root, "Deep Learning", propose(["Lecture 00-Introduction.pdf"])["lectures"])
    d = part_dir(root, 1, 1)
    d.mkdir(parents=True, exist_ok=True)
    (d / "book.md").write_text(PART, encoding="utf-8", newline="")
    (d / "page_index.json").write_text(json.dumps({"pages": [
        {"n": 1, "printed": None, "line": 8, "end_line": 16},
        {"n": 2, "printed": None, "line": 18, "end_line": 24},
    ]}), encoding="utf-8")

    rep = stitch(root)
    book = (root / "book.md").read_text(encoding="utf-8")
    idx = json.loads((root / "page_index.json").read_text(encoding="utf-8"))

    check("an index is written beside the book", (root / "page_index.json").exists())
    check("with both pages of the part", len(idx["pages"]) == 2, idx["pages"])

    # `readPageIndex` rejects an index whose counts do not match the book it
    # sits beside, and a rejected index turns the paged view off silently.
    text = book
    check("its line count matches the book",
          idx["book_lines"] == len(text.split("\n")) - 1,
          (idx["book_lines"], len(text.split("\n")) - 1))
    check("its byte count matches the book",
          idx["book_bytes"] == len(text.encode("utf-8")),
          (idx["book_bytes"], len(text.encode("utf-8"))))
    check("the book is written with one-byte newlines",
          "\r\n" not in text)

    # The line numbers have to land on real prose, not past the end.
    bl = text.split("\n")
    check("every indexed line is inside the book",
          all(0 < p["line"] <= len(bl) and 0 < p["end_line"] <= len(bl)
              for p in idx["pages"]), (idx["pages"], len(bl)))
    # Containment is too weak a check: an index one line late still contains
    # the prose, and the page then opens on the blank after a heading --
    # which reads exactly like the converter having dropped the heading.
    first = idx["pages"][0]
    check("the first page opens on the exact line it came from",
          bl[first["line"] - 1] == "## Slide 1",
          (first["line"], bl[first["line"] - 1], bl[first["line"] - 2]))
    check("no page begins on a blank line",
          all(bl[q["line"] - 1].strip() for q in idx["pages"]),
          [(q["n"], q["line"], bl[q["line"] - 1]) for q in idx["pages"]
           if not bl[q["line"] - 1].strip()])
    check("and none ends on one",
          all(bl[q["end_line"] - 1].strip() for q in idx["pages"]),
          [(q["n"], q["end_line"], bl[q["end_line"] - 1]) for q in idx["pages"]
           if not bl[q["end_line"] - 1].strip()])

    check("the chapter marker carries a real span",
          '"pages": "1-2"' in book, [l for l in bl if "ke:chapter" in l])
    check("every figure in the book resolves on disk",
          all((root.parent / r.strip("<>")).parent == (d / "p0001_images")
              for r in __import__("re").findall(r"!\[[^\]]*\]\(([^)]*)\)", book)),
          __import__("re").findall(r"!\[[^\]]*\]\(([^)]*)\)", book))
    check("and the report says how much was indexed",
          rep["indexed"] == 2 and rep["unindexed"] == [], rep)


print("\n-- many PDFs, one Kaggle job: merged in order, then cut back into parts by page")
import fitz  # noqa: E402
from pipeline.course import merge_pdfs, split_merged, MERGED_DIR  # noqa: E402

with tempfile.TemporaryDirectory() as tmpd:
    tmp = Path(tmpd)
    pdfs = []
    for name, n in (("a.pdf", 2), ("b.pdf", 3), ("c.pdf", 1)):
        doc = fitz.open()
        for k in range(n):
            doc.new_page().insert_text((72, 72), "%s page %d" % (name, k + 1))
        doc.save(str(tmp / name))
        doc.close()
        pdfs.append(str(tmp / name))
    rec = register(tmp, "Three decks", [{"title": "Lecture %d" % (i + 1), "parts": [{"pdf": x}]} for i, x in enumerate(pdfs)])
    todo = [(lec, part) for lec in rec["lectures"] for part in lec["parts"]]
    merged_dir = tmp / "parts" / MERGED_DIR
    ranges = merge_pdfs(todo, merged_dir / "merged.pdf")
    check("the PDFs are merged in order, each part's pages recorded",
          [(r["first"], r["last"]) for r in ranges] == [(1, 2), (3, 5), (6, 6)], ranges)
    m = fitz.open(str(merged_dir / "merged.pdf"))
    check("and bookmarked by lecture, so the kernel can split by chapter",
          m.page_count == 6 and [t[1:] for t in m.get_toc()] == [["Lecture 1", 1], ["Lecture 2", 3], ["Lecture 3", 6]], m.get_toc())
    m.close()
    # What the merged conversion would leave: a book.md and the page index over it.
    lines = ['---', 'book: "_merged"', 'pages: 6', '---', '', '# Lecture 1', '',
             'Alpha one.', '![](<_merged/p0001-0006_images/x.jpg>)', 'Alpha two.',
             '# Lecture 2', 'Beta one.', 'Beta two.', 'Beta three.', '# Lecture 3', 'Gamma one.']
    (merged_dir / "book.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    at = {k: i + 1 for i, k in enumerate(lines)}
    index = [{"n": 1, "line": at["Alpha one."], "end_line": at["Alpha one."] + 1},
             {"n": 2, "line": at["Alpha two."], "end_line": at["Alpha two."]},
             {"n": 3, "line": at["# Lecture 2"], "end_line": at["Beta one."]},
             {"n": 4, "line": at["Beta two."], "end_line": at["Beta two."]},
             {"n": 5, "line": at["Beta three."], "end_line": at["Beta three."]},
             {"n": 6, "line": at["# Lecture 3"], "end_line": at["Gamma one."]}]
    (merged_dir / "page_index.json").write_text(json.dumps({"pages": index}), encoding="utf-8")
    got = split_merged(merged_dir, ranges, tmp)
    check("every part with prose is cut out", got == [(1, 1), (2, 1), (3, 1)], got)
    p2 = (part_dir(tmp, 2, 1) / "book.md").read_text(encoding="utf-8")
    check("a part holds its own pages' prose and no one else's",
          "Beta one." in p2 and "Beta three." in p2 and "Alpha" not in p2 and "Gamma" not in p2, p2)
    idx2 = json.loads((part_dir(tmp, 2, 1) / "page_index.json").read_text(encoding="utf-8"))["pages"]
    p2_lines = p2.split("\n")
    check("its page index is renumbered from 1 and points at its own lines",
          [x["n"] for x in idx2] == [1, 2, 3] and p2_lines[idx2[1]["line"] - 1] == "Beta two.", (idx2, p2_lines))
    rep = stitch(tmp, "three-decks")
    book = (tmp / "book.md").read_text(encoding="utf-8")
    check("the stitch reads the cut parts as it reads parts converted one by one",
          book.index("Alpha one.") < book.index("Beta one.") < book.index("Gamma one."), rep)
    check("and a figure still resolves into the merged folder",
          "%s/parts/_merged/p0001-0006_images/x.jpg" % tmp.name in book, [l for l in book.split("\n") if "x.jpg" in l])


print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
