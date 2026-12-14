"""A hybrid source: Markdown files, PDFs and folders of them, in the order the learner gives.

    python pipeline/hybridsource.py --expand <file or folder>... [--json]
    python pipeline/hybridsource.py --create <source dir> --title "<title>" < items.json   (a JSON list)

It replaces the paper, the course of several PDFs and the document: each was one shape of "these
files, in this order". Every file is a chapter, in the order given. A folder stands for its own
Markdown and PDF files, taken by their paths inside it, numbers read as numbers ("2 Intro" before
"10 Proofs"), so the learner can still move any of them before the source is made.

A Markdown chapter is read here, with every picture it shows copied beside it
(`course.prepare_md`). A PDF chapter is converted on Kaggle, all of a source's PDFs in one job
(`course.convert`). Then `course.stitch` joins the chapters, in order, into the one `book.md` every
later stage reads. A source of Markdown alone needs no Kaggle at all and is ready when it is made.

The record is a `course.json` whose `kind` is "hybrid" and whose parts name a `pdf` or an `md`, so
everything that serves a course (its PDF beside a chapter, its page index) serves this too.
"""
from __future__ import annotations

import json
import re
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import course  # noqa: E402

PDF = (".pdf",)
TEXT = course.MD_SUFFIXES
#: Not part of a source: version control, editors' folders, a conversion's own leftovers.
SKIP_DIR = re.compile(r"^(\.|__|node_modules$|_staged$|parts$)")


def _natural(s: str) -> list:
    """A sort key that reads numbers as numbers: "2 Intro" before "10 Proofs"."""
    return [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", s)]


def _title(path: Path) -> str:
    """A chapter's name: a Markdown file's first `# heading`, else its file name as a person would write it."""
    if path.suffix.lower() in TEXT:
        try:
            head = path.read_text(encoding="utf-8", errors="replace")[:20000]
        except OSError:
            head = ""
        head = course.FRONT.sub("", head.replace("\r\n", "\n"), count=1)
        m = re.search(r"^#\s+(.+?)\s*$", head, re.M)
        if m:
            return m.group(1).strip()[:160]
    return course._clean(path.stem) or path.stem


def _item(path: Path, under: str = "") -> dict:
    kind = "pdf" if path.suffix.lower() in PDF else "md"
    return {"path": str(path), "type": kind, "title": _title(path), "from": under,
            "bytes": path.stat().st_size}


def expand(paths: list) -> dict:
    """Each path as the chapters it gives, in the order given: a file is one; a folder is its own
    Markdown and PDF files, by their paths inside it. What cannot be a chapter is named, not dropped
    in silence."""
    items: list = []
    skipped: list = []
    errors: list = []
    for raw in paths:
        p = Path(str(raw).strip().strip('"'))
        if not str(raw).strip():
            continue
        if not p.exists():
            errors.append("no such file or folder: %s" % raw)
            continue
        if p.is_file():
            if p.suffix.lower() in PDF + TEXT:
                items.append(_item(p))
            else:
                errors.append("not a PDF or Markdown file: %s" % p.name)
            continue
        found = []
        for f in p.rglob("*"):
            rel = f.relative_to(p)
            if any(SKIP_DIR.match(part) for part in rel.parts[:-1]) or f.name.startswith("."):
                continue
            if f.is_file():
                if f.suffix.lower() in PDF + TEXT:
                    found.append(f)
                elif f.suffix.lower() not in course.IMAGE_SUFFIXES:
                    skipped.append(str(rel))
        if not found:
            errors.append("no PDF or Markdown files in %s" % p)
            continue
        found.sort(key=lambda f: _natural(f.relative_to(p).as_posix()))
        items += [_item(f, p.name) for f in found]
    return {"items": items, "skipped": skipped, "errors": errors,
            "pdfs": sum(1 for x in items if x["type"] == "pdf"),
            "markdown": sum(1 for x in items if x["type"] == "md")}


def _adopt(out: Path, items: list) -> None:
    """Files uploaded from the browser wait in `_staged/<batch>/`; their whole batch moves into the source,
    so a Markdown file and the pictures beside it keep the paths between them."""
    moved: dict = {}
    for it in items:
        p = Path(it["path"])
        parts = p.parts
        if "_staged" not in parts:
            continue
        i = parts.index("_staged")
        if len(parts) <= i + 2:
            continue
        batch = Path(*parts[: i + 2])
        if batch not in moved:
            dest = out / "files" / batch.name
            dest.parent.mkdir(parents=True, exist_ok=True)
            if batch.exists():
                shutil.move(str(batch), str(dest))
            moved[batch] = dest
        it["path"] = str(moved[batch].joinpath(*parts[i + 2:]))


def create(out_dir, title: str, items: list) -> dict:
    """Register a hybrid source and make what can be made at once: its Markdown read, and its book when
    there is no PDF to convert. Returns whether Kaggle is needed for the rest."""
    out = Path(out_dir)
    if (out / "course.json").exists():
        raise SystemExit("a source already exists at %s" % out)
    if not items:
        raise SystemExit("no chapters to make a source of")
    out.mkdir(parents=True, exist_ok=True)
    _adopt(out, items)
    lost = [it["path"] for it in items if not Path(it["path"]).is_file()]
    if lost:
        raise SystemExit("these files are not there: %s" % "; ".join(lost))
    rec = {
        "kind": "hybrid",
        "title": title,
        "origin": "",
        "lectures": [
            {"n": i + 1,
             "label": (it.get("title") or Path(it["path"]).stem).strip() or "Part %d" % (i + 1),
             "parts": [{("pdf" if it["type"] == "pdf" else "md"): it["path"], "part": 1, "title": ""}]}
            for i, it in enumerate(items)
        ],
        "files": len(items),
    }
    (out / "course.json").write_text(json.dumps(rec, indent=2, ensure_ascii=False), encoding="utf-8")
    read = course.prepare_md(out)
    pdfs = sum(1 for it in items if it["type"] == "pdf")
    result = {"dir": str(out), "chapters": len(items), "pdfs": pdfs, "markdown": len(items) - pdfs,
              "read": read, "needs_convert": pdfs > 0}
    if not pdfs:
        result["book"] = course.stitch(out)
    return result


def main() -> None:
    import argparse

    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--expand", nargs="+", metavar="PATH", help="files and folders, in order")
    ap.add_argument("--create", metavar="DIR", help="the new source's folder; the items come as JSON on stdin")
    ap.add_argument("--title")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    if a.expand:
        out = expand(a.expand)
    elif a.create:
        if not a.title:
            ap.error("--create needs --title")
        out = create(a.create, a.title, json.loads(sys.stdin.read() or "[]"))
    else:
        ap.error("--expand or --create")
    print(json.dumps(out, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
