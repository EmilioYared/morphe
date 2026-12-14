"""Local stage: a page-attributed book, built from raw MinerU output.

Kaggle's one job is pixels to markdown. Everything after that is cheap and
belongs here, where it can be re-run in seconds instead of hours.

This reads what MinerU actually produced -- `<part>_content_list.json`, one
block per thing it found, each carrying the page it was found on -- and
turns it into markdown that still knows where every line came from. The
markdown MinerU writes itself is the same content with the page index
thrown away, which is why it is not used: a converted book that cannot be
put beside its pages is a book you cannot check.

Three facts about the format, all measured against a real conversion in
`tests/fixtures/mineru-vlm-chapter`:

  - `page_idx` is relative to the *part* that was converted, 0-based. The
    caller supplies the part's first absolute page.
  - Headings are `text` blocks carrying a `text_level`. There is no
    separate heading type.
  - Page furniture -- the running head, the running foot and the printed
    folio -- is dropped, which is why no converted book has folio lines in
    it. The folio is kept here as the page's printed label instead, since
    that is the number actually on the paper.
  - A footnote is not furniture. It is kept, at the end of the page it was
    printed on. MinerU's own markdown discards footnotes, so this is the one
    place the two deliberately disagree.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path

# Furniture: on every page, part of no sentence. `page_number` is kept as a
# label rather than as content.
#
# `page_footnote` was in this set once and did not belong. A running head
# repeats unchanged on every page and is part of no sentence; a footnote is
# written once, for one page, and is often the densest line on it -- a term's
# other name, a claim's source, the caveat qualifying the paragraph above.
# Dropping them cost one book 249 blocks and 8,175 words, about 5% of it,
# with nothing in the output to show anything had gone.
#
# They need no reordering. MinerU emits them last in the page's reading
# order, and across that book the only block ever to follow a footnote was
# another footnote -- so simply keeping them puts them at the foot of the
# page, in order, where they sit on paper.
FURNITURE = frozenset({"page_number", "footer", "header"})

# A printed folio: arabic, or roman as the front matter uses.
FOLIO = re.compile(r"^[\s\[(]*([0-9]{1,4}|[ivxlcdm]{1,7})[\s\])]*$", re.I)


def _lines(value) -> list[str]:
    """A caption field, which MinerU gives as a list and sometimes empty."""
    if not value:
        return []
    if isinstance(value, str):
        return [value.strip()] if value.strip() else []
    return [str(v).strip() for v in value if str(v).strip()]


def render_block(block: dict) -> str:
    """One block as markdown, or "" if it is furniture.

    The equation and code bodies already arrive fenced -- `$$...$$` and
    ```` ``` ```` -- so they are passed through rather than wrapped again.
    """
    kind = str(block.get("type") or "")
    if kind in FURNITURE:
        return ""

    if kind == "text":
        text = str(block.get("text") or "").strip()
        if not text:
            return ""
        level = block.get("text_level")
        if isinstance(level, int) and level > 0:
            return "#" * min(level, 6) + " " + text
        return text

    if kind == "equation":
        return str(block.get("text") or "").strip()

    if kind == "list":
        items = [str(i).strip() for i in (block.get("list_items") or []) if str(i).strip()]
        # Two trailing spaces is a markdown hard break, which is how MinerU
        # writes these: one visual line per item without making a <ul>.
        return "  \n".join(items)

    if kind == "code":
        parts = _lines(block.get("code_caption"))
        body = str(block.get("code_body") or "").strip()
        return "\n\n".join([*parts, body]) if body else "\n\n".join(parts)

    if kind == "table":
        body = str(block.get("table_body") or "").strip()
        parts = [body] if body else []
        if not body and block.get("img_path"):
            parts = ["![](%s)" % block["img_path"]]
        return "\n\n".join([*parts, *_lines(block.get("table_caption")),
                            *_lines(block.get("table_footnote"))])

    if kind in ("image", "figure", "chart"):
        parts = []
        if block.get("img_path"):
            parts.append("![](%s)" % block["img_path"])
        parts += _lines(block.get("image_caption")) + _lines(block.get("img_caption"))
        parts += _lines(block.get("image_footnote"))
        return "\n\n".join(parts)

    # An unknown type still has text more often than not, and losing a
    # paragraph because MinerU grew a block kind is worse than printing it
    # plainly.
    return str(block.get("text") or "").strip()


@dataclass
class Page:
    """One page of the source PDF, as markdown."""
    number: int                      # absolute, 1-based, in the whole PDF
    printed: str | None = None       # the folio actually on the paper
    blocks: int = 0
    chunks: list[str] = field(default_factory=list)

    @property
    def markdown(self) -> str:
        return "\n\n".join(c for c in self.chunks if c)


def read_part(content_list: list[dict], first_page: int = 1) -> list[Page]:
    """Group a part's blocks into pages, in reading order.

    `first_page` is the absolute PDF page that this part's `page_idx` 0
    corresponds to. Convert in flat page batches and it is the batch's own
    first page; convert a whole book at once and it is 1.
    """
    pages: dict[int, Page] = {}
    for block in content_list:
        try:
            idx = int(block.get("page_idx"))
        except (TypeError, ValueError):
            continue
        number = first_page + idx
        page = pages.setdefault(number, Page(number))

        if str(block.get("type")) == "page_number":
            label = str(block.get("text") or "").strip()
            if FOLIO.match(label):
                page.printed = FOLIO.match(label).group(1)
            continue

        md = render_block(block)
        if md:
            page.blocks += 1
            page.chunks.append(md)

    return [pages[n] for n in sorted(pages)]


def part_markdown(pages: list[Page]) -> str:
    """The part as plain markdown, with no page marks.

    This is the form that can be compared against the markdown MinerU
    writes for itself, which is the only check that the block rules above
    are right.
    """
    return "\n\n".join(p.markdown for p in pages if p.markdown).strip() + "\n"


def load(part_json: Path | str, first_page: int = 1) -> list[Page]:
    data = json.loads(Path(part_json).read_text(encoding="utf-8"))
    return read_part(data, first_page)
