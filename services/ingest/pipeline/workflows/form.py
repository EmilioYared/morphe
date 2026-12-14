"""A node's form: what one taught piece of mathematics is, in homotopy type theory, in the
shape it was taught (`taught.py`, step two).

Inputs, as `taught.form_step` and the sandbox give them:
  message    the node, its mathematics and the numbered sentences (`taught.form_message`)
  sentences  the numbers and their sentences, for checking what the form points at
Result:
  form       the form as the model gave it, or None
  problems   what `taught.check_form` still finds wrong; claims about levels that no law shows are
             taken back after, by code, for every model
"""
from __future__ import annotations

import json

import taught
from common import extract_json
from workflow import Trace, register

FLOW_V1 = {
    "nodes": [
        {"id": "ask", "kind": "model", "label": "Ask for the form", "at": [0, 0], "match": ["ask"]},
        {"id": "check", "kind": "code", "label": "Check it: names, signatures, shape, levels", "at": [1, 0], "match": ["check"]},
        {"id": "again", "kind": "model", "label": "Ask again with what was wrong", "at": [1, 1], "match": ["ask again"]},
        {"id": "recheck", "kind": "code", "label": "Keep the answer with fewer problems", "at": [2, 1], "match": ["recheck"]},
        {"id": "form", "kind": "end", "label": "The form", "at": [3, 0]},
    ],
    "edges": [["ask", "check", ""], ["check", "form", "holds"], ["check", "again", "problems"],
              ["again", "recheck", ""], ["recheck", "form", ""]],
}


def _read(text: str) -> dict | None:
    try:
        d = extract_json(text)
    except ValueError:
        return None
    return d if isinstance(d, dict) else None


@register("form", "v1", "As the pipeline asks Claude: the local brief (a copy of Claude's), the form checked by code, "
                        "and one more ask with the problems; the answer with fewer problems is kept.", FLOW_V1)
def v1(inp: dict, model: str, t: Trace) -> dict:
    sentences = inp["sentences"]
    r = t.ask("ask", inp["message"], taught.FORM_LOCAL)
    doc = _read(r["text"])
    problems = taught.check_form(doc, sentences) if doc else ["the reply has no JSON object"]
    t.note("check", ok=not problems, problems=problems[:20])
    if not problems:
        return {"form": doc, "problems": []}
    again = "%s\n\n## Your answer\n\n```json\n%s\n```\n\n## It was refused\n\n%s\n\nFix them and answer again, the whole JSON." % (
        inp["message"], json.dumps(doc, ensure_ascii=False)[:6000] if doc else "(none)", "\n".join("- %s" % p for p in problems[:20]))
    r2 = t.ask("ask again", again, taught.FORM_LOCAL)
    doc2 = _read(r2["text"])
    p2 = taught.check_form(doc2, sentences) if doc2 else ["the reply has no JSON object"]
    better = doc2 is not None and len(p2) < len(problems)
    t.note("recheck", ok=not p2, problems=p2[:20], kept="second" if better else "first")
    return {"form": doc2, "problems": p2} if better else {"form": doc, "problems": problems}
