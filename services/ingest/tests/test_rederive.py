"""The one invariant of a derivation: the tutor must not answer its own question.

Everything else in this stage is a matter of degree -- how long a turn is,
how many constraints have been spent, whether a hint was too broad. This is
not. A turn that names the mechanism before the learner reaches it ends the
derivation, and the learner is left reading an explanation they were about
to produce.

Only the decidable half is checked here. A turn that describes the
mechanism without naming it passes, and that is the auditor's job -- the
same split `4-teach.md` draws for the book tutor. A pattern strict enough
to catch every paraphrase would refuse turns that leak nothing, and the
cost of refusing a good turn is a stalled session.

The cases are the ones that decide where that line sits:

  * The mechanism named outright, which is the common failure -- the tutor
    answering because it knows.
  * A word from the mechanism that the *problem statement* already uses. It
    cannot be the giveaway if the problem said it first.
  * A long but ambient word. `maximum` is five letters longer than `key`
    and carries no identity; a tutor posing a max-flow problem must be able
    to say "the maximum number of drones".
  * One weak mark versus two. This is `cite.py`'s corroboration rule
    pointed the other way: one distinctive word is a coincidence, two
    together are the answer.
"""

import json
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "pipeline"))

import rederive as R  # noqa: E402

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


def dec(name, problem="Work may be submitted twice and must not run twice.",
        given="A queue, and workers that can die mid-task.", **over):
    d = {
        "id": "D1", "title": "t", "problem": problem, "given": given,
        "constraints": [
            {"constraint": "A worker can die before acknowledging",
             "breaks": "deleting the task when it is handed out"},
            {"constraint": "The same task may arrive twice",
             "breaks": "applying the effect on every delivery"},
        ],
        "decision": {"name": name, "definition": "d"},
        "options": [{"approach": "a", "tradeoff": "x"},
                    {"approach": "b", "tradeoff": "y"}],
        "layer": "structure", "rung": 4,
    }
    d.update(over)
    return d


print("-- naming the mechanism")

D = dec("idempotency key")
check("the mechanism said outright is a leak",
      R.leaks("What you want here is an idempotency key.", D), "missed it")
check("and so is its distinctive word alone",
      R.leaks("Think about idempotency for a moment.", D), "missed it")
check("a turn that poses the problem is not",
      R.leaks("Two workers take the same task. What happens?", D) == [],
      R.leaks("Two workers take the same task. What happens?", D))
check("nor is one that describes the effect without naming it",
      R.leaks("Could the second run be made to change nothing?", D) == [],
      R.leaks("Could the second run be made to change nothing?", D))

print("\n-- a word the problem already uses is not a giveaway")

# The problem statement says "submitted twice". If the mechanism happens to
# be named with a word the problem needs, the tutor may still use it.
D2 = dec("submission deduplication",
         problem="A submission may be submitted twice and must not run twice.")
strong, weak = R.marks("submission deduplication",
                       D2["problem"] + " " + D2["given"])
check("the shared word is dropped from the marks",
      not any(w.startswith("submission") for w in strong + weak), (strong, weak))
check("so repeating the problem's own wording is not a leak",
      R.leaks("You said a submission may be submitted twice. What then?", D2) == [],
      R.leaks("You said a submission may be submitted twice. What then?", D2))
check("while the word the problem never used still is",
      R.leaks("This is deduplication.", D2), "missed it")

print("\n-- long is not the same as distinctive")

# `cite.py` learned this first: in its domain "language" and "reasoning"
# are long and ambient, and corroborating on them matched an unrelated
# citation. The same words sink a derivation by refusing a sound turn.
D3 = dec("paired-window relaxation with two offset pairings, keep the maximum",
         problem="A transit occupies its connection on two consecutive turns.",
         given="A time-expanded network.")
check("one ambient word is not a leak",
      R.leaks("What is the maximum number that can move?", D3) == [],
      R.leaks("What is the maximum number that can move?", D3))
check("one ambient word elsewhere in the turn is not either",
      R.leaks("What happens at the offset?", D3) == [],
      R.leaks("What happens at the offset?", D3))
check("two of them together are",
      R.leaks("Try a relaxation with offset pairings.", D3), "missed it")
check("and a hyphenated compound is on its own",
      R.leaks("You want a paired-window here.", D3), "missed it")

print("\n-- after they arrive, naming it is the point")

rec = {"reached": True, "turns": [], "refused": []}
turn = {"role": "tutor", "text": "Yes — that is an idempotency key.", "at": "now"}
R._accept(rec, turn, D)
check("a turn naming it once reached is kept, not refused",
      len(rec["turns"]) == 1 and not rec["refused"], rec)

rec2 = {"reached": False, "turns": [], "refused": []}
R._accept(rec2, dict(turn), D)
check("the same turn before they arrive is refused",
      not rec2["turns"] and len(rec2["refused"]) == 1, rec2)
check("and the refused turn is kept, not dropped",
      rec2["refused"][0]["audit"]["leaked"], rec2["refused"])

print("\n-- what the tutor is told, turn by turn")

check("the opening withholds every constraint",
      "constraint" not in R.opening(D).lower().replace("do not add any constraint", ""),
      R.opening(D))
check("and poses the problem",
      D["problem"] in R.opening(D))

first = R.step(D, 0, False)
check("the first step applies the first constraint only",
      D["constraints"][0]["constraint"] in first
      and D["constraints"][1]["constraint"] not in first, first)
check("and says what that constraint breaks",
      D["constraints"][0]["breaks"] in first, first)

spent = R.step(D, 2, False)
check("with the constraints spent, the alternatives are offered",
      "a (x)" in spent and "b (y)" in spent, spent)
# The instruction wraps, so the assertion has to flatten it before looking.
flat_spent = " ".join(spent.lower().split())
check("without saying which one the repository took",
      "do not say which one the repository took" in flat_spent, spent)

done = R.step(D, 0, True)
check("once reached, the mechanism is named", "idempotency key" in done, done)

print("\n-- the brief forbids the thing it is for")

b = R.brief()
for must in ["Never state the mechanism", "One question per message",
             "A better idea is a win"]:
    check("the brief says: %s" % must, must in b)

print("\n-- a session that will not arrive says so")

tmp = Path(tempfile.mkdtemp())
real = R.STATE
R.STATE = tmp
try:
    (tmp / "s").mkdir(parents=True)
    (tmp / "s" / "decisions.json").write_text(
        json.dumps({"decisions": [D]}), encoding="utf-8")
    rec = {"slug": "s", "decision": "D1", "reached": False, "model": "haiku",
           "constraints_used": 0, "turns": [{"role": "learner", "at": "n", "text": "x"}
                                            for _ in range(R.ROUNDS + 1)],
           "log": {}, "refused": [], "mechanism": "idempotency key"}
    R.write(rec)
    try:
        R.say("s", "D1", "another guess")
        check("a session past the round cap is stopped", False, "it kept going")
    except R.NotDerived as e:
        check("a session past the round cap is stopped, with the reason",
              "round trips" in str(e), e)

    try:
        R.decision("s", "D9")
        check("an unknown decision is refused", False, "no error")
    except R.NotDerived as e:
        check("an unknown decision is refused", "no decision" in str(e), e)
finally:
    R.STATE = real
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
