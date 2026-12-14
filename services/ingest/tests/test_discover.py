"""Discovering correspondences: what can be checked without a model or Lean. The input is read
from a kept node's file; every hypothesis goes into one file in a namespace of its own, and
Lean's errors are sorted back to the hypothesis they fall in; the model's reply is read into
hypotheses of known kinds; an analogy is never sent to Lean."""

import json
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "pipeline"))
# The checks print mathematics (≤, ∃, ≡); Windows' console encoding has none of it.
sys.stdout.reconfigure(encoding="utf-8")

import discover  # noqa: E402
import formalgraph  # noqa: E402

ok = 0
fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok  ", label)
    else:
        fails += 1
        print("  FAIL", label, extra)


print("\n-- a kept node's file becomes the structure a run starts from")
node = """-- source: a-book
-- taught: unit 004-01, sitting 1, node 1
-- drafted: taught.py, sonnet, 2026-11-17
import Mathlib

namespace Formal.Taught.ABook.U004_01_S1_N1

variable (X Y : Type)

def Pair : Type := X × Y

end Formal.Taught.ABook.U004_01_S1_N1"""
body = discover.body_of(node)
check("no header, import or namespace lines", "import" not in body and "namespace" not in body and "-- source" not in body, body)
check("its declarations kept", "variable (X Y : Type)" in body and "def Pair" in body)

print("\n-- every hypothesis in one file, each in its own namespace")
src, base, ranges = discover.build_file("def A : Nat := 1", ["theorem t1 : A = 1 := rfl", "", "theorem t3 : A = 2 := by\n  sorry"])
lines = src.split("\n")
check("one import, the structure first", lines[0] == "import Mathlib" and lines[base[0] - 1] == "def A : Nat := 1")
check("three parts, three ranges", len(ranges) == 3)
check("each part where its range says", lines[ranges[0][0] - 1] == "theorem t1 : A = 1 := rfl" and lines[ranges[2][1] - 1] == "  sorry")
check("each in a namespace of its own", "namespace H1" in src and "end H3" in src and src.count("namespace H") == 3)
check("an empty part (an analogy) is a comment", "nothing to check" in lines[ranges[1][0] - 1])

print("\n-- Lean's errors go back to the part they fall in")
out = "\n".join([
    ".drafts/Discovery-hypotheses.lean:%d:4: error: type mismatch" % (ranges[2][0] + 1),
    ".drafts/Discovery-hypotheses.lean:%d:0: error: unknown identifier 'B'" % base[0],
])
errs = formalgraph.build_errors(out)
mine, theirs = discover.errors_by_part(errs, base, ranges)
check("the hypothesis's error is its own, counted from its first line", theirs.get(2) == ["line 2: type mismatch"], theirs)
check("the structure's error is the structure's", mine == ["line 1: unknown identifier 'B'"], mine)
check("a part with no error has none", 0 not in theirs and 1 not in theirs)

print("\n-- a proof left as sorry is stated, not proved")
check("sorry counts", discover.has_sorry("theorem t : 1 = 1 := by sorry"))
check("a comment saying sorry does not", not discover.has_sorry("-- no sorry here\ntheorem t : 1 = 1 := rfl"))

print("\n-- the model's reply, read")
reply = json.dumps({"hypotheses": [
    {"kind": "Duality", "title": "Order reversal", "other": "OrderDual", "other_from": "mathlib",
     "mapping": "toDual", "assumptions": ["a partial order"], "preserves": ["order, reversed"],
     "why": "...", "lean": "```lean\ntheorem d : True := trivial\n```"},
    {"kind": "a vibe", "title": "Like entropy", "lean": "theorem x : True := trivial"},
    {"kind": "isomorphism", "title": "x", "other_from": "elsewhere"},
] + [{"kind": "equivalence", "title": "more"}] * 5})
hs = discover.parse_hypotheses(reply)
check("at most five", len(hs) == discover.MAX_HYPOTHESES, len(hs))
check("a kind is read without its case", hs[0]["kind"] == "duality")
check("a fenced Lean block is unwrapped", hs[0]["lean"] == "theorem d : True := trivial", hs[0]["lean"])
check("an unknown kind is an analogy, and an analogy has no Lean to check", hs[1]["kind"] == "analogy" and hs[1]["lean"] == "")
check("an unknown origin is a new structure", hs[2]["other_from"] == "new")
check("nothing readable, nothing proposed", discover.parse_hypotheses("no json here") == [])

print("\n-- the kept nodes most like the structure are the candidates")
with tempfile.TemporaryDirectory() as tmp:
    kept = Path(tmp) / "src"
    kept.mkdir()
    (kept / "001-01.json").write_text(json.dumps({"source": "src", "unit": "001-01", "sittings": {"1": {"nodes": [
        {"id": "S1-N1", "title": "Entropy of a distribution", "math": {"statement": "H(p) = -sum p log p"}, "categorical": {"declarations": [{"signature": "entropy : Distribution -> Real"}]}},
        {"id": "S1-N2", "title": "Chain rule", "math": {"statement": "derivative of a composite"}, "categorical": {}},
    ]}}}), encoding="utf-8")
    was = discover.KEPT
    discover.KEPT = Path(tmp)
    try:
        c = discover.kept_candidates("def entropy (p : Distribution) : Real := 0", k=5)
        check("the one sharing its words is offered", [x["key"] for x in c] == ["src/001-01/1/S1-N1"], c)
        check("and a node is never its own candidate", discover.kept_candidates("entropy distribution", exclude="src/001-01/1/S1-N1") == [])
    finally:
        discover.KEPT = was

print("\n-- a kind is granted only when `corr`'s type shows it")
e = discover.earned
check("an order isomorphism is an isomorphism", e("isomorphism", {"corr": "{α β : Type} → [inst : Preorder α] → α ≃o β"})[0])
check("a plain bijection is not an isomorphism", not e("isomorphism", {"corr": "ℝ ≃ ℝ"})[0])
check("but it is an equivalence", e("equivalence", {"corr": "ℝ ≃ ℝ"})[0])
check("two equations are not an equivalence", not e("equivalence", {"corr": "∀ (p : ℝ), 0 < p → 2 ^ (-c p) = p"})[0])
check("an iff between statements is an equivalence", e("equivalence", {"corr": "∀ (a b : ℕ), a ≤ b ↔ b ≥ a"})[0])
check("a duality maps into a dual", e("duality", {"corr": "α ≃o αᵒᵈ"})[0] and not e("duality", {"corr": "α ≃o α"})[0])
check("a Galois connection is an adjunction", e("adjunction", {"corr": "∀ {α β : Type} (f : α → β), GaloisConnection (Set.image f) (Set.preimage f)"})[0])
check("an embedding is a representation", e("representation", {"corr": "α ↪ β"})[0])
check("no corr, nothing granted", e("isomorphism", {})[0] is False)
check("shared structure needs both sides of one class", e("shared structure", {"corr_left": "Monoid ℕ", "corr_right": "Monoid (Fin 2 → ℕ)"})[0]
      and not e("shared structure", {"corr_left": "Monoid ℕ", "corr_right": "Group ℤ"})[0]
      and not e("shared structure", {"corr_left": "Monoid ℕ"})[0])
check("a hypothesis in the binders does not count", not e("isomorphism", {"corr": "(e : α ≃o β) → α = α"})[0])
check("an analogy is never granted", not e("analogy", {"corr": "α ≃o β"})[0])
kraft = "∀ {X : Type} [inst : Fintype X] (l : X → ℕ), (∃ C, ∀ (x : X), C.cost x = l x) ↔ ∑ x, (1 / 2) ^ l x ≤ 1"
check("a sum's comma is not the binders' end", discover.conclusion_text(kraft).startswith("(∃ C"), discover.conclusion_text(kraft))
check("so Kraft's iff is an equivalence", e("equivalence", {"corr": kraft})[0])
check("hypotheses are dropped, the claim kept", discover.conclusion_text("∀ (a : ℕ), 0 < a → ∀ (b : ℕ), a ≤ b → a ≃o b") == "a ≃o b", discover.conclusion_text("∀ (a : ℕ), 0 < a → ∀ (b : ℕ), a ≤ b → a ≃o b"))
check("an arrow inside an ∃ is the claim's", discover.conclusion_text("∃ f, ∀ x, f x → x") == "∃ f, ∀ x, f x → x")

print("\n-- the axioms a correspondence rests on, and whether Mathlib already had it")
ax = discover.axioms_of("x.lean:9:0: info: 'Discovery.H1.corr' depends on axioms: [propext, sorryAx, Quot.sound]\n'Discovery.H2.corr' does not depend on any axioms")
check("each declaration's axioms, an admitted proof among them", ax == {"Discovery.H1.corr": ["propext", "sorryAx", "Quot.sound"], "Discovery.H2.corr": []}, ax)
check("a corr that is one Mathlib lemma was already there", discover.direct("theorem corr (x y : ℝ) : g (x + y) = g x * g y := Real.exp_add x y") == "Real.exp_add")
check("so is one given by exact", discover.direct("theorem corr : P := by exact Set.compl_union A B") == "Set.compl_union")
check("a corr that builds its map was made here", discover.direct("def corr : ℝ ≃ ℝ := ⟨id, id, fun _ => rfl, fun _ => rfl⟩") is None)
check("a helper of its own is not Mathlib", discover.direct("def helper.mk : ℕ := 1\ndef corr : ℕ := helper.mk") is None)
check("checks for each corr, and for both sides of a shared structure",
      discover.obligation_checks(2, "duality") == ["#check @Discovery.H2.corr", "#print axioms Discovery.H2.corr"]
      and len(discover.obligation_checks(1, "shared structure")) == 4)

print("\n-- a correspondence that only unpacks what it was given is a restatement")
given = "structure Predictor (X : Type) where\n  prob : X → ℝ\n  pos : ∀ x, 0 < prob x\n\nstructure Code (X : Type) where\n  word : X → List Bool"
repack = "def corr {X : Type} : Predictor X ≃ {p : X → ℝ // ∀ x, 0 < p x} where\n  toFun P := ⟨P.prob, P.pos⟩\n  invFun p := ⟨p.1, p.2⟩\n  left_inv _ := rfl\n  right_inv _ := rfl"
check("rebuilding a structure from its own fields", discover.restatement(repack, given))
check("taking a structure apart to its fields", discover.restatement(
    "theorem corr {X : Type} : Function.Injective (fun C : Code X => C.word) := by\n  intro a b h\n  cases a\n  cases b\n  simp only at h\n  subst h\n  rfl", given))
check("a lemma does work", not discover.restatement(
    "theorem corr (x : ℝ) (h : 0 < x) : Real.exp (Real.log x) = x := Real.exp_log h", given))
check("so does arithmetic", not discover.restatement("theorem corr (a b : ℕ) (h : a ≤ b) : a < b + 1 := by\n  omega", given))
check("so does simp with lemmas", not discover.restatement("theorem corr (s : Set ℕ) : s ∪ s = s := by\n  simp [Set.union_self]", given))
check("no corr, no judgement", not discover.restatement("theorem other : True := trivial", given))
check("simpa does work", not discover.restatement("theorem corr (C : Code X) : C = C := by\n  simpa using rfl", given))
check("an admitted proof is not a restatement", not discover.restatement("theorem corr : Code X ≃ Code X := by\n  sorry", given))
rec = {"input": given, "hypotheses": [{"kind": "equivalence", "lean": "theorem corr : P ↔ Q := by\n  constructor\n  · intro h\n    simpa using h\n  · sorry",
       "obligation": {"types": {"corr": kraft}, "earned": False, "why": "old", "axioms": ["sorryAx"], "direct": None, "restatement": True}}]}
discover.rescore(rec)
o = rec["hypotheses"][0]["obligation"]
check("a saved run judged again by today's rules", o["earned"] and not o["restatement"] and o["axioms"] == ["sorryAx"], o)

print("\n-- further claims, and asking Mathlib whether it already states one")
hyp = '''/-- a helper -/
theorem helper (a : ℕ) : a ≤ a + 1 := Nat.le_succ a

/-- the bound -/
theorem claim_bound (a b : ℕ) (h : a ≤ b) :
    a < b + 1 := by
  omega

theorem corr : True := trivial

lemma claim_two : 1 + 1 = 2 := rfl
def claim_data : ℕ := 3'''
check("claim_ theorems are the further claims, data is not", discover.claim_names(hyp) == ["claim_bound", "claim_two"], discover.claim_names(hyp))
check("their checks come after corr's", discover.obligation_checks(1, "equivalence", hyp) == [
    "#check @Discovery.H1.corr", "#print axioms Discovery.H1.corr", "#check @Discovery.H1.claim_bound",
    "#print axioms Discovery.H1.claim_bound", "#check @Discovery.H1.claim_two", "#print axioms Discovery.H1.claim_two"])
probe = discover.probe_source(hyp, ["corr", "claim_bound"], "H1")
check("a probed theorem becomes its bare statement and exact?", "example (a b : ℕ) (h : a ≤ b) :\n    a < b + 1 := by\n  exact? -- probe:H1:claim_bound" in probe, probe)
check("its proof and docstring are gone, the helper before it stays", "omega" not in probe and "the bound" not in probe and "theorem helper" in probe)
check("corr too", "example : True := by\n  exact? -- probe:H1:corr" in probe)
check("what is not probed is kept", "lemma claim_two" in probe)
check("a statement with := inside brackets is read whole", discover._decl_span("theorem corr (f : ℕ → ℕ := id) : f 0 = f 0 := rfl", "corr")[2] == " (f : ℕ → ℕ := id) : f 0 = f 0 ")
out = "\n".join([
    ".drafts/Discovery-probe.lean:12:2: info: Try this: exact Nat.gc_ceil_coe",
    ".drafts/Discovery-probe.lean:20:2: info: Try this:",
    "  [apply] exact helper a",
    ".drafts/Discovery-probe.lean:25:2: error: `exact?` could not close the goal.",
    ".drafts/Discovery-probe.lean:30:3: error(lean.unknownIdentifier): Unknown identifier `corr`",
])
ms = discover.messages(out)
check("Lean's messages, each with its line, a coded one too", [m["line"] for m in ms] == [12, 20, 25, 30] and ms[3]["severity"] == "error", ms)
check("a suggestion on one line or the next", [discover._TRY.search(m["text"])[1] if discover._TRY.search(m["text"]) else None for m in ms] == ["Nat.gc_ceil_coe", "helper", None, None])

js = "\n".join([
    '{"caption":"","data":"Try this:\\n  [apply] exact Set.compl_union A B","fileName":"p.lean","pos":{"column":2,"line":6},"severity":"information"}',
    '{"caption":"","data":"`exact?` could not close the goal.","fileName":"p.lean","pos":{"column":2,"line":9},"severity":"error"}',
])
mj = discover.messages(js)
check("from lean --json, a suggestion keeps the line Lean prints it without", [(m["line"], m["severity"]) for m in mj] == [(6, "info"), (9, "error")], mj)
check("and its lemma is read", discover._TRY.search(mj[0]["text"])[1] == "Set.compl_union", mj[0]["text"])

print("\n-- the Lean in a model's reply")
check("a block fenced as lean4 is read", discover.lean_code("Here:\n```lean4\ntheorem a : True := trivial\n```") == "theorem a : True := trivial")
check("every block is read, joined", discover.lean_code("```lean\ntheorem a : True := trivial\n```\nthen\n```\ntheorem b : True := trivial\n```")
      == "theorem a : True := trivial\n\ntheorem b : True := trivial")
check("prose with no block is nothing", discover.lean_code("no code here") == "")

print("\n-- a question says what to relate, and nothing runs without a structure")
rec = discover.run({"title": "x", "lean": "", "question": "  relate A and B  "}, model="haiku", log=lambda s: None)
check("the question is kept, trimmed", rec["question"] == "relate A and B", rec.get("question"))

print("\n-- nothing to start from, nothing run")
rec = discover.run({"title": "x", "lean": ""}, model="haiku", log=lambda s: None)
check("an empty input says so", rec["problems"] and rec["hypotheses"] == [])
rec = discover.run({"title": "x", "lean": "#eval 1"}, model="haiku", log=lambda s: None)
check("a structure that runs code is refused before Lean", any("#eval" in p for p in rec["problems"]), rec["problems"])

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
