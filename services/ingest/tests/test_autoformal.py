"""Autoformalization's checks, on drafts written here. No model and no Lean are run.

The lint is the part that keeps a draft from running code or assuming what it
proves, so most cases here try to slip something past it.
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))

import autoformal as A  # noqa: E402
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


UNIT = ("The cross-entropy loss is the negative log-likelihood of the correct class. "
        "In practice, networks trained this way generalize surprisingly well.")

GOOD = '''open Real

/-- The negative log-likelihood of a probability.
> The cross-entropy loss is the negative log-likelihood of the correct class. -/
noncomputable def nll (p : ℝ) : ℝ := -Real.log p

/-- It is zero when the model is certain.
> The cross-entropy loss is the negative log-likelihood of the correct class. -/
theorem nll_one : nll 1 = 0 := by simp [nll]'''

print("lint: what a draft may not hold")
check("a clean draft passes", A.lint(GOOD) == [], A.lint(GOOD))
for bad, what in [
    ("#eval IO.println 1", "#eval"),
    ("axiom cheat : False", "axiom"),
    ("elab \"x\" : term => do return default", "elab"),
    ("macro \"x\" : term => `(1)", "macro"),
    ("theorem t : True := by run_tac pure ()", "run_tac"),
    ("theorem t : 2 + 2 = 4 := by native_decide", "native_decide"),
    ("import Mathlib", "import"),
    ("initialize foo : IO.Ref Nat ← IO.mkRef 0", "initialize"),
    ("unsafe def f : Nat := 1", "unsafe"),
    ("@[implemented_by g] def f : Nat := 1", "implemented_by"),
    ("set_option debug.skipKernelTC true", "set_option"),
    ("namespace Evil", "namespace"),
    ("def f := Lean.Elab.Command.elabCommand", "Lean."),
]:
    problems = A.lint(bad)
    check("refuses %s" % what, problems != [], bad)
check("allows set_option maxHeartbeats", A.lint("set_option maxHeartbeats 400000 in\ntheorem t : True := trivial") == [])
check("a forbidden word inside a comment is not code",
      A.lint("/-- We do not use an axiom here.\n> q -/\ntheorem t : True := trivial\n-- #eval nothing") == [])

print("reading a reply")
reply = "Here it is.\n```lean\n%s\n```\n\n```json\n{\"informal\": [{\"quote\": \"networks trained this way generalize surprisingly well\", \"why\": \"empirical\"}]}\n```" % GOOD
lean, informal = A.split_reply(reply)
check("the lean block is read", lean is not None and lean.startswith("open Real"))
check("the informal list is read", informal and informal[0]["why"] == "empirical", informal)
check("no lean block reads as None", A.split_reply("just prose")[0] is None)

print("quotes")
decls = A.declarations(GOOD)
check("both declarations are found", [d["name"] for d in decls] == ["nll", "nll_one"], decls)
check("noncomputable is seen through", decls[0]["kind"] == "def")
d2, problems = A.check_quotes(GOOD, UNIT)
check("quotes from the unit are placed", problems == [] and all(d["placed"] for d in d2), problems)
_, problems = A.check_quotes(GOOD.replace("correct class.", "right class."), UNIT)
check("an invented quote is refused", any("not in the unit" in p for p in problems), problems)
_, problems = A.check_quotes(GOOD + "\n\ntheorem bare : True := trivial", UNIT)
check("an undocumented declaration is refused", any("`theorem bare`" in p for p in problems), problems)
_, problems = A.check_quotes("/-- No quote here. -/\ndef f : ℕ := 1", UNIT)
check("a docstring with no quote line is refused", any("does not end" in p for p in problems), problems)

print("a structure's fields")
STRUCT = '''/-- A loss on a network's outputs.
> The cross-entropy loss is the negative log-likelihood of the correct class. -/
structure Loss where
  /-- the value
  > The cross-entropy loss is the negative log-likelihood of the correct class. -/
  value : ℝ → ℝ
  /-- the network it is computed on -/
  net : ℝ'''
od = A.declarations(STRUCT)
names = [d["name"] for d in od]
check("a structure's fields are declarations too", {"value", "net"} <= set(names), names)
_, problems = A.check_quotes(STRUCT, UNIT)
check("only the field without a quote is refused", len(problems) == 1 and "`net`" in problems[0], problems)

print("naming and wrapping")
check("a slug becomes a Lean identifier", A.source_ident("understandingdeeplearning-02-09-26-c") == "Understandingdeeplearning020926C")
check("a slug starting with a digit gets a letter", A.source_ident("42beirut-fly-in")[0].isalpha())
check("a unit id becomes an identifier", A.unit_ident("008-01") == "U008_01")
src, offset = A.wrap(GOOD, "some-book", {"id": "008-01", "title": "Loss functions"}, "opus")
lines = src.split("\n")
check("the draft starts after the header", lines[offset] == "open Real", lines[offset - 2: offset + 1])
check("the header names its source", lines[0] == "-- source: some-book")
check("it says it was drafted", lines[2].startswith("-- drafted: autoformal.py, opus"))
check("it is closed in its namespace", src.rstrip().endswith("end Formal.Auto.SomeBook.U008_01"))
check("formalgraph reads the drafted line", F.header(src)["drafted"].startswith("autoformal.py"))

print("assumed axioms are gaps")
g = F.assemble([{"name": "Formal.x", "module": "Formal.A", "kind": "theorem", "type": "T", "doc": None,
                 "line": 1, "endLine": 1, "field_of": None, "sorry": False, "uses": [], "mathlib": [],
                 "axioms": ["propext", "Lean.ofReduceBool"]}], {})
check("an axiom past the standard three is a gap", g["nodes"][0]["status"] == "sorry", g["nodes"][0]["status"])

print("drafted names")
mod = "Formal.Auto.Book.U001_01"
g = F.assemble([
    {"name": mod + ".nll", "module": mod, "kind": "def", "type": "T", "goal": "ℝ", "hyps": [], "doc": None,
     "line": 1, "endLine": 1, "field_of": None, "sorry": False, "uses": [], "mathlib": [], "axioms": []},
    {"name": mod + ".nll_pos", "module": mod, "kind": "theorem", "type": "T", "goal": "0 ≤ %s.nll p" % mod,
     "hyps": [], "doc": None, "line": 2, "endLine": 2, "field_of": None, "sorry": False,
     "uses": [mod + ".nll"], "mathlib": [], "axioms": []},
], {})
by = {n["id"]: n for n in g["nodes"]}
check("a drafted name is shown without its namespace", by[mod + ".nll"]["short"] == "nll", by[mod + ".nll"]["short"])
check("its goal reads without it too", by[mod + ".nll_pos"]["goal"] == "0 ≤ nll p", by[mod + ".nll_pos"]["goal"])
check("the id stays whole", mod + ".nll_pos" in by)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
