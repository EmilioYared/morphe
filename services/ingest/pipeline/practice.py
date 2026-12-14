"""Practice: does the mechanism come to mind when nothing names it?

Deriving a mechanism once, with the constraints laid out one at a time and
a tutor steering, is not the same as having it. LearnHarness separates the
two deliberately -- *practice sessions pose varied problems that require the
right knowledge to come to mind without being named first* -- and the gap
between the two is the one thing a sitting transcript cannot show you.
Reading a derivation tells you whether the tutor was any good.

**The problem is never the repository's problem.** It is a fresh situation,
in a different domain, where the same mechanism is the answer. That is the
whole test, and it closes a loop the earlier stages opened: `derive.py`
refuses a decision named after a file, because *a mechanism named after one
repository transfers to none*. Practice is what finds out whether the
transfer it insisted on actually happened. A learner who derived
`idempotency key` from a drone scheduler and cannot reach for it when asked
about a payment retry did not learn a mechanism, they learned a story about
drones.

**Retrieval is judged by the same code that stops the tutor leaking.**
`rederive.leaks` exists to catch a tutor naming the mechanism before the
learner arrives; pointed at the learner's answer it catches the learner
naming it, which is the thing practice is for. One rule, two directions:
when the tutor says it, the turn is refused; when the learner says it, the
mechanism was retrieved.

**A posed problem that names the answer is not a problem.** The same check
runs on the scenario before it is shown. A question carrying its own answer
measures nothing, and it is the easiest way for this stage to look like it
is working while measuring recognition.
"""

from __future__ import annotations

import json
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import claude_cli
import rederive
from common import ROOT, STATE

#: Days to the next practice after each success, then it is held. The
#: shape learn-codebase uses: a day, three, a week, a fortnight, a month.
#: A failure does not advance; it returns to the first interval, because
#: the schedule is a record of what held, not of how many turns were spent.
INTERVALS = (1, 3, 7, 14, 30)


class NotReady(Exception):
    """There is nothing to practise, or not yet."""


def log_path(slug: str) -> Path:
    return STATE / slug / "practice.json"


def read(slug: str) -> dict:
    p = log_path(slug)
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {"slug": slug, "records": {}}


def write(doc: dict) -> Path:
    p = log_path(doc["slug"])
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(doc, indent=1, ensure_ascii=False),
                 encoding="utf-8", newline="")
    return p


def derived(slug: str) -> list[str]:
    """Decisions the learner actually reached in a derivation.

    Only these are eligible. Practising a mechanism nobody derived is a
    quiz about a repository, which measures reading rather than recall --
    and the schedule below would then be counting intervals since nothing.
    """
    out = []
    for p in sorted((STATE / slug / "rederivings").glob("*.json")):
        try:
            rec = json.loads(p.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if rec.get("reached"):
            out.append(rec["decision"])
    return out


def due(slug: str, today: date | None = None) -> list[dict]:
    """What is ready to be practised, soonest first.

    A mechanism never practised is due at once. One practised and held is
    due after its interval. The forget gate `ConceptRecord` describes for
    a book is the same idea: time alone can make something due again
    without the learner getting anything wrong.
    """
    today = today or date.today()
    doc = read(slug)
    out = []
    for did in derived(slug):
        rec = doc["records"].get(did) or {}
        nxt = rec.get("due")
        when = date.fromisoformat(nxt) if nxt else today
        if when <= today:
            out.append({"decision": did, "due": when.isoformat(),
                        "streak": rec.get("streak", 0),
                        "practised": rec.get("practised", 0)})
    return sorted(out, key=lambda r: (r["due"], r["decision"]))


# ------------------------------------------------------------------ posing

def pose_brief() -> str:
    return "\n".join([
        "You write a practice problem for someone who has already derived a",
        "mechanism once, and you are finding out whether it comes to mind",
        "when nothing points at it.",
        "",
        "## The problem must be somewhere else",
        "",
        "Set it in a different domain from the one the mechanism was derived",
        "in. Not a rephrasing, not the same system with renamed parts: a",
        "situation someone could genuinely meet, where this mechanism is what",
        "the constraints force. If the learner can answer it by remembering",
        "the original system, it measures nothing.",
        "",
        "## Name nothing",
        "",
        "Do not name the mechanism, or any distinctive word of its name, or",
        "define it. A problem carrying its own answer measures recognition,",
        "and a problem that names the answer is rejected before it is shown.",
        "",
        "## Shape",
        "",
        "- Four to six sentences. The situation, and what has to hold.",
        "- End with one question: how would they handle it.",
        "- No lists of options. No hints. One question mark in the whole text.",
    ])


# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
def pose_brief_local() -> str:
    return "\n".join([
        "You write a practice problem for someone who has already derived a",
        "mechanism once, and you are finding out whether it comes to mind",
        "when nothing points at it.",
        "",
        "## The problem must be somewhere else",
        "",
        "Set it in a different domain from the one the mechanism was derived",
        "in. Not a rephrasing, not the same system with renamed parts: a",
        "situation someone could genuinely meet, where this mechanism is what",
        "the constraints force. If the learner can answer it by remembering",
        "the original system, it measures nothing.",
        "",
        "## Name nothing",
        "",
        "Do not name the mechanism, or any distinctive word of its name, or",
        "define it. A problem carrying its own answer measures recognition,",
        "and a problem that names the answer is rejected before it is shown.",
        "",
        "## Shape",
        "",
        "- Four to six sentences. The situation, and what has to hold.",
        "- End with one question: how would they handle it.",
        "- No lists of options. No hints. One question mark in the whole text.",
    ])


def pose(slug: str, did: str, model: str = "local", timeout: int = 300,
         attempts: int = 3) -> dict:
    """A fresh problem that this mechanism answers, named nowhere in it."""
    d = rederive.decision(slug, did)
    mech = (d.get("decision") or {})
    message = "\n".join([
        "MECHANISM (never name it, never define it): %s" % mech.get("name", ""),
        "WHAT IT IS: %s" % mech.get("definition", ""),
        "",
        "It was derived in this setting, so go somewhere else:",
        "  %s" % d.get("problem", ""),
        "",
        "What forces it:",
        *["  - %s (otherwise: %s)" % (c.get("constraint", ""), c.get("breaks", ""))
          for c in (d.get("constraints") or [])],
        "",
        "Write the practice problem.",
    ])

    refused = []
    for _ in range(attempts):
        r = claude_cli.complete(message, system=pose_brief(), system_local=pose_brief_local(), model=model,
                                cwd=ROOT, timeout=timeout)
        text = r["text"].strip()
        named = rederive.leaks(text, d)
        if not named:
            return {"text": text, "model": r.get("model") or model,
                    "cost_usd": r.get("cost_usd"), "refused": refused}
        refused.append({"text": text, "named": named})
    raise NotReady(
        "the posed problem named the mechanism %d times running (%s). A "
        "problem carrying its own answer measures recognition, so none was "
        "shown." % (attempts, ", ".join(refused[-1]["named"])))


# ----------------------------------------------------------------- judging

def retrieved(answer: str, d: dict) -> list[str]:
    """What of the mechanism the learner produced, if anything.

    `rederive.leaks` pointed the other way. There it catches a tutor saying
    the thing it must withhold; here the learner saying it is the whole
    point, and the same marks decide both.
    """
    return rederive.leaks(answer, d)


def confirm(answer: str, d: dict, model: str = "local", timeout: int = 180) -> bool:
    """Did this answer reach the mechanism without using its words?

    Asked only when the marks found nothing, and the asymmetry is the
    point. A learner who writes "a base class every failure inherits from,
    carrying the entry it failed on" has produced the mechanism exactly and
    shares one word with its name. Scoring that as a miss would reset their
    schedule and tell them they had forgotten something they had just
    demonstrated -- the worst failure this stage can have, because it is
    both wrong and discouraging.

    `rederive` already settled this shape: a mechanical check for the half
    that is decidable, a model for the half that is not. The same division,
    for the same reason, on the same question asked backwards.
    """
    mech = (d.get("decision") or {})
    system = (
        "You decide one thing: whether an answer reaches a mechanism. "
        "Reply with exactly YES or NO and nothing else. The answer need "
        "not use the mechanism's name or any of its vocabulary -- a "
        "correct description in the learner's own words is YES. An answer "
        "that solves the problem a different way, or only partly, is NO.")
    # The local model's copy. It starts the same and is tuned on its own.
    system_local = (
        "You decide one thing: whether an answer reaches a mechanism. "
        "Reply with exactly YES or NO and nothing else. The answer need "
        "not use the mechanism's name or any of its vocabulary -- a "
        "correct description in the learner's own words is YES. An answer "
        "that solves the problem a different way, or only partly, is NO.")
    message = "\n".join([
        "MECHANISM: %s" % mech.get("name", ""),
        "WHAT IT IS: %s" % mech.get("definition", ""),
        "", "ANSWER:", answer.strip()[:2000],
    ])
    try:
        r = claude_cli.complete(message, system=system, system_local=system_local, model=model,
                                cwd=ROOT, timeout=timeout)
    except Exception:
        # A judgement that cannot be made is not a failure to retrieve.
        # Treating an unreachable model as "they forgot" would punish the
        # learner for the network.
        return False
    return r["text"].strip().upper().startswith("YES")


def judge(slug: str, did: str, answer: str, problem: str,
          today: date | None = None, model: str = "local") -> dict:
    """Record one attempt and set when it comes round again.

    The record is what happened, not a grade: what they produced, whether
    the mechanism was among it, and when to ask next. LearnHarness states
    the reason for keeping it this way -- a graph stores *the ideas and
    their connections, not ratings of your ability* -- and a number here
    would claim more than one answer can carry.
    """
    today = today or date.today()
    d = rederive.decision(slug, did)
    marks = retrieved(answer, d)
    # Named outright, or -- when it was not -- described correctly.
    held = bool(marks) or confirm(answer, d, model)
    how = "named" if marks else ("described" if held else "")

    doc = read(slug)
    rec = doc["records"].get(did) or {"streak": 0, "practised": 0, "history": []}
    rec["practised"] = rec.get("practised", 0) + 1
    # A failure returns to the first interval rather than stepping back one.
    # The streak records what has held since, and a miss means nothing has.
    rec["streak"] = rec.get("streak", 0) + 1 if held else 0
    step = INTERVALS[min(rec["streak"], len(INTERVALS)) - 1] if held else INTERVALS[0]
    rec["due"] = (today + timedelta(days=step)).isoformat()
    rec["last"] = today.isoformat()
    rec["history"] = (rec.get("history") or [])[-9:] + [{
        "at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "held": held,
        "how": how,
        "retrieved": marks,
        "problem": problem[:400],
        "answer": answer[:600],
    }]
    doc["records"][did] = rec
    write(doc)
    return {"decision": did, "held": held, "how": how, "retrieved": marks,
            "streak": rec["streak"], "due": rec["due"],
            "mechanism": (d.get("decision") or {}).get("name", "")}


def main() -> None:
    import argparse

    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("slug")
    ap.add_argument("--due", action="store_true", help="what is ready to practise")
    ap.add_argument("--pose", metavar="DECISION", help="write a problem for one decision")
    ap.add_argument("--answer", metavar="TEXT", help="judge an answer to it")
    ap.add_argument("--problem", default="", help="the problem that was posed")
    ap.add_argument("--model", default="local")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()

    if a.due:
        rows = due(a.slug)
        if a.json:
            print(json.dumps({"due": rows, "derived": derived(a.slug)},
                             indent=1, ensure_ascii=False))
            return
        if not rows:
            print("%s: nothing due. %d decision(s) derived."
                  % (a.slug, len(derived(a.slug))))
            return
        for r in rows:
            print("  %-4s due %s  streak %d  practised %d"
                  % (r["decision"], r["due"], r["streak"], r["practised"]))
        return

    if a.pose and not a.answer:
        out = pose(a.slug, a.pose, a.model)
        if a.json:
            print(json.dumps(out, indent=1, ensure_ascii=False))
            return
        if out["refused"]:
            print("(%d draft(s) refused for naming the mechanism)" % len(out["refused"]))
        print(out["text"])
        return

    if a.answer:
        out = judge(a.slug, a.pose or "", a.answer, a.problem, model=a.model)
        if a.json:
            print(json.dumps(out, indent=1, ensure_ascii=False))
            return
        print("%s  %s" % (out["decision"], "held" if out["held"] else "not retrieved"))
        if out["retrieved"]:
            print("  produced: %s" % ", ".join(out["retrieved"]))
        print("  streak %d, due %s" % (out["streak"], out["due"]))
        return

    ap.error("one of --due, --pose or --answer")


if __name__ == "__main__":
    main()
