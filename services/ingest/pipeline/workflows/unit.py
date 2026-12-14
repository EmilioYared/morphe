"""A whole unit taught crux first and read straight through: every turn, in every sitting.

The tutor's workflows write one turn. These write the whole unit as a learner who only presses Next
would receive it, so what is measured is what a unit-long property needs: whether everything was
taught, how often, in how many turns.

Inputs, as the sandbox gives them (`sandbox_tasks/unit.py`):
  plan       the unit as `teach.prompt` plans it, segments and material included, questions off
  sentences  the unit's sentences, numbered as Segments numbers them (`unitplan.unit_sentences`)
  system     the tutor's brief; `twin` says whether it is Claude's or the local model's
  seen, earlier  what the learner has watched of the source, and the titles of its earlier units
Result:
  turns      [{sitting, text, idea?, title?}], in order
"""
from __future__ import annotations

import math
import re

from workflow import Trace, register


FLOW_V4 = {
    "nodes": [
        {"id": "teach", "kind": "model", "label": "Teach the whole unit in one reply, crux first, cut into turns", "at": [0, 0],
         "match": ["unit"]},
        {"id": "pictures", "kind": "code", "label": "Every picture drawable", "at": [1, 0], "match": ["check turn *", "turn * repair"]},
        {"id": "cover", "kind": "model", "label": "One check of everything taught against every sentence", "at": [2, 0],
         "match": ["cover", "cover checked"]},
        {"id": "add", "kind": "model", "label": "One turn for what it missed", "at": [3, 0], "match": ["add"]},
        {"id": "end", "kind": "end", "label": "The unit's turns", "at": [4, 0]},
    ],
    "edges": [["teach", "pictures", ""], ["pictures", "cover", ""], ["cover", "add", "missed or wrong"],
              ["cover", "end", "nothing missed"], ["add", "end", ""]],
}


FLOW_V3 = {
    "nodes": [
        {"id": "plan", "kind": "model", "label": "Plan the unit's ideas, eight to twelve, from its numbered sentences",
         "at": [0, 0], "match": ["plan", "plan again *"]},
        {"id": "check-plan", "kind": "code", "label": "Every sentence in one idea or set aside with a reason", "at": [1, 0],
         "match": ["check plan*", "settle"]},
        {"id": "teach", "kind": "model", "label": "Teach one idea, crux first, from its own sentences", "at": [2, 0],
         "match": ["idea *"]},
        {"id": "cover", "kind": "model", "label": "Check the turn against the idea's sentences (Haiku)", "at": [3, 0],
         "match": ["cover *"]},
        {"id": "add", "kind": "model", "label": "Add what it missed, at the end of the turn", "at": [3, 1],
         "match": ["idea * add", "idea * repair"]},
        {"id": "end", "kind": "end", "label": "The unit's turns", "at": [4, 0]},
    ],
    "edges": [["plan", "check-plan", ""], ["check-plan", "plan", "problems, twice at most"], ["check-plan", "teach", ""],
              ["teach", "cover", ""], ["cover", "add", "missed or wrong"], ["add", "teach", "next idea"],
              ["cover", "teach", "next idea"], ["cover", "end", "last idea"]],
}

#: The coverage check is a reading task; a small model does it for a tenth of the price.
COVER_MODEL = "haiku"


def _ask_with(t: Trace, name: str, message: str, system: str, model: str) -> dict:
    """A model step on a model of its own, recorded in the trace and its cost counted."""
    import time

    import claude_cli
    from common import ROOT
    t0 = time.time()
    step = {"step": name, "kind": "model", "model": model, "asked_chars": len(message) + len(system)}
    try:
        r = claude_cli.complete(message, system=system, system_local=system, model=model, cwd=ROOT, timeout=600)
    except Exception as e:  # noqa: BLE001 -- recorded, then raised
        step.update(ok=False, error=str(e)[:500], ms=int((time.time() - t0) * 1000))
        t.steps.append(step)
        raise
    t.cost += r.get("cost_usd") or 0
    step.update(ok=True, ms=int((time.time() - t0) * 1000), reply=(r.get("text") or "")[:2000],
                input_tokens=r.get("input_tokens"), output_tokens=r.get("output_tokens"))
    t.steps.append(step)
    return r


@register("unit", "v3", "v2 at a fifth of the calls: it covered everything but made 215 calls for three units "
                         "(about 23 small ideas a unit, a Sonnet check on each, a whole turn rewritten for one missed "
                         "point, repairs for \"let's\" and a few words over). Eight to twelve ideas a unit, the "
                         "coverage check on Haiku, only an addition written for what a turn missed, the filler "
                         "forbidden in the rules, and a repair only for a picture that will not draw or a label.",
          FLOW_V3)
def v3(inp: dict, model: str, t: Trace) -> dict:
    import json

    import hybrid
    import local_llm
    import teach
    import unitplan
    from sandbox_tasks.tutor import drawable

    p = inp["plan"]
    local = inp.get("twin") == "local"
    sents = inp["sentences"]
    count = len(sents)
    asked = "# UNIT: %s (%d sentences)\n\n%s" % (p["title"], count, unitplan.numbered(sents))
    brief = unitplan.PLAN_V3_LOCAL if local else unitplan.PLAN_V3
    doc = unitplan.read_plan(t.ask("plan", asked, brief).get("text") or "")
    problems = unitplan.check_plan(doc, count)
    t.note("check plan", ok=not problems, problems=problems[:20], ideas=len(doc["ideas"]))
    for rnd in (1, 2):
        if not problems:
            break
        again = "%s\n\n## YOUR PLAN\n\n%s\n\n## ITS PROBLEMS\n\n- %s\n\n%s" % (
            asked, json.dumps(doc, ensure_ascii=False), "\n- ".join(problems),
            unitplan.PLAN_REPAIR_LOCAL if local else unitplan.PLAN_REPAIR)
        doc2 = unitplan.read_plan(t.ask("plan again %d" % rnd, again, brief).get("text") or "")
        problems2 = unitplan.check_plan(doc2, count)
        t.note("check plan again %d" % rnd, ok=not problems2, problems=problems2[:20], ideas=len(doc2["ideas"]))
        if doc2["ideas"] and len(problems2) <= len(problems):
            doc, problems = doc2, problems2
    plan, attached = unitplan.settle(doc, count)
    t.note("settle", ok=not attached, attached=attached, ideas=len(plan["ideas"]),
           furniture=sum(len(f["sentences"]) for f in plan["furniture"]))
    groups = unitplan.sittings(plan, sents)
    sitting_of = {k: s for s, g in enumerate(groups, 1) for k in g}

    figures = teach.figures(p.get("material") or "")
    cover = unitplan.COVER_LOCAL if local else unitplan.COVER
    add = unitplan.ADD_LOCAL if local else unitplan.ADD
    repair = hybrid.REPAIR_LOCAL if local else hybrid.REPAIR
    checker = model if local_llm.is_local(model) else COVER_MODEL
    out: list[dict] = []
    last = ""
    for k, idea in enumerate(plan["ideas"]):
        system = inp["system"] + "\n\n" + unitplan.rules(idea, sents, k == len(plan["ideas"]) - 1, hybrid.PICTURES,
                                                         local, "v3")
        msg = unitplan.message(p["title"], plan, k, sents, figures, inp.get("seen") or "", inp.get("earlier") or "", last)
        text = t.ask("idea %d" % (k + 1), msg, system).get("text") or ""
        # Only what cannot be left: a picture that will not draw, a label for a crux. Length and filler
        # are the rules' job, not a second call's.
        problems = [x for x in hybrid.check_turn(text, drawable, labels=True)
                    if not re.match(r"^\d+ words; at most", x) and not x.startswith(("filler", "said twice"))]
        t.note("check idea %d" % (k + 1), ok=not problems, problems=problems, words=len(hybrid.prose(text).split()))
        if problems:
            fix = "%s\n\n## YOUR TURN\n\n%s\n\n## ITS PROBLEMS\n\n- %s" % (msg, text, "\n- ".join(problems))
            text = t.ask("idea %d repair" % (k + 1), fix, system + "\n\n" + repair).get("text") or text
        c = unitplan.read_cover(_ask_with(t, "cover %d" % (k + 1), unitplan.cover_message(idea, sents, text), cover,
                                          checker).get("text") or "")
        t.note("cover %d checked" % (k + 1), ok=not (c["missing"] or c["wrong"]), **c)
        if c["missing"] or c["wrong"]:
            ask = "%s\n\n## YOUR TURN\n\n%s\n\n## WHAT IT MISSED OR GOT WRONG\n\n- %s" % (
                msg, text, "\n- ".join(["missed: " + x for x in c["missing"]] + ["wrong: " + x for x in c["wrong"]]))
            extra = (t.ask("idea %d add" % (k + 1), ask, system + "\n\n" + add).get("text") or "").strip()
            if extra:
                text = text.rstrip() + "\n\n" + extra
        out.append({"sitting": sitting_of[k], "idea": k + 1, "title": idea["title"], "text": text})
        last = text
    return {"turns": out, "plan": plan, "attached": attached,
            "reply": {"cost_usd": t.cost, "model": t.answered_by or model}}


@register("unit", "v4", "The whole unit in one reply: no plan, crux first, every idea hung on it, cut into turns the "
                         "learner reads one at a time; pictures checked, then one coverage check of the whole text "
                         "against every sentence and one added turn for what it missed. v3 made 55 calls one after "
                         "another and took 18 minutes a unit (2026-12-05).", FLOW_V4)
def v4(inp: dict, model: str, t: Trace) -> dict:
    import hybrid
    import local_llm
    import teach
    import unitplan
    from sandbox_tasks.tutor import drawable

    p = inp["plan"]
    local = inp.get("twin") == "local"
    sents = inp["sentences"]
    figures = teach.figures(p.get("material") or "")
    rules = (unitplan.ONESHOT_LOCAL if local else unitplan.ONESHOT).replace(
        "{budget}", str(unitplan.oneshot_budget(sents))).replace("{pictures}", hybrid.PICTURES)
    system = inp["system"] + "\n\n" + rules
    msg = unitplan.oneshot_message(p["title"], sents, figures, inp.get("seen") or "", inp.get("earlier") or "")
    turns = unitplan.oneshot_turns(t.ask("unit", msg, system).get("text") or "")
    if not turns:
        return {"failed": "the unit could not be taught in one reply"}
    repair = hybrid.REPAIR_LOCAL if local else hybrid.REPAIR
    for k, text in enumerate(turns):
        problems = [x for x in hybrid.check_turn(text, drawable, labels=True)
                    if not re.match(r"^\d+ words; at most", x) and not x.startswith(("filler", "said twice"))]
        t.note("check turn %d" % (k + 1), ok=not problems, problems=problems, words=len(hybrid.prose(text).split()))
        if problems:
            fix = "%s\n\n## YOUR TURN\n\n%s\n\n## ITS PROBLEMS\n\n- %s" % (msg, text, "\n- ".join(problems))
            turns[k] = (t.ask("turn %d repair" % (k + 1), fix, system + "\n\n" + repair).get("text") or text).strip()
    cover = unitplan.COVER_LOCAL if local else unitplan.COVER
    checker = model if local_llm.is_local(model) else COVER_MODEL
    whole = "\n\n".join(turns)
    c = unitplan.read_cover(_ask_with(t, "cover", unitplan.cover_all_message(sents, whole), cover, checker).get("text") or "")
    t.note("cover checked", ok=not (c["missing"] or c["wrong"]), **c)
    if c["missing"] or c["wrong"]:
        add = unitplan.ADD_LOCAL if local else unitplan.ADD
        ask = "%s\n\n## YOUR TURNS\n\n%s\n\n## WHAT IT MISSED OR GOT WRONG\n\n- %s" % (
            msg, whole, "\n- ".join(["missed: " + x for x in c["missing"]] + ["wrong: " + x for x in c["wrong"]]))
        extra = (t.ask("add", ask, system + "\n\n" + add.replace("(at most 150)", "(at most 300)")).get("text") or "").strip()
        if extra:
            turns.append(extra)
    return {"turns": [{"sitting": 1, "text": x} for x in turns],
            "reply": {"cost_usd": t.cost, "model": t.answered_by or model}}
