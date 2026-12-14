"""Adding to a document already cut (`partition.extend`, 2026-12-10): the old units keep their lines,
their text and their ids, the new text becomes new units after them, and the cut stays current.

    .venv/Scripts/python.exe tests/test_partition_extend.py
"""
from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
sys.stdout.reconfigure(encoding="utf-8")

import partition  # noqa: E402

FAILED = 0


def check(name: str, ok: bool, detail: object = "") -> None:
    global FAILED
    print("  %s  %s%s" % ("ok  " if ok else "FAIL", name, ("  (%s)" % detail) if detail and not ok else ""))
    FAILED += 0 if ok else 1


def words(n: int, w: str) -> str:
    return " ".join([w] * n) + "."


HEAD = '---\nbook: "doc"\ntitle: "Doc"\nkind: "document"\n---\n\n'
OLD = HEAD + "# Chapter one\n\n" + words(300, "alpha") + "\n\n## A part\n\n" + words(250, "beta") + "\n\n# Chapter two\n\n" + words(400, "gamma") + "\n"


def lines_of(book: Path, u: dict) -> str:
    return "\n".join(book.read_text(encoding="utf-8").split("\n")[u["start_line"] - 1:u["end_line"]])


with tempfile.TemporaryDirectory() as tmp:
    d = Path(tmp)
    book = d / "book.md"
    book.write_text(OLD, encoding="utf-8", newline="")
    (d / "document.json").write_text(json.dumps({"title": "Doc", "kind": "document"}), encoding="utf-8")
    before = partition.partition(book)
    old_units = {u["id"]: (u, lines_of(book, u)) for u in before["units"]}

    print("adding a chapter")
    r = partition.extend(book, "# Chapter three\n\n" + words(350, "delta") + "\n\n## Its part\n\n" + words(200, "epsilon"))
    after = json.loads((d / "partition.json").read_text(encoding="utf-8"))
    check("the old units are all there, first, with the same ids", [u["id"] for u in after["units"][:len(old_units)]] == list(old_units))
    same = all(after["units"][k] == old_units[uid][0] for k, uid in enumerate(old_units))
    check("and every field of each is unchanged", same)
    check("and each still reads exactly the same text", all(lines_of(book, u) == t for u, t in old_units.values()))
    new = after["units"][len(old_units):]
    check("the added text is new units in a chapter numbered after the last", [u["id"] for u in new] == r["added"] and all(u["chapter"] == 3 for u in new),
          [(u["id"], u["chapter"]) for u in new])
    check("whose lines read the added text", all("delta" in lines_of(book, u) or "epsilon" in lines_of(book, u) for u in new),
          [lines_of(book, u)[:40] for u in new])
    text = book.read_text(encoding="utf-8")
    count = len(text.split("\n")) - 1
    check("the cut stays current: its guard is the longer book's",
          after["book_lines"] == count and after["book_bytes"] == len(text.encode("utf-8")), (after["book_lines"], count))
    check("the old text is kept byte for byte at the start", text.startswith(OLD))
    check("the chapters list gains the new chapter", [c["index"] for c in after["chapters"]] == [1, 2, 3])
    check("the counts are made again over all units", after["summary"]["units"] == len(after["units"]))
    check("the addition is recorded", after["added"][-1]["units"] == r["added"])

    print("adding text with no heading")
    r2 = partition.extend(book, words(120, "zeta"), title="Notes")
    after2 = json.loads((d / "partition.json").read_text(encoding="utf-8"))
    got = after2["units"][-1]
    check("it is given its title as its chapter's heading, numbered after the last", got["chapter"] == 4 and got["chapter_title"] == "Notes", got)
    check("and the earlier addition is untouched", after2["units"][:len(after["units"])] == after["units"])

    print("refusals")
    book.write_text(book.read_text(encoding="utf-8") + "an edit by hand\n", encoding="utf-8", newline="")
    try:
        partition.extend(book, "# More\n\nmore text here.")
        check("a document changed since its cut is refused", False)
    except ValueError as e:
        check("a document changed since its cut is refused", "changed since it was cut" in str(e), e)
    (d / "document.json").unlink()
    try:
        partition.extend(book, "# More\n\nmore text here.")
        check("a source that is not a document is refused", False)
    except ValueError as e:
        check("a source that is not a document is refused", "only a document" in str(e), e)

print("\n%d failed" % FAILED)
sys.exit(1 if FAILED else 0)
