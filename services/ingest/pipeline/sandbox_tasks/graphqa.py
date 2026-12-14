"""The knowledge graph's agent: a question about what was taught, answered from the graph alone.

**A piece** is one question, with its own frozen copy of the graph it is asked of (its nodes and
edges, as `graph.py build` made them), so the graph growing changes nothing measured. A run makes
the frozen graph's index (its vectors from the embedding model `Models.md` names) in a folder of its
own, once a graph, then asks the agent (`graphqa.py`) on the model chosen.

**The key** says whether it was taught (`taught`), the nodes a right answer rests on (`nodes`), the
nodes it may also cite without being wrong (`may`), and, for a question asked by a source's name,
`found_by: source` (it is found by the name, not by meaning, so the meaning floor's calibration
leaves it out). The keys were written by Claude (Opus)
reading each node's title, statement and the tutor's words.

**Measured, two layers apart:**
- the search alone (`graph.find`, no model): `recall`, the key's nodes among its first five, for a
  question about something taught; `clean`, nothing found at all, for one about something not;
- the agent: `verdict` (taught or not, right), `cites` (the key's nodes cited, nothing outside
  them and `may`). The headline `score` is the verdict, times the citations when it was taught. A
  wrong "yes" (a never-taught thing said to be taught) scores nothing and is counted on its own:
  it is the worst thing this agent can do.
"""
from __future__ import annotations

import hashlib
import json
import tempfile
from pathlib import Path

import graph
import graphqa
from common import ROOT

TASK, LABEL = "graphqa", "Knowledge graph's agent"
METRICS = [{"key": "score", "label": "Score"}, {"key": "verdict", "label": "Taught or not"},
           {"key": "cites", "label": "Citations"}, {"key": "recall", "label": "Search recall@5"},
           {"key": "clean", "label": "Search finds nothing when nothing was taught"}]
#: What probe.py reads as right or wrong: the headline score.
PROBE_METRIC = "score"
FACTS = [{"key": "false_yes", "label": "Wrong yes", "unit": "times"}, {"key": "missed", "label": "Wrong no", "unit": "times"}]

#: Each frozen graph's index, made once a run in a folder of its own.
_INDEXED: dict[str, Path] = {}


def _graph_sha(g: dict) -> str:
    return hashlib.sha256(json.dumps({"nodes": g["nodes"], "edges": g["edges"]}, sort_keys=True).encode("utf-8")).hexdigest()[:16]


def freeze(ref: str, old: dict | None) -> dict:
    """`<question>`: frozen with the graph as it is built now (`knowledge/graph/graph.json`)."""
    g = graph.read()
    if g is None:
        raise SystemExit("no graph to freeze: run `graph.py build`")
    # The whole graph the agent reads: what was taught and its links, and since graphqa@v4 the ideas
    # and structures it asks about. A set frozen before keeps the graph it froze, and its keys.
    frozen = {k: g.get(k) or [] for k in ("nodes", "edges", "ideas", "structures", "compositions", "correspondences", "outside")}
    sha = _graph_sha(frozen)
    old = old or {}
    return {"id": hashlib.sha256(ref.encode("utf-8")).hexdigest()[:10], "title": ref, "question": ref,
            "graph": frozen, "graph_sha": sha, "key": old.get("key") if old.get("graph_sha") == sha else None}


def _indexed(item: dict) -> Path:
    """The folder holding this piece's graph and its index, made once a graph."""
    sha = item["graph_sha"]
    if sha not in _INDEXED or not (_INDEXED[sha] / "graph.db").exists():
        d = Path(tempfile.mkdtemp(prefix="graphqa-%s-" % sha))
        was = graph.OUT
        graph.OUT = d
        try:
            g = {"compositions": [], "unplaced": [], **item["graph"]}
            graph.write(g)
            graph.index(g)
        finally:
            graph.OUT = was
        _INDEXED[sha] = d
    return _INDEXED[sha]


def run(item: dict, model: str, version: str | None) -> dict:
    d = _indexed(item)
    was = graph.OUT
    graph.OUT = d
    try:
        found = graph.find(item["question"], k=5)
        r = graphqa.ask_graph(item["question"], model, version, g={"compositions": [], "unplaced": [], **item["graph"]})
    finally:
        graph.OUT = was
    answer = {"answer": r["answer"], "taught": r["taught"], "cites": [c["id"] for c in r["cites"]],
              "related": [c["id"] for c in r.get("related") or []],
              "found": [n["id"] for n in found["found"]], "cosines": {n["id"]: n["why"].get("cosine") for n in found["found"] if "cosine" in n["why"]},
              "notes": found["notes"], "steps": r["steps"], "floor": graph.MIN_COSINE, "embedding": graph.embed_model()}
    return {"answer": answer, "problems": r["problems"], "cost_usd": r.get("cost_usd") or 0, "model": r.get("model") or model,
            "trace": None}


def score(item: dict, a: dict | None) -> dict:
    if not a:
        return {"usable": False, "score": 0.0}
    key = item.get("key")
    out = {"usable": a.get("answer") is not None, "taught": a.get("taught"), "cited": len(a.get("cites") or []), "found": len(a.get("found") or [])}
    if key is None:
        return out
    want = set(key.get("nodes") or [])
    ok = want | set(key.get("may") or [])
    cites = set(a.get("cites") or [])
    found = a.get("found") or []
    # A question asked by a source's name is answered by the name (graphqa.seed), not by search.
    if key["taught"] and key.get("found_by") != "source":
        out["recall"] = round(len(want & set(found[:5])) / len(want), 3) if want else 1.0
    else:
        out["clean"] = 1.0 if not found else 0.0
    if a.get("answer") is None:
        out.update(score=0.0, verdict=0.0, cites=0.0)
        return out
    verdict = 1.0 if a.get("taught") is key["taught"] else 0.0
    if key["taught"]:
        covered = len(want & cites) / len(want) if want else 1.0
        outside = len(cites - ok)
        cite_score = covered * (1.0 if not outside else 0.5)
    else:
        cite_score = 1.0 if not cites else 0.0
    out.update(verdict=verdict, cites=round(cite_score, 3), score=round(verdict * (cite_score if key["taught"] else 1.0), 3),
               false_yes=int(not key["taught"] and a.get("taught") is True), missed=int(key["taught"] and a.get("taught") is False))
    return out


def summarize(rows: list[dict]) -> dict:
    return {"false_yes": sum(r["score"].get("false_yes", 0) for r in rows),
            "missed": sum(r["score"].get("missed", 0) for r in rows)}


def line(item: dict, a, sc: dict) -> str:
    if not a:
        return "no answer"
    return "score %.2f: %s (%s), cited %d, search found %d%s" % (
        sc.get("score", 0), "taught" if a.get("taught") else "not taught" if a.get("taught") is False else "unchecked",
        "right" if sc.get("verdict") else "WRONG", len(a.get("cites") or []), len(a.get("found") or []),
        ", recall %.2f" % sc["recall"] if "recall" in sc else ", clean" if sc.get("clean") else ", found noise" if "clean" in sc else "")


def calibrate(set_name: str, embed=None) -> dict:
    """The meaning floor the set argues for: every node's cosine to every question, the key's nodes
    on one side and the rest on the other, and the floor that keeps every key node while letting the
    fewest others through."""
    import numpy as np

    import sandbox

    s = sandbox.load_set(set_name)
    model = graph.embed_model()
    embed = embed or (lambda texts: graph.ollama_embed(texts, model))
    right, wrong = [], []
    vecs: dict[str, dict] = {}
    for item in s["items"]:
        key = item.get("key")
        # A question answered by a source's name (`found_by: source`) is not found by meaning.
        if key is None or key.get("found_by") == "source":
            continue
        if item["graph_sha"] not in vecs:
            ns = item["graph"]["nodes"]
            vs = embed([graph.embed_text(n) for n in ns])
            vecs[item["graph_sha"]] = {n["id"]: np.asarray(v, dtype=np.float32) for n, v in zip(ns, vs)}
        q = np.asarray(embed([graph.query_text(item["question"], model)])[0], dtype=np.float32)
        for i, v in vecs[item["graph_sha"]].items():
            cos = float(v @ q / (np.linalg.norm(v) * np.linalg.norm(q) + 1e-9))
            row = {"question": item["question"], "node": i, "cosine": round(cos, 3)}
            if key["taught"] and i in set(key.get("nodes") or []):
                right.append(row)
            elif i not in set(key.get("may") or []):
                # A node the key allows beside the answer is neither right nor wrong.
                wrong.append(row)
    floors = []
    for f in [x / 100 for x in range(10, 91)]:
        kept = sum(1 for r in right if r["cosine"] >= f)
        let = sum(1 for w in wrong if w["cosine"] >= f)
        floors.append({"floor": f, "right_kept": kept, "right": len(right), "wrong_let_through": let, "wrong": len(wrong)})
    keep_all = [x for x in floors if x["right_kept"] == len(right)]
    best = max(keep_all, key=lambda x: x["floor"]) if keep_all else None
    return {"set": set_name, "model": model, "right": sorted(right, key=lambda r: r["cosine"]),
            "wrong": sorted(wrong, key=lambda r: -r["cosine"])[:10], "highest_floor_keeping_every_right": best,
            "now": graph.MIN_COSINE}
