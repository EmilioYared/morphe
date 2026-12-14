"""Partition's workflows: which of a long chapter's headings begin a chapter of their own.

Inputs, as `partmodel.ask_chapter` and the sandbox give them:
  outline  the chapter's sub-headings, numbered from 0, with their words (`partmodel.outline`)
  subs     how many sub-headings it has
Result:
  named    the sub-heading numbers the model named, in range; Partition's guard (never
           "Exercises", never "Definition 8.5.1") is applied after, by code, for every model
  problems why there is no answer, when there is none
"""
from __future__ import annotations

import partmodel
from common import extract_json
from workflow import Trace, register

FLOW_V1 = {
    "nodes": [
        {"id": "ask", "kind": "model", "label": "Ask which headings begin a chapter", "at": [0, 0], "match": ["ask"]},
        {"id": "read", "kind": "code", "label": "Read the numbers, keep those in range", "at": [1, 0], "match": ["read"]},
        {"id": "named", "kind": "end", "label": "Chapters named", "at": [2, 0]},
    ],
    "edges": [["ask", "read", ""], ["read", "named", ""]],
}


@register("partition", "v1", "As Partition asks today: one chapter's headings and their words, the "
                              "local brief with two worked examples, and the numbers read back. No retry.", FLOW_V1)
def v1(inp: dict, model: str, t: Trace) -> dict:
    r = t.ask("ask", inp["outline"], partmodel.BRIEF_LOCAL)
    try:
        named = extract_json(r["text"]).get("divisions")
    except (ValueError, AttributeError):
        named = None
    if not isinstance(named, list):
        t.note("read", ok=False, problems=["the reply had no list of divisions"])
        return {"named": None, "problems": ["the reply had no list of divisions"]}
    kept = sorted({k for k in named if isinstance(k, int) and 0 <= k < inp["subs"]})
    out_of_range = [k for k in named if k not in kept]
    t.note("read", ok=True, named=kept, refused=out_of_range)
    return {"named": kept, "problems": [], "out_of_range": out_of_range}
