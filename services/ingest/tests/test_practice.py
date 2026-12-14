"""Practice: whether a mechanism comes back when nothing names it.

Deriving something once, with a tutor laying out the constraints in order,
is not having it. This stage asks the other question, and the cases here
are the ways it can look like it is asking while asking nothing:

  * A problem that names its own answer measures recognition. It is the
    easiest failure to miss, because the stage still runs and still
    produces a verdict.
  * A learner who describes the mechanism correctly in their own words has
    retrieved it. Scoring that as a miss resets their schedule and tells
    them they forgot something they just demonstrated -- wrong, and
    discouraging, which is worse.
  * Practising a mechanism nobody derived is a quiz about a repository.
    Only a derivation that was *reached* makes one eligible.
  * A failure must not step the interval back one. The streak records what
    has held since; a miss means nothing has.

No model is called. The one judgement that needs one is stubbed, because a
test that needs the network to say whether a schedule advances is testing
the network.
"""

import json
import shutil
import sys
import tempfile
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "pipeline"))

import practice as P  # noqa: E402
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


DECISION = {
    "id": "D1", "title": "t",
    "problem": "Work may be submitted twice and must not run twice.",
    "given": "A queue and workers that can die.",
    "constraints": [{"constraint": "a", "breaks": "x"}, {"constraint": "b", "breaks": "y"}],
    "decision": {"name": "idempotency key",
                 "definition": "A caller-supplied identity that makes a repeat a no-op."},
    "options": [{"approach": "p", "tradeoff": "q"}], "layer": "structure", "rung": 4,
}

TMP = Path(tempfile.mkdtemp())
REAL_P, REAL_R = P.STATE, R.STATE
P.STATE = R.STATE = TMP
(TMP / "repo" / "rederivings").mkdir(parents=True)
(TMP / "repo" / "decisions.json").write_text(
    json.dumps({"decisions": [DECISION, dict(DECISION, id="D2")]}), encoding="utf-8")


def session(did: str, reached: bool) -> None:
    (TMP / "repo" / "rederivings" / ("%s.json" % did)).write_text(
        json.dumps({"slug": "repo", "decision": did, "reached": reached}), encoding="utf-8")


print("-- only what was actually derived is practised")

session("D1", reached=True)
session("D2", reached=False)
check("a derivation that was reached makes it eligible", P.derived("repo") == ["D1"],
      P.derived("repo"))
check("one that stalled does not", "D2" not in P.derived("repo"), P.derived("repo"))
check("and a decision with no session at all does not",
      len(P.derived("repo")) == 1, P.derived("repo"))

print("\n-- the schedule")

TODAY = date(2026, 10, 27)
check("never practised is due at once",
      [r["decision"] for r in P.due("repo", TODAY)] == ["D1"], P.due("repo", TODAY))

# The model is only consulted when the marks are silent; these answers name
# the mechanism outright, so no call is made.
r1 = P.judge("repo", "D1", "use an idempotency key", "problem", TODAY)
check("naming it holds", r1["held"] and r1["how"] == "named", r1)
check("and the first success is a day out",
      r1["due"] == (TODAY + timedelta(days=1)).isoformat(), r1)
check("nothing is due the same day any more", P.due("repo", TODAY) == [], P.due("repo", TODAY))

r2 = P.judge("repo", "D1", "an idempotency key again", "problem", TODAY + timedelta(days=1))
check("a second success steps to three days",
      r2["streak"] == 2 and r2["due"] == (TODAY + timedelta(days=4)).isoformat(), r2)

# A miss returns to the first interval. Stepping back one would say the
# learner still half-holds it, which the answer did not show.
real_confirm = P.confirm
P.confirm = lambda *a, **k: False
miss = P.judge("repo", "D1", "I would check a flag at every call site",
               "problem", TODAY + timedelta(days=4))
check("a miss resets the streak", miss["streak"] == 0, miss)
check("and returns to the first interval, not the previous one",
      miss["due"] == (TODAY + timedelta(days=5)).isoformat(), miss)
check("and records that nothing was retrieved", miss["retrieved"] == [], miss)

print("\n-- describing it without its words still counts")

P.confirm = lambda *a, **k: True
desc = P.judge("repo", "D1",
               "Have the caller send an identity with each request and ignore a repeat of one already seen.",
               "problem", TODAY + timedelta(days=5))
check("a correct description holds", desc["held"], desc)
check("and is recorded as described rather than named",
      desc["how"] == "described" and desc["retrieved"] == [], desc)
P.confirm = real_confirm

print("\n-- a problem may not carry its own answer")

# The same marks that stop the tutor leaking stop a problem naming the
# thing it is asking for.
check("a problem naming the mechanism is caught",
      R.leaks("Design an idempotency key for this.", DECISION), "missed it")
check("one that only sets the situation is not",
      R.leaks("A payment may be retried. How do you stop a double charge?",
              DECISION) == [], "false positive")

print("\n-- nothing to practise says so")

(TMP / "bare").mkdir()
check("a source with no derivations has nothing due", P.due("bare", TODAY) == [])
check("and none derived", P.derived("bare") == [])

print("\n-- the record is what happened, not a grade")

doc = P.read("repo")
rec = doc["records"]["D1"]
check("every attempt is kept", rec["practised"] == 4, rec["practised"])
check("with what was asked and what was answered",
      all(h.get("problem") is not None and h.get("answer") for h in rec["history"]), rec["history"])
check("and no score anywhere in it",
      not any(k in rec for k in ("score", "mastery", "grade", "rating")), list(rec))

P.STATE, R.STATE = REAL_P, REAL_R
shutil.rmtree(TMP, ignore_errors=True)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
