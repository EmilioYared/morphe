"""Command-line front end for the same thing `convert_book()` does.

    python pipeline/run.py "book/Some Book.pdf"
    python pipeline/run.py "book/Some Book.pdf" --outline      # stage 1 only, no GPU
    python pipeline/run.py "book/Some Book.pdf" --only 6,8
    python pipeline/run.py "book/Some Book.pdf" --assemble     # restitch a finished run

Conversion happens on Kaggle. --outline is the cheap local check: it prints the
chapter ranges stage 1 found without spending any of the weekly GPU quota, which
is worth doing once for a book whose table of contents looks unusual.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from pipeline.assemble import assemble, book_slug   # noqa: E402
from pipeline.pageassemble import assemble_pages    # noqa: E402
from pipeline.partition import MAX_WORDS, partition  # noqa: E402
from pipeline.partition import report as partition_report  # noqa: E402
from pipeline.kaggle_api import (  # noqa: E402
    KaggleError, collect_book, convert_book, preflight,
)
from pipeline.refine import refine_book  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent


def stitch_pages(pdf, out: Path) -> dict:
    """Build `book.md` from what the kernel sent home.

    The kernel's only job is pages to markdown, so the outline runs here --
    after the conversion, where being wrong costs seconds instead of hours of
    GPU, and where a page it fails to list has still been converted.
    """
    if not (out / "outline.json").exists():
        preflight(pdf, out)
    return assemble_pages(out / "mineru", out / "outline.json",
                          out / "book.md", out.name)


def cut_units(out: Path, threshold: int) -> dict | None:
    """Cut the stitched book into units, if there is one to cut.

    Part of assembly rather than a stage of its own: a book.md without a
    partition.json beside it is half a result, and the cut takes a second on
    a 540-page book. Changing the threshold is a re-run of this alone.
    """
    book = out / "book.md"
    if not book.exists():
        return None
    return partition(book, threshold=threshold)


def report_pages(info: dict) -> None:
    print("\n%s" % info["file"])
    print("  %d pages, %d chapters, %d words, %d figures from %d parts"
          % (info["pages"], info["chapters"], info["words"],
             info["images"], info["parts"]))
    for c in info["empty_chapters"]:
        print("  no markdown for %s. %s" % (c["index"], str(c["title"])[:60]))
    for name in info["skipped"]:
        print("  unreadable part %s" % name)


def register_paper(pdf: Path, out: Path) -> None:
    """Write the `source.json` that makes a folder a source.

    A book is registered by the desk before it is converted; a paper run
    from the command line has nobody to do that, and a folder with a
    `book.md` and no registration is invisible to the shelf. Written only
    if absent, so a title edited by hand is never overwritten.
    """
    out.mkdir(parents=True, exist_ok=True)
    record = out / "source.json"
    if record.exists():
        return
    meta = {}
    try:
        sys.path.insert(0, str(Path(__file__).parent))
        import paper as paper_stage
        import pymupdf
        meta = paper_stage.metadata(pymupdf.open(pdf))
    except Exception:            # noqa: BLE001 -- metadata is a nicety here
        meta = {}
    record.write_text(json.dumps({
        "kind": "paper",
        "title": meta.get("title") or pdf.stem,
        "authors": meta.get("authors", []),
        "abstract": meta.get("abstract", ""),
        "pdf": str(pdf),
    }, indent=2, ensure_ascii=False), encoding="utf-8")
    print("registered %s" % record)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("pdf")
    ap.add_argument("--out", help="output directory (default work/<slug>)")
    ap.add_argument("--kind", default="book", choices=["book", "paper"],
                    help="paper: bound the body by the printed back matter, "
                         "since a paper's bookmarks do not mention it")
    ap.add_argument("--outline", action="store_true",
                    help="run stage 1 locally and stop -- no upload, no GPU")
    ap.add_argument("--collect", action="store_true",
                    help="fetch a finished run's output without converting -- "
                         "for when the GPU work succeeded and the download "
                         "did not, which costs nothing to retry")
    ap.add_argument("--assemble", action="store_true",
                    help="re-stitch book.md from markdown already downloaded")
    ap.add_argument("--only", help="chapter indices to convert, e.g. 6,8")
    ap.add_argument("--timeout", type=int,
                    help="server-side cap in seconds (default: sized from page count)")
    ap.add_argument("--backend", default="vlm-engine",
                    choices=("vlm-engine", "hybrid-engine", "pipeline"))
    ap.add_argument("--shards", type=int, default=0,
                    help="MinerU processes; 0 = one per GPU")
    ap.add_argument("--keep-remote", action="store_true",
                    help="leave the uploaded Dataset on Kaggle")
    ap.add_argument("--threshold", type=int, default=MAX_WORDS,
                    help="words a chapter may hold and still be one unit "
                         "(default %(default)s)")
    ap.add_argument("--no-refine", action="store_true",
                    help="skip stage 5 (frontmatter, notation, quarantining "
                         "the converter's generated figure readings)")
    a = ap.parse_args()

    # The kernel log and the markdown carry LaTeX and maths glyphs; this console
    # is cp1252 and would raise UnicodeEncodeError part-way through printing them.
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass

    pdf = Path(a.pdf).resolve()
    out = Path(a.out).resolve() if a.out else ROOT / "work" / book_slug(pdf)[:40].rstrip("-")

    if a.kind == "paper":
        register_paper(pdf, out)

    if a.outline:
        out.mkdir(parents=True, exist_ok=True)
        res = preflight(pdf, out, kind=a.kind)
        for ch in res.get("chapters", []):
            print("%3d. %-50s p%4s-%-4s %s"
                  % (ch["index"], ch["title"][:50], ch.get("start_page", "?"),
                     ch.get("end_page", "?"), ch.get("status", "")))
        print("\noutline written to %s" % (out / "outline.json"))
        return

    if a.assemble:
        if (out / "mineru").is_dir():
            report_pages(stitch_pages(pdf, out))
            cut = cut_units(out, a.threshold)
            if cut:
                print()
                print(partition_report(cut))
        else:
            info = assemble(out / "markdown", out / "book.md")
            print("%s (%d chapters, %d chars)"
                  % (info["file"], info["chapters"], info["chars"]))
            for m in info["missing"]:
                print("  MISSING %d. %s" % (m["index"], m["title"][:60]))
        return

    try:
        # `--collect` skips the push and the wait: the kernel has already run,
        # so everything before the download would be work paid for twice.
        if a.collect:
            r = collect_book(pdf, out, keep_remote=a.keep_remote)
        else:
            r = convert_book(pdf, out, kind=a.kind,
                             only=[int(x) for x in a.only.split(",")] if a.only else None,
                             timeout=a.timeout, backend=a.backend, shards=a.shards,
                             keep_remote=a.keep_remote)
    except KaggleError as e:
        raise SystemExit(str(e))
    print("\n" + json.dumps(r["result"], indent=1))

    # The kernel sends MinerU's output home and stops. Everything from here is
    # local, so it can be re-run with `--assemble` for nothing.
    if (out / "mineru").is_dir():
        report_pages(stitch_pages(pdf, out))
        cut = cut_units(out, a.threshold)
        if cut:
            print()
            print(partition_report(cut))
        # Stage 5 reads and rewrites per-chapter files, which a page-converted
        # book does not have. Not ported yet; say so rather than appear to have
        # run it.
        if not a.no_refine:
            print("\nrefine skipped: it works on per-chapter markdown, which this "
                  "path does not produce. Run it on an older conversion instead.")
        return

    if not a.no_refine:
        s = refine_book(out)
        info = assemble(out / "markdown", out / "book.md")
        print("\nrefined: %d generated blocks quarantined, %d symbols normalized, "
              "%d/%d chapters flagged"
              % (s["generated_blocks_removed"], s["symbols_normalized"],
                 s["chapters_flagged"], s["chapters"]))
        for k, v in s["flag_counts"].items():
            print("  %-28s %d" % (k, v))
        print("quality report  %s" % (out / "quality_report.json"))
        print("book.md rebuilt (%d chapters, %d chars)"
              % (info["chapters"], info["chars"]))

    print("\nbook.md   %s" % r["book_md"])
    print("markdown  %s" % r["markdown_dir"])


if __name__ == "__main__":
    main()
