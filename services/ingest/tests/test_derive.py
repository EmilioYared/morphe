"""The decision map's checks: what gets a map refused rather than written.

`conceptmap.py` established the rule this follows -- **the save is the
check**, and a refusal is not a retry. The checks here are the ones that
stop a decision map being worse than no map at all, and each exists for a
specific failure:

  * A decision named after a file in the repository has described the code
    and taught nothing. The name is the thing that transfers; `schedule.py`
    transfers nowhere.
  * One constraint does not force a mechanism, it states a requirement. A
    decision needs premises that are only sufficient *together* -- the
    chain rule `globalmap.py` already applies to books.
  * An invented commit sha reads exactly like a real one. Unchecked, the
    evidence field is the easiest place in the whole map to hallucinate.
  * A presupposition cycle means the order is not a construction order:
    each decision would have to exist before the other.

No model is called here. A test that needs the network to say whether a
check works is testing the network.
"""

import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "pipeline"))

import derive  # noqa: E402
from derive import load_layers  # noqa: E402

ok = fails = 0
LAYERS = load_layers()


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


def repo() -> tuple:
    """A repository with one real commit, so a sha can be checked."""
    d = Path(tempfile.mkdtemp())
    subprocess.run(["git", "-C", str(d), "init", "-q"], check=True)
    for k, v in (("user.email", "t@example.com"), ("user.name", "t")):
        subprocess.run(["git", "-C", str(d), "config", k, v], check=True)
    (d / "schedule.py").write_text("x = 1\n", encoding="utf-8")
    subprocess.run(["git", "-C", str(d), "add", "-A"], check=True)
    subprocess.run(["git", "-C", str(d), "commit", "-q", "-m", "first"], check=True)
    sha = subprocess.run(["git", "-C", str(d), "rev-parse", "--short", "HEAD"],
                         capture_output=True, text=True).stdout.strip()
    return d, sha, {"schedule.py"}


REPO, SHA, FILES = repo()


def decision(**over) -> dict:
    """A decision that passes every check, for a test to spoil one field of."""
    base = {
        "id": "D1",
        "title": "Keeping the schedule consistent under retries",
        "problem": "The same unit of work may be submitted twice and must not run twice.",
        "given": "A queue, and workers that can die mid-task.",
        "constraints": [
            {"constraint": "A worker can die after acting and before acknowledging",
             "breaks": "deleting the task when it is handed out"},
            {"constraint": "The same task may arrive twice",
             "breaks": "applying the effect on every delivery"},
        ],
        "decision": {"name": "idempotency key",
                     "definition": "A caller-supplied identity that makes a repeated request a no-op.",
                     "in_this_code": "Each task carries one, checked before the effect."},
        "options": [{"approach": "at-most-once delivery", "tradeoff": "loses work on crash"},
                    {"approach": "idempotency key", "tradeoff": "needs a store of seen keys"}],
        "evidence": {"commits": [SHA], "files": ["schedule.py"], "note": ""},
        "presupposes": [],
        "layer": "structure",
        "rung": 4,
    }
    base.update(over)
    return base


def doc(decisions) -> dict:
    return {"root_problem": "Work must be scheduled across unreliable workers.",
            "decisions": decisions, "notes": ""}


def problems(decisions) -> list:
    return derive.validate(doc(decisions), REPO, FILES, LAYERS)


def plus(d: dict) -> list:
    """Three sound decisions and the one under test, given a free id."""
    return four[:3] + [dict(d, id="D4")]


def says(decisions, fragment) -> bool:
    return any(fragment in p for p in problems(decisions))


print("-- a sound map is written")
four = [decision(id="D%d" % i) for i in range(1, 5)]
check("four well-formed decisions pass every check", problems(four) == [], problems(four))

print("\n-- the name must be the idea, not the code")
for bad_name in ("schedule.py", "flyin/schedule.py", "run_schedule()", "build_graph", "Schedule"):
    d = decision()
    d["decision"] = dict(d["decision"], name=bad_name)
    check("%-20r is refused" % bad_name, says(plus(d), "D1") or says(plus(d), "name"),
          problems(plus(d)))

# A domain word inside a longer name is the right name, not the file. This
# repository holds `schedule.py`, and `schedule consistency check` is what an
# engineer would call the mechanism; rejecting it word by word would reject
# `network flow` and `state machine` on fly-in, which are exactly correct.
for good in ("idempotency key", "write-ahead log", "gRPC streaming",
             "content-addressed store", "schedule reconciliation"):
    d = decision()
    d["decision"] = dict(d["decision"], name=good)
    check("%-24r is accepted" % good, problems(plus(d)) == [],
          problems(plus(d)))

print("\n-- a decision needs premises that are only sufficient together")
d = decision(constraints=[{"constraint": "Tasks may repeat", "breaks": "applying every time"}])
check("one constraint is refused", says(plus(d), "at least two"), problems(plus(d)))

d = decision(constraints=[{"constraint": "Tasks may repeat", "breaks": ""},
                          {"constraint": "Workers die", "breaks": "deleting on hand-out"}])
check("a constraint that breaks nothing is refused",
      says(plus(d), "does not say what it breaks"), problems(plus(d)))

print("\n-- evidence is checked against the repository")
d = decision()
d["evidence"] = {"commits": ["deadbee"], "files": ["schedule.py"]}
check("an invented commit sha is refused", says(plus(d), "do not resolve"),
      problems(plus(d)))

d = decision()
d["evidence"] = {"commits": [SHA], "files": ["no/such/file.py"]}
check("a file not in the repository is refused", says(plus(d), "not in the repository"),
      problems(plus(d)))

d = decision()
d["evidence"] = {"commits": [], "files": ["schedule.py"], "note": "code only"}
check("`code only` with real files is allowed", problems(plus(d)) == [],
      problems(plus(d)))

print("\n-- the order must be a construction order")
a, b = decision(id="D1", presupposes=["D2"]), decision(id="D2", presupposes=["D1"])
check("a presupposition cycle is refused",
      any("cycle" in p for p in problems([a, b, decision(id="D3"), decision(id="D4")])),
      problems([a, b]))

d = decision(id="D4", presupposes=["D9"])
check("presupposing a decision that is not here is refused",
      says(plus(d), "not a decision here"), problems(plus(d)))

print("\n-- the shape of the map")
check("too few decisions is a skim", any("skim" in p for p in problems([decision()])),
      problems([decision()]))
check("too many is a file listing",
      any("file listing" in p for p in problems([decision(id="D%d" % i) for i in range(30)])))

no_root = doc(four)
no_root["root_problem"] = ""
check("no root problem is refused",
      any("root problem" in p for p in derive.validate(no_root, REPO, FILES, LAYERS)))

print("\n-- the ontology still governs")
d = decision(layer="not-a-layer")
check("an unknown layer is refused", says(plus(d), "is not a layer"))
d = decision(layer="instance", rung=7)
check("a rung above its layer's ceiling is refused", says(plus(d), "ceiling"),
      problems(plus(d)))

import shutil  # noqa: E402
shutil.rmtree(REPO, ignore_errors=True)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
