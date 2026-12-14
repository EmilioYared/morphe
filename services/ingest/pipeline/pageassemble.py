"""Stitch a page-converted book into `book.md`. Locally, and cheaply.

This is the work the kernel used to do after the GPUs were finished with --
importing MinerU's output and assembling it -- moved to where it belongs.
Nothing here needs a GPU, so nothing here should cost an hour of one to
change. Re-running this on raw output already downloaded takes seconds, and
that is the whole point of the rearrangement.

The input is MinerU's own output directory, untouched: one directory per
converted part, each holding a `_content_list.json` whose blocks carry the
page they were found on, and an `images/` folder. The part's name gives its
first absolute page, so nothing depends on a manifest surviving.

Chapters come from the outline, applied here by page number. That is the
same exactness the chapter-shaped split was built to get -- a page range is
a page range -- but it arrives after the conversion instead of before it, so
a mistake in the outline costs a re-run of this file rather than a re-run of
the GPUs. And a page the outline forgets is still converted; it just lands
in whichever chapter claims its page.
"""
from __future__ import annotations

import json
import re
import shutil
from pathlib import Path

from assemble import book_slug, demote_headings, drop_repeated_title, normalise
from pagebook import Page, read_part
from pagesplit import first_page_of

IMAGE_LINK = re.compile(r"!\[\]\(\s*(?:\./)?images/([^)\s]+)\s*\)")


def part_dirs(raw_dir) -> list[Path]:
    """MinerU output directories whose names are page batches, in page order."""
    raw_dir = Path(raw_dir)
    found = []
    for d in raw_dir.iterdir() if raw_dir.is_dir() else []:
        if d.is_dir() and first_page_of(d.name) is not None:
            found.append(d)
    return sorted(found, key=lambda d: first_page_of(d.name) or 0)


def content_list_of(part_dir: Path) -> Path | None:
    """The block list MinerU wrote, whichever method directory it used."""
    for method in ("vlm", "auto", "ocr", "txt", "hybrid"):
        p = part_dir / method / (part_dir.name + "_content_list.json")
        if p.exists():
            return p
    return next(part_dir.rglob("*_content_list.json"), None)


def copy_images(part_dir: Path, dest_dir: Path, stem: str) -> int:
    """Lift a part's figures beside the book, under a name of their own.

    `book.md` sits one level above, so links are written relative to the
    library's book directory and the folder has to be named after the part
    or two parts' hashes would land in one place.
    """
    src = next((p for p in part_dir.rglob("images") if p.is_dir()), None)
    if not src:
        return 0
    out = dest_dir / (stem + "_images")
    out.mkdir(parents=True, exist_ok=True)
    n = 0
    for img in sorted(src.iterdir()):
        if img.is_file():
            shutil.copy2(img, out / img.name)
            n += 1
    return n


def relink(markdown: str, book_name: str, stem: str) -> str:
    """Point a part's figure links at where `copy_images` put them.

    Angle-bracketed, because a book's directory is named after its PDF and
    those names have spaces in them -- and a markdown URL ends at its first
    space. `UnderstandingDeepLearning 02 09 26 C/...` silently stopped being
    an image link at all, which cost that book every one of its 330 figures.
    Angle brackets are the CommonMark way to say the whole thing is the URL.
    """
    return IMAGE_LINK.sub(
        lambda m: "![](<%s/%s_images/%s>)" % (book_name, stem, m.group(1)), markdown)


def collect(raw_dir, dest_dir=None, book_name="") -> tuple[list[Page], dict]:
    """Every page of the book, in order, with figures relinked.

    Pages are keyed absolutely, so two parts cannot collide and a missing
    part leaves a hole that is visible rather than a book that silently
    renumbers itself.
    """
    pages: dict[int, Page] = {}
    stats = {"parts": 0, "images": 0, "skipped": []}

    for part in part_dirs(raw_dir):
        first = first_page_of(part.name)
        blocks_path = content_list_of(part)
        if first is None or blocks_path is None:
            stats["skipped"].append(part.name)
            continue

        blocks = json.loads(blocks_path.read_text(encoding="utf-8"))
        if dest_dir is not None:
            stats["images"] += copy_images(part, Path(dest_dir), part.name)

        for page in read_part(blocks, first_page=first):
            if dest_dir is not None or book_name:
                page.chunks = [relink(c, book_name, part.name) for c in page.chunks]
            # A page appearing twice means overlapping parts, which the
            # splitter cannot produce; last one wins rather than doubling.
            pages[page.number] = page
        stats["parts"] += 1

    return [pages[n] for n in sorted(pages)], stats


def assign(pages: list[Page], chapters: list[dict]) -> list[dict]:
    """Hand each page to the chapter whose printed range contains it.

    Chapters the converter produced nothing for are kept with no pages, so
    the gap is recorded instead of closing silently.
    """
    out = [{"chapter": c, "pages": []} for c in
           sorted(chapters, key=lambda c: (c.get("start_page", 0), c.get("index", 0)))]
    for page in pages:
        home = None
        for row in out:
            c = row["chapter"]
            if c.get("start_page", 0) <= page.number <= c.get("end_page", -1):
                home = row
                break
        # No chapter claims it: keep it with the last chapter that starts
        # before it, so no page of the book is dropped on the floor.
        if home is None:
            earlier = [r for r in out if r["chapter"].get("start_page", 0) <= page.number]
            home = earlier[-1] if earlier else (out[0] if out else None)
        if home is not None:
            home["pages"].append(page)
    return out


def prose_words(markdown) -> int:
    """Words of prose: not a heading, a table rule, a figure or a marker.

    Public because the partitioner counts the same thing, and two counters
    that disagree would put a unit's size in the index at odds with the size
    in the book's own frontmatter. Takes text or a list of lines.
    """
    lines = markdown.splitlines() if isinstance(markdown, str) else markdown
    n = 0
    for line in lines:
        t = line.strip()
        if not t or t.startswith(("#", "|", "![", "<!--", "<table")):
            continue
        n += len(t.split())
    return n


def assemble_pages(raw_dir, outline, out_path, book_name=None) -> dict:
    """Write `book.md`, and `page_index.json` beside it.

    The page index is a separate file rather than markers inside the book,
    and that is a deliberate choice with a measurement behind it. The
    chunker counts the words on every line that is not blank, a table rule
    or a figure, and an HTML comment is none of those -- so the 63 chapter
    markers already in a book contribute about 700 phantom words. Adding a
    marker per page would add 640 more lines, and teaching the chunker to
    skip comments moves MacKay from 215 spans to 213. That is a change to a
    chunker whose output is pinned against the Rust implementation, for the
    sake of bookkeeping, so the bookkeeping goes outside.

    `book.md` therefore stays what it was: prose, with one chapter marker
    each. The index carries the book's line and byte count so a reader can
    tell whether the two still describe the same file, instead of quietly
    pointing at the wrong lines.
    """
    raw_dir, out_path = Path(raw_dir), Path(out_path)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    if isinstance(outline, (str, Path)):
        outline = json.loads(Path(outline).read_text(encoding="utf-8"))

    name = book_name or out_path.parent.name
    pages, stats = collect(raw_dir, dest_dir=out_path.parent, book_name=name)
    rows = assign(pages, outline.get("chapters") or [])

    body: list[str] = []
    index: list[dict] = []
    empty: list[dict] = []

    def emit(block: str) -> int:
        """Append a blank-separated block; return its first line, 1-based."""
        if body:
            body.append("")
        first = len(body) + 1
        body.extend(block.split("\n"))
        return first

    for row in rows:
        c, got = row["chapter"], row["pages"]
        title = str(c.get("title") or "").strip() or "Untitled"
        if not got:
            empty.append({"index": c.get("index"), "title": title})
            continue

        emit("# " + title)
        emit("<!-- ke:chapter %s -->" % json.dumps(
            {"i": c.get("index"), "pages": "%s-%s" % (c.get("start_page"), c.get("end_page")),
             "n_pages": len(got), "stem": book_slug(title)},
            ensure_ascii=False))

        for page in got:
            md = page.markdown
            if not md:
                continue
            # The chapter title is the only H1; the printed page headings
            # the converter found are headings within it.
            md = drop_repeated_title(demote_headings(md), title).strip()
            if not md:
                continue
            start = emit(md)
            index.append({"n": page.number, "printed": page.printed,
                          "chapter": c.get("index"), "line": start,
                          "end_line": len(body)})

    words = prose_words(body)
    head = [
        "---",
        'book: "%s"' % book_slug(name),
        'title: "%s"' % name.replace('"', ""),
        'source_pdf: "%s"' % Path(str(outline.get("pdf") or "")).name.replace('"', ""),
        "pages: %d" % len(pages),
        "chapters: %d" % (len(rows) - len(empty)),
        "words: %d" % words,
        "---",
        "",
    ]
    # Everything recorded was relative to the body, which now starts below
    # the frontmatter.
    for row in index:
        row["line"] += len(head)
        row["end_line"] += len(head)

    lines = head + body
    text = "\n".join(lines) + "\n"
    # `newline=""` because the default translates every \n to \r\n on Windows,
    # which makes the file longer than the byte count recorded beside it and
    # so marks a freshly written index as stale. One line ending, everywhere.
    out_path.write_text(text, encoding="utf-8", newline="")

    index_path = out_path.parent / "page_index.json"
    index_path.write_text(json.dumps({
        "book": out_path.name,
        # What a reader checks before trusting the line numbers below.
        "book_lines": len(lines),
        "book_bytes": len(text.encode("utf-8")),
        "pages": index,
    }, indent=1, ensure_ascii=False), encoding="utf-8")

    return {"file": str(out_path), "index": str(index_path),
            "pages": len(pages), "indexed": len(index),
            "chapters": len(rows) - len(empty), "empty_chapters": empty,
            "words": words, **stats}


def main() -> None:
    import argparse
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("raw", help="MinerU output directory, one subdirectory per part")
    ap.add_argument("--outline", required=True, help="outline.json from stage 1")
    ap.add_argument("--out", required=True, help="where to write book.md")
    ap.add_argument("--name", help="book directory name, for figure links")
    args = ap.parse_args()

    info = assemble_pages(args.raw, args.outline, args.out, args.name)
    print("%(pages)d pages, %(chapters)d chapters, %(words)d words, "
          "%(images)d figures from %(parts)d parts" % info)
    if info["empty_chapters"]:
        print("no markdown for: " + ", ".join(
            "#%s %s" % (c["index"], c["title"]) for c in info["empty_chapters"]))


if __name__ == "__main__":
    main()
