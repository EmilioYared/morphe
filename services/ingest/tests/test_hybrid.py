"""A hybrid source: Markdown, PDFs and folders in the order given, with no Kaggle and no model."""
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))

import course  # noqa: E402
import hybridsource as hybrid  # noqa: E402

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


PNG = bytes.fromhex("89504e470d0a1a0a0000000d4948445200000001000000010806000000"
                    "1f15c4890000000d49444154789c6360000000020001e221bc330000000049454e44ae426082")


def pdf(path: Path, pages: int = 2) -> Path:
    import fitz
    doc = fitz.open()
    for i in range(pages):
        doc.new_page().insert_text((72, 100), "page %d" % (i + 1))
    doc.save(str(path))
    doc.close()
    return path


with tempfile.TemporaryDirectory() as t:
    t = Path(t)
    guide = t / "guide"
    (guide / "img").mkdir(parents=True)
    (guide / "img" / "fig one.png").write_bytes(PNG)
    (guide / "notes").mkdir()
    (guide / "10 Proofs.md").write_text("# Proofs\n\nSee ![a](img/fig%20one.png) and ![web](https://x.org/a.png).\n", encoding="utf-8")
    (guide / "2 Intro.md").write_text("---\ntitle: x\n---\n# Intro\n\nHello ![again](./img/fig one.png).\n"
                                      "<img src=\"img/fig one.png\" width=\"40\">\n![gone](img/nothere.png)\n", encoding="utf-8")
    (guide / "notes" / "1 Aside.md").write_text("No heading here.\n![up](../img/fig one.png)\n", encoding="utf-8")
    (guide / "readme.docx").write_bytes(b"x")
    loose = t / "Before anything.md"
    loose.write_text("# Before anything\n\nFirst words.\n", encoding="utf-8")
    deck = pdf(t / "Lecture 3 - Slides.pdf")

    print("\n-- expanding what was given")
    ex = hybrid.expand([str(loose), str(guide), str(deck), str(t / "missing.md")])
    names = [Path(x["path"]).name for x in ex["items"]]
    check("files keep the order given; a folder's own are by name, numbers as numbers",
          names == ["Before anything.md", "2 Intro.md", "10 Proofs.md", "1 Aside.md", "Lecture 3 - Slides.pdf"], names)
    check("a chapter is named by its first heading, else its file name",
          [x["title"] for x in ex["items"]] == ["Before anything", "Intro", "Proofs", "1 Aside", "Lecture 3 - Slides"],
          [x["title"] for x in ex["items"]])
    check("each says what it is", [x["type"] for x in ex["items"]] == ["md", "md", "md", "md", "pdf"])
    check("what is not a chapter is named, not dropped in silence",
          any("readme.docx" in s for s in ex["skipped"]) and any("missing.md" in e for e in ex["errors"]), ex)
    check("images are not chapters", not any("fig one" in s for s in ex["skipped"]))

    print("\n-- Markdown alone: made at once")
    md_only = [x for x in ex["items"] if x["type"] == "md"]
    out = hybrid.create(t / "src-md", "My guide", [dict(x) for x in md_only])
    check("no PDF, so no Kaggle", out["needs_convert"] is False and out["pdfs"] == 0, out)
    book = (t / "src-md" / "book.md").read_text(encoding="utf-8")
    rec = json.loads((t / "src-md" / "course.json").read_text(encoding="utf-8"))
    check("the record is a hybrid whose parts name their Markdown", rec["kind"] == "hybrid" and "md" in rec["lectures"][0]["parts"][0])
    check("the book says what it is", 'kind: "hybrid"' in book)
    heads = [ln[2:] for ln in book.split("\n") if ln.startswith("# ")]
    check("one chapter a file, in order", heads == ["Before anything", "Intro", "Proofs", "1 Aside"], heads)
    check("a file's own first heading is not said twice", book.count("# Intro") == 1 and "## Intro" not in book)
    check("its front matter is not text", "title: x" not in book)
    img = t / "src-md" / "parts" / "02-01" / "images" / "fig_one.png"
    check("a picture beside the Markdown is copied beside its chapter", img.is_file())
    check("and linked where a book's figures are served from",
          "![again](<src-md/parts/02-01/images/fig_one.png>)" in book and "![](<src-md/parts/02-01/images/fig_one.png>)" in book, book)
    check("a link going up out of a sub-folder is followed",
          (t / "src-md" / "parts" / "04-01" / "images" / "fig_one.png").is_file())
    check("a picture on the web is left as written", "](https://x.org/a.png)" in book)
    check("a picture that is not there says so, rather than linking nowhere",
          "*(image not found: img/nothere.png)*" in book and "nothere.png)" not in book.replace("nothere.png)*", ""))
    check("every chapter is body, none front or back matter", book.count('"role": "body"') == 4)

    print("\n-- Markdown and a PDF: the PDF waits for Kaggle")
    mixed = [dict(ex["items"][0]), dict(ex["items"][4]), dict(ex["items"][1])]
    out = hybrid.create(t / "src-mix", "Mixed", mixed)
    check("a PDF means Kaggle", out["needs_convert"] is True and out["pdfs"] == 1 and "book" not in out, out)
    check("its Markdown is read already", (t / "src-mix" / "parts" / "01-01" / "book.md").is_file()
          and (t / "src-mix" / "parts" / "03-01" / "book.md").is_file())
    st = course.stitch(t / "src-mix")
    check("stitched before the PDF converts: the PDF's chapter is named as missing, the rest are there",
          st["lectures"] == 2 and len(st["missing"]) == 1 and "Lecture 3 - Slides.pdf" in st["missing"][0], st)
    # The conversion, as Kaggle would leave it.
    d = course.part_dir(t / "src-mix", 2, 1)
    d.mkdir(parents=True)
    (d / "book.md").write_text('---\nbook: "02-01"\npages: 2\n---\n\n# Slides\n\nThe deck\'s words.\n', encoding="utf-8")
    st = course.stitch(t / "src-mix")
    book = (t / "src-mix" / "book.md").read_text(encoding="utf-8")
    heads = [ln[2:] for ln in book.split("\n") if ln.startswith("# ")]
    check("once converted, every chapter in the order given", heads == ["Before anything", "Lecture 3 - Slides", "Intro"] and not st["missing"], heads)
    check("each part says which file it came from", '"md": "Before anything.md"' in book and '"pdf": "Lecture 3 - Slides.pdf"' in book)
    check("convert does nothing to Markdown, and asks Kaggle for nothing already done",
          course.convert_merged(t / "src-mix") == {"merged": 0, "parts": []})

    print("\n-- refused")
    try:
        hybrid.create(t / "src-md", "Again", [dict(md_only[0])])
        check("a source is not made twice", False)
    except SystemExit:
        check("a source is not made twice", True)
    try:
        hybrid.create(t / "src-none", "Lost", [{"path": str(t / "nope.md"), "type": "md", "title": "x"}])
        check("a file that is not there is refused", False)
    except SystemExit as e:
        check("a file that is not there is refused", "nope.md" in str(e))

    print("\n-- uploads keep their folder")
    staged = t / "Courses" / "_staged" / "b1"
    (staged / "g" / "img").mkdir(parents=True)
    (staged / "g" / "img" / "p.png").write_bytes(PNG)
    (staged / "g" / "a.md").write_text("# A\n\n![p](img/p.png)\n", encoding="utf-8")
    out = hybrid.create(t / "Courses" / "up", "Up", [{"path": str(staged / "g" / "a.md"), "type": "md", "title": "A"}])
    check("the whole upload moves into the source, so its pictures come too",
          not staged.exists() and (t / "Courses" / "up" / "files" / "b1" / "g" / "img" / "p.png").is_file()
          and (t / "Courses" / "up" / "parts" / "01-01" / "images" / "p.png").is_file(), out)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
