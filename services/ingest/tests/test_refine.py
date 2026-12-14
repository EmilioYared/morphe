"""Exercise pipeline/refine.py on synthetic books.

Nothing here is drawn from a real title: the point of stage 5 is that it works
on any book, so the fixtures are invented and the rules are checked in both
directions -- what must change, and what must be left alone.
"""
import json
import re
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from pipeline.assemble import assemble, drop_repeated_title                    # noqa: E402
from pipeline.refine import (normalize_notation, prose_of, refine_book,  # noqa: E402
                             scan_quality, segments, strip_generated)

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


# ---------------------------------------------------------------- notation
print("\n-- notation encoding")

t, n = normalize_notation(r"In prose \forall x holds and \land binds tight.")
check("latex in prose becomes unicode", "∀ x holds and ∧ binds" in t, t)
check("counted", n == 2, n)

t, _ = normalize_notation("Math $a ∧ b$ and $∀x: x ∨ y$ here.")
check("unicode in math becomes latex", r"$a \land b$" in t and r"$\forall x: x \lor y$" in t, t)

t, _ = normalize_notation("$x ∧ y$")
check("no space before closing delimiter", t == r"$x \land y$", repr(t))

t, _ = normalize_notation("```\nlambda = \\lambda ∧ 2\n```\n")
check("code fences untouched", "\\lambda ∧ 2" in t, t)

t, _ = normalize_notation(r"\top and \infty and \inf")
check(r"\to does not match inside \top", r"\top" in t, t)
check(r"\in does not match inside \inf", r"\inf" in t and "∞" in t, t)

t, _ = normalize_notation("The caret <a^b> and vee <a v b> stay put.")
check("ascii lookalikes are never rewritten", "<a^b>" in t and "<a v b>" in t, t)

t1, _ = normalize_notation(r"\forall and ∀ and $\forall$ and $∀$")
t2, _ = normalize_notation(t1)
check("idempotent", t1 == t2, "%r != %r" % (t1, t2))

# ------------------------------------------------------------- generated
print("\n-- generated content")

doc = ("Text before.\n\n"
       "![](fig_images/a.jpg)\n\n"
       "<details>\n<summary>flowchart</summary>\n\n"
       "```mermaid\ngraph TD\n  A --> B\n```\n\n</details>\n\n"
       "FIGURE 1. A caption.\n\n"
       "<details>\n<summary>natural_image</summary>\n\nA person holding a book\n</details>\n\n"
       "Text after.\n")
stripped, found = strip_generated(doc)
check("both blocks lifted", len(found) == 2, len(found))
check("kinds recorded", [f["kind"] for f in found] == ["flowchart", "natural_image"],
      [f["kind"] for f in found])
check("mermaid kept in the sidecar", "graph TD" in found[0]["content"], found[0]["content"][:40])
check("mermaid gone from the prose", "mermaid" not in stripped, stripped)
check("real figure image kept", "![](fig_images/a.jpg)" in stripped)
check("caption kept", "FIGURE 1. A caption." in stripped)
check("surrounding prose kept", "Text before." in stripped and "Text after." in stripped)

# ---------------------------------------------------------------- segments
print("\n-- segmentation")

segs = list(segments("a\n```txt\n~~~~P inside\n```\nb $x$ c"))
kinds = [k for k, _ in segs]
check("tilde line inside a backtick block is code",
      "".join(c for k, c in segs if k == "code").count("~~~~P") == 1, kinds)
check("math span found", any(k == "math" and c == "$x$" for k, c in segs), kinds)

segs = list(segments("costs $5 and $10 in total"))
check("currency is not treated as math", not any(k == "math" for k, _ in segs),
      [(k, c) for k, c in segs])

# The invariant everything else rests on: segmentation must be lossless, or
# normalization silently rewrites the document's structure.
for doc in ["a\nb\n```txt\ncode\n```\nc\n",
            "```\nopens at once\n```\ntail",
            "no fences at all\njust $x$ math\n",
            "trailing fence never closed\n```\nstill open",
            "```py\nA\n```\n\ntext\n\n~~~\nB\n~~~\n\nmore $y$ here\n",
            ""]:
    check("segments round-trips %r" % (doc[:22] + "..." if len(doc) > 22 else doc),
          "".join(c for _, c in segments(doc)) == doc,
          repr("".join(c for _, c in segments(doc))))

for doc in ["a\nb\n```txt\ncode\n```\nc\n",
            "text \\forall\n```\nkeep \\forall\n```\nmore \\land\n"]:
    out, _ = normalize_notation(doc)
    check("normalize preserves line structure %r" % doc[:18],
          out.count("\n") == doc.count("\n"), repr(out))

check("prose_of drops code, math, tables and images",
      prose_of("p1\n\n```\ncode\n```\n\n$m$\n\n<table><tr><td>t</td></tr></table>\n\n![](i.jpg)\n\np2"
               ).replace("\n", " ").split() == ["p1", "p2"],
      prose_of("p1\n\n```\ncode\n```\n\n$m$\n\n![](i.jpg)\n\np2"))

# ----------------------------------------------------------------- quality
print("\n-- quality signals")

good = ("This is a complete paragraph of ordinary prose that ends properly. " * 3 + "\n\n"
        + "Another complete paragraph, also ending in a full stop, with enough text. " * 3)
q = scan_quality(good, 2)
check("clean prose: no truncation signal", q["unterminated_ratio"] == 0.0, q)
check("clean prose: no ocr signal", q["ocr_digit_in_word"] == 0, q)

# Paragraphs must clear the 80-character floor: below it a "paragraph" is
# usually a heading or a list item, and judging those for punctuation would
# flag every well-formed book.
bad = ("A sentence that simply stops without any terminal mark at all and keeps going on and on\n\n"
       "Another one that also just trails off somewhere in the middle of a thought entirely\n\n"
       "The name G6del appears here and so does Sch0lar and Ana1ysis in this stretch of text\n\n"
       "A line with $x + y and an unclosed delimiter that also runs past the length floor\n")
q = scan_quality(bad, 2)
check("truncation detected", q["unterminated_ratio"] > 0.5, q["unterminated_ratio"])
check("ocr substitutions detected", q["ocr_digit_in_word"] >= 3, q["ocr_digit_in_word"])
check("odd dollar line detected", q["odd_dollar_lines"] == 1, q["odd_dollar_lines"])

q = scan_quality(r"prose uses \land twice and ∧ once", 1)
check("split within one context reported", "∧" in q["notation_splits"], q["notation_splits"])
q = scan_quality(r"prose uses ∧ only", 1)
check("single encoding is not a split", q["notation_splits"] == {}, q["notation_splits"])
q = scan_quality(r"prose has ∧ and math has $a \land b$", 1)
check("unicode in prose + latex in math is not a split",
      q["notation_splits"] == {}, q["notation_splits"])
q = scan_quality(r"$a \land b$ and $c \wedge d$", 1)
check("two latex aliases in math is a split", "∧" in q["notation_splits"],
      q["notation_splits"])

# the normalized form of a mixed document must report no splits at all
mixed = r"prose \wedge and ∧, math $a ∧ b$ and $c \wedge d$ and $\forall x$"
norm, _ = normalize_notation(mixed)
check("normalizing removes every split",
      scan_quality(norm, 1)["notation_splits"] == {},
      scan_quality(norm, 1)["notation_splits"])

# ------------------------------------------------------- repeated titles
# The one rule here that can destroy information: it removes headings, and a
# real section heading removed is a chunk boundary lost with nothing left to
# notice it by. So the non-matches matter more than the matches.
print("\n-- repeated chapter titles")

d = drop_repeated_title

check("an exact restatement goes",
      d("## Crab Canon\n\nBody.", "Crab Canon") == "Body.",
      repr(d("## Crab Canon\n\nBody.", "Crab Canon")))

check("a title split across two display lines goes",
      d("## PREFACE:\n\n## SHAPING EXPERIENCE\n\nBody.",
        "Preface: Shaping Experience") == "Body.",
      repr(d("## PREFACE:\n\n## SHAPING EXPERIENCE\n\nBody.",
             "Preface: Shaping Experience")))

check("a printed title that is the tail of the manifest title goes",
      d("## UNBOXING THE PREDICTION MACHINE\n\nBody.",
        "Chapter 1: Unboxing the Prediction Machine") == "Body.",
      repr(d("## UNBOXING THE PREDICTION MACHINE\n\nBody.",
             "Chapter 1: Unboxing the Prediction Machine")))

# What must survive.
check("a real section heading stays",
      d("## The Smart Camera Model of Seeing\n\nBody.", "Chapter 1: Unboxing")
      == "## The Smart Camera Model of Seeing\n\nBody.")
check("a heading that merely shares a word stays",
      "## Prediction and Error" in d("## Prediction and Error\n\nB.",
                                     "Chapter 2: Prediction"))
check("only the leading run is considered",
      "## One" in d("Body first.\n\n## One\n\nMore.", "One"))
# The PDF's text layer keeps the typesetter's ligature; the converter
# returns plain letters. Four MacKay chapters differ only by this.
check("a ligature in the printed title still matches",
      d("## Hopfield Networks\n\nB.", "Hopﬁeld Networks") == "B.",
      repr(d("## Hopfield Networks\n\nB.", "Hopﬁeld Networks")))
check("and the other way round",
      d("## EFFICIENT MONTE CARLO METHODS\n\nB.",
        "Eﬃcient Monte Carlo Methods") == "B.")

check("an empty title changes nothing",
      d("## Anything\n\nB.", "") == "## Anything\n\nB.")
check("a part divider ahead of the title is left alone",
      d("## Part II\n\n## Noisy-Channel Coding\n\nB.", "Noisy-Channel Coding")
      == "## Part II\n\n## Noisy-Channel Coding\n\nB.")

# -------------------------------------------------------------- whole book
print("\n-- whole book")

tmp = Path(tempfile.mkdtemp(prefix="refine_"))
try:
    book = tmp / "some-book"
    md = book / "markdown"
    md.mkdir(parents=True)
    chapters = [
        {"index": 1, "file": "001_one.pdf", "title": "One", "pages": 10,
         "start_page": 1, "end_page": 10},
        {"index": 2, "file": "002_two.pdf", "title": "Two", "pages": 10,
         "start_page": 11, "end_page": 20},
    ]
    (md / "convert_manifest.json").write_text(
        json.dumps({"chapters": chapters}), encoding="utf-8")
    (md / "001_one.md").write_text(
        "# One\n\nA normal paragraph that ends properly. " * 40
        + "\n\n<details>\n<summary>flowchart</summary>\n\n```mermaid\ngraph TD\n A-->B\n```\n\n</details>\n"
        + r"\forall x in prose." + "\n", encoding="utf-8")
    (md / "002_two.md").write_text("# Two\n\nshort\n", encoding="utf-8")

    s = refine_book(book)
    c1 = (md / "001_one.md").read_text(encoding="utf-8")
    c2 = (md / "002_two.md").read_text(encoding="utf-8")

    check("frontmatter written", c1.startswith("---\n"), c1[:40])
    check("book and chapter recorded", 'book: "some-book"' in c1 and "chapter: 1" in c1)
    check("source pages recorded", 'source_pages: "1-10"' in c1, c1[:400])
    check("next wikilink", 'next: "[[002_two]]"' in c1, c1[:400])
    check("prev wikilink on chapter 2", 'prev: "[[001_one]]"' in c2, c2[:400])
    check("no prev on the first chapter", 'prev: ""' in c1, c1[:400])
    check("generated block quarantined", "mermaid" not in c1)
    check("sidecar written", (book / "figure_descriptions.json").is_file())
    side = json.loads((book / "figure_descriptions.json").read_text(encoding="utf-8"))
    check("sidecar keyed by chapter stem", "001_one" in side, list(side))
    check("sidecar holds the mermaid", "graph TD" in side["001_one"][0]["content"])
    check("prose normalized", "∀ x in prose." in c1, c1[-120:])
    check("sparse chapter flagged", "sparse-text" in c2, c2[:400])
    check("dense chapter not flagged sparse", "sparse-text" not in c1)
    check("report written", (book / "quality_report.json").is_file())
    rep = json.loads((book / "quality_report.json").read_text(encoding="utf-8"))
    check("report counts", rep["chapters"] == 2 and rep["generated_blocks_removed"] == 1, rep)

    # idempotence: a second pass must not stack frontmatter or re-strip
    s2 = refine_book(book)
    c1b = (md / "001_one.md").read_text(encoding="utf-8")
    check("idempotent on a book", c1b == c1, "changed on second run")
    check("no duplicate frontmatter", c1b.count("\n---\n") == 1, c1b.count("\n---\n"))
    check("second pass removes nothing more", s2["generated_blocks_removed"] == 0, s2)

    info = assemble(md, book / "book.md")
    b = (book / "book.md").read_text(encoding="utf-8")
    check("assemble sees both chapters", info["chapters"] == 2, info)
    check("per-chapter frontmatter kept out of book.md", "source_pages" not in b, b[:200])

    # book.md is meant to be read on its own, so it carries the book's
    # identity and each chapter's provenance. Before, it carried neither:
    # per-chapter frontmatter was stripped on the way in and nothing
    # replaced it, so the one file that is the whole source opened on a
    # chapter title and said nothing about which book it was.
    head = b.split("\n---\n", 1)[0]
    check("book.md opens with frontmatter", b.startswith("---\n"), b[:40])
    check("the book is named", 'book: "some-book"' in head, head)
    check("the chapter count is recorded", "chapters: 2" in head, head)
    check("the word count is recorded", "words: " in head, head)
    check("stage 5 signals reach the book frontmatter",
          "chapters_flagged: 1" in head, head)

    body = b.split("\n---\n", 1)[1]
    check("chapter titles are H1 in book.md", body.lstrip().startswith("# One"),
          body[:60])

    marks = [json.loads(m) for m in re.findall(r"<!-- ke:chapter (.*?) -->", b)]
    check("every chapter carries a marker", len(marks) == 2, marks)
    check("the marker locates the chapter",
          marks[0]["i"] == 1 and marks[0]["pages"] == "1-10"
          and marks[0]["stem"] == "001_one", marks[0])
    check("the marker carries the quality flags",
          marks[1].get("flags") == ["sparse-text"], marks[1])

    # The converter emits the printed chapter heading as a heading of its
    # own and assemble prepends the manifest title above it, so the book
    # used to say every chapter's name twice.
    # (The fixture repeats its own "# One" inline forty times to pad the
    # chapter, so count the demoted heading, not the words.)
    check("the repeated chapter title is dropped",
          "## One" not in body and body.lstrip().splitlines()[0] == "# One",
          body[:200])
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
