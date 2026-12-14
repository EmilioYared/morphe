"""Flat page batches, on generated PDFs.

The property that matters is total coverage: the chapter split could drop a
page that no chapter claimed, and did. A batch plan has no opinion about
what a page contains, so it cannot.
"""
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "pipeline"))

import re  # noqa: E402

import pymupdf  # noqa: E402

from pipeline.pagesplit import (first_page_of, part_name, plan,  # noqa: E402
                                report, split)

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


def covered(ranges):
    seen = set()
    for a, b in ranges:
        seen |= set(range(a, b + 1))
    return seen


print("\n-- the plan")

p = plan(640, 25)
check("a 640-page book is 26 batches", len(p) == 26, len(p))
check("every page is covered exactly once",
      covered(p) == set(range(1, 641)) and sum(b - a + 1 for a, b in p) == 640)
check("the first batch starts at page 1", p[0] == (1, 25), p[0])
check("the last batch is short rather than over-running", p[-1] == (626, 640), p[-1])

p = plan(50, 25)
check("an exact multiple gives no empty tail", len(p) == 2 and p[-1] == (26, 50), p)
check("a single page is one batch", plan(1, 25) == [(1, 1)], plan(1, 25))
check("no pages is no batches", plan(0) == [])
check("a page count below the batch size is one batch", plan(7, 25) == [(1, 7)])
check("a batch of zero is treated as one rather than dividing by it",
      len(plan(3, 0)) == 3, plan(3, 0))

print("\n-- a part carries its own first page")
check("the name encodes the range", part_name(1, 25) == "p0001-0025")
check("and it reads back", first_page_of("p0001-0025.pdf") == 1)
check("from a stem too", first_page_of("p0626-0640") == 626)
check("a non-batch name reads back as nothing",
      first_page_of("001_preface.pdf") is None)
check("names sort in page order",
      sorted(part_name(a, b) for a, b in plan(640, 25))
      == [part_name(a, b) for a, b in plan(640, 25)])

print("\n-- why a batch boundary costs nothing")
# The whole batching decision rests on one claim: the converter does no work
# across a page turn. If it joined a sentence broken by the printed page,
# then a batch boundary would leave one unjoined -- and chapter boundaries
# never fell mid-paragraph, so the old split would have been the safer one.
#
# Checked against a real conversion rather than assumed. If a future MinerU
# starts merging across pages, this fails and batch size starts to matter.
import json  # noqa: E402

FIXTURE = ROOT / "tests/fixtures/mineru-vlm-chapter"
FIX_STEM = "020_chapter-viii-typographical-number-theory"

if not FIXTURE.is_dir():
    print("  skipped: the MinerU fixture (one chapter of a real book) is not in this copy")
else:
    blocks = json.loads((FIXTURE / (FIX_STEM + "_content_list.json")).read_text(encoding="utf-8"))
    converted_md = (FIXTURE / (FIX_STEM + ".md")).read_text(encoding="utf-8").replace("\r\n", "\n")
    middle = json.loads((FIXTURE / (FIX_STEM + "_middle.json")).read_text(encoding="utf-8"))

    check("the converter's output is one self-contained object per page",
          isinstance(middle.get("pdf_info"), list)
          and all("para_blocks" in p and "page_idx" in p for p in middle["pdf_info"]),
          sorted(middle.keys()))
    check("and no block claims to belong to two pages",
          not [b for b in blocks if isinstance(b.get("page_idx"), (list, tuple))])

    by_page = {}
    for b in blocks:
        by_page.setdefault(int(b["page_idx"]), []).append(b)

    ends_sentence = re.compile(r"[.!?:;)\]}\"'”’]\s*$")
    turns = merged = 0
    for p in sorted(by_page)[:-1]:
        tail = [b for b in by_page[p] if b["type"] == "text" and not b.get("text_level")]
        head = [b for b in by_page.get(p + 1, []) if b["type"] == "text" and not b.get("text_level")]
        if not tail or not head:
            continue
        last = str(tail[-1].get("text", "")).strip()
        first = str(head[0].get("text", "")).strip()
        # Only a page turn that actually broke a sentence can show a merge.
        if not last or not first or ends_sentence.search(last) or not first[:1].islower():
            continue
        turns += 1
        a = converted_md.find(last[-60:])
        b2 = converted_md.find(first[:60], max(a, 0))
        if a == -1 or b2 < a:
            continue
        # A blank line between them is a paragraph break; its absence is a merge.
        if not re.search(r"\n\s*\n", converted_md[a + len(last[-60:]):b2]):
            merged += 1

    check("the fixture really does break sentences across pages", turns >= 5, turns)
    check("and the converter leaves every one of them broken", merged == 0,
          "%d of %d page turns were merged" % (merged, turns))

print("\n-- splitting a real pdf")
tmp = Path(tempfile.mkdtemp())
try:
    pdf = tmp / "book.pdf"
    doc = pymupdf.open()
    for i in range(57):
        page = doc.new_page()
        page.insert_text((72, 120), "page %d body text" % (i + 1))
    doc.save(pdf)
    doc.close()

    man = split(pdf, tmp / "parts", batch=25)
    check("three parts for 57 pages", len(man["parts"]) == 3, report(man))
    check("the manifest knows the page count", man["page_count"] == 57, man["page_count"])
    check("every page is in exactly one part",
          covered([(x["start_page"], x["end_page"]) for x in man["parts"]])
          == set(range(1, 58)))
    check("and the page totals add up",
          sum(x["pages"] for x in man["parts"]) == 57)

    files = sorted((tmp / "parts").glob("*.pdf"))
    check("one file per part", len(files) == 3, [f.name for f in files])
    check("every file has the page count its name promises",
          all(pymupdf.open(f).page_count == (first_page_of(f.name) and
              man["parts"][i]["pages"]) for i, f in enumerate(files)),
          [(f.name, pymupdf.open(f).page_count) for f in files])

    # The first page of the first part must be the book's first page: this
    # is the regression that cost MacKay its cover.
    first = pymupdf.open(files[0])
    check("the cover is in the first part, not skipped",
          "page 1 body" in first[0].get_text(), repr(first[0].get_text()[:40]))
    first.close()
    last = pymupdf.open(files[-1])
    check("and the final page is in the last part",
          "page 57 body" in last[-1].get_text(), repr(last[-1].get_text()[:40]))
    last.close()
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
