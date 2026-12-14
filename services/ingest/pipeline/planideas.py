"""Plan a unit's ideas before any sitting, so the learner can read the plan first.

A crux-first sitting with questions off is taught by a plan of ideas (`sitting.plan_ideas`, unit
v3's steps: the plan, checked, repaired twice at most, settled by code and grouped into sittings),
and plans the unit when its first sitting starts. This plans it ahead, for one unit or every taught
unit, with the same function, into the same file (`state/<book>/plans/<unit>.json`); the sitting
that starts later reads it instead of planning again. A unit already planned is left as it is
unless `--again`.

    python planideas.py <book.md> --unit 005-01 [--model local] [--again]
    python planideas.py <book.md> --all [--model local] [--again]

Prints a line a unit as it goes (`[k/n] <unit> ...`) and the summary as JSON last.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import sitting
from common import book_slug, read_partition


def body_units(book_md: Path) -> list[dict]:
    """The units a sitting teaches: the partition's body, in order."""
    return [u for u in read_partition(book_md).get("units", []) if (u.get("role") or "body") == "body"]


def plan(book_md: Path, units: list[str], model: str, again: bool = False, say=print) -> dict:
    """Plan each of `units` in turn; skip one already planned unless `again`."""
    slug = book_slug(book_md)
    titles = {u["id"]: u.get("title") or u["id"] for u in body_units(book_md)}
    done, skipped, failed, cost = [], [], [], 0.0
    for k, unit in enumerate(units, 1):
        if unit not in titles:
            failed.append({"unit": unit, "error": "not a taught unit of this source"})
            say("[%d/%d] %s: not a taught unit" % (k, len(units), unit))
            continue
        if not again and sitting.read_plan(slug, unit):
            skipped.append(unit)
            say("[%d/%d] %s: already planned" % (k, len(units), unit))
            continue
        try:
            kept = sitting.plan_ideas(book_md, unit, titles[unit], model)
        except Exception as e:  # noqa: BLE001 -- one unit's failure does not stop the rest
            failed.append({"unit": unit, "error": " ".join(str(e).split())[:300]})
            say("[%d/%d] %s: failed, %s" % (k, len(units), unit, failed[-1]["error"]))
            continue
        cost += kept.get("cost_usd") or 0
        done.append({"unit": unit, "ideas": len(kept["ideas"]), "sittings": len(kept["groups"]),
                     "cost_usd": kept.get("cost_usd") or 0})
        say("[%d/%d] %s: %d ideas in %d sittings, $%.4f" % (
            k, len(units), unit, len(kept["ideas"]), len(kept["groups"]), kept.get("cost_usd") or 0))
    return {"planned": done, "skipped": skipped, "failed": failed, "cost_usd": round(cost, 4)}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("book", help="a stitched book.md")
    which = ap.add_mutually_exclusive_group(required=True)
    which.add_argument("--unit", help="one unit id, e.g. 005-01")
    which.add_argument("--all", action="store_true", help="every taught unit, in order")
    ap.add_argument("--model", default="local",
                    help="the model that plans (default: the local model)")
    ap.add_argument("--again", action="store_true", help="plan again a unit already planned")
    a = ap.parse_args()
    book = Path(a.book)
    units = [u["id"] for u in body_units(book)] if a.all else [a.unit]
    out = plan(book, units, a.model, again=a.again, say=lambda s: print(s, flush=True))
    print(json.dumps(out))
    if out["failed"] and not out["planned"] and not out["skipped"]:
        sys.exit(1)


if __name__ == "__main__":
    main()
