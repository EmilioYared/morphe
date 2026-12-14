"""The local markdown generator, against a real conversion.

The claim this file exists to defend: MinerU's own markdown is not needed,
because the blocks it was written from contain the same content *and* the
page each piece came from. If that claim holds, Kaggle can go back to being
a GPU and nothing downstream has to wait on one.

So the central test is a diff against the markdown MinerU wrote for itself
from the same blocks. The fixture is one chapter of a real book, 381
blocks over 27 pages, converted by MinerU 2.5-Pro under vLLM.
"""
import difflib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "pipeline"))

from pipeline.pagebook import (load, part_markdown, read_part,  # noqa: E402
                               render_block)

FIXTURE = ROOT / "tests/fixtures/mineru-vlm-chapter"
STEM = "020_chapter-viii-typographical-number-theory"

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


def norm(text: str) -> list[str]:
    """Content, not whitespace. Trailing spaces are markdown hard breaks
    and blank runs collapse; neither changes what the page says."""
    out: list[str] = []
    for line in text.replace("\r\n", "\n").split("\n"):
        line = line.rstrip()
        if not line and out and not out[-1]:
            continue
        out.append(line)
    while out and not out[-1]:
        out.pop()
    return out


print("\n-- one block at a time")

check("a text block with a level is a heading",
      render_block({"type": "text", "text": "What We Want", "text_level": 1}) == "# What We Want")
check("and without one it is a paragraph",
      render_block({"type": "text", "text": "Plain prose."}) == "Plain prose.")
check("a deeper level is a deeper heading",
      render_block({"type": "text", "text": "Sub", "text_level": 3}) == "### Sub")
check("an equation arrives already fenced and is not fenced again",
      render_block({"type": "equation", "text": "$$\\nx=1\\n$$", "text_format": "latex"})
      == "$$\\nx=1\\n$$")
check("list items become one visual line each",
      render_block({"type": "list", "list_items": ["(1) a", "(2) b"]}) == "(1) a  \n(2) b")
check("a table keeps its html body",
      "<table>" in render_block({"type": "table", "table_body": "<table><tr><td>x</td></tr></table>"}))
check("a table with a caption keeps both",
      render_block({"type": "table", "table_body": "<table></table>",
                    "table_caption": ["Table 1.7."]}) == "<table></table>\n\nTable 1.7.")
check("an image becomes a figure link",
      render_block({"type": "image", "img_path": "images/a.jpg"}) == "![](images/a.jpg)")
check("an unknown block still prints its text rather than vanishing",
      render_block({"type": "something_new", "text": "kept"}) == "kept")

print("\n-- page furniture is not content")
for kind in ("page_number", "footer", "header"):
    check("%s is dropped" % kind, render_block({"type": kind, "text": "226"}) == "")

print("\n-- pages")
pages = load(FIXTURE / (STEM + "_content_list.json"))
check("every page of the part is accounted for", len(pages) == 27, len(pages))
check("numbered from 1 when no offset is given",
      [p.number for p in pages] == list(range(1, 28)), [p.number for p in pages][:4])
folios = [p.printed for p in pages]
check("the printed folio is recovered from the furniture",
      sum(1 for f in folios if f) >= 25, folios[:6])
check("and it is the number actually on the paper",
      folios[0] == "204" and folios[-1] == "230", (folios[0], folios[-1]))
check("every page has content", all(p.markdown for p in pages))

offset = read_part(json.loads((FIXTURE / (STEM + "_content_list.json")).read_text("utf-8")),
                   first_page=205)
check("an offset makes the numbers absolute in the whole pdf",
      [p.number for p in offset][:3] == [205, 206, 207], [p.number for p in offset][:3])

print("\n-- the claim: mineru's own markdown is not needed")
mine = norm(part_markdown(pages))
theirs = norm((FIXTURE / (STEM + ".md")).read_text(encoding="utf-8"))
sm = difflib.SequenceMatcher(None, theirs, mine)
same = sum(b.size for b in sm.get_matching_blocks())

check("the generated markdown matches mineru's, line for line",
      sm.ratio() > 0.99, "ratio %.4f" % sm.ratio())
check("to within a couple of lines out of eight hundred",
      len(theirs) - same <= 3, "%d lines differ of %d" % (len(theirs) - same, len(theirs)))

# Word level, so a block printed in a different order cannot hide a loss.
word = re.compile(r"[A-Za-z]{4,}")
wt = set(word.findall(" ".join(theirs)))
wm = set(word.findall(" ".join(mine)))
check("nothing mineru wrote is missing here", not (wt - wm), sorted(wt - wm)[:6])
check("and nothing is invented", not (wm - wt), sorted(wm - wt)[:6])
# The one known divergence: a two-column page with a marginal note, where
# MinerU's markdown writer ordered the blocks differently from the reading
# order its own block list declares. Neither is wrong and no text moves
# between pages, so the declared order is kept.
check("the difference is ordering on one page, not content",
      sum(1 for t, *_ in sm.get_opcodes() if t != "equal") <= 4,
      [t for t, *_ in sm.get_opcodes() if t != "equal"])

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
