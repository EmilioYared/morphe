"""Ideas: whether two taught nodes are one concept, a case of one another, or different.

Inputs, as `identity.decide` gives them:
  a, b   two taught nodes of the graph
Result: `verdict` (same, case_of, different), `general` (A or B, for case_of), `reason`, or
`problems` when no answer passed.

A version in use is never edited; a change is a new version below, measured in the Sandbox.
"""
from __future__ import annotations

import identity
from workflow import Trace, register

FLOW_V1 = {
    "nodes": [
        {"id": "ask", "kind": "model", "label": "Same, a case of, or different?", "at": [0, 0], "match": ["judge"]},
        {"id": "check", "kind": "code", "label": "Check the verdict", "at": [1, 0], "match": []},
        {"id": "again", "kind": "model", "label": "Ask again, with what was wrong", "at": [1, 1], "match": ["judge"]},
        {"id": "verdict", "kind": "end", "label": "The decision", "at": [2, 0]},
    ],
    "edges": [["ask", "check", ""], ["check", "verdict", "it passes"], ["check", "again", "refused"], ["again", "verdict", ""]],
}


@register("identity", "v1", "Both nodes shown in full; a verdict of same, case_of or different with its reason, "
                             "checked by code, with one more chance.", FLOW_V1)
def v1(inp: dict, model: str, t: Trace) -> dict:
    def ask(message: str, brief: str) -> dict:
        return t.ask("judge", message, identity.BRIEF_LOCAL)

    r = identity.judge(inp["a"], inp["b"], ask)
    t.note("check", ok=bool(r.get("verdict")), problems=r.get("problems") or [])
    return r
