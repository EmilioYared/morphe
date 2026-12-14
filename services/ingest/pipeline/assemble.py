"""Stage 4: stitch per-chapter markdown into one book file.

Split out of run.py so the Kaggle kernel can run the identical code: the whole
conversion now happens remotely, and a second implementation of the stitching
rules would be a second thing to keep in sync.

Depends on nothing but the standard library, so it stays importable both as
`pipeline.assemble` locally and as a bare `import assemble` inside the notebook,
where the stage modules are dropped flat onto sys.path.
"""

from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path


_FRONTMATTER = re.compile(r"\A---\n.*?\n---\n+", re.S)


def book_slug(pdf_path) -> str:
    """A filesystem- and Kaggle-safe name for a book.

    Also used for the Kaggle dataset and kernel slugs, which accept only
    lowercase alphanumerics and dashes.
    """
    text = unicodedata.normalize("NFKD", Path(pdf_path).stem)
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = re.sub(r"\(.*?\)", "", text)  # drop "(Author) (Z-Library)" tails
    text = re.sub(r"[^A-Za-z0-9]+", "-", text).strip("-").lower()
    return text[:50].rstrip("-") or "book"


def demote_headings(body: str) -> str:
    """Push every heading in a chapter body down one level, so the chapter title
    is the only H1. Converters emit the printed page heading as an H1 of its own,
    which would otherwise sit at the same level as the chapter it belongs to.

    Fenced code blocks are left alone -- GEB's BlooP/FlooP listings contain '#'.

    A fence is closed only by the character that opened it, and only by a line of
    nothing but that character. Toggling on any ``` or ~~~ is not enough: GEB
    writes its double-tilde rule as '~~~~P', and one such line inside a ```txt
    block used to flip the toggle, leaving every heading after it undemoted --
    18 stray H1s in Chapter VII alone.
    """
    out, fence = [], None
    for line in body.splitlines():
        stripped = line.lstrip()
        marker = ("```" if stripped.startswith("```")
                  else "~~~" if stripped.startswith("~~~") else None)
        if fence is None:
            if marker:
                fence = marker
            elif re.match(r"#{1,5} ", line):
                line = "#" + line
        elif marker == fence and set(stripped.rstrip()) <= set(marker):
            fence = None
        out.append(line)
    return "\n".join(out)


def normalise(s: str) -> str:
    """Lowercase, alphanumerics only, single-spaced, ligatures folded.

    `enroll.rs::normalise` does the first three. The fourth is needed here and
    not there, because the two strings compared here come from different
    readings of the same page: a chapter title comes from the PDF's own text
    layer, where the typesetter's ligature survives as one character, and the
    printed heading comes back from the converter as plain letters. MacKay has
    four of them -- `Hopﬁeld Networks` against `Hopfield Networks`,
    `Eﬃcient Monte Carlo Methods` against `Efficient Monte Carlo Methods` --
    and without folding, all four books kept a duplicated chapter title.

    NFKD splits `ﬁ` into `fi` and an accent off its letter; dropping the
    combining marks then leaves `e` for `é`, which is what `book_slug` has
    always done to the same strings.
    """
    text = unicodedata.normalize("NFKD", s)
    out = []
    for c in text:
        if unicodedata.combining(c):
            continue
        if c.isalnum():
            out.append(c.lower())
        elif out and out[-1] != " ":
            out.append(" ")
    return "".join(out).rstrip()


def drop_repeated_title(body: str, title: str) -> str:
    """Drop the leading headings that only restate the chapter's own title.

    A converter emits the printed chapter heading as a heading of its own, and
    `assemble` prepends the manifest title above it -- so the stitched book
    says the same thing twice:

        # Chapter 1: Unboxing the Prediction Machine
        ## UNBOXING THE PREDICTION MACHINE

    Printed titles also run across two display lines and come back as two
    headings (`## PREFACE:` then `## SHAPING EXPERIENCE`), so this takes the
    longest leading run of headings whose text, concatenated, is the title or
    its tail. Nothing else is touched: a heading that merely resembles the
    title stays, because dropping a real section heading loses a boundary the
    chunker needs and there is no way to notice afterwards.
    """
    want = normalise(title)
    if not want:
        return body

    lines = body.splitlines()
    heads, seen, i = [], "", 0
    best = 0
    while i < len(lines):
        line = lines[i].strip()
        if not line:
            i += 1
            continue
        m = re.match(r"#{1,6}\s+(.*)$", line)
        if not m:
            break
        heads.append(i)
        seen = (seen + " " + normalise(m.group(1))).strip()
        i += 1
        if seen and (seen == want or want.endswith(seen)):
            best = len(heads)
            if seen == want:
                break
        elif not want.endswith(seen) and seen not in want:
            break

    if not best:
        return body
    drop = set(heads[:best])
    return "\n".join(l for n, l in enumerate(lines) if n not in drop).strip()


def _book_title(manifest, quality, markdown_dir) -> str:
    """The book's name, from whoever already knows it.

    Three places record it and they do not agree by accident: `source.json` and
    stage 5's report both hold the name the library folder uses, which is what
    `enroll.rs` and the chapter frontmatter also carry. The PDF filename is the
    last resort, and it arrives as
    `... (Andy Clark) (z-library.sk, 1lib.sk, z-lib.sk)` -- so the
    parenthesised tails come off, the same way `book_slug` drops them.
    """
    if quality.get("book"):
        return str(quality["book"])
    for cand in (markdown_dir.parent / "source.json",
                 markdown_dir / "source.json"):
        if cand.exists():
            try:
                src = json.loads(cand.read_text(encoding="utf-8"))
            except ValueError:
                src = {}
            if src.get("title"):
                return str(src["title"])
    stem = Path(manifest.get("source_pdf") or "").stem
    return re.sub(r"\s*\(.*?\)", "", stem).strip()


def _book_frontmatter(manifest, quality, chapters, missing, words, title, slug) -> str:
    """Identity for the stitched book.

    `book.md` carried none: per-chapter frontmatter is stripped on the way in
    and nothing replaced it, so the one file that is meant to be the whole
    source opened on `# Title Page` and said nothing about which book it was.
    One file has to carry its own identity, because there is no longer a
    directory of files to infer it from.

    Everything here is read, never computed twice: the counts come from the
    manifest and stage 5's report. `quality` is absent on Kaggle, where stage 5
    has not run yet -- `run.py` restitches after refining, and that pass is the
    one that fills it in.
    """
    meta = [
        ("book", slug),
        ("title", title),
        ("source_pdf", Path(manifest.get("source_pdf") or "").name),
        ("chapters", chapters),
        ("words", words),
    ]
    if quality:
        meta += [
            ("median_chars_per_page", quality.get("median_chars_per_page")),
            ("chapters_flagged", quality.get("chapters_flagged")),
            ("figures_quarantined", quality.get("generated_blocks_removed")),
            ("math_formulas", quality.get("math_formulas")),
            ("math_flagged", quality.get("math_flagged")),
        ]
    lines = ["---"]
    for k, v in meta:
        if v is None or v == "":
            continue
        lines.append('%s: "%s"' % (k, str(v).replace('"', "'"))
                     if isinstance(v, str) else "%s: %s" % (k, v))
    if missing:
        lines.append("missing_chapters: [%s]"
                     % ", ".join(str(m["index"]) for m in missing))
    lines.append("---")
    return "\n".join(lines)


def assemble(markdown_dir, out_path) -> dict:
    """Stitch per-chapter markdown into one file, in outline order.

    Chapters the converter failed on are skipped rather than fatal: a book with
    46 of 48 chapters is worth having, and the manifest records which two are
    missing.

    The result is meant to be self-sufficient -- the one artifact a chunker
    reads, with no second file to open. So it carries book frontmatter, and
    each chapter is introduced by a marker holding what the per-chapter
    frontmatter would have said. The marker is a comment, so it renders as
    nothing and survives any markdown tool that does not understand it.

    What it deliberately does not do is classify a chapter as front, body or
    back matter. `chapter_role` in `enroll.rs` already does that, against the
    same normalisation, and a second implementation of a rule this fiddly is a
    second thing to be wrong.
    """
    markdown_dir, out_path = Path(markdown_dir), Path(out_path)
    manifest = json.loads(
        (markdown_dir / "convert_manifest.json").read_text(encoding="utf-8"))

    # Written by stage 5, which runs locally and after the kernel. Absent on
    # the first stitch; present on the restitch that follows refining.
    quality = {}
    for cand in (markdown_dir.parent / "quality_report.json",
                 markdown_dir / "quality_report.json"):
        if cand.exists():
            quality = json.loads(cand.read_text(encoding="utf-8"))
            break
    # `chapters` in that report is a count; the per-chapter rows are
    # `chapters_detail`.
    flags = {c["index"]: c.get("flags", [])
             for c in (quality.get("chapters_detail") or []) if isinstance(c, dict)}

    parts, included, missing = [], [], []
    for ch in sorted(manifest["chapters"], key=lambda c: c["index"]):
        md = markdown_dir / (Path(ch["file"]).stem + ".md")
        if not md.exists():
            missing.append({"index": ch["index"], "title": ch["title"]})
            continue
        # book.md sits one level above the chapter markdown, so image links
        # need the markdown directory prepended or they resolve nowhere.
        # Chapter files carry YAML frontmatter once stage 5 has run. It is
        # per-file metadata for the vault, not prose, so it never goes into the
        # stitched book -- where it would render as a rule and a wall of keys.
        # What is worth keeping from it goes into the marker below instead.
        raw = _FRONTMATTER.sub("", md.read_text(encoding="utf-8"))
        body = demote_headings(raw.strip())
        body = drop_repeated_title(body, ch["title"])
        body = re.sub(r"!\[([^\]]*)\]\((?!https?://|/)([^)]+)\)",
                      lambda m: "![%s](%s/%s)" % (m.group(1), markdown_dir.name, m.group(2)),
                      body)
        mark = {"i": ch["index"],
                "pages": "%s-%s" % (ch.get("start_page"), ch.get("end_page")),
                "stem": md.stem}
        if ch.get("pages"):
            mark["n_pages"] = ch["pages"]
        if flags.get(ch["index"]):
            mark["flags"] = flags[ch["index"]]
        parts.append("# %s\n\n<!-- ke:chapter %s -->\n\n%s"
                     % (ch["title"],
                        json.dumps(mark, ensure_ascii=False, sort_keys=True),
                        body))
        included.append(ch["index"])

    stitched = "\n\n---\n\n".join(parts)
    title = _book_title(manifest, quality, markdown_dir)
    head = _book_frontmatter(manifest, quality, len(included), missing,
                             len(stitched.split()), title, book_slug(title))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(head + "\n\n" + stitched + "\n", encoding="utf-8")
    return {"file": str(out_path), "chapters": len(included),
            "missing": missing, "chars": sum(len(p) for p in parts)}


if __name__ == "__main__":
    import argparse

    ap = argparse.ArgumentParser(description="Stitch chapter markdown into book.md")
    ap.add_argument("markdown_dir")
    ap.add_argument("-o", "--out", required=True)
    a = ap.parse_args()
    info = assemble(a.markdown_dir, a.out)
    print("%s (%d chapters, %d chars)" % (info["file"], info["chapters"], info["chars"]))
    for m in info["missing"]:
        print("  MISSING %d. %s" % (m["index"], m["title"][:60]))
