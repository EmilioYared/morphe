"""Segmentation's workflows: where a unit's explanation stops, as sentence numbers.

Inputs, as `teachable.ask_cuts` and the sandbox give them:
  prompt   the unit with every sentence numbered (`teachable.message`)
  count    how many sentences it has
Result:
  cuts     sentence numbers a segment ends after, ascending, the unit's end left out
  problems what was wrong with the last answer, when there are no cuts

A version in use is never edited; a change is a new version below, measured in the sandbox.
"""
from __future__ import annotations

import re

import teachable
from common import extract_json
from workflow import Trace, register


def _read(t: Trace, reply: dict, count: int, name: str) -> tuple[dict | None, list[str]]:
    """Parse and check a reply, recording both."""
    try:
        doc = extract_json(reply["text"])
    except ValueError as e:
        t.note("parse " + name, ok=False, problems=[str(e)])
        return None, [str(e)]
    problems = teachable.validate(doc, count)
    t.note("check " + name, ok=not problems, problems=problems)
    return doc, problems


# ------------------------------------------------------------------------------------- v1

FLOW_V1 = {
    "nodes": [
        {"id": "ask", "kind": "model", "label": "Ask where explanations end", "at": [0, 0], "match": ["ask"]},
        {"id": "read", "kind": "code", "label": "Read and check the answer", "at": [1, 0],
         "match": ["parse answer", "check answer"]},
        {"id": "again", "kind": "model", "label": "Ask again, with the complaints", "at": [1, 1], "match": ["ask again"]},
        {"id": "read2", "kind": "code", "label": "Read and check it", "at": [2, 1],
         "match": ["parse second answer", "check second answer"]},
        {"id": "choose", "kind": "code", "label": "Keep the one with fewer faults", "at": [3, 1], "match": ["choose"]},
        {"id": "cuts", "kind": "end", "label": "Cuts", "at": [3, 0]},
    ],
    "edges": [["ask", "read", ""], ["read", "cuts", "it passes"], ["read", "again", "refused"],
              ["again", "read2", ""], ["read2", "choose", ""], ["choose", "cuts", ""]],
}


@register("segment", "v1", "As segmentation was before workflows: the local brief, parse, check, "
                            "and one retry with the complaints, kept only if it has fewer faults.", FLOW_V1)
def v1(inp: dict, model: str, t: Trace) -> dict:
    count = inp["count"]
    doc, problems = _read(t, t.ask("ask", inp["prompt"], teachable.BRIEF_LOCAL), count, "answer")
    if problems:
        again = ("%s\n\n## Your previous answer was refused\n\n%s\n\nFix these and reply with "
                 "the whole JSON object again." % (inp["prompt"], "\n".join("- %s" % p for p in problems)))
        doc2, problems2 = _read(t, t.ask("ask again", again, teachable.BRIEF_LOCAL), count, "second answer")
        better = len(problems2) < len(problems)
        t.note("choose", kept="second answer" if better else "first answer")
        if better:
            doc, problems = doc2, problems2
    if problems:
        return {"cuts": None, "problems": problems}
    return {"cuts": teachable.boundaries_of(doc, count), "problems": []}
