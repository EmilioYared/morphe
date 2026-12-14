"""Form: one taught piece of mathematics in homotopy type theory, in the shape it was taught.

A piece is one node kept from a sitting (`knowledge/taught/`): what the tutor taught, its book
sentence and its mathematics, with its own copy of the unit's text and the tutor's, numbered as
step two numbers them. Re-cutting the book or redoing the sitting changes nothing measured.

**The key says what the form must hold.** `laws.must` is a list of groups, each the sentences
any one of which may carry one law that was taught (the book and the tutor often state the same
thing); `laws.may` the sentences a law may also rest on. Recall counts the groups a law points
into; precision counts the laws that point into a group or at a may. `defines` lists the
sentences that are the book's own definitions, whose laws are rightly true by definition.
`shape` is the set of shapes it was taught in (`composite`, `square`, `recursion`), compared
exactly; `checker` is where it must be checked, `lean` or `agda`. The keys were written by
Claude (Opus) reading each node's sentences.

The score is the mean of laws F1, shape and route, over forms that hold; a form that does not
hold scores nothing.
"""
from __future__ import annotations

import hashlib
import json

import taught
from common import ROOT

TASK, LABEL = "form", "Form"
METRICS = [{"key": "score", "label": "Score"}, {"key": "f1", "label": "Laws F1"}, {"key": "shape", "label": "Shape"},
           {"key": "route", "label": "Route"}]
FACTS = [{"key": "laws", "label": "Laws", "unit": "laws"}]
LIBRARY = ROOT / "library"
SHAPES = ("composite", "square", "recursion")


def freeze(ref: str, old: dict | None) -> dict:
    """`<library folder>/<unit>/<seq>/<node>`, as `Papers/1.Math350.../001-01/1/S1-N4`."""
    folder, unit_id, seq, node_id = ref.rsplit("/", 3)
    book_md = LIBRARY / folder / "book.md"
    slug = taught.book_slug(book_md)
    record = json.loads((taught.HOME / slug / ("%s.json" % unit_id)).read_text(encoding="utf-8"))
    node = next(n for n in record["sittings"][seq]["nodes"] if n["id"] == node_id)
    tutor = taught.tutor_text(json.loads(taught.sitting_path(slug, unit_id, int(seq)).read_text(encoding="utf-8")))
    _, unit_text = taught.autoformal.unit_text(book_md, unit_id)
    sha = hashlib.sha256("\n\n".join([node["taught"], unit_text, tutor]).encode("utf-8")).hexdigest()
    old = old or {}
    return {"id": "%s/%s/%s/%s" % (slug, unit_id, seq, node_id), "source": slug, "unit": unit_id, "title": node["title"],
            "taught": node["taught"], "book_quote": node["book_quote"], "math": node["math"],
            "unit_text": unit_text, "tutor_text": tutor, "text_sha256": sha,
            "key": old.get("key") if old.get("text_sha256") == sha else None}


def sentences(item: dict) -> dict[str, str]:
    return {**taught.numbered(item["unit_text"], "B"), **taught.numbered(item["tutor_text"], "T")}


def run(item: dict, model: str, version: str | None) -> dict:
    node = {k: item[k] for k in ("title", "taught", "book_quote", "math")}
    form, cost, trace = taught.form_step(node, sentences(item), model, version)
    return {"answer": form, "problems": form["problems"], "cost_usd": cost, "model": model, "trace": trace}


def shapes(form: dict) -> set[str]:
    """The shapes a form was taught in. A composite that is one side of a square is part of the
    square, not a shape of its own."""
    sh = form.get("shape") or {}
    sides = [list(q.get(k) or []) for q in sh.get("squares") or [] if isinstance(q, dict) for k in ("left", "right")]
    own = [c for c in sh.get("composites") or [] if isinstance(c, dict) and list(c.get("chain") or []) not in sides]
    return ({"composite"} if own else set()) | ({"square"} if sh.get("squares") else set()) | ({"recursion"} if sh.get("recursions") else set())


def score(item: dict, form: dict | None) -> dict:
    if not form or not form.get("holds"):
        return {"usable": False, "score": 0.0, "f1": 0.0, "shape": 0.0, "route": 0.0}
    got = [x.get("evidence_id") for x in form.get("laws") or []]
    out = {"usable": True, "laws": len(got), "checker": form.get("checker"), "shapes": sorted(shapes(form))}
    key = item.get("key")
    if key is None:
        return out
    groups = [set(g) for g in key["laws"]["must"]]
    ok = set().union(*groups) | set(key["laws"].get("may") or []) if groups else set(key["laws"].get("may") or [])
    hit = sum(1 for g in groups if g & set(got))
    recall = hit / len(groups) if groups else 1.0
    precision = sum(1 for x in got if x in ok) / len(got) if got else (1.0 if not groups else 0.0)
    f1 = 2 * recall * precision / (recall + precision) if recall + precision else 0.0
    shape = 1.0 if shapes(form) == set(key.get("shape") or []) else 0.0
    route = 1.0 if form.get("checker") == key.get("checker") else 0.0
    out.update(recall=round(recall, 3), precision=round(precision, 3), f1=round(f1, 3), shape=shape, route=route,
               score=round((f1 + shape + route) / 3, 3), missed=len(groups) - hit,
               invented=sum(1 for x in got if x not in ok))
    return out


def summarize(rows: list[dict]) -> dict:
    return {"laws": sum(r["score"].get("laws", 0) for r in rows),
            "missed": sum(r["score"].get("missed", 0) for r in rows),
            "invented": sum(r["score"].get("invented", 0) for r in rows)}


def line(item: dict, form, sc: dict) -> str:
    return "score %.2f: laws F1 %.2f (%d), shape %s %s, route %s" % (
        sc.get("score", 0), sc.get("f1", 0), sc.get("laws", 0), ",".join(sc.get("shapes") or []) or "none",
        "ok" if sc.get("shape") else "wrong", sc.get("checker"))
