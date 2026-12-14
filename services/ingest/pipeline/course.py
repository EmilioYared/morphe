"""A course of lecture PDFs, read in the order the lecturer sent them.

A course is the first source whose **order is given rather than found**.

A book has one PDF and its order is the binding. A paper has one PDF and
its order is the section numbering. A playlist arrives from an API that
hands back a position per video. A course arrives as a folder of PDFs, and
the only thing that knows what comes after Lecture 02 is the person who
sat in the lectures.

Names usually say it. The folder this was built against is nine files:

    Lecture 00-Introduction.pdf
    Lecture 01-Introduction to Machine Learning.pdf
    Lecture 02 - Neural Networks_part1_Introduction.pdf
    Lecture 02 - Neural Networks_part2_Perceptron.pdf
    Lecture 03 - MLP.pdf
    ...

-- eight lectures in nine files, three separator styles, and one lecture
split in two. All of that is readable, so this module reads it. But a
proposal is all it is: `propose` returns what it inferred **and whether it
inferred anything**, because a folder of `scan_001.pdf` or
`WhatsApp Image 2026-10-02.pdf` carries no order at all, and the honest
answer there is "this is the order you gave me", not a confident guess
that silently teaches a course backwards. A map keyed to the wrong lecture
is worse than no map, because nothing downstream can tell.

**A lecture is a chapter; a part is not.** `Lecture 02 part1` and
`Lecture 02 part2` are one chapter in two files -- the lecturer split a
slide deck, not the subject. Emitting them as two chapters would give the
partitioner two half-chapters to cut and would have the global map record
"Neural Networks" arriving twice. So parts concatenate inside one chapter,
in part order, which is what `stitch` does.

Nothing here converts a PDF. Each part goes through the same MinerU route
as any other PDF; this module decides what order they go in, groups them,
and stitches the markdown that comes back into the one `book.md` every
later stage already reads.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

# `Lecture 02`, `Lect. 2`, `L03`, `Week 4` -- the number is what matters and
# the word in front of it varies by lecturer. Anchored at a word boundary so
# a `2` inside a title ("Part 2 of the proof") is not mistaken for the index.
# Closed with `(?!\d)` rather than `\b`, because an underscore is a word
# character: `\b` does not match between the `1` and the `_` of
# `part1_Introduction`, which is exactly how these files are named. It cost
# the part number and left "part1 Introduction" sitting in the title.
LECTURE = re.compile(
    r"\b(?:lecture|lect|lec|week|wk|session|class|chapter|chap|ch|l)"
    r"\s*\.?\s*(\d{1,3})(?!\d)",
    re.I,
)
# `_part1_`, `-part 2-`, `(part 3)`. The trailing group is the part's own
# title, which is kept: "Perceptron" says more than "part 2".
#
# Opened with `(?<![A-Za-z])` for the same reason it is closed with
# `(?!\d)`: `\bpart` fails in `Networks_part1` too, because the `_` before
# the `p` is a word character as well. A letter-only lookbehind still
# refuses the `part` inside `department`.
PART = re.compile(r"[\s_\-(]*(?<![A-Za-z])part\s*\.?\s*(\d{1,2})(?!\d)[\s_\-).]*", re.I)
# A leading separator run, after the lecture number has been removed.
LEAD = re.compile(r"^[\s_\-–—:.]+")
TRAIL = re.compile(r"[\s_\-–—:.]+$")


def _clean(s: str) -> str:
    """A title as a human would write it, from a filename."""
    s = s.replace("_", " ")
    s = re.sub(r"\s{2,}", " ", s)
    return TRAIL.sub("", LEAD.sub("", s)).strip()


def read(pdf: Path) -> dict:
    """What one filename says about where it belongs.

    Returns the lecture number and part number when the name carries them,
    and `None` when it does not -- never a default of 1, because "no number
    here" and "lecture 1" are different facts and only the first of them
    means the caller has to decide.
    """
    stem = Path(pdf).stem
    lec = LECTURE.search(stem)
    n = int(lec.group(1)) if lec else None

    rest = (stem[: lec.start()] + " " + stem[lec.end():]) if lec else stem
    part = PART.search(rest)
    p = int(part.group(1)) if part else None
    if part:
        # What follows the part number is the part's own subject; what came
        # before it is the lecture's.
        head = rest[: part.start()]
        tail = rest[part.end():]
        return {"pdf": str(pdf), "stem": stem, "lecture": n, "part": p,
                "title": _clean(head), "part_title": _clean(tail)}
    return {"pdf": str(pdf), "stem": stem, "lecture": n, "part": None,
            "title": _clean(rest), "part_title": ""}


def propose(paths: list) -> dict:
    """An ordered course from a set of PDFs, and how much of it was guessed.

    `ordered` is always a complete answer -- every PDF appears exactly once,
    so the caller can convert immediately if the proposal looks right. What
    varies is `inferred`: with it false, the sequence is simply the order
    the caller passed in, and saying so is the point. The desk shows an
    un-inferred proposal as a list to be put right rather than a result.
    """
    rows = [read(Path(p)) for p in paths]
    nums = [i for i, r in enumerate(rows) if r["lecture"] is not None]
    inferred = ("all" if len(nums) == len(rows) and rows
                else "none" if not nums
                else "partial")

    # A partial read is the common real folder: eight numbered lectures and
    # a syllabus. Falling back to alphabetical over that one file would
    # throw away eight facts to avoid admitting one gap, so the numbered
    # files keep their order and the rest come back as `unplaced` for
    # someone to put somewhere. They are not silently appended: a file
    # nobody placed is a file whose position nobody knows.
    unplaced = [rows[i] for i in range(len(rows)) if i not in set(nums)] \
        if inferred == "partial" else []

    if inferred == "none":
        order = list(range(len(rows)))
    else:
        # Stable within a lecture: an unnumbered part keeps the caller's
        # order rather than jumping ahead of `part 1`.
        order = sorted(nums,
                       key=lambda i: (rows[i]["lecture"],
                                      rows[i]["part"] if rows[i]["part"] else 0,
                                      i))

    lectures: list[dict] = []
    for i in order:
        r = rows[i]
        key = r["lecture"] if inferred != "none" else len(lectures) + 1
        if inferred != "none" and lectures and lectures[-1]["n"] == key:
            lectures[-1]["parts"].append(r)
            # Two files in one lecture: the chapter keeps the title they
            # agree on, and each part keeps its own.
            if not lectures[-1]["title"] and r["title"]:
                lectures[-1]["title"] = r["title"]
        else:
            lectures.append({"n": key, "title": r["title"] or r["stem"],
                             "parts": [r]})

    split = sum(1 for x in lectures if len(x["parts"]) > 1)
    placed = len(rows) - len(unplaced)
    counted = "%d lecture%s from %s file%s%s" % (
        len(lectures), "" if len(lectures) == 1 else "s",
        # "from 9 of 10 files" when one was left unplaced: "in 10 files"
        # would claim every file ended up in a lecture.
        placed if placed == len(rows) else "%d of %d" % (placed, len(rows)),
        "" if placed == 1 else "s",
        ", %d split across parts" % split if split else "")

    if not rows:
        note = "No PDFs."
    elif inferred == "all":
        note = ("Read from the filenames: %s. Check the order before "
                "converting." % counted)
    elif inferred == "partial":
        one = len(unplaced) == 1
        note = ("Read from the filenames: %s. %d file%s carr%s no lecture "
                "number, so %s not placed -- say where %s, or leave %s out."
                % (counted, len(unplaced), "" if one else "s",
                   "ies" if one else "y",
                   "it is" if one else "they are",
                   "it goes" if one else "they go",
                   "it" if one else "them"))
    else:
        note = ("No lecture number in any of %d filename%s, so this is the "
                "order you gave -- not an order read from the names. Put it "
                "right here: nothing downstream can tell a course taught in "
                "the wrong order from one taught in the right one."
                % (len(rows), "" if len(rows) == 1 else "s"))

    return {"inferred": inferred, "note": note, "files": len(rows),
            "lectures": lectures, "unplaced": unplaced}


def register(out_dir, title: str, lectures: list, origin: str = "") -> dict:
    """Write the `course.json` that makes a folder a course.

    The order lives here and nowhere else. It is not re-derived from the
    filenames at convert time: the point of the desk's list is that a
    person can overrule the names, and a stage that re-read them would
    quietly undo that.
    """
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    rec = {
        "kind": "course",
        "title": title,
        "origin": origin,
        "lectures": [
            {"n": i + 1,
             "label": lec.get("title") or ("Lecture %s" % lec.get("n")),
             "parts": [{"pdf": p["pdf"],
                        "part": j + 1,
                        "title": p.get("part_title", "")}
                       for j, p in enumerate(lec["parts"])]}
            for i, lec in enumerate(lectures)
        ],
    }
    rec["files"] = sum(len(x["parts"]) for x in rec["lectures"])
    path = out / "course.json"
    path.write_text(json.dumps(rec, indent=2, ensure_ascii=False), encoding="utf-8")
    return rec


def load(out_dir) -> dict:
    """The registration, or a KeyError naming what is missing."""
    p = Path(out_dir) / "course.json"
    if not p.exists():
        raise KeyError("no course.json in %s" % out_dir)
    return json.loads(p.read_text(encoding="utf-8"))


def part_dir(out_dir, lec_n: int, part_n: int) -> Path:
    """Where one part's converted markdown lands.

    One directory per part rather than one per course: each part is its own
    MinerU run, and two runs writing `markdown/` in the same folder would
    have the second overwrite the first.
    """
    return Path(out_dir) / "parts" / ("%02d-%02d" % (lec_n, part_n))


FRONT = re.compile(r"^---\s*\n.*?\n---\s*\n", re.S)
# A part's own chapter markers describe the part. The lecture is the chapter
# here, so they are dropped and one is written per lecture instead --
# otherwise a two-part lecture arrives as two chapters and the global map
# records its subject twice.
CHAPTER_MARK = re.compile(r"^<!--\s*ke:chapter\s*\{.*?\}\s*-->\s*$", re.M)
CHAPTER_H1 = re.compile(r"^#\s+")
FRONT_KEY = re.compile(r'^(\w+):\s*"?([^"\n]*)"?\s*$', re.M)
# The target of a markdown image, with the angle brackets MinerU writes
# around a path kept as their own groups so a rewrite can put them back.
FIGURE = re.compile(r"(!\[[^\]]*\]\()(<?)([^)>]+)(>?\))")


def _refigure(md: str, prefix: str) -> str:
    """Re-root a part's figure paths on the stitched book's directory.

    A part's are relative to `parts/`, because that is where its own
    `book.md` sits. The stitched book is a directory higher, so each one
    has to gain the course's own name and `parts/` or it resolves to
    nothing: `figureInSource` resolves a figure against the *parent* of the
    source directory, which is what makes a book's `<book name>/figure.jpg`
    work, and a course has to meet the same convention.

    Absolute and remote targets are left alone -- they are not ours to
    rebase, and no part has been seen to carry one.
    """
    def one(m: "re.Match") -> str:
        head, lt, target, tail = m.groups()
        if target.startswith(("/", "../", "http://", "https://", "data:")):
            return m.group(0)
        return "%s%s%s%s%s" % (head, lt, prefix, target, tail)

    return FIGURE.sub(one, md)


def _body(md: str, prefix: str = "") -> tuple:
    """One part's prose, and a map from its line numbers to the result's.

    Two things that used to be thrown away are kept.

    A part's `# Slide 7: Activation functions` headings are *its* chapters,
    but in a converted deck they are also the only record of where one
    slide ends and the next begins. Deleting them outright left a lecture
    as one undivided wall of prose; they are demoted to `##` instead, so
    the lecture keeps the single `#` a chapter needs and every slide title
    survives beneath it.

    The line map is what lets a part's `page_index.json` be rebased onto
    the stitched book. Dropping frontmatter and markers and collapsing
    blank runs each move every line after them, and `readPageIndex` only
    rejects an index whose line *count* is wrong -- a shifted index passes
    that check and then points the viewer at the wrong prose, which is
    worse than having no index at all.
    """
    lines = md.split("\n")
    first = 0
    if lines and lines[0].strip() == "---":
        for j in range(1, len(lines)):
            if lines[j].strip() == "---":
                first = j + 1
                break

    out: list = []
    amap: dict = {}
    blank = False

    for n in range(first, len(lines)):
        ln = lines[n]
        if CHAPTER_MARK.match(ln):
            continue
        if not ln.strip():
            blank = True
            continue
        # Any run of blank lines becomes one, and a run before the first
        # kept line becomes none -- `out` is still empty there.
        if blank and out:
            out.append("")
        blank = False
        if CHAPTER_H1.match(ln):
            ln = "#" + ln
        if prefix:
            ln = _refigure(ln, prefix)
        # Both sides 1-based, like the line numbers in a page index.
        amap[n + 1] = len(out) + 1
        out.append(ln)

    return "\n".join(out), amap


def _pages(md: str) -> int:
    m = FRONT.match(md)
    if not m:
        return 0
    for k, v in FRONT_KEY.findall(m.group(0)):
        if k == "pages":
            try:
                return int(v)
            except ValueError:
                return 0
    return 0


def _snap(amap: dict, keys: list, line, forward: bool):
    """One of a page's bounds, moved onto a line that survived stitching.

    Every bound in a real part lands on prose, so this almost always just
    looks the line up. When one falls on a line this stitch dropped -- a
    blank run, a chapter marker -- it moves inward to the nearest surviving
    line instead of dropping the page: a lost page leaves a hole the viewer
    cannot tell apart from prose that was never indexed at all.
    """
    if line is None:
        return None
    hit = amap.get(line)
    if hit is not None:
        return hit
    import bisect
    if forward:
        i = bisect.bisect_left(keys, line)
        return amap[keys[i]] if i < len(keys) else None
    i = bisect.bisect_right(keys, line) - 1
    return amap[keys[i]] if i >= 0 else None


def _part_index(d: Path) -> list:
    """One part's recorded pages, or nothing if it has no index."""
    try:
        raw = json.loads((d / "page_index.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    return raw.get("pages") or []


def stitch(course_dir, slug: str = "") -> dict:
    """Every converted part, in order, as the one `book.md` the desk reads.

    A lecture becomes a chapter with the heading and `ke:chapter` marker
    `partition.py` looks for; its parts are concatenated inside it, each
    behind a `<!-- ke:part -->` line that records which PDF the prose came
    from. Provenance rather than structure, so it is a comment:
    `prose_words` skips a line starting with `<!--`, which means it costs
    nothing in any word count and a later stage can still say which deck a
    passage was on.

    A part whose conversion has not finished is skipped and named in
    `missing`, rather than silently leaving a hole in a chapter: a course
    stitched from half its parts would partition and map cleanly, and
    nothing downstream could tell.

    `page_index.json` is written beside the book, rebased from the parts'
    own. Without it the desk cannot put a passage next to the slide it came
    from -- `readPageIndex` returns nothing, the paged view turns itself
    off, and the PDF can only follow whole chapters.

    Only the first part of a lecture is indexed, because only its PDF is
    served: a chapter is a lecture and `coursePdf` answers with `parts[0]`.
    Numbering a second part's pages on after the first would aim the viewer
    past the end of the PDF it is actually showing, so those pages are left
    unindexed and named in `unindexed`, and that prose falls back to
    following its chapter.
    """
    root = Path(course_dir)
    prepare_md(root)
    rec = load(root)
    name = slug or root.name
    prefix = "%s/parts/" % root.name

    chapters: list = []
    missing: list = []
    unindexed: list = []
    index: list = []
    out: list = []
    pages = 0

    for lec in rec["lectures"]:
        bodies: list = []
        for p in lec["parts"]:
            d = part_dir(root, lec["n"], p["part"])
            md_path = d / "book.md"
            if not md_path.exists():
                missing.append("%s part %s (%s)"
                               % (lec["label"], p["part"], _source_name(p)))
                continue
            raw = md_path.read_text(encoding="utf-8")
            n_pages = _pages(raw)
            pages += n_pages
            body, amap = _body(raw, prefix)
            bodies.append((body, amap, d, n_pages, p))
        if not bodies:
            continue

        # The lecture's own span, for the chapter marker: the pages of the
        # part whose PDF this chapter serves.
        served = bodies[0][3]
        chapters.append({"i": len(chapters) + 1, "title": lec["label"],
                         "parts": len(bodies), "pages": served})
        out += [
            "# %s" % lec["label"],
            "",
            "<!-- ke:chapter %s -->" % json.dumps(
                # `role` because a course has no front or back matter: every
                # lecture is body, and the book heuristics would call a short
                # deck a title page. See `partition.chapter_role`.
                {"i": len(chapters), "role": "body",
                 "pages": "1-%d" % served if served else "",
                 "n_pages": served,
                 "lecture": lec["n"], "parts": len(bodies),
                 "stem": re.sub(r"[^a-z0-9]+", "-", lec["label"].lower()).strip("-")},
                ensure_ascii=False),
            "",
        ]

        for k, (body, amap, d, _n, p) in enumerate(bodies):
            out.append("<!-- ke:part %s -->" % json.dumps(
                {"lecture": lec["n"], "part": p.get("part", k + 1),
                 "title": p.get("title", ""), **({"md": Path(p["md"]).name} if p.get("md") else {"pdf": Path(p.get("pdf", "")).name})},
                ensure_ascii=False))
            out.append("")
            at = len(out)          # lines already written before this body
            out += body.split("\n")
            out.append("")

            if k:
                unindexed.append("%s part %s" % (lec["label"], p.get("part", k + 1)))
                continue
            keys = sorted(amap)
            for row in _part_index(d):
                a = _snap(amap, keys, row.get("line"), True)
                b = _snap(amap, keys, row.get("end_line"), False)
                if a is None or b is None:
                    continue
                index.append({"n": row.get("n"), "printed": row.get("printed"),
                              "line": a + at, "end_line": b + at})

    body = "\n".join(out).rstrip() + "\n"
    words = sum(len(ln.split()) for ln in body.split("\n")
                if not ln.lstrip().startswith(("<!--", "#")))
    front = [
        "---",
        'book: "%s"' % name,
        'title: "%s"' % rec["title"],
        'kind: "%s"' % rec.get("kind", "course"),
        "lectures: %d" % len(chapters),
        "pages: %d" % pages,
        "chapters: %d" % len(chapters),
        "words: %d" % words,
        "---",
        "",
    ]
    # `len(front) - 1`, not `len(front)`: the frontmatter's last entry is an
    # empty string, so joining it ends in the newline that *begins* the
    # body's first line. The body therefore starts on line len(front), and
    # adding the whole length puts every page one line late -- far enough to
    # land on the blank after a heading, which reads as the converter having
    # dropped the heading.
    for row in index:
        row["line"] += len(front) - 1
        row["end_line"] += len(front) - 1

    text = "\n".join(front) + body
    path = root / "book.md"
    # `newline=""` so one \n stays one byte: the index beside this file
    # records a byte count, and CRLF would mark it stale the moment it was
    # written.
    path.write_text(text, encoding="utf-8", newline="")

    index_path = root / "page_index.json"
    index_path.write_text(json.dumps({
        "book": path.name,
        # What a reader checks before trusting the line numbers above.
        "book_lines": len(text.split("\n")) - 1,
        "book_bytes": len(text.encode("utf-8")),
        "pages": index,
    }, indent=1, ensure_ascii=False), encoding="utf-8", newline="")

    return {"file": str(path), "chapters": chapters, "missing": missing,
            "words": words, "pages": pages, "index": str(index_path),
            "indexed": len(index), "unindexed": unindexed,
            "lectures": len(chapters), "expected": len(rec["lectures"])}



# ------------------------------------------------------------------ Markdown parts (a hybrid source)

#: Markdown a part may be, read as it is rather than converted.
MD_SUFFIXES = (".md", ".markdown", ".txt")
IMAGE_SUFFIXES = (".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg")
#: `![alt](target)` and `<img src="target">`, the two ways Markdown shows a picture.
MD_IMAGE = re.compile(r'(!\[([^\]]*)\]\()(<?)([^)>]+?)(>?)((?:\s+"[^"]*")?\))')
HTML_IMAGE = re.compile(r'<img\b[^>]*?\bsrc="([^"]+)"[^>]*>', re.I)
HTML_ALT = re.compile(r'\balt="([^"]*)"', re.I)
FIRST_H1 = re.compile(r"\s*#\s+(.+?)\s*\n")


def _source_name(p: dict) -> str:
    return Path(p.get("md") or p.get("pdf") or "?").name


def _md_part(md_path: Path, d: Path, title: str) -> dict:
    """One Markdown file as a part: its text in `d/book.md`, and every picture it shows that is on this
    machine copied into `d/images/`, linked the way a converted PDF links its figures (`<part>/images/x`),
    so `stitch` re-roots both alike. An HTML `<img>` becomes a Markdown image, the one form the reader
    draws and `stitch` re-roots. A picture on the web is left as written; one that is not on this machine
    becomes a note saying so (a link left pointing nowhere would be re-rooted into nonsense), and is
    named in `missing_images`."""
    import shutil
    from urllib.parse import unquote

    text = md_path.read_text(encoding="utf-8", errors="replace").replace("\r\n", "\n")
    text = FRONT.sub("", text, count=1)
    # The chapter heading is the part's title; the file's own first `# Title` saying the same is dropped.
    first = FIRST_H1.match(text)
    if first and first.group(1).strip().lower() == title.strip().lower():
        text = text[first.end():]
    images = d / "images"
    names: dict = {}
    missing: list = []

    def keep(target: str):
        """The picture's new link; None for one on the web; "" for one that is not here."""
        target = target.strip()
        if re.match(r"^(https?:|data:|mailto:|#)", target):
            return None
        src = (md_path.parent / unquote(target)).resolve()
        if not src.is_file() or src.suffix.lower() not in IMAGE_SUFFIXES:
            missing.append(target)
            return ""
        if src not in names:
            name = re.sub(r"[^\w.-]+", "_", src.name)
            while name in names.values():
                name = "%d_%s" % (len(names), name)
            images.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, images / name)
            names[src] = name
        return "%s/images/%s" % (d.name, names[src])

    def gone(target: str) -> str:
        return "*(image not found: %s)*" % target.strip()

    def md_one(m: "re.Match") -> str:
        head, _alt, _lt, target, _gt, tail = m.groups()
        new = keep(target)
        if new is None:
            return m.group(0)
        return gone(target) if not new else "%s<%s>%s" % (head, new, tail)

    def html_one(m: "re.Match") -> str:
        new = keep(m.group(1))
        if new is None:
            return m.group(0)
        alt = HTML_ALT.search(m.group(0))
        return gone(m.group(1)) if not new else "![%s](<%s>)" % (alt.group(1) if alt else "", new)

    text = HTML_IMAGE.sub(html_one, MD_IMAGE.sub(md_one, text))
    d.mkdir(parents=True, exist_ok=True)
    head = ["---", 'book: "%s"' % d.name, "title: %s" % json.dumps(title, ensure_ascii=False),
            "pages: 0", "from: %s" % json.dumps(str(md_path), ensure_ascii=False), "---", ""]
    (d / "book.md").write_text("\n".join(head) + text.strip() + "\n", encoding="utf-8", newline="")
    return {"images": len(names), "missing_images": missing}


def prepare_md(course_dir) -> dict:
    """Read every Markdown part not yet read. Nothing leaves the machine and nothing waits on a GPU:
    a hybrid source made only of Markdown is ready as soon as this and `stitch` have run. A part whose
    file is gone is named in `missing` and its chapter waits, as an unconverted PDF's does."""
    root = Path(course_dir)
    rec = load(root)
    done, missing, images = 0, [], {}
    for lec in rec["lectures"]:
        for p in lec["parts"]:
            if not p.get("md"):
                continue
            d = part_dir(root, lec["n"], p["part"])
            if (d / "book.md").exists():
                continue
            src = Path(p["md"])
            if not src.is_file():
                missing.append(str(src))
                continue
            got = _md_part(src, d, lec.get("label") or src.stem)
            done += 1
            if got["missing_images"]:
                images[src.name] = got["missing_images"]
    return {"read": done, "missing": missing, "missing_images": images}


# ------------------------------------------------------------------ one job for many PDFs

#: Where a merged conversion runs: its PDF, its Kaggle output and its book.md, beside the parts.
MERGED_DIR = "_merged"


def merge_pdfs(parts: list, out_pdf: Path) -> list:
    """The parts' PDFs joined into one, in order, each bookmarked under its lecture's title, so the
    kernel can split the work by chapter across both GPUs. Returns each part's page range,
    1-based and inclusive: [{"lec", "part", "first", "last"}]."""
    import fitz  # PyMuPDF, as the outline stage uses
    merged = fitz.open()
    ranges, toc = [], []
    for lec, part in parts:
        src = fitz.open(str(part["pdf"]))
        first = merged.page_count + 1
        merged.insert_pdf(src)
        last = merged.page_count
        src.close()
        ranges.append({"lec": lec["n"], "part": part["part"], "first": first, "last": last})
        toc.append([1, lec.get("title") or lec.get("label") or "Lecture %d" % lec["n"], first])
    merged.set_toc(toc)
    out_pdf.parent.mkdir(parents=True, exist_ok=True)
    merged.save(str(out_pdf))
    merged.close()
    return ranges


def split_merged(merged_dir: Path, ranges: list, course_dir: Path) -> list:
    """Cut a merged conversion back into parts by page range: each part gets the book.md, front
    matter and page_index.json a conversion of its own would have left, its figures still pointing
    into the merged folder. Returns the parts that got prose; a range with none is left for the
    one-job-a-part conversion to retry."""
    md = (merged_dir / "book.md").read_text(encoding="utf-8")
    lines = md.split("\n")
    pages = _part_index(merged_dir)
    done = []
    for r in ranges:
        mine = [p for p in pages if r["first"] <= p.get("n", 0) <= r["last"] and p.get("line")]
        if not mine:
            continue
        lo = min(p["line"] for p in mine)
        hi = max(p.get("end_line") or p["line"] for p in mine)
        body = lines[lo - 1:hi]
        d = part_dir(course_dir, r["lec"], r["part"])
        d.mkdir(parents=True, exist_ok=True)
        n_pages = r["last"] - r["first"] + 1
        head = ['---', 'book: "%s"' % d.name, 'title: "%s"' % d.name, 'pages: %d' % n_pages,
                'merged_from: "%s"' % MERGED_DIR, '---', '']
        (d / "book.md").write_text("\n".join(head + body) + "\n", encoding="utf-8", newline="")
        shift = len(head) - lo + 1
        index = [{**p, "n": p["n"] - r["first"] + 1, "line": p["line"] + shift,
                  "end_line": (p.get("end_line") or p["line"]) + shift} for p in mine]
        (d / "page_index.json").write_text(json.dumps({"book": "book.md", "pages": index}, indent=1, ensure_ascii=False),
                                           encoding="utf-8", newline="")
        done.append((r["lec"], r["part"]))
    return done


def convert_merged(course_dir, backend: str = "vlm-engine") -> dict:
    """Convert every part not yet converted in **one** Kaggle job: their PDFs merged in course order,
    converted as one book, then cut back into parts by page range. A course of short decks otherwise
    pays the kernel's start-up (eight to ten minutes) once a part. Whatever the merged job did not
    deliver is left for `convert`, one job a part."""
    import subprocess
    import sys as _sys
    root = Path(course_dir)
    rec = load(root)
    todo = [(lec, p) for lec in rec["lectures"] for p in lec["parts"]
            if p.get("pdf") and not (part_dir(root, lec["n"], p["part"]) / "book.md").exists() and Path(p["pdf"]).exists()]
    if len(todo) < 2:
        return {"merged": 0, "parts": []}
    work = root / "parts" / MERGED_DIR
    # Named after the course: Kaggle names its dataset and kernel after the PDF, so two courses
    # converting at once would otherwise share, and overwrite, one of each.
    pdf = work / ("%s.pdf" % root.name)
    ranges = merge_pdfs(todo, pdf)
    (work / "ranges.json").write_text(json.dumps(ranges, indent=1), encoding="utf-8", newline="")
    print("[merged] %d parts, %d pages, one job" % (len(ranges), ranges[-1]["last"]), flush=True)
    run_py = Path(__file__).with_name("run.py")
    r = subprocess.run([_sys.executable, str(run_py), str(pdf), "--out", str(work), "--kind", "book", "--backend", backend],
                       cwd=str(run_py.parent), text=True)
    if r.returncode != 0 or not (work / "book.md").exists():
        print("[merged] the merged job did not finish (exit %d); converting one part a job" % r.returncode, flush=True)
        return {"merged": 0, "parts": [], "error": "merged job exited %d" % r.returncode}
    got = split_merged(work, ranges, root)
    print("[merged] %d of %d parts cut from the merged book" % (len(got), len(ranges)), flush=True)
    return {"merged": len(got), "parts": got}


def convert(course_dir, backend: str = "vlm-engine", merged: bool = True) -> dict:
    """Convert every part that has not been converted, then stitch.

    One child doing N conversions in sequence, the way the map stage does N
    model calls: a course is nine PDFs, and nine detached children racing
    for the same GPU quota would be nine ways to fail halfway.

    Resumable by construction -- a part whose `book.md` exists is skipped,
    so a run that dies on lecture six costs five conversions and not nine.
    The stitch happens at the end regardless, because a course stitched
    from the parts that *did* convert is the honest intermediate state and
    `stitch` reports what is missing.
    """
    import subprocess
    import sys as _sys

    root = Path(course_dir)
    prepare_md(root)
    if merged:
        # One job for everything left; what it did not deliver falls through to a job a part below.
        convert_merged(root, backend)
    rec = load(root)
    run_py = Path(__file__).with_name("run.py")
    done = skipped = failed = 0
    errors: list[str] = []

    for lec in rec["lectures"]:
        for p in lec["parts"]:
            d = part_dir(root, lec["n"], p["part"])
            if (d / "book.md").exists():
                skipped += 1
                continue
            if p.get("md"):
                # Markdown is read here, not converted: `prepare_md` above wrote it if it could.
                failed += 1
                errors.append("%s: could not be read" % _source_name(p))
                continue
            pdf = Path(p["pdf"])
            if not pdf.exists():
                failed += 1
                errors.append("%s: no such PDF" % pdf.name)
                continue
            print("[%s part %s] %s" % (lec["label"], p["part"], pdf.name), flush=True)
            d.mkdir(parents=True, exist_ok=True)
            # A lecture deck has no printed contents page, so there is no
            # outline to find and nothing for `--kind paper` to bound: each
            # part converts as a plain run of pages and becomes one chapter
            # here, which is what `stitch` assembles.
            r = subprocess.run(
                [_sys.executable, str(run_py), str(pdf), "--out", str(d),
                 "--kind", "book", "--backend", backend],
                cwd=str(run_py.parent), text=True,
            )
            if r.returncode == 0 and (d / "book.md").exists():
                done += 1
            else:
                failed += 1
                errors.append("%s part %s exited %d"
                              % (lec["label"], p["part"], r.returncode))

    out = stitch(root)
    print()
    print("%d converted, %d already done, %d failed" % (done, skipped, failed))
    for e in errors:
        print("  %s" % e)
    print(out["file"])
    print("  %d of %d lectures, %d words"
          % (out["lectures"], out["expected"], out["words"]))
    return dict(out, converted=done, skipped=skipped, failed=failed, errors=errors)


def main() -> None:
    import argparse

    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("folder", nargs="?",
                    help="a folder of lecture PDFs, or a course dir")
    ap.add_argument("--files", nargs="+", metavar="PDF",
                    help="the PDFs in the order they were given, instead of a "
                         "folder -- a dropped batch has an order that an "
                         "alphabetical directory listing would throw away")
    ap.add_argument("--propose", action="store_true",
                    help="read the filenames and print the order, changing nothing")
    ap.add_argument("--register", metavar="TITLE",
                    help="write course.json for the proposed order")
    ap.add_argument("--stitch", action="store_true",
                    help="join the converted parts into book.md")
    ap.add_argument("--convert", action="store_true",
                    help="convert every part not yet done, in order, then stitch")
    ap.add_argument("--backend", default="vlm-engine")
    ap.add_argument("--one-job-a-part", action="store_true",
                    help="convert each part in its own Kaggle job, as before merged conversion")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()

    if not a.folder and not a.files:
        ap.error("a folder, or --files")
    root = Path(a.folder) if a.folder else Path(a.files[0]).parent

    if a.propose:
        # `--files` keeps the caller's order; a folder is sorted, because a
        # directory has no order of its own worth trusting.
        pdfs = ([Path(x) for x in a.files] if a.files else
                sorted(p for p in root.iterdir() if p.suffix.lower() == ".pdf"))
        out = propose(pdfs)
        if a.json:
            print(json.dumps(out, indent=1, ensure_ascii=False))
            return
        print(out["note"])
        print()
        for lec in out["lectures"]:
            print("  %2s. %s" % (lec["n"], lec["title"]))
            for p in lec["parts"]:
                if len(lec["parts"]) > 1:
                    print("        part %s  %-28s %s"
                          % (p["part"] or "?", p["part_title"] or "-",
                             Path(p["pdf"]).name))
                else:
                    print("        %s" % Path(p["pdf"]).name)
        for r in out["unplaced"]:
            print("   ??  %-28s %s" % (r["title"][:28], Path(r["pdf"]).name))
        return

    if a.register:
        pdfs = ([Path(x) for x in a.files] if a.files else
                sorted(p for p in root.iterdir() if p.suffix.lower() == ".pdf"))
        pr = propose(pdfs)
        if pr["unplaced"]:
            raise SystemExit(
                "%d file(s) are not placed, so the order is incomplete. Place "
                "them on the desk, or rename them, before registering:\n  %s"
                % (len(pr["unplaced"]),
                   "\n  ".join(Path(r["pdf"]).name for r in pr["unplaced"])))
        rec = register(root, a.register, pr["lectures"])
        if a.json:
            print(json.dumps(rec, indent=1, ensure_ascii=False))
            return
        print("registered %s: %d lectures, %d files"
              % (root / "course.json", len(rec["lectures"]), rec["files"]))
        return

    if a.convert:
        out = convert(root, a.backend, merged=not a.one_job_a_part)
        if a.json:
            print(json.dumps(out, indent=1, ensure_ascii=False))
        return

    if a.stitch:
        out = stitch(root)
        if a.json:
            print(json.dumps(out, indent=1, ensure_ascii=False))
            return
        print(out["file"])
        print("  %d of %d lectures, %d words, %d pages"
              % (out["lectures"], out["expected"], out["words"], out["pages"]))
        for m in out["missing"]:
            print("  not converted yet: %s" % m)
        return

    ap.error("--propose, --register, --convert or --stitch")


if __name__ == "__main__":
    main()
