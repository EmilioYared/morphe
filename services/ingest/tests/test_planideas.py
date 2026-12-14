"""planideas: a unit's ideas planned ahead, with the sitting's own function, skipping what is planned."""
from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))

import planideas  # noqa: E402
import sitting  # noqa: E402

FAILED = 0


def check(name: str, ok: bool) -> None:
    global FAILED
    print("  %s  %s" % ("ok  " if ok else "FAIL", name))
    FAILED += not ok


def main() -> None:
    with tempfile.TemporaryDirectory() as d:
        book = Path(d) / "book.md"
        book.write_text("# A\n\nSome text.\n", encoding="utf-8")
        (Path(d) / "partition.json").write_text(json.dumps({"units": [
            {"id": "001-01", "title": "Cover", "role": "front"},
            {"id": "002-01", "title": "Vectors", "role": "body"},
            {"id": "003-01", "title": "Spans"},
        ]}), encoding="utf-8")

        planned_already = {"003-01"}
        calls = []

        def fake_plan(book_md, unit, title, model):
            calls.append((unit, title, model))
            if unit == "boom":
                raise RuntimeError("no model")
            return {"ideas": [1, 2, 3], "groups": [[0, 1], [2]], "cost_usd": 0.01}

        real_plan, real_read = sitting.plan_ideas, sitting.read_plan
        sitting.plan_ideas = fake_plan
        sitting.read_plan = lambda slug, unit: {"ideas": []} if unit in planned_already else None
        try:
            check("only the body units are taught units",
                  [u["id"] for u in planideas.body_units(book)] == ["002-01", "003-01"])
            out = planideas.plan(book, ["002-01", "003-01"], "local", say=lambda s: None)
            check("an unplanned unit is planned with its title and the model",
                  calls == [("002-01", "Vectors", "local")] and out["planned"][0]["ideas"] == 3)
            check("a planned unit is skipped", out["skipped"] == ["003-01"])
            check("the cost adds up", out["cost_usd"] == 0.01)
            calls.clear()
            out = planideas.plan(book, ["003-01"], "sonnet", again=True, say=lambda s: None)
            check("--again plans it anew", calls == [("003-01", "Spans", "sonnet")] and not out["skipped"])
            out = planideas.plan(book, ["001-01"], "local", say=lambda s: None)
            check("front matter is refused, not planned", out["failed"] and not calls[1:])
        finally:
            sitting.plan_ideas, sitting.read_plan = real_plan, real_read

    print("\n%d failed" % FAILED)
    raise SystemExit(1 if FAILED else 0)


if __name__ == "__main__":
    main()
