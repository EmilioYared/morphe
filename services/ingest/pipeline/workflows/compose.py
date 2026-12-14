"""Composition: which of a source's kept pieces combine into another, as a model proposes.

Inputs, as `compose.propose` gives them:
  nodes   a source's taught nodes
  forms   every node's categorical form, by id
Result: `compositions` (each a composite, its parts in order, how), or `problems` when none passed.

A version in use is never edited; a change is a new version below, measured in the Sandbox.
"""
from __future__ import annotations

import compose
from workflow import Trace, register

FLOW_V1 = {
    "nodes": [
        {"id": "ask", "kind": "model", "label": "Which pieces combine into another?", "at": [0, 0], "match": ["propose"]},
        {"id": "check", "kind": "code", "label": "Check ids, parts and how", "at": [1, 0], "match": []},
        {"id": "again", "kind": "model", "label": "Ask again, with what was wrong", "at": [1, 1], "match": ["propose"]},
        {"id": "done", "kind": "end", "label": "Proposals", "at": [2, 0]},
    ],
    "edges": [["ask", "check", ""], ["check", "done", "it passes"], ["check", "again", "refused"], ["again", "done", ""]],
}


@register("compose", "v1", "A source's pieces shown with their statements and the maps they declare; the "
                            "compositions among them, checked by code, with one more chance.", FLOW_V1)
def v1(inp: dict, model: str, t: Trace) -> dict:
    def ask(message: str, brief: str) -> dict:
        return t.ask("propose", message, compose.BRIEF_LOCAL)

    r = compose.judge(inp["nodes"], inp["forms"], ask)
    t.note("check", ok=r.get("compositions") is not None, problems=r.get("problems") or [])
    return r
