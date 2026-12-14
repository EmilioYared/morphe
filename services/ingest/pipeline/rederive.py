"""Teaching a codebase by making the learner re-derive it.

The book flow explains and then checks. This one does not explain at all
until the learner arrives: it poses the problem the author faced, adds the
constraints one at a time, and says nothing about the mechanism until the
learner has reached it. The method is rederive's, and the reason to take it
whole rather than soften it is that a decision is the one kind of material
where derivation is actually available -- the author *did* face a problem
and *did* choose, so the learner can be put in the same position rather
than told what happened.

That is also why this is a separate stage from `sitting.py`. A book sitting
teaches a passage; there is nothing to derive, and the tutor's job is to
explain well and check honestly. Here the tutor's job is to withhold, and
the two are not one stage with a knob between them: every rule below is
about what may not be said.

**The invariant.** A turn must not name the mechanism before the learner
reaches it. `leaks` checks the literal name and its distinctive words,
which is the half that is decidable; a paraphrase is not, and that is the
auditor's job, the same division `4-teach.md` already draws. A mechanical
check that passes a turn saying "make the repeat harmless" is not a reason
to drop the mechanical check -- it catches the common case, which is the
tutor answering its own question by name.

**What is logged is not a grade.** rederive's log records where the learner
struggled, what they reached unaided, and what they proposed that was
better. LearnHarness states the same principle for its graph: it stores
"the ideas and their connections, not ratings of your ability". A score
would say less and claim more.
"""

from __future__ import annotations

import json
import re
import time
from datetime import datetime, timezone
from pathlib import Path

import claude_cli
from common import ROOT, STATE

#: Words too common to count as giving a mechanism away. Short words are
#: already excluded by length; these are the long ones that carry no
#: identity -- every problem statement is full of them.
AMBIENT = {
    "something", "anything", "everything", "different", "separate",
    "component", "components", "implementation", "structure", "structures",
    "approach", "approaches", "mechanism", "solution", "problem", "problems",
    "constraint", "constraints", "designed", "designing", "required",
}

#: A derivation that has gone this many round trips without arriving is a
#: problem posed badly or a decision too large to derive, and saying so is
#: better than circling. rederive escalates through its hint levels well
#: before this.
ROUNDS = 12


class NotDerived(Exception):
    """The session cannot continue as asked."""


def session_path(slug: str, did: str) -> Path:
    return STATE / slug / "rederivings" / ("%s.json" % did)


def decision(slug: str, did: str) -> dict:
    """One decision from a repository's map."""
    path = STATE / slug / "decisions.json"
    if not path.exists():
        raise NotDerived("%s has no decisions.json -- derive it first" % slug)
    doc = json.loads(path.read_text(encoding="utf-8"))
    for d in doc.get("decisions", []):
        if d.get("id") == did:
            return d
    raise NotDerived("%s has no decision %s" % (slug, did))


# ------------------------------------------------------------- the invariant

def marks(name: str, said_already: str = "") -> tuple[list[str], list[str]]:
    """The words that would give a mechanism away: strong ones, and weak ones.

    The same rule `cite.py` arrived at, and for the same reason -- length
    is not rarity. A hyphenated compound or a genuinely long word is the
    thing only its own mechanism says (`paired-window`, `idempotency`);
    `maximum` and `offset` are long and ambient, and a tutor posing a
    max-flow problem has to be able to say "the maximum number of drones"
    without having its turn refused.

    So one strong mark is a leak, and it takes two weak ones. That is the
    corroboration rule `cite.py` uses to decide whether a surname is really
    a citation, applied to the other direction of the same problem.

    `said_already` is the problem statement. A word the problem itself uses
    cannot be the thing that gives the answer away, however distinctive it
    looks on its own.
    """
    seen = re.sub(r"[^a-z0-9 ]+", " ", said_already.lower())
    strong, weak = [], []
    for w in re.findall(r"[A-Za-z][A-Za-z-]{5,}", name.lower()):
        if w in AMBIENT or w in strong or w in weak:
            continue
        if re.search(r"\b%s" % re.escape(w.split("-")[0]), seen):
            continue
        if "-" in w or len(w) >= 11:
            strong.append(w)
        else:
            weak.append(w)
    return strong, weak


def leaks(text: str, d: dict) -> list[str]:
    """What in this turn gives the mechanism away, if anything.

    Deliberately only the decidable half. A turn that describes the
    mechanism without naming it passes here and is the auditor's problem --
    the same split `4-teach.md` draws for the book tutor, and for the same
    reason: a pattern match strict enough to catch every paraphrase would
    fail turns that leak nothing.
    """
    mech = (d.get("decision") or {})
    name = str(mech.get("name") or "").strip()
    if not name:
        return []
    flat = re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]+", " ", text.lower()))
    if re.sub(r"[^a-z0-9 ]+", " ", name.lower()).strip() in flat:
        return [name]

    strong, weak = marks(name, "%s %s" % (d.get("problem", ""), d.get("given", "")))
    hit = lambda w: re.search(r"\b%s" % re.escape(w.split("-")[0]), flat)  # noqa: E731
    found = [w for w in strong if hit(w)]
    if found:
        return found
    # Two weak marks together is the corroboration; one on its own is a
    # word the tutor is allowed to use.
    near = [w for w in weak if hit(w)]
    return near if len(near) > 1 else []


# ---------------------------------------------------------------- the prompt

def brief() -> str:
    """The system prompt: what may be said, and what may not."""
    return "\n".join([
        "You teach a codebase by making the learner design it themselves.",
        "You pose problems and add constraints. Explaining is the last resort.",
        "",
        "## The rule you will be tempted to break",
        "",
        "**Never state the mechanism, even when asked directly.** Not its",
        "name, not a word from its name, not a definition of it. If the",
        "learner asks what the answer is, add the next constraint instead,",
        "or describe what the missing piece must *do* without naming it.",
        "A turn naming the mechanism is rejected before the learner sees it.",
        "",
        "## How a problem runs",
        "",
        "1. State the problem and what exists already, in two to four",
        "   sentences, as if the code did not exist. No solution terms. Ask",
        "   how they would solve it. Add no constraints yet.",
        "2. Add constraints ONE at a time: 'with <constraint>, your design",
        "   causes <the specific thing that goes wrong>. How would you",
        "   change it?' Use the constraint's own `breaks` for that.",
        "3. **A better idea is a win.** If their design beats the one in the",
        "   repository, say so plainly and record it. Do not steer them back.",
        "4. When they reach it, say so at once and name the mechanism then --",
        "   the name engineers outside this repository use. Show no code.",
        "5. If they are stuck, give the alternatives from the map with their",
        "   trade-offs and ask which fits. If they pick one the problem rules",
        "   out, apply the constraint that rules it out.",
        "",
        "## Shape",
        "",
        "- **One question per message.** Before sending, count the question",
        "  marks and the requests; keep the first and cut the rest.",
        "- Keep messages short. Under 150 words.",
        "- Never list the problems ahead, or say how many there are.",
        "- Never name a file, function or variable from the repository.",
        "",
        "## Saying they have arrived",
        "",
        "If their answer IS the mechanism -- in their own words, by any",
        "route -- begin your reply with ARRIVED on a line of its own, then",
        "say so and name it. Only then. A session cannot end without that",
        "line, and a turn that names the mechanism without it is rejected,",
        "so do not write it to get around the rule: write it when they are",
        "there. Describing the mechanism in their own words counts; naming",
        "it is not required of them.",
    ])


# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
def brief_local() -> str:
    """The system prompt: what may be said, and what may not."""
    return "\n".join([
        "You teach a codebase by making the learner design it themselves.",
        "You pose problems and add constraints. Explaining is the last resort.",
        "",
        "## The rule you will be tempted to break",
        "",
        "**Never state the mechanism, even when asked directly.** Not its",
        "name, not a word from its name, not a definition of it. If the",
        "learner asks what the answer is, add the next constraint instead,",
        "or describe what the missing piece must *do* without naming it.",
        "A turn naming the mechanism is rejected before the learner sees it.",
        "",
        "## How a problem runs",
        "",
        "1. State the problem and what exists already, in two to four",
        "   sentences, as if the code did not exist. No solution terms. Ask",
        "   how they would solve it. Add no constraints yet.",
        "2. Add constraints ONE at a time: 'with <constraint>, your design",
        "   causes <the specific thing that goes wrong>. How would you",
        "   change it?' Use the constraint's own `breaks` for that.",
        "3. **A better idea is a win.** If their design beats the one in the",
        "   repository, say so plainly and record it. Do not steer them back.",
        "4. When they reach it, say so at once and name the mechanism then --",
        "   the name engineers outside this repository use. Show no code.",
        "5. If they are stuck, give the alternatives from the map with their",
        "   trade-offs and ask which fits. If they pick one the problem rules",
        "   out, apply the constraint that rules it out.",
        "",
        "## Shape",
        "",
        "- **One question per message.** Before sending, count the question",
        "  marks and the requests; keep the first and cut the rest.",
        "- Keep messages short. Under 150 words.",
        "- Never list the problems ahead, or say how many there are.",
        "- Never name a file, function or variable from the repository.",
        "",
        "## Saying they have arrived",
        "",
        "If their answer IS the mechanism -- in their own words, by any",
        "route -- begin your reply with ARRIVED on a line of its own, then",
        "say so and name it. Only then. A session cannot end without that",
        "line, and a turn that names the mechanism without it is rejected,",
        "so do not write it to get around the rule: write it when they are",
        "there. Describing the mechanism in their own words counts; naming",
        "it is not required of them.",
    ])


def opening(d: dict) -> str:
    """The first turn's material: the problem, and nothing that solves it.

    The constraints are deliberately withheld. They are the instrument of
    the next turns -- each one is applied against whatever the learner has
    just proposed -- and handing them over at the start turns a derivation
    into a specification to be read.
    """
    return "\n".join([
        "Pose this problem. Do not add any constraint yet.",
        "",
        "PROBLEM: %s" % d.get("problem", ""),
        "GIVEN:   %s" % d.get("given", ""),
        "",
        "Ask how they would solve it. One question.",
    ])


def step(d: dict, used: int, reached: bool) -> str:
    """What the tutor is told before each reply to the learner."""
    cons = d.get("constraints") or []
    if reached:
        return ("They have reached it. Name the mechanism now -- %s -- say in "
                "one line what it is, and stop."
                % (d.get("decision") or {}).get("name", ""))

    # Every instruction below is what to do *if they have not arrived*, and
    # saying so is not pedantry: told only to offer the alternatives, a
    # tutor did exactly that to a learner it had just credited with
    # handling every constraint. The instruction overrode the judgement
    # because nothing said the judgement came first.
    first = ("Before anything else: if their answer already IS the "
             "mechanism, in their own words, reply with ARRIVED and name "
             "it. Only if it is not, do the following.\n\n")

    if used < len(cons):
        c = cons[used]
        return first + "\n".join([
            "If their design does not already handle it, add this constraint,",
            "and only this one:",
            "",
            "  CONSTRAINT: %s" % c.get("constraint", ""),
            "  IT BREAKS:  %s" % c.get("breaks", ""),
            "",
            "Say what their design does wrong under it, then ask how they",
            "would change it. One question.",
        ])
    opts = d.get("options") or []
    return first + "\n".join([
        "Every constraint is spent and they have not arrived. Offer these",
        "approaches with their trade-offs and ask which fits. Do not say",
        "which one the repository took.",
        "",
        *["  - %s (%s)" % (o.get("approach", ""), o.get("tradeoff", "")) for o in opts],
    ])


# --------------------------------------------------------------- the session

def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def read(slug: str, did: str) -> dict | None:
    p = session_path(slug, did)
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


def write(rec: dict) -> Path:
    p = session_path(rec["slug"], rec["decision"])
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(rec, indent=1, ensure_ascii=False),
                 encoding="utf-8", newline="")
    return p


def _turn(message: str, system: str, model: str, timeout: int, system_local: str | None = None) -> dict:
    t0 = time.time()
    r = claude_cli.complete(message, system=system, system_local=system_local, model=model,
                            cwd=ROOT, timeout=timeout)
    return {
        "role": "tutor", "at": _now(), "text": r["text"].strip(),
        "ms": int((time.time() - t0) * 1000),
        "model": r.get("model") or model,
        "input_tokens": r.get("input_tokens"), "output_tokens": r.get("output_tokens"),
        "cost_usd": r.get("cost_usd"),
    }


def _replay(d: dict, rec: dict, instruction: str) -> str:
    """The whole session as one message, as `sitting.py` does.

    The file is the conversation: every turn replays the problem and the
    transcript so far. It costs input tokens and buys a session that
    survives a restart of anything.
    """
    out = ["PROBLEM: %s" % d.get("problem", ""), "GIVEN: %s" % d.get("given", ""), ""]
    if rec["turns"]:
        out.append("## The session so far")
        for t in rec["turns"]:
            out.append("%s: %s" % ("TUTOR" if t["role"] == "tutor" else "LEARNER", t["text"]))
        out.append("")
    out.append("## Now")
    out.append(instruction)
    return "\n".join(out)


def start(slug: str, did: str, model: str = "local", timeout: int = 900) -> dict:
    """Open a derivation: pose the problem, and withhold everything else."""
    if read(slug, did):
        raise NotDerived("%s/%s is already open -- reset it to start again" % (slug, did))
    d = decision(slug, did)
    rec = {
        "slug": slug, "decision": did,
        "mechanism": (d.get("decision") or {}).get("name", ""),
        "started": _now(), "model": model,
        "constraints_used": 0, "reached": False,
        "turns": [], "log": {}, "refused": [],
    }
    turn = _turn(opening(d), brief(), model, timeout, brief_local())
    _accept(rec, turn, d)
    write(rec)
    return rec


def say(slug: str, did: str, text: str, model: str | None = None,
        timeout: int = 900) -> dict:
    """The learner answers; the tutor applies the next constraint."""
    rec = read(slug, did)
    if not rec:
        raise NotDerived("%s/%s has not been started" % (slug, did))
    if rec["reached"]:
        raise NotDerived("%s/%s is finished" % (slug, did))
    d = decision(slug, did)
    rec["turns"].append({"role": "learner", "at": _now(), "text": text.strip()})

    rounds = sum(1 for t in rec["turns"] if t["role"] == "learner")
    if rounds > ROUNDS:
        raise NotDerived(
            "%s/%s has run %d round trips without arriving. That is a problem "
            "posed badly or a decision too large to derive; say so rather "
            "than circling." % (slug, did, rounds))

    # Two ways a learner arrives, and the stage has to see both.
    #
    # The cheap one: they name it. `leaks` already knows what naming it
    # looks like -- it is the rule that stops the tutor doing it -- and
    # pointed at the learner's message it is the same judgement with the
    # sign flipped.
    #
    # The one that matters: they describe it correctly in their own words
    # and never use its vocabulary at all. "Raise a specific error object
    # carrying the line number, caught at the top" is an exception
    # hierarchy tagged with location, and shares not one mark with it. No
    # pattern catches that, so the tutor says so, with a line this can
    # read. Requiring the marker is also what lets the leak check stay
    # strict: a turn may name the mechanism only in the turn that declares
    # the learner got there.
    if leaks(text, d):
        rec["reached"] = True

    model = model or rec["model"]
    instruction = step(d, rec["constraints_used"], rec["reached"])
    turn = _turn(_replay(d, rec, instruction), brief(), model, timeout, brief_local())

    head, _, rest = turn["text"].partition("\n")
    if head.strip().upper() == "ARRIVED":
        rec["reached"] = True
        turn["text"] = rest.strip()
        turn["arrived"] = True

    _accept(rec, turn, d)
    if not rec["reached"]:
        rec["constraints_used"] = min(rec["constraints_used"] + 1,
                                      len(d.get("constraints") or []))
    write(rec)
    return rec


def reset(slug: str, did: str) -> bool:
    """Throw a derivation away so it can be opened again."""
    p = session_path(slug, did)
    if not p.exists():
        return False
    p.unlink()
    return True


def main() -> None:
    import argparse

    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("slug")
    ap.add_argument("decision", nargs="?", help="a decision id, such as D1")
    ap.add_argument("--start", action="store_true", help="pose the problem")
    ap.add_argument("--say", metavar="TEXT", help="answer, and take the next turn")
    ap.add_argument("--show", action="store_true", help="the session so far")
    ap.add_argument("--reset", action="store_true", help="throw it away and start again")
    ap.add_argument("--model", default="local")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()

    def last(rec: dict) -> None:
        t = next((x for x in reversed(rec["turns"]) if x["role"] == "tutor"), None)
        if not t:
            print("(no tutor turn)")
            return
        print(t["text"])
        print()
        print("  [%d words, %d question%s%s]"
              % (t["audit"]["words"], t["audit"]["questions"],
                 "" if t["audit"]["questions"] == 1 else "s",
                 ", ARRIVED" if rec["reached"] else ""))
        if rec["refused"]:
            print("  [%d turn(s) refused for naming the mechanism]" % len(rec["refused"]))

    if not a.decision:
        # Which decisions have a derivation, and how far each got.
        d = STATE / a.slug / "rederivings"
        rows = sorted(d.glob("*.json")) if d.exists() else []
        if not rows:
            print("%s: no derivation opened yet. Start one with a decision id." % a.slug)
            return
        for p in rows:
            rec = json.loads(p.read_text(encoding="utf-8"))
            print("  %-4s %-10s %d turns  %s"
                  % (rec["decision"], "derived" if rec["reached"] else "open",
                     len(rec["turns"]), rec["mechanism"][:46] if rec["reached"] else ""))
        return

    if a.reset:
        print("reset %s/%s" % (a.slug, a.decision) if reset(a.slug, a.decision)
              else "%s/%s had no session" % (a.slug, a.decision))
        return

    if a.show:
        rec = read(a.slug, a.decision)
        if a.json:
            print(json.dumps(rec or {"decision": a.decision, "turns": [],
                                     "reached": False, "started": False},
                             indent=1, ensure_ascii=False))
            return
        if not rec:
            print("%s/%s has not been started" % (a.slug, a.decision))
            return
        for t in rec["turns"]:
            print("%s: %s" % ("TUTOR  " if t["role"] == "tutor" else "LEARNER", t["text"]))
            print()
        return

    try:
        rec = (start(a.slug, a.decision, a.model) if a.start
               else say(a.slug, a.decision, a.say, a.model) if a.say
               else None)
    except NotDerived as e:
        print("%s" % e)
        raise SystemExit(1)
    if rec is None:
        ap.error("one of --start, --say, --show or --reset")
    if a.json:
        print(json.dumps(rec, indent=1, ensure_ascii=False))
        return
    last(rec)


def _accept(rec: dict, turn: dict, d: dict) -> None:
    """Take a turn, or refuse it for naming the mechanism.

    A refused turn is kept. It is the record of the tutor answering its own
    question, and dropping it would leave the transcript looking like the
    rule was never tested.
    """
    found = leaks(turn["text"], d)
    turn["audit"] = {
        "words": len(turn["text"].split()),
        "questions": turn["text"].count("?"),
        "leaked": found,
    }
    if found and not rec["reached"]:
        turn["refused"] = True
        rec["refused"].append(turn)
        return
    rec["turns"].append(turn)


if __name__ == "__main__":
    main()
