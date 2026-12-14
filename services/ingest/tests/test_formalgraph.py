"""The formal graph's assembly, on declarations written here as Lean would list them.

Lean itself is not run: these check what is done with its answer.
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))

import formalgraph as F  # noqa: E402

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


def decl(name, kind="def", uses=(), sorry=False, field_of=None, line=1, end=1, module="Formal.A", axioms=()):
    return {"name": name, "module": module, "kind": kind, "type": "T", "doc": None,
            "line": line, "endLine": end, "field_of": field_of, "sorry": sorry,
            "uses": list(uses), "mathlib": [], "axioms": list(axioms)}


TEXT = """-- source: some-book
-- reads: chapter 3
import Mathlib

/-!
# A title here
-/
structure S where
  x : Nat
theorem gap : True := sorry
theorem onGap : True := gap
theorem clean : True := trivial
def usesField := S.x
"""

decls = [
    decl("Formal.S", "structure", line=8, end=9),
    decl("Formal.S.x", field_of="Formal.S"),
    decl("Formal.gap", "theorem", sorry=True, line=10, end=10),
    decl("Formal.onGap", "theorem", uses=["Formal.gap"], line=11, end=11),
    decl("Formal.clean", "theorem", line=12, end=12),
    decl("Formal.usesField", uses=["Formal.S.x"], line=13, end=13),
    decl("Formal.deeper", "theorem", uses=["Formal.onGap"]),
]
g = F.assemble(decls, {"Formal.A": TEXT})
by = {n["id"]: n for n in g["nodes"]}

print("statuses")
check("an admitted proof is sorry", by["Formal.gap"]["status"] == "sorry")
check("a proof on an admitted one rests", by["Formal.onGap"]["status"] == "rests")
check("resting carries through any depth", by["Formal.deeper"]["status"] == "rests")
check("a gap-free theorem is checked", by["Formal.clean"]["status"] == "checked")
check("a definition is defined", by["Formal.usesField"]["status"] == "defined")

print("fields")
check("fields are not nodes", "Formal.S.x" not in by)
check("fields are listed on their structure", by["Formal.S"]["fields"] == ["x"])
check("a use of a field is a use of its structure", ["Formal.usesField", "Formal.S"] in g["edges"])

print("text")
check("source is sliced by Lean's lines", by["Formal.clean"]["source"] == "theorem clean : True := trivial")
m = g["modules"][0]
check("header source", m["source"] == "some-book", m)
check("header reads", m["reads"] == "chapter 3", m)
check("header title", m["title"] == "A title here", m)
check("summary counts", g["summary"]["sorry"] == 1 and g["summary"]["rests"] == 2, g["summary"])

print("lean's answers")
ax = F.assemble([
    decl("Formal.own", "theorem", axioms=["propext", "sorryAx"], line=1, end=1),
    decl("Formal.over", "theorem", uses=["Formal.own"], axioms=["sorryAx"], line=2, end=2),
    decl("Formal.fine", "theorem", axioms=["propext"], line=3, end=3),
    decl("Formal.mk.injEq", "theorem", line=None, end=None),
], {})
st = {n["id"]: n["status"] for n in ax["nodes"]}
check("sorryAx with no sorried use is its own gap", st["Formal.own"] == "sorry", st)
check("sorryAx through a use rests", st["Formal.over"] == "rests", st)
check("other axioms are not gaps", st["Formal.fine"] == "checked", st)
check("what Lean generates is left out", "Formal.mk.injEq" not in st, st)

print("labels and quotes")
O = "Formal.M.S"
la = F.assemble([
    {**decl(O, "structure", line=1, end=5, module="Formal.M"), "doc": "[olog] Sampling."},
    {**decl(O + ".Token", field_of=O, module="Formal.M"), "doc": "a token", "olog": {"role": "concept"}},
    {**decl("Formal.M.soft", module="Formal.M", line=6, end=7, uses=[O + ".Token"]),
     "doc": "the softmax\n> Softmax turns logits into probabilities."},
], {})
lm = {n["id"]: n for n in la["nodes"]}
check("an olog tag no longer makes a structure's fields nodes", O + ".Token" not in lm, list(lm))
check("every node is formal", {n["layer"] for n in la["nodes"]} == {"formal"}, la["nodes"])
check("a use of a field is a use of its structure", O in lm and la["edges"] == [["Formal.M.soft", O]], la["edges"])
check("a docstring gives the label and the quote",
      lm["Formal.M.soft"]["label"] == "the softmax" and lm["Formal.M.soft"]["quote"] == "Softmax turns logits into probabilities.")
check("nothing is counted as asserted", "asserted" not in la["summary"], la["summary"])

print("module order")
g2 = F.assemble([decl("Formal.Z.base", module="Formal.Z"), decl("Formal.A.top", uses=["Formal.Z.base"], module="Formal.A")], {})
check("a module comes after what it builds on", [m["id"] for m in g2["modules"]] == ["Formal.Z", "Formal.A"], g2["modules"])

print("errors")
log = """✖ [3/5] Building Formal.GAN
error: ./././Formal/GAN.lean:42:4: error: unknown identifier 'foo'
Formal/Learn.lean:7:2: error: type mismatch
  h
has type
"""
errs = F.build_errors(log)
check("an error line is read", any(e["file"] == "Formal/Learn.lean" and e["line"] == 7 for e in errs), errs)
check("Lake's form is read", any(e["file"] == "Formal/GAN.lean" and e["line"] == 42 for e in errs), errs)
warn = F.build_errors("Formal/A.lean:3:1: warning: declaration uses 'sorry'\n")
check("a warning is not an error", warn == [], warn)
check("its continuation is kept", any("has type" in e["message"] for e in errs), errs)
coded = F.build_errors(".drafts/X.lean:121:3: error(lean.unknownIdentifier): Unknown identifier `corr`\n"
                       ".drafts/X.lean:125:8: warning(lean.unusedVariables): unused variable `h`\n")
check("an error with its code (Lean 4.2x) is an error, a warning with one is not",
      coded == [{"file": ".drafts/X.lean", "line": 121, "message": "Unknown identifier `corr`"}], coded)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
