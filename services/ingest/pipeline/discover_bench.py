"""The blind benchmark: does discovery find a structure's hidden partner when nobody names it?

Each item in `discover/blind.json` is a structure under invented names that is secretly a known
structure (a group, a lattice, a Galois connection...), given with no question. A run is scored by
code, from what Lean printed:

- **hit**: a proved claim (corr, or a `claim_` theorem) whose kind was granted and whose type
  matches the item's `expect`, the hidden partner's names;
- **partial**: the same, but only stated (its proof admitted);
- **named**: the partner is named in a claim's words, but nothing about it was proved or stated;
- **miss**: none of these.

A model cannot have memorised these structures under these names, so a hit is discovery, not
recall of a known pairing. Runs are saved where the app lists them, titled "Blind: ...".

    discover_bench.py [--model sonnet] [--only glorp,boxes] [--out summary.json]
    discover_bench.py --score <record.json>... --item <id>     score saved runs again
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from datetime import datetime
from pathlib import Path

import discover
from common import ROOT

ITEMS = Path(__file__).resolve().parent.parent / "discover" / "blind.json"
SAVE = Path(os.environ.get("KE_DISCOVERIES") or ROOT / "discoveries")


STRONG = re.compile(r"≃|↔|Injective|Bijective|Surjective|→\*|→\+|MonoidHom|RingHom")


def strength(t: str) -> int:
    """How much a proved type says: a correspondence (an equivalence, an embedding, a homomorphism,
    an iff) says more than an equation that only puts a name to what was given."""
    return 1 if STRONG.search(t) else 0


def score(record: dict, expect: str) -> dict:
    """What a run found of the hidden partner, judged from Lean's printed types alone.

    Every statement Lean checked counts, whether or not its hypothesis earned the kind it claimed:
    the kind says how the model framed a correspondence, and a fact Lean proved under a framing it
    did not grant (`card (ZMod n)ˣ = lonely n`, under "lonely is multiplicative") is still proved.
    A restatement never counts. Of the matches, the strongest is reported."""
    pat = re.compile(expect)
    best, where, how = "miss", None, -1
    rank = {"miss": 0, "named": 1, "partial": 2, "hit": 3}
    for h in record.get("hypotheses", []):
        o = h.get("obligation") or {}
        typed = []
        # A restatement only repackages what was given: never a hit, whatever its type names.
        if not o.get("restatement"):
            typed += [(t, h.get("status")) for t in (o.get("types") or {}).values() if t]
        # A further claim proves something about the partner its correspondence names, so it is read
        # with that correspondence's type: `corr : ℤ × ℤ ≃+ ℤ√(-1)` (a restatement on its own) and
        # `claim : corr (quarter p) = ⟨0, 1⟩ * corr p` together say the quarter turn is multiplication by i.
        corr_t = " ".join((o.get("types") or {}).values())
        typed += [((c.get("type") or "") + " " + corr_t, c.get("status")) for c in h.get("claims", [])
                  if not c.get("restatement")]
        for t, status in typed:
            if t and pat.search(t):
                got = "hit" if status == "proved" else "partial" if status == "stated" else "named"
                k = (rank[got], strength(t + " " + corr_t))  # the correspondence it belongs to
                if k > (rank[best], how):
                    best, how, where = got, k[1], "%s: %s" % (h["title"], t[:160])
        words = " ".join([h.get("title", ""), h.get("other", ""), h.get("mapping", "")])
        if best == "miss" and pat.search(words):
            best, where = "named", h["title"]
    # Whether the partner was among the leads found by behaviour, so a hit can be credited to them.
    leads = [f["name"] for fs in (record.get("profiles") or {}).values() for f in fs]
    return {"result": best, "where": where, "lead": next((n for n in leads if pat.search(n)), None)}


def run_item(item: dict, model: str, log=print) -> tuple[dict, Path]:
    now = datetime.now()
    rid = now.strftime("%Y%m%d-%H%M%S") + "-b" + re.sub(r"[^a-z]", "", item["id"])[:3].ljust(3, "x")
    inp = {"title": "Blind: %s (%s)" % (item["title"], model), "lean": item["lean"], "from": "pasted",
           "model": model, "question": "", "started": now.isoformat()}
    SAVE.mkdir(parents=True, exist_ok=True)
    (SAVE / ("%s.input.json" % rid)).write_text(json.dumps(inp, indent=1, ensure_ascii=False), encoding="utf-8")
    rec = discover.run(inp, model, log=log)
    out = SAVE / ("%s.json" % rid)
    out.write_text(json.dumps(rec, indent=1, ensure_ascii=False), encoding="utf-8")
    return rec, out


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--model", default="local")
    ap.add_argument("--only", help="comma-separated item ids")
    ap.add_argument("--out", help="where to write the summary")
    ap.add_argument("--score", nargs="+", metavar="RECORD", help="score saved runs instead of running")
    ap.add_argument("--item", help="the item a --score record answers")
    ap.add_argument("--items", default=str(ITEMS), help="the set to run (default discover/blind.json)")
    a = ap.parse_args(argv)
    items = json.loads(Path(a.items).read_text(encoding="utf-8"))["items"]
    if a.score:
        item = next(i for i in items if i["id"] == a.item)
        for f in a.score:
            print(f, json.dumps(score(json.loads(Path(f).read_text(encoding="utf-8")), item["expect"]), ensure_ascii=False))
        return 0
    if a.only:
        keep = set(a.only.split(","))
        items = [i for i in items if i["id"] in keep]
    rows = []
    for item in items:
        print("== %s (%s)" % (item["id"], item["hidden"]), flush=True)
        try:
            rec, path = run_item(item, a.model, log=lambda s: print("  " + s, flush=True))
        except Exception as e:  # one item failing does not end the benchmark
            print("  -> error: %s" % e, flush=True)
            rows.append({"id": item["id"], "hidden": item["hidden"], "record": None, "cost_usd": 0, "result": "error", "where": str(e)[:200], "lead": None})
            continue
        s = score(rec, item["expect"])
        rows.append({"id": item["id"], "hidden": item["hidden"], "record": path.name, "cost_usd": rec.get("cost_usd", 0), **s})
        print("  -> %s%s%s" % (s["result"], ": " + s["where"] if s["where"] else "", "  [lead: %s]" % s["lead"] if s["lead"] else ""), flush=True)
    counts = {k: sum(1 for r in rows if r["result"] == k) for k in ("hit", "partial", "named", "miss", "error")}
    summary = {"model": a.model, "when": datetime.now().isoformat(timespec="seconds"), "counts": counts,
               "of": len(rows), "cost_usd": round(sum(r["cost_usd"] for r in rows), 3), "items": rows}
    print("\n%-10s %-8s %-28s %s" % ("item", "result", "lead", "where"))
    for r in rows:
        print("%-10s %-8s %-28s %s" % (r["id"], r["result"], (r["lead"] or "-")[:28], (r["where"] or "")[:90]))
    print("\n%s; $%.2f" % (", ".join("%d %s" % (n, k) for k, n in counts.items()), summary["cost_usd"]))
    if a.out:
        Path(a.out).write_text(json.dumps(summary, indent=1, ensure_ascii=False), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
