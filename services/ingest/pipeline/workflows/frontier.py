"""Check first, then teach what is new: a unit's opening, at the edge of what the learner knows.

A tutor that teaches every segment to everyone is slow for someone who already knows half of them
(the expertise reversal effect: what helps a newcomer is extra load for someone who knows it,
Kalyuga 2007). So a unit opens with a short check, a question a segment, asked before anything is
taught (questions asked before learning help on their own: g = 0.54 over 97 studies, Psychonomic
Bulletin & Review 2024). A segment whose question is answered right is known and gets one line; the
first one missed is taught, in one short turn that ends by asking the learner to do something
(step-based tutoring 0.76 against 0.31 for answers alone, VanLehn 2011).

Two phases, as a learner meets them:

  check   inputs: title, segments [{n, text}]
          result: questions [{id, segment, question, answer, quote}], each quote found in its segment
  teach   inputs: title, segments, questions, answers {id: text}
          result: marks [{id, segment, right, why}], known [n], frontier n or None, text (the turn)
  reply   inputs: title, taught (the segment just taught), turn (what the tutor said), said (the
          learner's reply), next (the next segment missed, or None)
          result: text: the reply answered, then the next segment taught, or the unit closed
"""
from __future__ import annotations

from common import extract_json, locate
from workflow import Trace, register

CHECK = """You write a short check a learner takes BEFORE a lesson, to find what they already know, so the lesson can skip it.

You are given a unit cut into numbered segments. For EACH segment write ONE question:
- it asks for the segment's main idea, the thing someone who understood the segment could say and someone who did not could not: a why, a how, or what something means. Never trivia (a name, a page, a date, a symbol's letter).
- it is answered in one or two sentences, without the text in front of you.
- it does not give its answer away.
Then give the answer, in one or two sentences, and a quote: a sentence or phrase copied EXACTLY, character for character, from that segment, that settles the answer (at least six words).

Reply with JSON only: {"questions": [{"segment": 1, "question": "...", "answer": "...", "quote": "..."}, ...]}, one per segment, in order."""

MARK = """You mark a learner's answers to a check taken before a lesson. For each question you have the expected answer and what the learner wrote.

An answer is right when it shows the learner understands the idea the expected answer states, in any words, even if incomplete in detail. It is wrong when it is missing, says they do not know, is vague enough to fit anything, or states something different.

Reply with JSON only: {"marks": [{"id": 1, "right": true, "why": "one short sentence"}, ...]}, one per question."""

TEACH = """You are a tutor opening a lesson. The learner has just taken a short check, a question a segment of the unit, and you are told which segments they already know.

Write ONE short turn, in this order:
1. One sentence naming what they already know (by idea, not by segment number), so they know it will not be taught again. Leave it out if they know nothing yet.
2. Teach the segment you are given, from its beginning: its first idea, plainly, with each new term explained the first time it is used. Teach only from that segment's text. At most 150 words for this part. Do not summarise the rest of the unit.
3. End with exactly ONE question that makes the learner do something with what you just taught (predict, explain in their own words, or apply it to a small case). Do not answer it.

No headings, no lists of what is coming, no greetings. Plain prose; Markdown and LaTeX ($...$) are fine."""

ALL_KNOWN = """You are a tutor. The learner has just answered a check on every segment of this unit correctly, so nothing in it needs teaching.

Write ONE short turn: one sentence saying so, naming the unit's main ideas they showed they have, then ONE harder question that joins two of those ideas (a why or a what-if the segments make answerable). Do not answer it. At most 80 words."""

CHECK_SCHEMA = {"type": "object", "properties": {"questions": {"type": "array", "items": {
    "type": "object", "properties": {"segment": {"type": "integer"}, "question": {"type": "string"},
                                     "answer": {"type": "string"}, "quote": {"type": "string"}},
    "required": ["segment", "question", "answer", "quote"]}}}, "required": ["questions"]}
MARK_SCHEMA = {"type": "object", "properties": {"marks": {"type": "array", "items": {
    "type": "object", "properties": {"id": {"type": "integer"}, "right": {"type": "boolean"}, "why": {"type": "string"}},
    "required": ["id", "right", "why"]}}}, "required": ["marks"]}

#: An answer that says nothing is wrong without asking a model.
BLANK = ("", "i don't know", "i do not know", "idk", "don't know", "no idea", "?", "pass")

FLOW_V1 = {
    "nodes": [
        {"id": "check", "kind": "model", "label": "A question a segment, before teaching", "at": [0, 0], "match": ["check", "check again"]},
        {"id": "locate", "kind": "code", "label": "Each answer's quote found in its segment", "at": [1, 0], "match": ["located"]},
        {"id": "mark", "kind": "model", "label": "Mark the learner's answers", "at": [2, 0], "match": ["mark"]},
        {"id": "frontier", "kind": "code", "label": "Known segments, and the first missed", "at": [3, 0], "match": ["frontier"]},
        {"id": "teach", "kind": "model", "label": "One short turn at the frontier", "at": [4, 0], "match": ["teach"]},
        {"id": "reply", "kind": "model", "label": "Answer the reply, teach the next missed", "at": [4, 1], "match": ["reply"]},
        {"id": "end", "kind": "end", "label": "Turn", "at": [5, 0]},
    ],
    "edges": [["check", "locate", ""], ["locate", "mark", "learner answers"], ["mark", "frontier", ""],
              ["frontier", "teach", ""], ["teach", "end", ""],
              ["teach", "reply", "learner replies"], ["reply", "reply", "until the last missed"]],
}


def _segments_block(segments: list[dict]) -> str:
    return "\n\n".join("===== Segment %d =====\n%s" % (s["n"], s["text"]) for s in segments)


def check(inp: dict, t: Trace) -> dict:
    segs = {s["n"]: s for s in inp["segments"]}
    asked = "UNIT: %s\n\n%s" % (inp.get("title", ""), _segments_block(inp["segments"]))
    kept: dict[int, dict] = {}
    for attempt in ("check", "check again"):
        missing = [n for n in segs if n not in kept]
        if not missing:
            break
        msg = asked if attempt == "check" else asked + (
            "\n\nOnly these segments still need a question, because the quote given for them was not "
            "found in the segment word for word: %s. Copy the quote exactly." % ", ".join(map(str, missing)))
        r = t.ask(attempt, msg, CHECK, schema=CHECK_SCHEMA, options={"temperature": 0})
        try:
            got = extract_json(r.get("text") or "").get("questions") or []
        except ValueError:
            got = []
        found, lost = [], []
        for q in got:
            n = q.get("segment")
            if n not in segs or n in kept or not str(q.get("question", "")).strip():
                continue
            if locate(segs[n]["text"], str(q.get("quote", ""))):
                kept[n] = {"segment": n, "question": str(q["question"]).strip(), "answer": str(q.get("answer", "")).strip(),
                           "quote": str(q["quote"]).strip()}
                found.append(n)
            else:
                lost.append(n)
        t.note("located", ok=bool(found), found=found, not_found=lost)
    questions = [dict(kept[n], id=i) for i, n in enumerate(sorted(kept), 1)]
    return {"questions": questions, "unasked": [n for n in segs if n not in kept]}


def teach(inp: dict, t: Trace) -> dict:
    segs = sorted(inp["segments"], key=lambda s: s["n"])
    questions = inp["questions"]
    answers = {int(k): str(v or "") for k, v in (inp.get("answers") or {}).items()}
    marks: list[dict] = []
    to_ask = []
    for q in questions:
        a = answers.get(q["id"], "").strip()
        if a.lower().rstrip(".! ") in BLANK:
            marks.append({"id": q["id"], "segment": q["segment"], "right": False, "why": "no answer given"})
        else:
            to_ask.append((q, a))
    if to_ask:
        asked = "\n\n".join("QUESTION %d: %s\nEXPECTED: %s\nLEARNER: %s" % (q["id"], q["question"], q["answer"], a)
                            for q, a in to_ask)
        r = t.ask("mark", asked, MARK, schema=MARK_SCHEMA, options={"temperature": 0})
        try:
            got = {m.get("id"): m for m in extract_json(r.get("text") or "").get("marks") or []}
        except ValueError:
            got = {}
        for q, _ in to_ask:
            m = got.get(q["id"]) or {}
            marks.append({"id": q["id"], "segment": q["segment"], "right": bool(m.get("right")),
                          "why": str(m.get("why", "not marked"))[:200]})
    by_seg: dict[int, list[bool]] = {}
    for m in marks:
        by_seg.setdefault(m["segment"], []).append(m["right"])
    # Known only when asked and answered right: a segment with no question is taught.
    known = [s["n"] for s in segs if by_seg.get(s["n"]) and all(by_seg[s["n"]])]
    frontier = next((s["n"] for s in segs if s["n"] not in known), None)
    t.note("frontier", known=known, frontier=frontier,
           skipped_words=sum(s.get("words", 0) for s in segs if s["n"] in known))
    known_ideas = "\n".join("- %s" % q["answer"] for q in questions if q["segment"] in known)
    if frontier is None:
        msg = "UNIT: %s\n\nWHAT THEY SHOWED THEY KNOW:\n%s" % (inp.get("title", ""), known_ideas)
        r = t.ask("teach", msg, ALL_KNOWN, options={"temperature": 0.3}, on_text=inp.get("on_text"))
    else:
        seg = next(s for s in segs if s["n"] == frontier)
        msg = "UNIT: %s\n\nWHAT THEY ALREADY KNOW (from the check):\n%s\n\nTHE SEGMENT TO TEACH NOW:\n%s" % (
            inp.get("title", ""), known_ideas or "(nothing yet: they missed every question so far)", seg["text"])
        r = t.ask("teach", msg, TEACH, options={"temperature": 0.3}, on_text=inp.get("on_text"))
    return {"marks": sorted(marks, key=lambda m: m["id"]), "known": known, "frontier": frontier,
            "text": (r.get("text") or "").strip()}


REPLY = """You are a tutor in the middle of a lesson. You taught the learner one segment of a unit and asked them a question; they have answered.

Write ONE short turn, in this order:
1. Answer their reply in one to three sentences: say plainly what is right in it, and correct what is wrong or missing, precisely, from the segment you taught. Do not praise vaguely.
2. If you are given a NEXT SEGMENT, teach it from its beginning: its first idea, plainly, each new term explained when first used, only from its text, in at most 150 words. End with exactly ONE question that makes them do something with it (predict, explain in their own words, or apply it to a small case). Do not answer it.
   If there is no next segment, say in two sentences what the unit has given them, and stop: no question.

No headings, no greetings. Plain prose; Markdown and LaTeX ($...$) are fine."""


def reply(inp: dict, t: Trace) -> dict:
    parts = ["UNIT: %s" % inp.get("title", ""), "THE SEGMENT YOU TAUGHT:\n%s" % inp["taught"]["text"],
             "WHAT YOU SAID:\n%s" % inp["turn"], "THE LEARNER ANSWERED:\n%s" % (inp["said"].strip() or "(nothing)")]
    nxt = inp.get("next")
    parts.append("NEXT SEGMENT:\n%s" % nxt["text"] if nxt else "NEXT SEGMENT: none, this was the last one they needed.")
    r = t.ask("reply", "\n\n".join(parts), REPLY, options={"temperature": 0.3}, on_text=inp.get("on_text"))
    return {"text": (r.get("text") or "").strip()}


@register("frontier", "v1", "A question a segment before teaching, each settled by a quote found in its segment; "
                             "answers marked; the turn teaches only the first segment missed, in at most 150 "
                             "words, and ends with one question for the learner.", FLOW_V1)
def v1(inp: dict, model: str, t: Trace) -> dict:
    if "said" in inp:
        return reply(inp, t)
    return teach(inp, t) if "answers" in inp else check(inp, t)

