"""The blind benchmark's scorer, without Lean or a model: what counts as finding a hidden partner."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))

import discover_bench as B  # noqa: E402

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok  ", label)
    else:
        fails += 1
        print("  FAIL", label, extra)


def hyp(title, status, types, earned=True, restatement=False, claims=()):
    return {"title": title, "status": status, "claims": list(claims),
            "obligation": {"earned": earned, "restatement": restatement, "types": dict(enumerate(types))}}


units = "ˣ|Units|IsUnit|card_units"
r = B.score({"hypotheses": [
    hyp("lonely is totient", "proved", ["lonely = Nat.totient"], restatement=True),
    hyp("lonely is multiplicative", "proved", ["lonelyAF.IsMultiplicative", "∀ n, Fintype.card (ZMod n)ˣ = lonely n"], earned=False),
]}, units)
check("a fact proved under a framing whose kind was not granted still counts", r["result"] == "hit", r)

r = B.score({"hypotheses": [hyp("is totient", "proved", ["Fintype.card (ZMod n)ˣ = lonely n"], restatement=True)]}, units)
check("a restatement never counts", r["result"] != "hit", r)

pat = "symmDiff|AsBoolRing"
r = B.score({"hypotheses": [
    hyp("renamed", "proved", ["∀ s t, toggle s t = symmDiff s t"]),
    hyp("embeds", "proved", ["Function.Injective f", "∀ s t, f (toggle s t) = f s + f t ∧ AsBoolRing.ofBoolAlg s = s"]),
]}, pat)
check("of two proved matches the stronger is reported", r["result"] == "hit" and "embeds" in r["where"], r)

r = B.score({"hypotheses": [hyp("iso", "stated", ["AsBoolRing (Set α) ≃+* (α → ZMod 2)"])]}, pat)
check("a statement only admitted is partial", r["result"] == "partial", r)

r = B.score({"hypotheses": [hyp("about symmDiff", "refused", ["x"])]}, pat)
check("a partner only named in words is named", r["result"] == "named", r)

r = B.score({"hypotheses": [
    hyp("weak proved", "proved", ["toggle = symmDiff"]),
    hyp("strong stated", "stated", ["AsBoolRing (Set α) ≃+* (α → ZMod 2)"]),
]}, pat)
check("proved beats stated, however strong the statement", r["result"] == "hit" and "weak" in r["where"], r)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
