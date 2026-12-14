"""Whether the code moved on, and whether it mattered.

A codebase is the only source this desk holds that changes after it has
been learned, and the whole tail is built for sources that do not. The
question this stage answers is narrow and the ways of answering it badly
are well known:

  * **Hash the bytes** and every run of a formatter marks the repository
    stale. Nobody re-derives after that twice before they stop believing
    it, and a staleness check nobody believes is worse than none.
  * **Report that something changed** without saying what rests on it, and
    the only safe response is to re-derive everything.
  * **Write while looking.** A check that records a new baseline as it
    reports makes the second run always say "nothing changed", whatever
    happened in between.

The thresholds are Understand-Anything's, unchanged: >30 files or >50% is
a full rebuild, >10 or a directory change is architectural, anything else
is local. They were chosen against real repositories and this port has no
evidence for better ones.
"""

import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "pipeline"))

import refresh as F  # noqa: E402

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


BEFORE = """
import os

def load(path, strict=False):
    return open(path).read()

class Store:
    def put(self, key, value):
        self._d[key] = value
"""


def fp_of(text: str, name: str = "a.py") -> dict:
    d = Path(tempfile.mkdtemp())
    (d / name).write_text(text, encoding="utf-8")
    return F.fingerprint(d, [name])


print("-- structure, not bytes")

# Comments, blank lines and a reordering change nothing another file can
# depend on. This is the case that decides whether anyone trusts the check.
REFORMATTED = """
import os


# a comment somebody added
class Store:

    def put(self, key, value):
        # and another
        self._d[key] = value


def load(path, strict=False):
    return open(path).read()
"""
a, b = fp_of(BEFORE), fp_of(REFORMATTED)
check("reformatting and reordering leave the signature alone",
      a["a.py"]["sig"] == b["a.py"]["sig"], (a["a.py"]["sig"], b["a.py"]["sig"]))
ch = F.compare(a, b)
check("so it is cosmetic, not structural",
      ch["cosmetic"] == ["a.py"] and ch["structural"] == [], ch)
check("and nothing has to be learned again",
      F.classify(ch, 1)["action"] == "SKIP", F.classify(ch, 1))
check("while still saying a file did change",
      "without touching a signature" in F.classify(ch, 1)["why"], F.classify(ch, 1))

# A parameter is part of what callers depend on.
SIGNED = BEFORE.replace("def load(path, strict=False):", "def load(path, strict=False, encoding='utf-8'):")
ch2 = F.compare(a, fp_of(SIGNED))
check("adding a parameter is structural", ch2["structural"] == ["a.py"], ch2)
# Counted against a repository of ten, not of one: one file out of one is
# the whole repository, and the share rule is right to call that a rebuild.
check("and asks for a partial update", F.classify(ch2, 10)["action"] == "PARTIAL",
      F.classify(ch2, 10))
check("though one file out of one really is the whole repository",
      F.classify(ch2, 1)["action"] == "FULL", F.classify(ch2, 1))

RENAMED = BEFORE.replace("def put(self", "def set(self")
check("renaming a method is structural too",
      F.compare(a, fp_of(RENAMED))["structural"] == ["a.py"])

# A body change that keeps every signature is not something a decision
# rests on -- the decision is about the shape, not the arithmetic.
BODY = BEFORE.replace("return open(path).read()", "with open(path) as fh:\n        return fh.read()")
check("a body rewrite behind the same signature is cosmetic",
      F.compare(a, fp_of(BODY))["structural"] == [],
      F.compare(a, fp_of(BODY)))

print("\n-- how much has to be learned again")

def many(n, prefix="src/f"):
    return {"%s%d.py" % (prefix, i): {"sig": ["x"], "lines": 2} for i in range(n)}

base = many(60)
check("nothing changed is SKIP",
      F.classify(F.compare(base, base), 60)["action"] == "SKIP")

moved = dict(base)
moved["src/f0.py"] = {"sig": ["y"], "lines": 2}
check("one file in place is PARTIAL",
      F.classify(F.compare(base, moved), 60)["action"] == "PARTIAL")

eleven = dict(base)
for i in range(11):
    eleven["src/f%d.py" % i] = {"sig": ["y"], "lines": 2}
check("eleven is architectural",
      F.classify(F.compare(base, eleven), 60)["action"] == "ARCHITECTURE",
      F.classify(F.compare(base, eleven), 60))

lots = dict(base)
for i in range(31):
    lots["src/f%d.py" % i] = {"sig": ["y"], "lines": 2}
check("thirty-one is a full rebuild",
      F.classify(F.compare(base, lots), 60)["action"] == "FULL",
      F.classify(F.compare(base, lots), 60))

small = many(4)
half = dict(small)
for i in range(3):
    half["src/f%d.py" % i] = {"sig": ["y"], "lines": 2}
check("three of four is a full rebuild on share, not on count",
      F.classify(F.compare(small, half), 4)["action"] == "FULL",
      F.classify(F.compare(small, half), 4))

newdir = dict(base)
newdir["worker/queue.py"] = {"sig": ["run"], "lines": 9}
out = F.classify(F.compare(base, newdir), 61)
check("a file in a directory that did not exist is architectural",
      out["action"] == "ARCHITECTURE", out)
check("and says the layout changed", "layout changed" in out["why"], out)

print("\n-- which decisions rest on what moved")

DECISIONS = [
    {"id": "D1", "decision": {"name": "exception hierarchy"},
     "evidence": {"files": ["flyin/errors.py", "README.md"]}},
    {"id": "D2", "decision": {"name": "time-expanded max-flow"},
     "evidence": {"files": ["flyin/solvers/maxflow.py"]}},
    {"id": "D3", "decision": {"name": "observer over a report stream"},
     "evidence": {"files": ["flyin/visual/gui.py"]}},
]
hit = F.touched(DECISIONS, ["flyin/solvers/maxflow.py"])
check("a changed file names the decision that rests on it",
      [h["id"] for h in hit] == ["D2"], hit)
check("and says which file is why", hit[0]["because"] == ["flyin/solvers/maxflow.py"], hit)
check("a file no decision cites touches nothing",
      F.touched(DECISIONS, ["flyin/visual/palette.py"]) == [])
check("a file two decisions cite touches both",
      [h["id"] for h in F.touched(DECISIONS, ["README.md", "flyin/visual/gui.py"])] == ["D1", "D3"])

print("\n-- where the recorded commit sits")

def repo():
    d = Path(tempfile.mkdtemp())
    run = lambda *a: subprocess.run(["git", "-C", str(d), *a], capture_output=True, text=True)
    run("init", "-q")
    run("config", "user.email", "t@example.com")
    run("config", "user.name", "t")
    (d / "a.py").write_text("x = 1\n", encoding="utf-8")
    run("add", "-A"), run("commit", "-q", "-m", "one")
    first = run("rev-parse", "HEAD").stdout.strip()
    (d / "a.py").write_text("x = 2\n", encoding="utf-8")
    run("add", "-A"), run("commit", "-q", "-m", "two")
    second = run("rev-parse", "HEAD").stdout.strip()
    return d, first, second

R, FIRST, SECOND = repo()
check("the recorded commit being HEAD is fresh",
      F.freshness(R, SECOND)["state"] == "fresh", F.freshness(R, SECOND))
check("an older recorded commit is behind",
      F.freshness(R, FIRST)["state"] == "behind", F.freshness(R, FIRST))
check("a commit that is not in the repository is unknown, with a reason",
      F.freshness(R, "deadbeefdead")["state"] == "unknown"
      and "not in this repository" in F.freshness(R, "deadbeefdead")["why"],
      F.freshness(R, "deadbeefdead"))
check("no recorded commit at all is unknown",
      F.freshness(R, None)["state"] == "unknown", F.freshness(R, None))
plain = Path(tempfile.mkdtemp())
check("a directory that is not a repository is unknown",
      F.freshness(plain, "abc123")["state"] == "unknown", F.freshness(plain, "abc123"))

import shutil  # noqa: E402
for d in (R, plain):
    shutil.rmtree(d, ignore_errors=True)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
