"""Stage 1 on generated PDFs.

Each fixture is a PDF built here with the shape being tested -- a stub outline,
a contents page with leader dots, a contents list spanning two pages -- so the
rules are stated rather than inherited from whichever book happened to break.
"""
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "pipeline"))

import pymupdf  # noqa: E402

from pipeline.outline import (Entry, build, cover_front_matter,  # noqa: E402
                              find_contents_pages, parse_contents_page,
                              partition_quality, _strip_leader)

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


def entry(i, start, end):
    return Entry(i, "Chapter %d" % i, None, start, end, "test", 1.0)


print("\n-- partition quality")
book = 600
check("a healthy split is usable",
      partition_quality([entry(1, 1, 200), entry(2, 201, 400), entry(3, 401, 600)],
                        book)["usable"])
q = partition_quality([entry(1, 1, 600)], book)
check("one chapter for a whole book is not usable", not q["usable"], q)
check("and it says why", "only 1 chapter" in q["why"], q["why"])
q = partition_quality([entry(1, 1, 20), entry(2, 21, 40), entry(3, 41, 600)], book)
check("a chapter swallowing the book is not usable", not q["usable"], q)
check("and it says why", "%" in q["why"], q["why"])
check("no entries at all is not usable",
      not partition_quality([], book)["usable"])
check("entries marked missing do not count",
      not partition_quality(
          [Entry(1, "a", None, 1, 200, "t", 1.0, status="missing"),
           Entry(2, "b", None, 201, 400, "t", 1.0, status="missing"),
           Entry(3, "c", None, 401, 600, "t", 1.0, status="missing")],
          book)["usable"])

print("\n-- leader stripping")
check("trailing dots removed", _strip_leader("Symbol Codes . . . . . . .") == "Symbol Codes")
check("tight dots removed", _strip_leader("Stream Codes.......") == "Stream Codes")
check("a title with no leader is untouched",
      _strip_leader("Introduction to Information Theory")
      == "Introduction to Information Theory")
check("an ellipsis inside a title survives",
      _strip_leader("Prelude ... a fugue") == "Prelude ... a fugue")
check("a trailing ellipsis of three dots survives",
      _strip_leader("And so on...") == "And so on...")

tmp = Path(tempfile.mkdtemp(prefix="outline_"))
try:
    def make_pdf(path, contents_pages, body_pages, toc=None):
        doc = pymupdf.open()
        for spans in contents_pages:
            pg = doc.new_page()
            for x, y, text in spans:
                pg.insert_text((x, y), text, fontsize=11)
        # Body pages carry a printed folio, as a real book does: the printed
        # contents gives printed page numbers, and stage 1 can only turn those
        # into PDF indices by reading the folios off the pages.
        for n, title in enumerate(body_pages, 1):
            pg = doc.new_page()
            pg.insert_text((72, 90), title, fontsize=16)
            pg.insert_text((72, 140), "Body text for this chapter. " * 12, fontsize=10)
            pg.insert_text((300, 760), str(n), fontsize=10)
        doc.save(path)
        if toc:
            d = pymupdf.open(path)
            d.set_toc(toc)
            d.save(path, incremental=True, encryption=pymupdf.PDF_ENCRYPT_KEEP)
            d.close()
        doc.close()

    # A contents page whose entries are split into separate spans on one
    # baseline: title, leader dots, page number -- the common typeset shape.
    def toc_page(rows, y0=120):
        spans = [(105, 90, "Contents")]
        for n, (title, page) in enumerate(rows):
            y = y0 + n * 16
            spans.append((95, y, title))
            spans.append((95 + 6 * len(title) + 8, y, ". . . . . . . . . . . ."))
            spans.append((400, y, str(page)))
        return spans

    print("\n-- a contents page with leader dots in their own spans")
    # Five entries at least: a page with fewer folio-bearing lines is not
    # treated as a contents page, which is what keeps a table of results from
    # being mistaken for one.
    rows = [("Alpha Chapter", 1), ("Beta Chapter", 5), ("Gamma Chapter", 9),
            ("Delta Chapter", 13), ("Epsilon Chapter", 17)]
    body = []
    for title, _ in rows:
        body += [title] + ["continued"] * 3
    pdf1 = tmp / "leaders.pdf"
    make_pdf(pdf1, [toc_page(rows)], body)

    doc = pymupdf.open(pdf1)
    found = find_contents_pages(doc)
    check("contents page located", 0 in found, found)
    parsed = parse_contents_page(doc, 0)
    titles = [t for t, _, _, _ in parsed]
    check("every entry parsed", len(parsed) == len(rows), parsed)
    check("titles are clean of leader dots",
          all("." not in t for t in titles), titles)
    check("titles are the real ones", titles == [r[0] for r in rows], titles)
    check("page numbers paired correctly",
          [v for _, _, v, _ in parsed] == [r[1] for r in rows],
          [v for _, _, v, _ in parsed])
    doc.close()

    print("\n-- a contents list spanning two pages")
    rows_a = [("Alpha Chapter", 1), ("Beta Chapter", 5), ("Gamma Chapter", 9),
              ("Delta Chapter", 13), ("Epsilon Chapter", 17)]
    rows_b = [("Zeta Chapter", 21), ("Eta Chapter", 25), ("Theta Chapter", 29),
              ("Iota Chapter", 33), ("Kappa Chapter", 37)]
    # the continuation page carries no "Contents" heading, only entries
    cont = []
    for n, (title, page) in enumerate(rows_b):
        y = 120 + n * 16
        cont += [(95, y, title), (95 + 6 * len(title) + 8, y, ". . . . . . . ."),
                 (400, y, str(page))]
    body = []
    for title, _ in rows_a + rows_b:
        body += [title] + ["continued"] * 3
    pdf2 = tmp / "twopage.pdf"
    make_pdf(pdf2, [toc_page(rows_a), cont], body)

    doc = pymupdf.open(pdf2)
    found = find_contents_pages(doc)
    check("both contents pages located", found[:2] == [0, 1], found)
    doc.close()

    print("\n-- a stub outline is rejected in favour of the printed contents")
    # A body sized to the contents page, so the last chapter does not run on
    # past the final listed entry and look like a swallowed book.
    body_a = []
    for title, _ in rows_a:
        body_a += [title] + ["continued"] * 3
    pdf3 = tmp / "stub.pdf"
    make_pdf(pdf3, [toc_page(rows_a)], body_a,
             toc=[[1, "Front", 1], [1, "Chap 2", 4]])
    res = build(pdf3)
    check("bookmarks were present", res["bookmark_count"] == 2, res["bookmark_count"])
    check("but the printed contents was used", "printed-toc" in res["outline_source"],
          res["outline_source"])
    check("and the reason is recorded", "rejected" in res["outline_source"],
          res["outline_source"])
    check("a real split came out", len(res["chapters"]) >= 4, len(res["chapters"]))
    check("partition recorded as usable", res["partition"]["usable"], res["partition"])

    print("\n-- a good outline is still preferred")
    good = [[1, t, 2 + 4 * i] for i, (t, _) in enumerate(rows_a)]
    pdf4 = tmp / "goodtoc.pdf"
    make_pdf(pdf4, [toc_page(rows_a)], body_a, toc=good)
    res = build(pdf4)
    check("bookmarks used when they describe chapters",
          res["outline_source"] == "bookmarks", res["outline_source"])
    check("no rejection noted", "rejected" not in res["outline_source"])

    print("\n-- the pages before the first chapter")
    # Ranges used to be closed at one end only: the last entry ran to the
    # last page, but a contents list starts at the first thing it lists, so
    # the cover and the printed contents belonged to no chapter and were
    # never converted. MacKay lost four pages that way and read as a book
    # beginning at its preface.
    first = res["chapters"][0]
    check("front matter was given a chapter of its own",
          first["title"] == "Front Matter", first)
    check("starting at page 1 and stopping below the first listed chapter",
          (first["start_page"], first["end_page"]) == (1, 1), first)
    covered = set()
    for c in res["chapters"]:
        if c["status"] != "missing":
            covered |= set(range(c["start_page"], c["end_page"] + 1))
    whole = set(range(1, res["page_count"] + 1))
    check("every page of the pdf now belongs to some chapter",
          covered == whole, sorted(whole - covered))
    check("and the indices stay consecutive from 1",
          [c["index"] for c in res["chapters"]] == list(range(1, len(res["chapters"]) + 1)))

    print("\n-- and only when there is front matter to cover")
    left = cover_front_matter([entry(1, 1, 50), entry(2, 51, 100)])
    check("a book whose first chapter is page 1 is left alone",
          [e.title for e in left] == ["Chapter 1", "Chapter 2"],
          [e.title for e in left])
    got = cover_front_matter([Entry(1, "ghost", None, 1, 0, "t", 1.0, status="missing"),
                              entry(2, 9, 50)])
    check("a chapter stage 2 will skip does not count as covering page 1",
          (got[0].title, got[0].start_page, got[0].end_page) == ("Front Matter", 1, 8),
          [(e.title, e.start_page, e.end_page) for e in got])
    check("an empty outline gets nothing prepended", cover_front_matter([]) == [])
finally:
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
