"""Hide a converted book's page furniture from the stages after it.

    python pipeline/clean.py <book.md>              # report what it would hide
    python pipeline/clean.py <book.md> --apply      # write the clean view
    python pipeline/clean.py <book.md> --undo       # drop the clean view

A PDF repeats things on its pages that are not the book: running headers and footers, a
copyright or pre-publication notice, page numbers. A converter that reads each page as text
keeps them, so a 475-page book can carry 478 copies of a four-paragraph notice in the middle of
its proofs, and every stage after it counts, cuts, teaches and quotes them.

`book.md` is never changed: it is what the conversion produced, and the reader compares it
against the scan. This writes a view beside it instead:

  * `clean.json`: what was hidden, each block with how often it repeats, and the words hidden,
    guarded by the size of the `book.md` it was read from;
  * `book.clean.md`: `book.md` without those paragraphs;
  * `page_index.clean.json`: the page index renumbered to the clean text's lines.

Partition cuts the clean text when there is one and records it in `partition.json` (`"book"`),
and every later stage reads the text that file names, so they all agree on what line 120 is.

What counts as furniture is mechanical, not a model's judgment: a paragraph (blank-line
separated, outside math and code, not a heading) whose text, with numbers and spacing
normalised, recurs on more than a fifth of the book's pages. Prose does not repeat like that;
a notice on every page does. Sections such as an appendix are not hidden here: Partition marks
front and back matter, and only body units are taught.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from datetime import date
from pathlib import Path

#: A paragraph repeated on more than this share of the pages is the page's, not the book's.
SHARE = 0.2
#: And at least this often, so a short book's coincidences are not furniture.
FLOOR = 8

CLEAN_MD = "book.clean.md"
CLEAN_JSON = "clean.json"
CLEAN_INDEX = "page_index.clean.json"
#: Blocks the reader chose to keep, by key (`--keep`): they stay in the text whatever their count.
CLEAN_KEEP = "clean.keep.json"


#: A paragraph this short may differ only in its numbers and still be one block: a running
#: header with its page number, a date line. A longer one must match number for number, since
#: prose that differs only in its numbers ("Lemma 3.1 holds", "Lemma 3.2 holds") is still prose.
SHORT = 12


def _key(par: str) -> str:
    """A paragraph's words, which is what copies of one block share: they differ in how the
    converter read an icon or a dash on each page (a link icon came out as three different
    emoji), never in their words. In a short paragraph, numbers count as one `#`."""
    words = re.sub(r"[^a-z0-9]+", " ", par.lower()).strip()
    return re.sub(r"\d+", "#", words) if len(words.split()) <= SHORT else words


def paragraphs(lines: list[str]) -> list[tuple[int, int, bool]]:
    """Each paragraph as (first line, last line, can be furniture), 0-based and inclusive.
    Math blocks (`$$`), code fences and headings are never furniture, nor is the frontmatter."""
    out: list[tuple[int, int, bool]] = []
    i, n = 0, len(lines)
    fence = math = False
    if lines and lines[0].strip() == "---":
        j = 1
        while j < n and lines[j].strip() != "---":
            j += 1
        out.append((0, min(j, n - 1), False))
        i = j + 1
    while i < n:
        if not lines[i].strip():
            i += 1
            continue
        start = i
        eligible = True
        while i < n and (lines[i].strip() or fence or math):
            s = lines[i].strip()
            if s.startswith("```"):
                fence = not fence
                eligible = False
            elif s == "$$" or s.startswith("$$") and not s.endswith("$$") or (s.endswith("$$") and not s.startswith("$$")):
                math = not math if s == "$$" else math
                eligible = False
            if s.startswith("#") or math or fence:
                eligible = False
            i += 1
        out.append((start, i - 1, eligible))
    return out


def find(text: str, pages: int, keep: frozenset[str] | set[str] = frozenset()) -> dict:
    """What would be hidden: the furniture blocks, and the paragraphs that are copies of them.
    A block whose key is in `keep` is listed, marked kept, and hidden nowhere."""
    lines = text.replace("\r\n", "\n").split("\n")
    pars = paragraphs(lines)
    keyed = [(a, b, _key("\n".join(lines[a:b + 1]))) for a, b, ok in pars if ok]
    counts = Counter(k for _, _, k in keyed if len(re.sub(r"[^a-z]", "", k)) >= 3 or k == "#")
    need = max(FLOOR, int(SHARE * max(pages, 1)) + 1)
    furniture = {k for k, c in counts.items() if c >= need}
    hidden = [(a, b) for a, b, k in keyed if k in furniture and k not in keep]
    blocks = []
    for k in sorted(furniture, key=lambda k: -counts[k]):
        a, b = next((a, b) for a, b, kk in keyed if kk == k)
        blocks.append({"text": "\n".join(lines[a:b + 1])[:400], "count": counts[k], "key": k, "kept": k in keep,
                       "lines": [aa + 1 for aa, _, kk in keyed if kk == k]})
    words = sum(len(" ".join(lines[a:b + 1]).split()) for a, b in hidden)
    return {"lines": lines, "hidden": hidden, "blocks": blocks, "words": words, "needed": need}


def view(lines: list[str], hidden: list[tuple[int, int]]) -> tuple[list[str], dict[int, int]]:
    """The clean text, and for each kept line of `book.md` (1-based) its line in the clean text.
    A hidden paragraph takes the blank line after it with it, so no gaps pile up."""
    drop: set[int] = set()
    for a, b in hidden:
        drop.update(range(a, b + 1))
        if b + 1 < len(lines) and not lines[b + 1].strip():
            drop.add(b + 1)
    out, where = [], {}
    for i, line in enumerate(lines):
        if i in drop:
            continue
        out.append(line)
        where[i + 1] = len(out)
    return out, where


def clean_index(index: dict, where: dict[int, int]) -> dict:
    """The page index on the clean text's lines. A page whose every line was hidden is dropped;
    a page's range shrinks to the lines it kept."""
    pages = []
    for p in index.get("pages") or []:
        kept = [where[l] for l in range(p["line"], p["end_line"] + 1) if l in where]
        if kept:
            pages.append({**p, "line": kept[0], "end_line": kept[-1]})
    return {**index, "book": CLEAN_MD, "pages": pages}


def _guard(text: str) -> dict:
    lines = text.split("\n")
    return {"book_lines": len(lines) - 1 if lines and lines[-1] == "" else len(lines),
            "book_bytes": len(text.encode("utf-8"))}


def page_count(book_md: Path) -> int:
    idx = book_md.parent / "page_index.json"
    if idx.exists():
        return len(json.loads(idx.read_text(encoding="utf-8")).get("pages") or [])
    return 0


def kept(book_md) -> set[str]:
    """The blocks chosen to stay in the text, by key."""
    f = Path(book_md).parent / CLEAN_KEEP
    try:
        return set(json.loads(f.read_text(encoding="utf-8")))
    except (OSError, ValueError):
        return set()


def choose(book_md, key: str, keep: bool) -> None:
    """Keep a block in the text, or let it be hidden again."""
    chosen = kept(book_md)
    if keep:
        chosen.add(key)
    else:
        chosen.discard(key)
    f = Path(book_md).parent / CLEAN_KEEP
    if chosen:
        f.write_text(json.dumps(sorted(chosen), indent=1, ensure_ascii=False), encoding="utf-8")
    else:
        f.unlink(missing_ok=True)


def report(book_md) -> dict:
    """What cleaning would hide, without writing anything."""
    book_md = Path(book_md)
    text = book_md.read_text(encoding="utf-8").replace("\r\n", "\n")
    pages = page_count(book_md)
    f = find(text, pages, kept(book_md))
    return {"source": book_md.name, **_guard(text), "pages": pages, "needed": f["needed"],
            "blocks": [on_pages(b, book_md) for b in f["blocks"]], "paragraphs": len(f["hidden"]),
            "words": f["words"], "total_words": len(text.split())}


def on_pages(block: dict, book_md: Path) -> dict:
    """A furniture block with the pages its copies sit on (0-based, in the page index's order) in
    place of their lines, so a page can show where in the book it recurs."""
    idx = book_md.parent / "page_index.json"
    spans = (json.loads(idx.read_text(encoding="utf-8")).get("pages") or []) if idx.exists() else []
    hits, j = [], 0
    for line in sorted(block.get("lines") or []):
        while j < len(spans) and spans[j]["end_line"] < line:
            j += 1
        if j < len(spans) and spans[j]["line"] <= line:
            hits.append(j)
    return {k: v for k, v in block.items() if k != "lines"} | {"on_pages": hits}


def apply(book_md) -> dict:
    """Write the clean view beside `book.md`, which is left as it is."""
    book_md = Path(book_md)
    text = book_md.read_text(encoding="utf-8").replace("\r\n", "\n")
    pages = page_count(book_md)
    f = find(text, pages, kept(book_md))
    out, where = view(f["lines"], f["hidden"])
    clean = "\n".join(out)
    (book_md.parent / CLEAN_MD).write_text(clean, encoding="utf-8", newline="\n")
    idx = book_md.parent / "page_index.json"
    if idx.exists():
        ci = clean_index(json.loads(idx.read_text(encoding="utf-8")), where)
        ci.update(_guard(clean))
        (book_md.parent / CLEAN_INDEX).write_text(json.dumps(ci, indent=1, ensure_ascii=False), encoding="utf-8")
    rec = {"source": book_md.name, **_guard(text), "made": date.today().isoformat(), "pages": pages,
           "needed": f["needed"], "blocks": [on_pages(b, book_md) for b in f["blocks"]], "paragraphs": len(f["hidden"]), "words": f["words"],
           "total_words": len(text.split()), "clean": CLEAN_MD}
    (book_md.parent / CLEAN_JSON).write_text(json.dumps(rec, indent=1, ensure_ascii=False), encoding="utf-8")
    return rec


def undo(book_md) -> None:
    """Drop the clean view: the later stages read `book.md` again once Partition cuts it."""
    d = Path(book_md).parent
    for name in (CLEAN_MD, CLEAN_JSON, CLEAN_INDEX):
        (d / name).unlink(missing_ok=True)


def teaching_text(book_md) -> Path:
    """The text Partition should cut: the clean view when there is one and it was made from the
    `book.md` that is there now, else `book.md`."""
    book_md = Path(book_md)
    rec = book_md.parent / CLEAN_JSON
    clean = book_md.parent / CLEAN_MD
    if book_md.name != "book.md" or not rec.exists() or not clean.exists():
        return book_md
    r = json.loads(rec.read_text(encoding="utf-8"))
    now = _guard(book_md.read_text(encoding="utf-8").replace("\r\n", "\n"))
    return clean if (r.get("book_lines"), r.get("book_bytes")) == (now["book_lines"], now["book_bytes"]) else book_md


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("book", help="a converted book.md")
    ap.add_argument("--apply", action="store_true", help="write the clean view")
    ap.add_argument("--undo", action="store_true", help="drop the clean view")
    ap.add_argument("--keep", metavar="KEY", help="keep a block in the text (its key, from the report)")
    ap.add_argument("--unkeep", metavar="KEY", help="let a kept block be hidden again")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    if a.keep or a.unkeep:
        choose(a.book, a.keep or a.unkeep, bool(a.keep))
        # A view already written is written again, so the stages after it see the choice.
        r = apply(a.book) if (Path(a.book).parent / CLEAN_JSON).exists() else report(a.book)
    elif a.undo:
        undo(a.book)
        r = {"undone": True}
    else:
        r = apply(a.book) if a.apply else report(a.book)
    if a.json:
        print(json.dumps(r, ensure_ascii=False))
        return
    if "blocks" in r:
        print("%d paragraphs hidden, %d of %d words, from %d block(s) repeated on at least %d of %d pages"
              % (r["paragraphs"], r["words"], r["total_words"], len(r["blocks"]), r["needed"], r["pages"]))
        for b in r["blocks"]:
            print("  x%d  %s" % (b["count"], b["text"].replace("\n", " ")[:110]))
    else:
        print("the clean view is gone; cut the book again so the later stages read book.md")


if __name__ == "__main__":
    main()
