"""The partition rule, on books built for the cases that break it.

The rule is short enough to state in a line -- a chapter is a unit, and one
too big is cut on its own sub-chapters -- and nearly all of its behaviour is
in what it refuses to do. It will not cut a chapter that fits, will not cut
anywhere but a heading, will not cut inside a code listing, and will not cut
a section that has nothing inside it to cut on. Each of those is pinned here,
because each was a decision rather than a consequence.

The sizes are chosen against the threshold the book is partitioned at, so a
synthetic chapter of 4,500 words is genuinely oversized and one of 3,000 is
genuinely not.
"""
import json
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "pipeline"))

from pipeline.partition import (MAX_WORDS, chapter_role, cut_points,  # noqa: E402
                                headings, partition, read_chapters, read_cuts,
                                report)

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


def words(n: int) -> str:
    """A paragraph of exactly `n` prose words."""
    return " ".join(["lorem"] * n)


def book(*chapters: tuple[str, list[tuple[str, int]]], first_page: int = 1) -> str:
    """A stitched book: `# title`, its marker, then `## section` runs."""
    out: list[str] = ["---", 'book: "test"', "---", ""]
    page = first_page
    for i, (title, sections) in enumerate(chapters, 1):
        out += ["# " + title, "",
                '<!-- ke:chapter {"i": %d, "pages": "%d-%d"} -->' % (i, page, page + 1),
                ""]
        page += 2
        for name, n in sections:
            out += (["## " + name, ""] if name else []) + [words(n), ""]
    return "\n".join(out) + "\n"


def write(text: str, tmp: Path) -> Path:
    p = tmp / "book.md"
    p.write_text(text, encoding="utf-8", newline="")
    return p


tmp = Path(tempfile.mkdtemp())
try:
    print("\n-- a chapter that fits is one unit")
    md = write(book(("Small", [("", 1200)])), tmp)
    r = partition(md, tmp / "a.json")
    check("one unit", len(r["units"]) == 1, r["units"])
    check("and it is the whole chapter", r["units"][0]["cut"] == "chapter")
    check("named after the chapter", r["units"][0]["title"] == "Small")
    check("part 1 of 1", r["units"][0]["parts"] == 1)
    check("the id carries the chapter index", r["units"][0]["id"] == "001-01",
          r["units"][0]["id"])

    print("\n-- a chapter over the threshold is cut, on its sub-chapters")
    md = write(book(("Big", [("One", 1500), ("Two", 1500), ("Three", 1500),
                             ("Four", 1500)])), tmp)
    r = partition(md, tmp / "b.json")
    u = r["units"]
    check("more than one unit", len(u) > 1, len(u))
    check("every piece is within the threshold",
          all(x["words"] <= MAX_WORDS for x in u), [x["words"] for x in u])
    check("the parts are numbered", [x["part"] for x in u] == list(range(1, len(u) + 1)))
    check("and they all say how many there are",
          all(x["parts"] == len(u) for x in u))
    check("the last one is cut at the chapter end", u[-1]["cut"] == "end")
    check("the others at a sub-chapter", all(x["cut"] == "sub" for x in u[:-1]))

    lines = md.read_text(encoding="utf-8").split("\n")
    starts = [lines[x["start_line"] - 1] for x in u[1:]]
    check("every cut lands on a heading, not mid-paragraph",
          all(s.startswith("## ") for s in starts), starts)
    check("the pieces cover the chapter with no gap and no overlap",
          all(u[i]["end_line"] + 1 == u[i + 1]["start_line"] for i in range(len(u) - 1)))
    check("and no word is lost or counted twice",
          sum(x["words"] for x in u) == 6000, sum(x["words"] for x in u))

    print("\n-- the pieces come out even, not filled to the brim")
    # Filling would give 3900, 3900, 1200; evenly, three of 3000.
    md = write(book(("Even", [(str(i), 300) for i in range(1, 31)])), tmp)
    r = partition(md, tmp / "c.json")
    sizes = [x["words"] for x in r["units"]]
    check("three pieces", len(sizes) == 3, sizes)
    check("and none of them is a stub", min(sizes) >= 2700, sizes)
    check("filling to the brim would have left one", max(sizes) - min(sizes) <= 600, sizes)

    print("\n-- a section too big to cut is kept whole and flagged")
    md = write(book(("Lump", [("Prose", 1000), ("Monolith", 4500)])), tmp)
    r = partition(md, tmp / "d.json")
    big = [x for x in r["units"] if x["words"] > MAX_WORDS]
    check("the oversized section is its own unit", len(big) == 1, [x["words"] for x in r["units"]])
    check("and says so", "oversized" in big[0]["flags"], big[0]["flags"])
    check("it was not cut somewhere the author did not",
          big[0]["words"] == 4500, big[0]["words"])

    print("\n-- a chapter with no sub-chapters at all")
    md = write(book(("Flat", [("", 9000)])), tmp)
    r = partition(md, tmp / "e.json")
    check("stays one unit", len(r["units"]) == 1, len(r["units"]))
    check("flagged oversized", "oversized" in r["units"][0]["flags"])
    check("and says there was nothing to cut on",
          "no-subheadings" in r["units"][0]["flags"], r["units"][0]["flags"])

    print("\n-- a `#` inside a code fence is a comment, not a chapter")
    md = write("\n".join([
        "# Real", "",
        '<!-- ke:chapter {"i": 1, "pages": "1-2"} -->', "",
        words(300), "",
        "```python",
        "# define input size, hidden layer size, output size",
        "D_i, D_k, D_o = 1, 100, 1",
        "# He initialization of weights",
        "```", "",
        words(300), "",
    ]) + "\n", tmp)
    check("two headings in the file, one of them real",
          len(headings(md.read_text(encoding='utf-8').split("\n"))) == 1)
    r = partition(md, tmp / "f.json")
    check("one chapter, not three", r["summary"]["chapters"] == 1,
          r["summary"]["chapters"])

    print("\n-- front and back matter is recorded, never cut")
    md = write(book(("Preface", [("", 500)]),
                    ("Body", [("A", 2500), ("B", 2500)]),
                    ("Bibliography", [("", 9000)])), tmp)
    r = partition(md, tmp / "g.json")
    roles = {x["chapter_title"]: x["role"] for x in r["units"]}
    check("the preface is front", roles.get("Preface") == "front", roles)
    check("the bibliography is back", roles.get("Bibliography") == "back", roles)
    check("the chapter between them is body", roles.get("Body") == "body", roles)
    bib = [x for x in r["units"] if x["chapter_title"] == "Bibliography"]
    check("matter is one unit however large", len(bib) == 1, len(bib))
    check("and flagged rather than cut", "oversized" in bib[0]["flags"])
    body = [x for x in r["units"] if x["role"] == "body"]
    check("only the body was cut", len(body) == 2, len(body))
    check("the summary counts chapters by role, not units",
          r["summary"]["chapters_by_role"] == {"front": 1, "body": 1, "back": 1},
          r["summary"]["chapters_by_role"])

    print("\n-- roles come from the title, then the size and position")
    check("a chapter called Notes is the endnotes",
          chapter_role("Notes", 5000, 20, 22) == "back")
    check("Notes on Prediction is content",
          chapter_role("Notes on Prediction", 5000, 5, 22) == "body")
    check("a tiny chapter early is front", chapter_role("Untitled", 40, 1, 20) == "front")
    check("a book's cover is front, however many words it carries", chapter_role("Cover", 730, 0, 18) == "front")
    check("its back cover is back", chapter_role("Back Cover", 400, 17, 18) == "back")
    check("a chapter about covers is still taught", chapter_role("Covering Spaces", 5000, 6, 18) == "body")
    check("a tiny chapter late is back", chapter_role("Untitled", 40, 19, 20) == "back")

    print("\n-- the page index is used, and checked before it is")
    md = write(book(("One", [("", 800)]), ("Two", [("", 800)])), tmp)
    text = md.read_text(encoding="utf-8")
    (tmp / "page_index.json").write_text(json.dumps({
        "book": "book.md",
        "book_lines": len(text.split("\n")) - 1,
        "book_bytes": len(text.encode("utf-8")),
        # One page per chapter, split at the second chapter's heading.
        "pages": [{"n": 1, "printed": "i", "chapter": 1, "line": 1, "end_line": 10},
                  {"n": 2, "printed": "ii", "chapter": 2, "line": 11, "end_line": 99}],
    }), encoding="utf-8")
    r = partition(md, tmp / "h.json")
    check("the index was read", r["page_index"] == "read", r["page_index"])
    check("the first unit knows its pdf pages",
          r["units"][0]["pages"]["pdf"] == [1, 1], r["units"][0]["pages"])
    check("and its printed folio",
          r["units"][0]["pages"]["printed"] == ["i", "i"], r["units"][0]["pages"])
    check("the second unit gets the second page",
          r["units"][1]["pages"]["pdf"] == [2, 2], r["units"][1]["pages"])

    (tmp / "page_index.json").write_text(json.dumps({
        "book": "book.md", "book_lines": 99, "book_bytes": 99,
        "pages": [{"n": 1, "printed": "i", "chapter": 1, "line": 5, "end_line": 8}],
    }), encoding="utf-8")
    r = partition(md, tmp / "i.json")
    check("an index that no longer matches the book is refused",
          r["page_index"] == "stale", r["page_index"])
    check("and no unit claims a page from it",
          all(x["pages"]["pdf"] is None for x in r["units"]))
    (tmp / "page_index.json").unlink()

    print("\n-- the structure the cut was made over is kept beside it")
    md = write(book(("Big", [("One", 1500), ("Two", 1500), ("Three", 1500),
                             ("Four", 1500)]),
                    ("Flat", [("", 400)])), tmp)
    r = partition(md, tmp / "s.json")
    shape = r["chapters"]
    check("every chapter is described", len(shape) == 2, len(shape))
    big = shape[0]
    check("with its sub-chapters", [s["title"] for s in big["sections"]]
          == ["One", "Two", "Three", "Four"], [s["title"] for s in big["sections"]])
    check("each sized on its own",
          all(s["words"] == 1500 for s in big["sections"]),
          [s["words"] for s in big["sections"]])
    # Not line-for-line: the `#` and its marker sit above the first
    # sub-chapter and hold no prose, so they are no section's. What has to
    # add up is the words, since that is what a drawing of this is scaled by.
    check("the sub-chapters account for every word of the chapter",
          sum(s["words"] for s in big["sections"]) == big["words"],
          (sum(s["words"] for s in big["sections"]), big["words"]))
    check("and run to the end of it",
          big["sections"][-1]["end_line"] == big["end_line"])
    check("with no gap between them",
          all(big["sections"][i]["end_line"] + 1 == big["sections"][i + 1]["start_line"]
              for i in range(len(big["sections"]) - 1)))
    check("every sub-chapter says which unit it landed in",
          all(s["unit"] for s in big["sections"]),
          [s["unit"] for s in big["sections"]])
    check("and those units are the chapter's own",
          {s["unit"] for s in big["sections"]} <= set(big["units"]),
          (big["units"], [s["unit"] for s in big["sections"]]))
    check("the chapter lists the units it became",
          big["units"] == [u["id"] for u in r["units"] if u["chapter"] == big["index"]])
    check("a chapter with no sub-chapters has one section",
          len(shape[1]["sections"]) == 1, shape[1]["sections"])
    check("and it is the chapter itself, unnamed",
          shape[1]["sections"][0]["title"] is None, shape[1]["sections"][0])
    check("an empty opening above the first sub-chapter is not a section",
          all(s["words"] > 0 or s["title"] for s in big["sections"]))
    check("the summary counts the sub-chapters",
          r["summary"]["sections"] == sum(len(c["sections"]) for c in shape),
          r["summary"]["sections"])

    print("\n-- the threshold is a dial, and the guard is honest")
    md = write(book(("Big", [(str(i), 500) for i in range(1, 17)])), tmp)
    few = partition(md, tmp / "j.json", threshold=8000)
    many = partition(md, tmp / "k.json", threshold=2000)
    check("a higher threshold gives fewer units",
          len(few["units"]) < len(many["units"]),
          (len(few["units"]), len(many["units"])))
    check("the threshold is recorded", few["threshold_words"] == 8000)
    text = md.read_text(encoding="utf-8")
    check("the line count matches the file",
          few["book_lines"] == len(text.split("\n")) - 1, few["book_lines"])
    check("the byte count matches the file",
          few["book_bytes"] == len(text.encode("utf-8")))

    print("\n-- re-running costs nothing and changes nothing")
    again = partition(md, tmp / "j.json", threshold=8000)
    check("a second pass is identical", again["units"] == few["units"])
    check("the report names the oversized units",
          "oversized" not in report(few) or few["summary"]["oversized"] > 0)
    print("\n-- cutting a chapter by hand")
    # The automatic cut is good and occasionally lands a boundary in the
    # middle of an argument. The person reading it is the one who can see
    # that, so the rule is overridable -- in the only vocabulary that means
    # anything here, which is the author's own headings.
    wide = book(("Wide", [("Setup", 900), ("Worked example", 900),
                          ("Exercises", 900), ("Notes", 900)]))
    md = write(wide, tmp)
    auto = partition(md, tmp / "auto.json")
    check("it fits whole on its own", len(auto["units"]) == 1, auto["units"])
    # Cut at the third heading only: two units, split exactly there.
    (tmp / "cuts.json").write_text(json.dumps({
        "chapters": {"1": [{"at": 2, "title": "Exercises"}]}
    }), encoding="utf-8")
    hand = partition(md, tmp / "hand.json")
    check("a hand cut overrides the rule", len(hand["units"]) == 2, hand["units"])
    check("and the second unit starts at the chosen heading",
          hand["units"][1]["headings"][0] == "Exercises", hand["units"][1]["headings"])
    check("and is named after its chapter too, since the heading says only what kind of text it is",
          hand["units"][1]["title"] == "Wide: Exercises", hand["units"][1]["title"])
    check("the chapter is reported as hand cut",
          hand["hand_cut"] == [1], hand["hand_cut"])
    check("nothing was lost", hand["cuts_dropped"] == [], hand["cuts_dropped"])
    check("and the pieces still cover the whole chapter",
          hand["units"][0]["start_line"] < hand["units"][1]["start_line"]
          and hand["units"][-1]["end_line"] == auto["units"][0]["end_line"],
          [(u["start_line"], u["end_line"]) for u in hand["units"]])
    print("\n-- a hand cut survives the book moving under it")
    # The index is what is used; the text is what makes the entry survive a
    # re-stitch. A heading that moved is still the heading the person chose.
    moved = book(("Wide", [("Preface", 300), ("Setup", 900),
                           ("Worked example", 900), ("Exercises", 900),
                           ("Notes", 900)]))
    md2 = write(moved, tmp)
    r = partition(md2, tmp / "moved.json")
    check("the cut followed its heading, not its old position",
          len(r["units"]) == 2 and r["units"][1]["headings"][0] == "Exercises",
          [u["headings"] for u in r["units"]])
    print("\n-- unit names and empty pieces")
    from partition import fold_empty, unit_title
    ch = {"title": "Part one", "sub_titles": {3: "4 More inductive types", 9: "4.2 The unit type", 20: "Exercises"}}
    check("a generic heading is named after the chapter-like heading above it",
          unit_title(ch, 20, ["Exercises"], 2) == "4 More inductive types: Exercises")
    check("and after the chapter when there is none",
          unit_title({"title": "Loss", "sub_titles": {5: "Notes"}}, 5, ["Notes"], 3) == "Loss: Notes")
    check("a topical heading names its unit alone", unit_title(ch, 9, ["4.2 The unit type"], 2) == "4.2 The unit type")
    text = ["# Part", "## 20 The circle", "words " * 5, "## 21 Next", "more words"]
    check("a piece holding only a heading is folded into the next",
          fold_empty([(0, 1), (1, 3), (3, 5)], text) == [(0, 3), (3, 5)], fold_empty([(0, 1), (1, 3), (3, 5)], text))
    check("an empty last piece joins the one before",
          fold_empty([(1, 3), (3, 4)], text) == [(1, 4)], fold_empty([(1, 3), (3, 4)], text))
    check("a lone piece is kept", fold_empty([(0, 1)], text) == [(0, 1)])

    print("\n-- a part's chapters, when a model named them")
    # Rijke's shape: a part at `#`, its chapters and their sections all at `##`.
    part = book(("Part one", [("", 300), ("1 Types", 100), ("1.1 Rules", 1500), ("Exercises", 600),
                              ("2 Functions", 100), ("2.1 Lambda", 1500), ("2.2 Composition", 1500),
                              ("3 Numbers", 100), ("3.1 Induction", 1700)]))
    md = write(part, tmp)
    plain = partition(md, tmp / "plain.json", cuts={})
    from partition import read_chapters
    lines = part.replace("\r\n", "\n").split("\n")
    ch = read_chapters(lines)[0]
    at = {t: i for i, t in ch["sub_titles"].items()}
    starts = [at["1 Types"], at["2 Functions"], at["3 Numbers"]]
    shaped = partition(md, tmp / "shaped.json", cuts={}, divisions={1: starts},
                       model_record={"model": "test"})
    firsts = [u["headings"][0] if u["headings"] else None for u in shaped["units"]]
    check("a unit starts at every chapter named", all(at[t] + 1 in [u["start_line"] for u in shaped["units"]]
                                                      for t in ("1 Types", "2 Functions", "3 Numbers")),
          [(u["start_line"], u["title"]) for u in shaped["units"]])
    check("and no unit crosses one", not any(u["start_line"] - 1 < s < u["end_line"] for u in shaped["units"]
                                             for s in starts), firsts)
    check("a chapter's exercises stay in its unit",
          any("Exercises" in u["headings"] and "1 Types" in u["headings"] for u in shaped["units"]))
    check("a chapter still over the limit is cut by the rule",
          all(u["words"] <= 4000 for u in shaped["units"]))
    check("units are named after the chapter they start", "2 Functions" in [u["title"] for u in shaped["units"]])
    check("the record of how they were found is kept", shaped["chapters_inside"] == {"model": "test"})
    check("without one the cut is the headings alone", plain["chapters_inside"] is None)
    junk = partition(md, tmp / "junk.json", cuts={}, divisions={1: [10 ** 6, -3]})
    check("a line that is not a sub-heading is ignored, not trusted",
          [u["start_line"] for u in junk["units"]] == [u["start_line"] for u in plain["units"]])
    print("\n-- a heading that no longer exists is reported")
    gone = book(("Wide", [("Setup", 900), ("Notes", 900)]))
    md3 = write(gone, tmp)
    r = partition(md3, tmp / "gone.json")
    check("the override is dropped rather than applied somewhere else",
          r["cuts_dropped"] == [{"chapter": 1, "headings": ["Exercises"]}],
          r["cuts_dropped"])
    check("and the chapter falls back to the rule",
          len(r["units"]) == 1, r["units"])
    (tmp / "cuts.json").unlink()
    print("\n-- a malformed cuts file is ignored, not fatal")
    (tmp / "cuts.json").write_text("{ not json", encoding="utf-8")
    r = partition(write(wide, tmp), tmp / "bad.json")
    check("a broken override leaves the automatic cut working",
          len(r["units"]) == 1 and r["hand_cut"] == [], r["hand_cut"])
    (tmp / "cuts.json").write_text(json.dumps({"chapters": {"1": "nope"}}),
                                   encoding="utf-8")
    check("and so does one of the wrong shape",
          read_cuts(tmp / "book.md") == {}, read_cuts(tmp / "book.md"))
    (tmp / "cuts.json").unlink()

finally:

    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
