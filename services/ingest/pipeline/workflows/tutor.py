"""The tutor's workflows: one turn of a sitting.

Inputs, as `sitting._turn` and the sandbox give them:
  message  the lesson: the plan, the material and the sitting so far (`teach.lesson`, `sitting.replay`)
  system   the local brief, built from Control Panel's knobs (`teach.brief_local`)
  on_text  where a streamed reply goes as it grows, or None
Result:
  text     the turn
"""
from __future__ import annotations

from workflow import Trace, register

FLOW_V1 = {
    "nodes": [
        {"id": "ask", "kind": "model", "label": "Teach the turn, from the brief and the lesson", "at": [0, 0],
         "match": ["ask"]},
        {"id": "turn", "kind": "end", "label": "Turn", "at": [1, 0]},
    ],
    "edges": [["ask", "turn", ""]],
}


@register("tutor", "v1", "As a sitting asks today: the brief Control Panel's knobs build, the lesson, "
                          "one reply streamed as it is written. Its audit is the sitting's, after.", FLOW_V1)
def v1(inp: dict, model: str, t: Trace) -> dict:
    r = t.ask("ask", inp["message"], inp["system"], timeout=inp.get("timeout", 900), on_text=inp.get("on_text"))
    return {"text": r.get("text") or "", "reply": {k: r.get(k) for k in
                                                   ("input_tokens", "output_tokens", "cached_tokens", "cost_usd", "model", "ms")}}


def _flow(opening: str) -> dict:
    return {
        "nodes": [
            {"id": "crux", "kind": "model", "label": "Find the crux, the sentences it rests on, the layers", "at": [0, 0],
             "match": ["crux", "crux again"]},
            {"id": "check-crux", "kind": "code", "label": "Quotes found, every segment in one layer", "at": [1, 0],
             "match": ["check crux", "check crux again"]},
            {"id": "turn", "kind": "model", "label": opening, "at": [2, 0], "match": ["turn"]},
            {"id": "check-turn", "kind": "code", "label": "Pictures draw, no filler, within its words", "at": [3, 0],
             "match": ["check turn"]},
            {"id": "repair", "kind": "model", "label": "Write it again with the reasons, twice at most", "at": [3, 1],
             "match": ["repair 1", "repair 2"]},
            {"id": "end", "kind": "end", "label": "Turn", "at": [4, 0]},
        ],
        "edges": [["crux", "check-crux", ""], ["check-crux", "crux", "refused, once"], ["check-crux", "turn", ""],
                  ["turn", "check-turn", ""], ["check-turn", "repair", "problems"], ["repair", "check-turn", ""],
                  ["check-turn", "end", "passes"]],
    }


def _hybrid(inp: dict, model: str, t: Trace, opening: str) -> dict:
    import json

    import hybrid
    from sandbox_tasks.tutor import drawable

    local = inp.get("twin") == "local"
    lesson = inp["message"]
    n = hybrid.lesson_segments(lesson)
    crux_brief = hybrid.CRUX_LOCAL if local else hybrid.CRUX
    doc = hybrid.read_crux(t.ask("crux", lesson, crux_brief, timeout=inp.get("timeout", 900)).get("text") or "")
    problems = hybrid.check_crux(doc, lesson, n)
    t.note("check crux", ok=not problems, problems=problems, crux=doc.get("crux"))
    if problems:
        again = "%s\n\n## YOUR FIRST ANSWER\n\n%s\n\n## ITS PROBLEMS\n\n- %s\n\nAnswer again, fixing each." % (
            lesson, json.dumps(doc, ensure_ascii=False), "\n- ".join(problems))
        doc2 = hybrid.read_crux(t.ask("crux again", again, crux_brief, timeout=inp.get("timeout", 900)).get("text") or "")
        problems2 = hybrid.check_crux(doc2, lesson, n)
        t.note("check crux again", ok=not problems2, problems=problems2, crux=doc2.get("crux"))
        if doc2.get("crux") and len(problems2) <= len(problems):
            doc, problems = doc2, problems2
    if not doc.get("crux"):
        raise RuntimeError("no crux could be read")

    if opening == "gloss":
        rules = hybrid.RULES_GLOSS_LOCAL if local else hybrid.RULES_GLOSS
    else:
        rules = hybrid.RULES_TERM_LOCAL if local else hybrid.RULES_TERM
    if inp.get("questions") == "off":
        # Read straight through: the opening asks nothing back.
        rules = hybrid.without_questions(rules)
    system = inp["system"] + "\n\n" + rules
    message = lesson + "\n\n" + hybrid.crux_block(doc, inp.get("seen") or hybrid.seen_brief(""),
                                                   inp.get("earlier", "") if opening == "gloss" else "")
    labels = opening == "gloss"
    text = t.ask("turn", message, system, timeout=inp.get("timeout", 900), on_text=inp.get("on_text")).get("text") or ""
    repair = hybrid.REPAIR_LOCAL if local else hybrid.REPAIR
    for rnd in (1, 2):
        problems = hybrid.check_turn(text, drawable, labels=labels)
        t.note("check turn", ok=not problems, problems=problems, words=len(hybrid.prose(text).split()), round=rnd)
        if not problems:
            break
        asked = "%s\n\n## YOUR TURN\n\n%s\n\n## ITS PROBLEMS\n\n- %s" % (message, text, "\n- ".join(problems))
        text = t.ask("repair %d" % rnd, asked, system + "\n\n" + repair, timeout=inp.get("timeout", 900)).get("text") or text
    else:
        problems = hybrid.check_turn(text, drawable, labels=labels)
        t.note("check turn", ok=not problems, problems=problems, words=len(hybrid.prose(text).split()), round=3)
    return {"text": text, "crux": doc, "reply": {"cost_usd": t.cost, "model": t.answered_by or model}}

@register("tutor", "v5", "v3 with the term first: v3 won every piece of taste round 1, and the learner "
                          "liked v1 saying what a transformation is before linear transformations. The term "
                          "the crux rests on, said plainly in one sentence when the learner may not hold it, "
                          "then the crux, its picture, one worked instance, and say it back.",
          _flow("The term first, then the crux with its picture, then say it back"))
def v5(inp: dict, model: str, t: Trace) -> dict:
    return _hybrid(inp, model, t, opening="term")


@register("tutor", "v6", "The crux first, a new term glossed inside it: v5 won taste round 2 by 3 to 2, losing "
                          "where it put definitions of terms the learner held, or a \"Crux:\" label, before the "
                          "crux. The crux is the first sentence again, a term new to the learner glossed in it "
                          "as an aside, a term from an earlier unit used without explaining it (their titles are "
                          "given), and a turn that opens with a label refused by code.",
          _flow("The crux first, a new term glossed inside it, then say it back"))
def v6(inp: dict, model: str, t: Trace) -> dict:
    return _hybrid(inp, model, t, opening="gloss")
