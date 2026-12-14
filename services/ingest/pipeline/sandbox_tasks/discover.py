"""Discover: a structure under innocent names, given with no question; does the engine find its partner?

A piece is one item of a blind set (`discover/blind*.json`, `discover/hard.json`): a few Lean
definitions that are secretly one side of a correspondence mathematics already knows (the Chinese
remainder theorem, Catalan numbers and binary trees, compression and prediction), its partner in
another field. Frozen with its own copy of the Lean and of the key, so editing a blind set later
changes nothing measured.

**The key is a pattern over Lean's printed types** (`expect`): the hidden partner's names in the
other field, never the structure's own. Scored as `discover_bench.score` scores, from what Lean
checked alone: hit (a statement Lean proved names the partner), partial (only stated, its proof
admitted), named (only in words), miss. A restatement of what was given never counts.

The engine runs on Claude: it has no local-model workflow yet, so a run on the local model is not
started.
"""
from __future__ import annotations

import hashlib
import json

import discover
import discover_bench
from common import ROOT

TASK, LABEL = "discover", "Discover"
METRICS = [{"key": "score", "label": "Score"}, {"key": "hit", "label": "Found"}]
FACTS = [{"key": "hits", "label": "Found", "unit": "found"}]
SETS = ROOT / "services" / "ingest" / "discover"
POINTS = {"hit": 1.0, "partial": 0.5, "named": 0.25, "miss": 0.0}


def freeze(ref: str, old: dict | None) -> dict:
    """`<set>/<item>`, as `blind3/dials` or `hard/kraft`."""
    set_name, item_id = ref.split("/", 1)
    item = next(i for i in json.loads((SETS / ("%s.json" % set_name)).read_text(encoding="utf-8"))["items"] if i["id"] == item_id)
    sha = hashlib.sha256(item["lean"].encode("utf-8")).hexdigest()
    old = old or {}
    key = old.get("key") if old.get("text_sha256") == sha else None
    return {"id": "%s/%s" % (set_name, item_id), "title": item["title"], "hidden": item["hidden"], "lean": item["lean"],
            "text_sha256": sha, "key": key or {"expect": item["expect"]}}


def run(item: dict, model: str, version: str | None) -> dict:
    import local_llm
    if local_llm.is_local(model):
        raise RuntimeError("discovery has no local-model workflow yet; run it on Claude")
    rec = discover.run({"title": "Sandbox: %s" % item["title"], "lean": item["lean"], "from": "pasted", "question": ""},
                       model, log=lambda *_: None)
    keep = ("title", "status", "kind", "other", "mapping", "obligation", "claims")
    answer = {"hypotheses": [{k: h.get(k) for k in keep} for h in rec.get("hypotheses", [])],
              "profiles": rec.get("profiles") or {}}
    return {"answer": answer, "problems": rec.get("problems") or [], "cost_usd": rec.get("cost_usd") or 0,
            "model": model, "trace": None}


def score(item: dict, answer: dict | None) -> dict:
    if not answer:
        return {"usable": False, "score": 0.0, "hit": 0.0}
    s = discover_bench.score(answer, item["key"]["expect"])
    return {"usable": True, "score": POINTS[s["result"]], "hit": 1.0 if s["result"] == "hit" else 0.0,
            "result": s["result"], "where": s["where"], "lead": s["lead"]}


def summarize(rows: list[dict]) -> dict:
    return {"hits": sum(1 for r in rows if r["score"].get("result") == "hit")}


def line(item: dict, answer, sc: dict) -> str:
    return "%s%s" % (sc.get("result"), ": " + sc["where"][:100] if sc.get("where") else "")
