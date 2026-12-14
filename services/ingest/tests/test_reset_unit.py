"""Starting a unit over: its sittings set aside (never deleted), its plan of ideas kept."""
from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))

import sitting  # noqa: E402

FAILED = 0


def check(name: str, ok: bool) -> None:
    global FAILED
    print("  %s  %s" % ("ok  " if ok else "FAIL", name))
    FAILED += not ok


def main() -> None:
    with tempfile.TemporaryDirectory() as d:
        state = Path(d)
        real_state, real_slug = sitting.STATE, sitting.book_slug
        sitting.STATE = state
        sitting.book_slug = lambda p: "bk"
        try:
            sit = state / "bk" / "sittings"
            sit.mkdir(parents=True)
            (state / "bk" / "plans").mkdir()
            (state / "bk" / "plans" / "002-01.json").write_text("{}", encoding="utf-8")
            for name, turns in (("002-01.json", 3), ("002-01-2.json", 2), ("003-01.json", 1)):
                (sit / name).write_text(json.dumps({"turns": [{}] * turns}), encoding="utf-8")
            (sit / "002-01.draft.txt").write_text("half a turn", encoding="utf-8")

            check("the unit has two sittings", sitting.sequence("bk", "002-01") == [1, 2])
            r = sitting.reset_unit("book.md", "002-01")
            check("both are set aside, with their five turns", r["moved"] == 2 and r["turns"] == 5)
            check("the next sitting is its first again", sitting.sequence("bk", "002-01") == [])
            kept = sorted(p.name for p in Path(r["to"]).iterdir())
            check("nothing is deleted: they are kept under sittings/_reset", kept == ["002-01-2.json", "002-01.json"])
            check("the half-written draft is cleared", not (sit / "002-01.draft.txt").exists())
            check("another unit is untouched", sitting.sequence("bk", "003-01") == [1])
            check("the plan of ideas stays", (state / "bk" / "plans" / "002-01.json").exists())
            check("a unit with no sitting sets nothing aside", sitting.reset_unit("book.md", "009-01")["moved"] == 0)
        finally:
            sitting.STATE, sitting.book_slug = real_state, real_slug

    print("\n%d failed" % FAILED)
    raise SystemExit(1 if FAILED else 0)


if __name__ == "__main__":
    main()
