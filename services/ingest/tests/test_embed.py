"""The vector store and the lookup that decides what is not retaught.

Every case here is one that actually went wrong while wiring this against
the self-consistency paper:

  * concept ids are unit-local, so `c1` names a different concept in every
    unit and an id lookup finds no repetition at all;
  * the store holds vectors for every *mapped* unit, and mapping runs for a
    whole source long before any of it is taught -- so unit 3 matched unit
    4 and would have been told it had already covered something that had
    not happened yet;
  * a top-k would have returned rows for a unit whose material is entirely
    new, and a reader that trusts them skips teaching it.

The vectors here are synthetic and built by hand. The real ones come off a
Kaggle kernel, and a test that needs the network to say whether a
comparison works is testing the network.
"""

import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "pipeline"))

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
    """A normalised vector, the shape the kernel writes."""
    n = math.sqrt(sum(x * x for x in xs)) or 1.0
    return [x / n for x in xs]


# Four axes, so "unrelated" can actually mean orthogonal. In three
# dimensions with positive coordinates everything scores alike, which is
# how a first pass at this convinced itself the floor worked.
TAUGHT_A = unit(1, 0, 0, 0)          # "majority vote over final answers"
TAUGHT_B = unit(0, 1, 0, 0)          # "self-ensemble versus model ensemble"
LATER = unit(0, 0, 1, 0)             # a unit that has not been taught yet

STORE = {
    "model": embed.MODEL, "dim": 4,
    "vectors": {
        "s:001-01:c1": TAUGHT_A,
        "s:002-01:c7": TAUGHT_B,
        "s:004-01:c2": LATER,
        "s:003-01:c5": unit(0.1, 0.99, 0, 0),     # restates TAUGHT_B
    },
    "meta": {
        "s:001-01:c1": {"kind": "concept", "unit": "001-01", "layer": "structure",
                        "label": "Majority vote over final answers"},
        "s:002-01:c7": {"kind": "concept", "unit": "002-01", "layer": "meta",
                        "label": "Self-ensemble versus a typical model ensemble"},
        "s:004-01:c2": {"kind": "concept", "unit": "004-01", "layer": "model",
                        "label": "Uncertainty estimates from answer agreement"},
        "s:003-01:c5": {"kind": "concept", "unit": "003-01", "layer": "meta",
                        "label": "Self-ensemble versus model ensemble"},
    },
}

TAUGHT = ("001-01", "002-01")

print("-- the key is unit-qualified")
# `c1` alone is not an identity: it names a different concept in every map.
check("a concept's address carries its unit",
      embed.key("2203", "003-01", "c1") == "2203:003-01:c1")
check("and two units' c1 are different addresses",
      embed.key("2203", "001-01", "c1") != embed.key("2203", "002-01", "c1"))

print("\n-- matching what was taught")
q = STORE["vectors"]["s:003-01:c5"]
hit = embed.nearest(q, STORE, exclude_unit="003-01", among=TAUGHT)
check("a restatement in different words is found",
      [h["key"] for h in hit] == ["s:002-01:c7"], hit)
check("and carries the wording the learner met it under",
      hit[0]["label"].startswith("Self-ensemble versus a typical"), hit)

print("\n-- what must never be matched")
# The store is written at map time, for the whole source at once. Matching
# against a unit that has not been taught tells the learner they have
# covered something that has not happened.
leak = embed.nearest(LATER, STORE, exclude_unit="003-01", among=TAUGHT)
check("a unit that has not been taught cannot suppress anything", leak == [], leak)
check("and without `among` it would have",
      embed.nearest(LATER, STORE, exclude_unit="003-01") != [])

check("a unit never matches itself",
      embed.nearest(q, STORE, exclude_unit="003-01", among=("003-01",)) == [])

print("\n-- the floor, which is what top-k cannot express")
new = unit(0, 0, 0, 1)
check("genuinely new material returns nothing, not a best guess",
      embed.nearest(new, STORE, among=TAUGHT) == [],
      embed.nearest(new, STORE, among=TAUGHT))
check("the floor is the calibrated one, not a round number",
      embed.FLOOR == 0.60, embed.FLOOR)

print("\n-- the store")
check("an unembedded source loads as empty rather than failing",
      embed.load("no-such-source-at-all", strict=False) == {})
check("and strict load gives a usable empty store",
      embed.load("no-such-source-at-all")["vectors"] == {})

# Cosine between two models' spaces is meaningless and the failure is
# silent -- scores still come back, they are just nonsense. The store is
# redirected to a temp dir so the guard can be exercised without leaving a
# folder behind in the real state directory, which the first version did.
import shutil  # noqa: E402
import tempfile  # noqa: E402

_tmp = Path(tempfile.mkdtemp())
_real_state = embed.STATE
embed.STATE = _tmp
try:
    embed.save("src", {"model": "model-a", "dim": 4, "vectors": {"k": [1, 0, 0, 0]}},
               [{"key": "k", "kind": "concept", "unit": "u", "layer": "model",
                 "label": "a claim"}])
    check("a store round-trips", embed.load("src")["vectors"]["k"] == [1, 0, 0, 0])
    check("and keeps the label beside the vector",
          embed.load("src")["meta"]["k"]["label"] == "a claim")
    try:
        embed.save("src", {"model": "model-b", "dim": 4, "vectors": {}}, [])
        check("a second model is refused", False, "no ValueError raised")
    except ValueError as e:
        check("a second model's vectors are refused, not mixed in",
              "meaningless" in str(e), e)
finally:
    embed.STATE = _real_state
    shutil.rmtree(_tmp, ignore_errors=True)


print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
