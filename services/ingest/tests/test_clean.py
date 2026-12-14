"""Hiding page furniture, on a small book written here. Nothing is read from the library."""
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))

import clean as C  # noqa: E402

sys.stdout.reconfigure(encoding="utf-8")
ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


NOTICE = "This material will be published by a press. Not for re-distribution. © The Author"
pages = []
for n in range(1, 11):
    icon = ["☑", "\U0001F4C4", "\U0001F4C6"][n % 3]
    pages.append(
        f"Page {n} of the argument goes on, and a long sentence says something only page {n} says.\n\n"
        f"$$\nf(x) = x + {n}\n$$\n\n"
        f"{NOTICE}\n\n"
        f"Write to the author at {icon} author@example.org.\n\n"
        f"{n}\n"
    )
book = "---\nbook: test\n---\n\n# 1 A chapter\n\n" + "\n".join(pages) + "\n# 2 Back matter\n\n$$\nf(x) = x + 1\n$$\n"
lines = book.split("\n")

f = C.find(book, pages=10)
hidden_text = ["\n".join(lines[a:b + 1]) for a, b in f["hidden"]]
check("a notice on every page is hidden, every copy", sum(NOTICE in t for t in hidden_text) == 10, hidden_text[:3])
check("copies that differ only in an icon are one block",
      sum("author@example.org" in t for t in hidden_text) == 10, [b["text"] for b in f["blocks"]])
check("a page number on its own is hidden", sum(t.strip().isdigit() for t in hidden_text) == 10)
check("prose that is on one page only is kept", not any("only page" in t for t in hidden_text))
check("maths is never hidden, however often it repeats", not any("f(x)" in t for t in hidden_text))
check("nor is a heading", not any(t.startswith("#") for t in hidden_text))
check("nor the frontmatter", not any("book: test" in t for t in hidden_text))

out, where = C.view(lines, f["hidden"])
clean = "\n".join(out)
check("the clean text keeps the argument", clean.count("goes on, and a long sentence") == 10)
check("and has no notice left", NOTICE not in clean and "author@example.org" not in clean)
check("hidden paragraphs leave no pile of blank lines", "\n\n\n" not in clean)
first = lines.index(next(l for l in lines if l.startswith("Page 3")))
check("a kept line knows its new number", out[where[first + 1] - 1] == lines[first])

index = {"book": "book.md", "pages": [{"n": 1, "line": 1, "end_line": 6}, {"n": 2, "line": lines.index(NOTICE) + 1, "end_line": lines.index(NOTICE) + 1}]}
ci = C.clean_index(index, where)
check("a page that held only furniture leaves the index", [p["n"] for p in ci["pages"]] == [1], ci["pages"])
check("and the index names the clean text", ci["book"] == C.CLEAN_MD)

with tempfile.TemporaryDirectory() as d:
    md = Path(d) / "book.md"
    md.write_text(book, encoding="utf-8", newline="\n")
    (Path(d) / "page_index.json").write_text(json.dumps({"book": "book.md", "pages": [{"n": i, "line": 1, "end_line": 2} for i in range(10)]}), encoding="utf-8")
    before = md.read_bytes()
    check("a report writes nothing", C.report(md)["paragraphs"] == 30 and not (Path(d) / C.CLEAN_MD).exists())
    C.apply(md)
    check("applying never changes book.md", md.read_bytes() == before)
    check("and later stages are given the clean text", C.teaching_text(md).name == C.CLEAN_MD)
    md.write_text(book + "\nA new paragraph after a reconversion.\n", encoding="utf-8")
    check("a clean view of an older book.md is not used", C.teaching_text(md).name == "book.md")
    C.undo(md)
    check("undoing removes the view and nothing else",
          not (Path(d) / C.CLEAN_MD).exists() and not (Path(d) / C.CLEAN_JSON).exists() and md.exists())

import common  # noqa: E402
import partition  # noqa: E402

with tempfile.TemporaryDirectory() as d:
    md = Path(d) / "book.md"
    md.write_text(book, encoding="utf-8", newline="\n")
    C.apply(md)
    cut = partition.partition(md)
    check("partition cuts the clean view and says so", cut["book"] == C.CLEAN_MD, cut.get("book"))
    unit = next(u for u in cut["units"] if u["role"] == "body")
    lines = common.book_lines(md)
    text = "\n".join(lines[unit["start_line"] - 1:unit["end_line"]])
    check("a unit sliced by its lines holds the argument and no furniture",
          "goes on, and a long sentence" in text and NOTICE not in text, text[:200])
    C.undo(md)
    cut = partition.partition(md)
    check("after undoing, partition cuts book.md again", cut["book"] == "book.md")
    check("and the readers follow it", common.book_lines(md) == md.read_text(encoding="utf-8").split("\n"))

# A block can be kept: it stays in the text, listed as kept, and the written view is redone.
with tempfile.TemporaryDirectory() as d:
    md = Path(d) / "book.md"
    md.write_text(book, encoding="utf-8", newline="\n")
    r = C.report(md)
    notice = next(b for b in r["blocks"] if "published by a press" in b["text"])
    check("each block carries its key and whether it is kept", notice["key"] and notice["kept"] is False, notice)
    C.choose(md, notice["key"], True)
    r2 = C.report(md)
    kept_now = next(b for b in r2["blocks"] if b["key"] == notice["key"])
    check("a kept block is listed, marked kept, and hidden nowhere",
          kept_now["kept"] is True and r2["paragraphs"] == r["paragraphs"] - notice["count"], (r["paragraphs"], r2["paragraphs"]))
    C.apply(md)
    check("the clean view keeps it", NOTICE in (Path(d) / C.CLEAN_MD).read_text(encoding="utf-8"))
    C.choose(md, notice["key"], False)
    check("let go, it is hidden again and the choice file is gone",
          C.report(md)["paragraphs"] == r["paragraphs"] and not (Path(d) / C.CLEAN_KEEP).exists())

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
