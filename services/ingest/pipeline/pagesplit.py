"""Cut the PDF into flat page batches, replacing the chapter split.

Chapter-shaped parts were never what the converter wanted. The VLM backend
renders one page at a time and has no context beyond it, so a part boundary
tells the model nothing. What the chapter shape did cost was real:

  - `page_idx` comes back relative to its part, so absolute page numbers had
    to be rebuilt from the outline, which put the outline inside the GPU
    stage;
  - anything the outline did not list was never converted at all, which is
    how four pages of cover and printed contents went missing;
  - and the result arrived pre-partitioned, so every later idea about how to
    divide a book meant paying for the GPU again.

A batch is a page range and nothing else. It still does the two jobs parts
were actually needed for: it gives the shard balancer units to spread over
the GPUs, and it lets a failure be retried without redoing the book.

The part's filename carries its own first page -- `p0001-0025.pdf` -- so the
absolute page of any block can be recovered from the output alone, with no
manifest to lose.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

try:  # PyMuPDF >= 1.24 ships the `pymupdf` name; `fitz` is deprecated
    import pymupdf as fitz
except ImportError:  # older PyMuPDF
    import fitz

# Big enough that per-part overhead is noise, small enough that a failure
# costs minutes and the shard balancer has something to balance. A 640-page
# book becomes 26 parts over 2 GPUs.
BATCH_PAGES = 25

PART = re.compile(r"^p(\d{4,})-(\d{4,})$")


def plan(page_count: int, batch: int = BATCH_PAGES) -> list[tuple[int, int]]:
    """Page ranges covering every page exactly once, 1-based inclusive."""
    if page_count < 1:
        return []
    batch = max(1, batch)
    return [(s, min(s + batch - 1, page_count))
            for s in range(1, page_count + 1, batch)]


def part_name(start: int, end: int) -> str:
    return "p%04d-%04d" % (start, end)


def first_page_of(name: str) -> int | None:
    """The absolute first page of a part, from its name.

    The inverse of `part_name`, and the reason the output is readable
    without the manifest: MinerU names its output directory after the input
    file, so the stem survives the conversion.
    """
    m = PART.match(Path(name).stem)
    return int(m.group(1)) if m else None


def split(pdf_path, out_dir, batch: int = BATCH_PAGES) -> dict:
    """Write one PDF per page batch. Returns the manifest."""
    pdf_path, out_dir = Path(pdf_path), Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    src = fitz.open(pdf_path)
    parts = []
    try:
        for start, end in plan(src.page_count, batch):
            name = part_name(start, end) + ".pdf"
            out = fitz.open()
            try:
                out.insert_pdf(src, from_page=start - 1, to_page=end - 1)
                out.save(out_dir / name)
            finally:
                out.close()
            # `index` and `title` are here for the converter's own
            # bookkeeping -- it shards, warms up and retries over parts and
            # logs them by name. A batch has no title of its own, so it is
            # called what it is.
            parts.append({"index": len(parts) + 1, "file": name,
                          "title": "pages %d-%d" % (start, end),
                          "start_page": start, "end_page": end,
                          "pages": end - start + 1,
                          "size_bytes": (out_dir / name).stat().st_size})
    finally:
        src.close()

    return {"source_pdf": str(pdf_path), "page_count": len(parts) and parts[-1]["end_page"],
            "batch": batch, "parts": parts}


def report(manifest: dict) -> str:
    n = len(manifest["parts"])
    return "%d parts of up to %d pages over %d pages" % (
        n, manifest["batch"], manifest["page_count"] or 0)


def main() -> None:
    import argparse
    ap = argparse.ArgumentParser(description="Cut a PDF into flat page batches")
    ap.add_argument("pdf")
    ap.add_argument("--out", required=True)
    ap.add_argument("--batch", type=int, default=BATCH_PAGES)
    ap.add_argument("--manifest")
    args = ap.parse_args()

    man = split(args.pdf, args.out, args.batch)
    print(report(man))
    if args.manifest:
        Path(args.manifest).write_text(json.dumps(man, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
