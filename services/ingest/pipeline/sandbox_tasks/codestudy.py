"""Codestudy: a repository taught as its core abstractions (`codestudy.py`), tried before the app.

A piece is one repository the app already reads (`packages/tutor/state/<slug>/`): frozen with its
own copy of every file the dependency graph covers, the graph itself, and the app's own plan of it,
so a change to the repository later changes nothing measured.

Variants, chosen with `--workflow` on Claude:
- `ours`: the app's plan as it is (`codeplan.json`), its units of files read as abstractions. No
  model is asked: it is the baseline the others are read against.
- `pocketflow`: PocketFlow-Tutorial-Codebase-Knowledge's pipeline, ported.
- `grounded`: the same with this repo's rules: every file placed, relationships checked against the
  graph, code quoted exactly.

No key: what is scored is measured by code. Coverage, the share of files an abstraction holds or a
reason skips; grounded, the share of relationships the graph backs; verbatim, the share of code
blocks found in the repository as written. Whether the teaching is good is the reader's call, on
the sandbox page.
"""
from __future__ import annotations

import hashlib
import json

import codestudy
from common import STATE

TASK, LABEL = "codestudy", "Codebase study"
VARIANTS = ("grounded", "pocketflow", "ours")
METRICS = [{"key": "coverage", "label": "Files placed"}, {"key": "grounded", "label": "Links the graph backs"},
           {"key": "verbatim", "label": "Code as written"}]
FACTS = [{"key": "abstractions", "label": "Abstractions", "unit": "abstractions"}, {"key": "chapters", "label": "Chapters", "unit": "chapters"}]
MAX_FILE = 60_000


def freeze(ref: str, old: dict | None) -> dict:
    """`<slug>`: a repository the app has read, with its graph and plan."""
    home = STATE / ref
    meta = json.loads((home / "codebase.json").read_text(encoding="utf-8"))
    graph = json.loads((home / "codegraph.json").read_text(encoding="utf-8"))
    plan = json.loads((home / "codeplan.json").read_text(encoding="utf-8")) if (home / "codeplan.json").exists() else None
    from pathlib import Path
    root = Path(meta["root"])
    files = []
    for f in graph["files"]:
        p = root / f["path"]
        if p.is_file():
            text = p.read_text(encoding="utf-8", errors="replace")
            files.append({"path": f["path"], "text": text[:MAX_FILE]})
    sha = hashlib.sha256(json.dumps(files, sort_keys=True).encode("utf-8")).hexdigest()
    return {"id": ref, "title": meta.get("title") or ref, "files": files, "graph": {"file_edges": graph.get("file_edges", [])},
            "plan": plan, "text_sha256": sha, "key": None}


def from_plan(item: dict) -> dict:
    """The app's own plan, as the same answer: its units are the abstractions, in their order."""
    plan = item.get("plan") or {}
    at = {f["path"]: i for i, f in enumerate(item["files"])}
    abstractions = [{"name": u.get("title", u.get("id", "")), "description": u.get("why", ""),
                     "files": sorted(at[p] for p in u.get("files", []) if p in at)} for u in plan.get("units", [])]
    skipped = [{"file": at[s["file"] if isinstance(s, dict) else s], "why": s.get("why", "") if isinstance(s, dict) else ""}
               for s in plan.get("skip") or [] if (s["file"] if isinstance(s, dict) else s) in at]
    return {"variant": "ours", "summary": "", "abstractions": abstractions, "skipped": skipped,
            "coverage": codestudy.coverage(abstractions, skipped, len(item["files"])), "relationships": [],
            "order": list(range(len(abstractions))), "chapters": [], "problems": [] if plan else ["the app has no plan of this repository"],
            "cost_usd": 0}


def run(item: dict, model: str, version: str | None) -> dict:
    import local_llm
    variant = version or "grounded"
    if variant not in VARIANTS:
        raise RuntimeError("no variant %s (there are %s)" % (variant, ", ".join(VARIANTS)))
    if variant == "ours":
        a = from_plan(item)
    else:
        if local_llm.is_local(model):
            raise RuntimeError("codestudy has no local-model workflow yet; run it on Claude")
        a = codestudy.run({"title": item["title"], "files": item["files"], "graph": item["graph"]}, variant, model, log=lambda *_: None)
    return {"answer": a, "problems": a.get("problems") or [], "cost_usd": a.get("cost_usd") or 0, "model": model if variant != "ours" else "none", "trace": None}


def score(item: dict, answer: dict | None) -> dict:
    if not answer or not answer.get("abstractions"):
        return {"usable": False, "coverage": 0.0, "grounded": 0.0, "verbatim": 0.0}
    rels = answer.get("relationships") or []
    blocks = sum(c.get("code_blocks", 0) for c in answer.get("chapters") or [])
    found = sum(c.get("verbatim", 0) for c in answer.get("chapters") or [])
    return {"usable": True, "coverage": answer["coverage"]["share"],
            "grounded": sum(1 for r in rels if r["grounded"]) / len(rels) if rels else 0.0,
            "verbatim": found / blocks if blocks else 0.0,
            "abstractions": len(answer["abstractions"]), "chapters": len(answer.get("chapters") or []),
            "relationships": len(rels), "code_blocks": blocks}


def summarize(rows: list[dict]) -> dict:
    return {"abstractions": sum(r["score"].get("abstractions", 0) for r in rows),
            "chapters": sum(r["score"].get("chapters", 0) for r in rows)}


def line(item: dict, answer, sc: dict) -> str:
    return "%d abstractions, %d chapters; files placed %.0f%%, links backed %.0f%%, code as written %.0f%%" % (
        sc.get("abstractions", 0), sc.get("chapters", 0), 100 * sc["coverage"], 100 * sc["grounded"], 100 * sc["verbatim"])
