"""Measuring a codebase against what has already been taught.

LearnHarness's first step -- find where understanding ends before teaching
-- applied to a decision graph. The question it asks is narrow: has this
*mechanism* been met somewhere else?

The cases here are the ones that decide whether that question is answerable
at all:

  * It must look **across** repositories and not within one. A repository's
    own decisions are distinct by construction, so a match inside it is the
    same idea restated rather than one already met.
  * It must match on the **mechanism**, not the title. A title says what a
    decision does in its own repository and matches nothing outside it;
    `idempotency key` is an idempotency key anywhere.
  * A source that was taught but never embedded contributes nothing, and
    naming it as compared-against claims a coverage that did not happen.
  * No vectors at all must read exactly as the stage did before any of this
    existed, because embedding runs on a remote kernel and teaching may
    never wait on it.

Vectors here are synthetic and built by hand. A test that needs a kernel to
say whether a comparison works is testing the kernel.
"""

import json
import math
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "pipeline"))

import derive  # noqa: E402
import embed  # noqa: E402

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


def unit(*xs):
    n = math.sqrt(sum(x * x for x in xs)) or 1.0
    return [x / n for x in xs]


# Four axes, so "unrelated" can mean orthogonal rather than merely distant.
SAME = unit(1, 0, 0, 0)        # the mechanism two repositories share
NEAR = unit(0.97, 0.24, 0, 0)  # the same mechanism, said differently
OTHER = unit(0, 1, 0, 0)       # a mechanism neither of them reached


def world():
    """Two codebases, one shared mechanism, in a temp state directory."""
    tmp = Path(tempfile.mkdtemp())
    embed.STATE = tmp
    derive.STATE = tmp

    def source(slug, decisions, vectors, taught):
        d = tmp / slug
        (d / "sittings").mkdir(parents=True, exist_ok=True)
        (d / "decisions.json").write_text(
            json.dumps({"slug": slug, "decisions": decisions}), encoding="utf-8")
        if vectors:
            (d / "vectors.json").write_text(json.dumps({
                "model": embed.MODEL, "dim": 4,
                "vectors": {embed.key(slug, "decisions", i): v for i, v in vectors.items()},
                "meta": {embed.key(slug, "decisions", i): {
                    "kind": "decision", "unit": "decisions", "layer": "structure",
                    "label": next(x["decision"]["name"] for x in decisions if x["id"] == i)}
                    for i in vectors},
            }), encoding="utf-8")
        if taught:
            (d / "sittings" / "001-01.json").write_text("{}", encoding="utf-8")

    def dec(i, name):
        return {"id": i, "title": f"what {i} does in this repository",
                "decision": {"name": name, "definition": "d"}, "layer": "structure"}

    source("older",
           [dec("D1", "idempotency key"), dec("D2", "write-ahead log")],
           {"D1": SAME, "D2": OTHER}, taught=True)
    source("newer",
           [dec("D1", "caller-supplied request identity"), dec("D2", "max-flow over time")],
           {"D1": NEAR, "D2": unit(0, 0, 1, 0)}, taught=False)
    return tmp


REAL_STATE = embed.STATE
TMP = world()

print("-- a mechanism met in another repository is found")
m = derive.measure("newer")
check("the source that was taught is compared against", m["among"] == ["older"], m["among"])
check("the shared mechanism is reported as already met",
      [k["id"] for k in m["known"]] == ["D1"], m["known"])
check("named by what it was met as, and where",
      m["known"] and m["known"][0]["met_as"] == "idempotency key"
      and m["known"][0]["in"] == "older", m["known"])
check("and the mechanism neither repository shares is new",
      m["new"] == ["D2"], m["new"])

print("\n-- what must not be matched")

# Within one repository the decisions are distinct by construction, so a
# hit there is a restatement rather than something already understood.
m_self = derive.measure("older", among=["older"])
check("a repository never matches itself", m_self["known"] == [], m_self["known"])

# A source with no vectors contributes nothing; saying it was compared
# against claims a coverage that did not happen.
(TMP / "silent" / "sittings").mkdir(parents=True, exist_ok=True)
(TMP / "silent" / "sittings" / "001-01.json").write_text("{}", encoding="utf-8")
m2 = derive.measure("newer")
check("a taught-but-unembedded source is not claimed as compared against",
      "silent" not in m2["among"], m2["among"])

print("\n-- absence is an answer, never a blank")

shutil.rmtree(TMP / "newer" / "vectors.json", ignore_errors=True)
(TMP / "newer" / "vectors.json").unlink(missing_ok=True)
m3 = derive.measure("newer")
check("a source with no vectors reports every decision as new",
      m3["new"] == ["D1", "D2"] and m3["known"] == [], m3)
check("and says why rather than looking like a clean sweep",
      m3["why"] == "not embedded yet", m3["why"])

(TMP / "nothing").mkdir(parents=True, exist_ok=True)
m4 = derive.measure("nothing")
check("a source with no decisions says so", m4["why"] == "no decisions", m4)

print("\n-- the mechanism is what carries across, not the title")
items = embed.decision_items("older")
check("the embedded text is the mechanism and its definition",
      items[0]["text"].startswith("idempotency key"), items[0]["text"])
check("not the title, which is about one repository only",
      "what D1 does in this repository" not in items[0]["text"], items[0]["text"])
check("and it is marked as a decision, so concepts and decisions stay distinct",
      items[0]["kind"] == "decision", items[0])

print("\n-- merging two sources' vectors")
merged = embed.load_many(["older", "newer"])
check("a merge carries both sources", len(merged["vectors"]) >= 2, len(merged["vectors"]))
check("and a key still says which source it came from",
      embed.source_of("older:decisions:D1") == "older")

(TMP / "wrong").mkdir(parents=True, exist_ok=True)
(TMP / "wrong" / "vectors.json").write_text(json.dumps({
    "model": "some-other-model", "dim": 4,
    "vectors": {"wrong:decisions:D1": SAME}, "meta": {}}), encoding="utf-8")
try:
    embed.load_many(["older", "wrong"])
    check("two models' spaces are refused", False, "no ValueError")
except ValueError as e:
    check("two models' spaces are refused rather than silently compared",
          "meaningless" in str(e), e)

embed.STATE = REAL_STATE
derive.STATE = REAL_STATE
shutil.rmtree(TMP, ignore_errors=True)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
