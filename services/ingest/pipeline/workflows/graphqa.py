"""The knowledge graph's agent, as the local model runs it: lookups, then an answer code can check.

Inputs, as `graphqa.ask_graph` gives them:
  question  the learner's question
  tools     a `graphqa.Tools` over the graph as built
Result: the answer, `taught`, the cited nodes, the steps, or `problems` when no answer passed.

A version in use is never edited; a change is a new version below, measured in the Sandbox.
"""
from __future__ import annotations

import graphqa
from workflow import Trace, register

FLOW_V1 = {
    "nodes": [
        {"id": "seed", "kind": "code", "label": "What the graph holds, and what the question is about", "at": [0, 0], "match": []},
        {"id": "ask", "kind": "model", "label": "Look further, or answer", "at": [1, 0], "match": ["round"]},
        {"id": "tools", "kind": "code", "label": "Run the lookups", "at": [1, 1], "match": []},
        {"id": "check", "kind": "code", "label": "Check its citations", "at": [2, 0], "match": []},
        {"id": "again", "kind": "model", "label": "Answer again, with what was wrong", "at": [2, 1], "match": ["round"]},
        {"id": "answer", "kind": "end", "label": "The answer", "at": [3, 0]},
    ],
    "edges": [["seed", "ask", ""], ["ask", "tools", "lookups"], ["tools", "ask", ""], ["ask", "check", "an answer"],
              ["check", "answer", "it passes"], ["check", "again", "refused"], ["again", "answer", ""]],
}


@register("graphqa", "v3", "v2, and a place for the neighbour: when the thing asked was not taught but a neighbouring "
                            "idea was, \"related\" names its nodes beside \"taught\": false, which v1's check refused.", FLOW_V1)
def v3(inp: dict, model: str, t: Trace) -> dict:
    n = {"k": 0}

    def ask(message: str, brief: str) -> dict:
        n["k"] += 1
        return t.ask("round %d" % n["k"], message, graphqa.BRIEF_LOCAL_V3)

    r = graphqa.answer(inp["question"], ask, inp["tools"], graphqa.BRIEF_LOCAL_V3, related=True)
    t.note("check", ok=not r["problems"], problems=r["problems"])
    return r


@register("graphqa", "v4", "v3, and the structures tool: which taught nodes are instances of a structure, each with its "
                            "status; looked up by code first when the question names a structure.", FLOW_V1)
def v4(inp: dict, model: str, t: Trace) -> dict:
    n = {"k": 0}

    def ask(message: str, brief: str) -> dict:
        n["k"] += 1
        return t.ask("round %d" % n["k"], message, graphqa.BRIEF_LOCAL_V4)

    r = graphqa.answer(inp["question"], ask, inp["tools"], graphqa.BRIEF_LOCAL_V4, related=True, structures=True)
    t.note("check", ok=not r["problems"], problems=r["problems"])
    return r
