"""Check first, then teach what is new (`workflows/frontier.py`), measured with a learner whose
knowledge is known.

A piece is one unit's segments, frozen with their text (`<source slug>/<unit>`, read as the tutor
reads it). A real learner's knowledge cannot be seen, so the run plays one: a learner who studied
only the first half of the unit's segments, answering the check from those segments' text alone
and saying "I don't know" to the rest. Then:

  check      the share of segments that got a question whose quote was found in the segment
  diagnosis  the share of segments the marks put on the right side (known for the first half,
             not known for the rest): a wrong "known" skips something the learner needed
  turn       the opening turn's shape, by code: the teaching at most 180 words and a question
             at its end, and the turn started on the segment the learner actually needs
             (the frontier the marks found is the true one)

`overall` is their mean. Facts: the words of the unit the learner was spared (segments correctly
found known), and the turn's length. Nothing here spends: the simulated learner and the marking
run on the model the run names. The learner model's general knowledge can leak past "only these
notes", so a diagnosis miss may be the learner's and not the check's; the trace shows which.

Freezing reads the main checkout's sources through `KE_LIBRARY` and `KE_STATE` when a worktree
has none of its own.
"""
from __future__ import annotations

import hashlib
import os
import re
from pathlib import Path

import claude_cli
import teach
import workflow
from common import ROOT, STATE, extract_json

TASK, LABEL = "frontier", "Check first, then teach what is new"
METRICS = [{"key": "overall", "label": "Overall"}, {"key": "diagnosis", "label": "Diagnosis"},
           {"key": "check", "label": "Check"}, {"key": "turn", "label": "Turn"}]
FACTS = [{"key": "spared_words", "label": "Words spared", "unit": "words"}]
LIBRARY = Path(os.environ["KE_LIBRARY"]) if os.environ.get("KE_LIBRARY") else ROOT / "library"
STATE_DIR = Path(os.environ["KE_STATE"]) if os.environ.get("KE_STATE") else STATE

LEARNER = """You are a student taking a short check. You have studied ONLY the notes below, and you know nothing else about this subject.

Answer each question in one or two sentences using only the notes. When the notes do not settle a question, answer exactly: I don't know. Do not guess from anything outside the notes.

Reply with JSON only: {"answers": [{"id": 1, "answer": "..."}, ...]}, one per question."""
LEARNER_SCHEMA = {"type": "object", "properties": {"answers": {"type": "array", "items": {
    "type": "object", "properties": {"id": {"type": "integer"}, "answer": {"type": "string"}},
    "required": ["id", "answer"]}}}, "required": ["answers"]}
TEACHING_WORDS = 180


def _book_md(slug: str) -> Path:
    own = STATE_DIR / slug / "book.md"
    if own.exists():
        return own
    for kind in ("Books", "Papers", "Courses", "Playlists", "Custom", "websites"):
        root = LIBRARY / kind
        if not root.is_dir():
            continue
        for d in root.iterdir():
            f = d / "book.md"
            if f.exists() and teach.book_slug(f) == slug:
                return f
    raise KeyError("no source %s in %s or %s" % (slug, STATE_DIR, LIBRARY))


def freeze(ref: str, old: dict | None) -> dict:
    slug, unit = ref.rsplit("/", 1)
    saved = teach.STATE
    teach.STATE = STATE_DIR
    try:
        p = teach.plan(_book_md(slug), unit)
    finally:
        teach.STATE = saved
    segments = [{"n": s["n"], "words": s["words"], "text": s["text"]} for s in p["segments"]]
    sha = hashlib.sha256("\n\n".join(s["text"] for s in segments).encode("utf-8")).hexdigest()
    return {"id": "%s/%s" % (slug, unit), "slug": slug, "unit": unit, "title": p["title"],
            "segments": segments, "text_sha256": sha, "key": None}


def knows(item: dict) -> list[int]:
    """The simulated learner's segments: the first half, rounded down, at least one."""
    n = len(item["segments"])
    return [s["n"] for s in item["segments"][:max(1, n // 2)]]


def learner(item: dict, questions: list[dict], model: str) -> dict:
    known = set(knows(item))
    notes = "\n\n".join(s["text"] for s in item["segments"] if s["n"] in known)
    asked = "NOTES:\n%s\n\nQUESTIONS:\n%s" % (notes, "\n".join("%d. %s" % (q["id"], q["question"]) for q in questions))
    r = claude_cli.complete(asked, system=LEARNER, system_local=LEARNER, model=model, cwd=ROOT,
                            local={"schema": LEARNER_SCHEMA, "options": {"temperature": 0}})
    try:
        got = {a.get("id"): str(a.get("answer", "")) for a in extract_json(r.get("text") or "").get("answers") or []}
    except ValueError:
        got = {}
    return {"answers": {q["id"]: got.get(q["id"], "") for q in questions}, "cost_usd": r.get("cost_usd") or 0}


def run(item: dict, model: str, version: str | None) -> dict:
    inp = {"title": item["title"], "segments": item["segments"]}
    checked, t1 = workflow.run("frontier", inp, model, version)
    if "failed" in checked:
        return {"answer": None, "problems": [checked["failed"]], "cost_usd": t1["cost_usd"], "trace": t1}
    sim = learner(item, checked["questions"], model)
    taught, t2 = workflow.run("frontier", {**inp, "questions": checked["questions"], "answers": sim["answers"]},
                              model, version)
    trace = {**t2, "ms": t1["ms"] + t2["ms"], "calls": t1["calls"] + t2["calls"] + 1,
             "steps": t1["steps"] + [{"step": "learner", "kind": "model", "ok": True,
                                      "reply": str(sim["answers"])[:6000]}] + t2["steps"]}
    if "failed" in taught:
        return {"answer": None, "problems": [taught["failed"]], "cost_usd": t1["cost_usd"] + t2["cost_usd"], "trace": trace}
    answer = {"questions": checked["questions"], "unasked": checked["unasked"], "learner_knows": knows(item),
              "answers": sim["answers"], **taught}
    return {"answer": answer, "problems": [], "cost_usd": t1["cost_usd"] + t2["cost_usd"] + sim["cost_usd"],
            "model": trace["model"], "trace": trace}


def _words(text: str) -> int:
    return len(re.findall(r"\S+", text))


#: A turn may end on a task rather than a question mark: "Explain in your own words why...".
TASK_VERBS = re.compile(r"^(explain|predict|try|work out|say|describe|write|show|decide|sketch|tell|compute|find|give|"
                        r"suppose|imagine|before|now)\b", re.I)


def asks(text: str) -> bool:
    """The turn ends by asking the learner to do something: its last sentence a question, or a task."""
    last_par = [p for p in re.split(r"\n\s*\n", text.strip()) if p.strip()][-1]
    sentences = [x for x in re.split(r"(?<=[.?!])\s+", last_par.strip()) if x]
    return "?" in last_par or any(TASK_VERBS.match(x.strip("*_ ")) for x in sentences[-2:])


def score(item: dict, answer) -> dict:
    if not answer or not answer.get("text"):
        return {"usable": False, "overall": 0.0, "diagnosis": 0.0, "check": 0.0, "turn": 0.0}
    segs = [s["n"] for s in item["segments"]]
    truth = set(answer.get("learner_knows") or knows(item))
    found = set(answer.get("known") or [])
    asked = {q["segment"] for q in answer["questions"]}
    check = len(asked) / len(segs)
    diagnosis = sum(1 for n in segs if (n in truth) == (n in found)) / len(segs)
    true_frontier = next((n for n in segs if n not in truth), None)
    text = answer["text"]
    shape = {"short": _words(text) <= TEACHING_WORDS + 40, "asks": asks(text),
             "right_segment": answer.get("frontier") == true_frontier}
    turn = sum(shape.values()) / len(shape)
    spared = sum(s["words"] for s in item["segments"] if s["n"] in found and s["n"] in truth)
    return {"usable": True, "overall": round((check + diagnosis + turn) / 3, 3), "check": round(check, 3),
            "diagnosis": round(diagnosis, 3), "turn": round(turn, 3), "shape": shape,
            "false_known": sorted(found - truth), "missed_known": sorted(truth - found),
            "spared_words": spared, "unit_words": sum(s["words"] for s in item["segments"]),
            "turn_words": _words(text)}


def summarize(rows: list[dict]) -> dict:
    return {"spared_words": sum(r["score"].get("spared_words", 0) for r in rows)}


def line(item: dict, answer, sc: dict) -> str:
    return "overall %.2f (check %.2f, diagnosis %.2f, turn %.2f), spared %d of %d words, turn %d words%s" % (
        sc["overall"], sc["check"], sc["diagnosis"], sc["turn"], sc["spared_words"], sc["unit_words"],
        sc["turn_words"], (", wrongly known %s" % sc["false_known"]) if sc["false_known"] else "")
