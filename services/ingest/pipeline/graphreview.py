"""What in the knowledge graph waits for the learner's say, and the say itself.

    graphreview.py pending                                   # JSON: identities and compositions to decide
    graphreview.py identity <a> <b> same|case_of|different [--general <id>]
    graphreview.py composition <composite> <part>... keep|reject

A model's decision is a proposal: the graph uses it, marked proposed, until the learner keeps or
overrides it. Pending is every model decision about identity the learner has not made their own,
every candidate pair no one has decided, and every composition a model proposed that the learner
has neither kept nor rejected. A say is recorded where the command line records it
(`identity.json`, `compositions.json`) and the graph is built again, so it shows at once.
"""
from __future__ import annotations

import argparse
import json
import sys

import compose
import graph
import identity


def _node(g: dict, i: str) -> dict:
    n = next((x for x in g["nodes"] if x["id"] == i), None)
    return {"id": i, "title": n["title"] if n else i, "source": n["source"] if n else None,
            "unit": n["unit"] if n else None, "statement": n["statement"] if n else ""}


def pending(g: dict | None = None, with_candidates: bool = True) -> dict:
    """What waits for the learner, each with the nodes it is about."""
    g = g or graph.read() or {"nodes": []}
    ids = {n["id"] for n in g["nodes"]}
    stand = identity.standing()
    identities = []
    for (a, b), d in sorted(stand.items()):
        if d.get("by") == "learner" or a not in ids or b not in ids:
            continue
        identities.append({"a": _node(g, a), "b": _node(g, b), "verdict": d["verdict"], "general": d.get("general"),
                           "reason": d.get("reason", ""), "by": d.get("by"), "why": d.get("evidence") or {}})
    undecided = []
    if with_candidates:
        try:
            for c in identity.candidates(g):
                if (c["a"], c["b"]) not in stand:
                    undecided.append({"a": _node(g, c["a"]), "b": _node(g, c["b"]), "why": c["why"]})
        except Exception as e:  # no index yet, or no numpy: the decided ones still show
            undecided = [{"error": str(e)}]
    said = {d["key"] for d in compose.read()["decisions"]}
    compositions = []
    for c in g.get("compositions") or []:
        if c["strength"] != "proposed" or compose.key(c["composite"], c["parts"]) in said:
            continue
        compositions.append({"composite": _node(g, c["composite"]), "parts": [_node(g, p) for p in c["parts"]],
                             "how": c["how"], "by": c.get("by")})
    return {"identities": identities, "undecided": [u for u in undecided if "error" not in u],
            "compositions": compositions, "count": len(identities) + len(compositions) + len([u for u in undecided if "error" not in u])}


def rebuild() -> dict:
    g = graph.build()
    graph.write(g)
    ix = graph.index(g)
    return {"nodes": len(g["nodes"]), "edges": len(g["edges"]), "index": ix}


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("pending")
    i = sub.add_parser("identity")
    i.add_argument("a")
    i.add_argument("b")
    i.add_argument("verdict", choices=identity.VERDICTS)
    i.add_argument("--general")
    c = sub.add_parser("composition")
    c.add_argument("composite")
    c.add_argument("rest", nargs="+", help="the parts, then keep or reject")
    args = ap.parse_args()
    if args.cmd == "pending":
        print(json.dumps(pending(), ensure_ascii=False))
        return
    if args.cmd == "identity":
        identity.set_decision(args.a, args.b, args.verdict, args.general)
    else:
        *parts, verdict = args.rest
        if verdict not in ("keep", "reject") or len(parts) < 2:
            ap.error("composition <composite> <part> <part>... keep|reject")
        compose.set_decision(args.composite, parts, verdict)
    print(json.dumps({"decided": True, "graph": rebuild()}, ensure_ascii=False))


if __name__ == "__main__":
    main()
