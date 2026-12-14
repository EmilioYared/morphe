"""What the pipeline's stages share: where the repo is, how a source's text and partition are
read, how a model's JSON reply is read, and how a quote is found in the text it claims to come
from (`locate`: whitespace and line breaks flattened, so a quote across a line still matches).

This was the concept-map stage's module. Concept maps were retired; what every other stage
imported from it stayed here.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]


LADDER = ROOT / "packages" / "tutor" / "config" / "Ladder.md"


STATE = ROOT / "packages" / "tutor" / "state"


def load_rungs() -> list[dict]:
    """The ladder, parsed out of its own file rather than restated here."""
    text = LADDER.read_text(encoding="utf-8")
    block = re.search(r"^rungs:\n((?:[ \t]+.*\n|\n)+)", text, re.M)
    rungs: list[dict] = []
    if not block:
        return rungs
    for chunk in re.split(r"\n\s*-\s+(?=n:)", block.group(1)):
        n = re.search(r"\bn:\s*(\d+)", chunk)
        name = re.search(r"\bname:\s*(.+)", chunk)
        can = re.search(r"\bcan:\s*(.+)", chunk)
        if n and name:
            rungs.append({"n": int(n.group(1)), "name": name.group(1).strip(),
                          "can": can.group(1).strip() if can else ""})
    return sorted(rungs, key=lambda r: r["n"])


def _flatten(text: str) -> tuple[str, list[int]]:
    """Text with whitespace collapsed, and where each kept character came from.

    A quote has to be matched against prose that a converter has already
    rewrapped, so an exact match on the raw text fails for reasons that have
    nothing to do with whether the model read it: a line break where the
    source had a space, two spaces after a full stop, a tab in a table.
    Collapsing both sides removes that whole class of false miss.

    The index is what makes the match useful afterwards. Finding the quote in
    a flattened copy locates it in the copy; carrying each character's
    original offset means the answer can be given in the real text's terms.
    """
    out: list[str] = []
    where: list[int] = []
    space = False
    for i, ch in enumerate(text):
        if ch.isspace():
            # A run of whitespace becomes one space, and leading whitespace
            # becomes none -- `out` being empty means nothing is kept yet.
            if not space and out:
                out.append(" ")
                where.append(i)
                space = True
            continue
        out.append(ch)
        where.append(i)
        space = False
    return "".join(out), where


def locate(text: str, quote: str) -> tuple[int, int] | None:
    """Where `quote` sits in `text`, as character offsets, or None.

    Two attempts and no more. Exact after flattening is the honest answer;
    case-insensitive catches a model that sentence-cased a heading it was
    quoting, which is a transcription slip rather than an invention.

    Nothing fuzzier. The point of asking for a quote is that a miss *means*
    something -- a concept whose quote is not in the text was inferred or
    invented -- and a matcher generous enough to find anything would throw
    that signal away to make a number look better.
    """
    needle = (quote or "").strip()
    if len(needle) < 12:
        # Too short to identify a passage: "the model" occurs everywhere, and
        # a match on it would be evidence of nothing.
        return None

    hay, where = _flatten(text)
    flat, _ = _flatten(needle)
    if not flat:
        return None

    at = hay.find(flat)
    if at < 0:
        at = hay.lower().find(flat.lower())
    if at < 0:
        return None
    return where[at], where[at + len(flat) - 1] + 1


def read_partition(book_md: Path) -> dict:
    p = Path(book_md).parent / "partition.json"
    if not p.exists():
        raise FileNotFoundError(
            "no partition.json beside %s -- run `run.py <pdf> --assemble` first" % book_md)
    return json.loads(p.read_text(encoding="utf-8"))


def book_lines(book_md: Path) -> list[str]:
    """The lines a unit's `start_line` and `end_line` count in: the text the partition was cut
    from, which `partition.json` names (`book.md`, or its clean view with the page furniture
    hidden). Every stage that slices a unit out reads it here, so they agree on what line 120 is."""
    book_md = Path(book_md)
    name = "book.md"
    p = book_md.parent / "partition.json"
    if p.exists():
        name = json.loads(p.read_text(encoding="utf-8")).get("book") or name
    src = book_md.parent / name
    if not src.exists():
        src = book_md
    return src.read_text(encoding="utf-8").replace("\r\n", "\n").split("\n")


def book_slug(book_md: Path) -> str:
    """The book's own id, from the frontmatter the stitcher wrote."""
    head = Path(book_md).read_text(encoding="utf-8")[:600].replace("\r\n", "\n")
    m = re.search(r'^book:\s*"?([^"\n]+)"?', head, re.M)
    return (m.group(1).strip() if m else Path(book_md).parent.name.lower())


def unit_message(book_md: Path, part: dict, unit_id: str) -> tuple[str, dict, list[str]]:
    """The material for one unit: what it is, what is in it, and its text."""
    unit = next((u for u in part["units"] if u["id"] == unit_id), None)
    if unit is None:
        raise KeyError("no unit %s in the partition" % unit_id)

    chapter = next((c for c in part.get("chapters", [])
                    if c["index"] == unit["chapter"]), None)
    sections = [s["title"] for s in (chapter or {}).get("sections", [])
                if s.get("unit") == unit_id and s.get("title")]

    lines = book_lines(book_md)
    text = "\n".join(lines[unit["start_line"] - 1:unit["end_line"]])

    pages = unit.get("pages", {}).get("pdf")
    head = [
        "BOOK: %s" % Path(book_md).parent.name,
        "CHAPTER %s: %s" % (unit["chapter"], unit["chapter_title"]),
        "UNIT %s — part %s of %s, %s words%s"
        % (unit["id"], unit["part"], unit["parts"], unit["words"],
           ", pages %s–%s" % (pages[0], pages[1]) if pages else ""),
        "",
    ]
    if sections:
        head += ["SUB-CHAPTERS IN THIS UNIT — cite one of these verbatim as `section`:"]
        head += ["- %s" % s for s in sections]
        head += [""]
    head += ["TEXT:", ""]
    return "\n".join(head) + text, unit, sections


def extract_json(reply: str) -> dict:
    """The object in the reply, however it was wrapped.

    Asked for bare JSON, a model still fences it about half the time, and a
    cheap one sometimes adds a sentence first. Neither is worth a failed
    extraction, so the object is found rather than demanded.
    """
    fenced = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", reply, re.S)
    if fenced:
        try:
            return json.loads(fenced.group(1))
        except json.JSONDecodeError:
            pass
    start = reply.find("{")
    while start != -1:
        depth, i, in_str, esc = 0, start, False, False
        while i < len(reply):
            ch = reply[i]
            if in_str:
                if esc:
                    esc = False
                elif ch == "\\":
                    esc = True
                elif ch == '"':
                    in_str = False
            elif ch == '"':
                in_str = True
            elif ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    try:
                        return json.loads(reply[start:i + 1])
                    except json.JSONDecodeError:
                        break
            i += 1
        start = reply.find("{", start + 1)
    raise ValueError("no JSON object in the reply: %s" % reply[:200])

