"""Correspondences for a unit, as the Correspondences button starts them for a node (lib/discover.ts).

    correspond.py <book.md> --unit U [--model M] [--node S0-N1] [--again]

The nodes a run can start from are a unit's kept nodes whose Lean was checked or admitted. For each
one with no run yet (or every one, with --again), this writes `discoveries/<id>.input.json` in the
app's form (`from: node:<source>/<unit>/<seq>/<node>`, its Lean, its title) and runs `discover.py`
on it, one at a time: each run holds Lean and Mathlib in memory for minutes. The app lists the runs
as its own. Prints a line a node, and a JSON summary last.
"""
from __future__ import annotations

import argparse
import json
import random
import string
import subprocess
import sys
from datetime import datetime
from pathlib import Path

import blocks
from common import book_slug

HERE = Path(__file__).resolve().parent
#: The script a run is; a test points it elsewhere.
DISCOVER = HERE / "discover.py"


def new_id(now: datetime) -> str:
    """The app's run id: <yyyymmdd>-<hhmmss>-<four letters or digits>."""
    return "%s-%s" % (now.strftime("%Y%m%d-%H%M%S"), "".join(random.choices(string.ascii_lowercase + string.digits, k=4)))


def run(book_md: Path, unit: str, model: str = "local", node: str | None = None, again: bool = False, log=print) -> dict:
    slug = book_slug(book_md)
    todo = [n for n in blocks.startable(slug, unit) if not node or n["node"] == node]
    done = blocks.run_from(slug, unit)
    blocks.DISCOVERIES.mkdir(parents=True, exist_ok=True)
    out = {"source": slug, "unit": unit, "runs": [], "skipped": [], "failed": []}
    for n in todo:
        if n["from"] in done and not again:
            out["skipped"].append(n["node"])
            log("%s: has a run already" % n["node"])
            continue
        now = datetime.now()
        rid = new_id(now)
        inp = blocks.DISCOVERIES / ("%s.input.json" % rid)
        inp.write_text(json.dumps({"title": n["title"][:200] or "A structure", "lean": n["lean"], "from": n["from"], "model": model,
                                   "question": "", "started": now.astimezone().isoformat()}, indent=1, ensure_ascii=False), encoding="utf-8")
        log("%s: running %s on %s" % (n["node"], rid, model))
        p = subprocess.run([sys.executable, str(DISCOVER), "--input", str(inp), "--out", str(blocks.DISCOVERIES / ("%s.json" % rid)),
                            "--model", model], cwd=HERE, capture_output=True, text=True, encoding="utf-8", errors="replace")
        if p.returncode != 0 or not (blocks.DISCOVERIES / ("%s.json" % rid)).is_file():
            out["failed"].append({"node": n["node"], "id": rid, "tail": (p.stderr or p.stdout)[-600:]})
            log("%s: failed" % n["node"])
        else:
            out["runs"].append({"node": n["node"], "id": rid})
    return out


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("book")
    ap.add_argument("--unit", required=True)
    ap.add_argument("--model", default="local")
    ap.add_argument("--node")
    ap.add_argument("--again", action="store_true")
    a = ap.parse_args()
    r = run(Path(a.book), a.unit, a.model, a.node, a.again)
    print(json.dumps(r, ensure_ascii=False))
    raise SystemExit(1 if r["failed"] else 0)


if __name__ == "__main__":
    main()
