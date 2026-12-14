"""Property profiles, without Lean or a model: a concept is known by how it is used, its name taken
away; an operator and a named function used alike match; a binder is bookkeeping; an index of
profiles finds the concept that behaves like a new one; a structure's own concepts are listed."""

import json
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "pipeline"))
# The checks print mathematics (≤, ∃, ≡); Windows' console encoding has none of it.
sys.stdout.reconfigure(encoding="utf-8")

import discover  # noqa: E402
import profiles as P  # noqa: E402
import shapes  # noqa: E402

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


same = lambda a, b: sorted(a) == sorted(b)
mix = P.profile(["∀ (a b c : M), G.mix (G.mix a b) c = G.mix a (G.mix b c)"], "mix")
mul = P.profile(["∀ {G : Type u_1} [inst : Semigroup G] (a b c : G), a * b * c = a * (b * c)"], "*")
le = P.profile(["∀ {α : Type u_1} [inst : Preorder α] (a b c : α), a ≤ b → b ≤ c → a ≤ c"], "≤")
fits = P.profile(["∀ (a b c : M), Discovery.fits a b → Discovery.fits b c → Discovery.fits a c"], "fits")

print("\n-- a concept is known by how it is used")
check("an operation by name and an operator used alike match", same(mix, mul) and mix)
check("a relation by name matches the order it behaves like", same(fits, le) and fits)
check("associativity is not transitivity", not same(mix, le))
check("a law about log matches the same law about a new name",
      same(P.profile(["∀ (x y : ℝ), 0 < x → 0 < y → Real.log (x * y) = Real.log x + Real.log y"], "Real.log"),
           P.profile(["∀ (p q : ℝ), 0 < p → 0 < q → Discovery.codeLength (p * q) = Discovery.codeLength p + Discovery.codeLength q"], "codeLength")))
check("a statement not about the concept gives nothing", P.profile(["∀ (a : ℕ), a + 0 = a"], "Real.log") == [])
m = P.mark(shapes.parse("∀ (a b : M), G.mix a b = G.mix b a"), "mix")
check("an application of the concept becomes self with its arguments", "('self', ('var',), ('var',))" in repr(m), m)
check("the concepts a statement is about, names and operators",
      P.concepts_in(shapes.parse("∀ (x : ℝ), Real.exp (Real.log x) ≤ x + 1")) >= {"Real.exp", "Real.log", "≤", "+"})

print("\n-- an index of profiles finds what behaves like a new concept")
with tempfile.TemporaryDirectory() as tmp:
    words = Path(tmp) / "words.jsonl"
    rows = [
        ("mul_assoc", "∀ {G : Type u_1} [inst : Semigroup G] (a b c : G), a * b * c = a * (b * c)"),
        ("mul_one", "∀ {M : Type u_1} [inst : MulOneClass M] (a : M), a * 1 = a"),
        ("inv_mul_cancel", "∀ {G : Type u_1} [inst : Group G] (a : G), a⁻¹ * a = 1"),
        ("le_trans", "∀ {α : Type u_1} [inst : Preorder α] {a b c : α}, a ≤ b → b ≤ c → a ≤ c"),
        ("le_refl", "∀ {α : Type u_1} [inst : Preorder α] (a : α), a ≤ a"),
        ("Real.log_mul", "∀ {x y : ℝ}, x ≠ 0 → y ≠ 0 → Real.log (x * y) = Real.log x + Real.log y"),
        ("Real.log_le_log", "∀ {x y : ℝ}, 0 < x → x ≤ y → Real.log x ≤ Real.log y"),
        ("Real.exp_add", "∀ (x y : ℝ), Real.exp (x + y) = Real.exp x * Real.exp y"),
        ("Real.exp_le_exp", "∀ {x y : ℝ}, Real.exp x ≤ Real.exp y ↔ x ≤ y"),
        ("add_assoc", "∀ {G : Type u_1} [inst : AddSemigroup G] (a b c : G), a + b + c = a + (b + c)"),
    ]
    words.write_text("".join(json.dumps({"name": n, "kind": "theorem", "type": t}, ensure_ascii=False) + "\n" for n, t in rows), encoding="utf-8")
    n = P.build(words, Path(tmp) / "prof", log=lambda s: None)
    check("concepts in at least two statements are profiled", n >= 4, n)
    was = P._ix
    P._ix = shapes.ShapeIndex.load(Path(tmp) / "prof")
    try:
        hit = P.like(["∀ (u v : ℝ), 0 < u → 0 < v → Discovery.cost (u * v) = Discovery.cost u + Discovery.cost v",
                      "∀ (u v : ℝ), 0 < u → u ≤ v → Discovery.cost u ≤ Discovery.cost v"], "cost", k=3)
        check("a new name that sends products to sums and keeps order behaves like Real.log",
              hit and hit[0]["name"] == "Real.log", hit)
        rel = P.like(["∀ (a : B), Discovery.fits a a", "∀ (a b c : B), Discovery.fits a b → Discovery.fits b c → Discovery.fits a c"], "fits", k=2)
        check("a relation that is reflexive and transitive behaves like ≤", rel and rel[0]["name"] == "≤", rel)
    finally:
        P._ix = was

print("\n-- a structure's own concepts")
check("definitions, structures, their data fields and function parameters; not their laws",
      discover.concepts_of("structure NoShortcut (cost : ℕ → ℕ → ℕ) : Prop where\n  detour : ∀ a b c, cost a c ≤ cost a b + cost b c\n\n"
                           "structure Glorp (M : Type) where\n  mix : M → M → M\n  rest : M\n  mix_assoc : ∀ a b c, mix (mix a b) c = mix a (mix b c)\n\n"
                           "def flip (a : ℕ) : ℕ := a") == ["NoShortcut", "Glorp", "flip", "cost", "mix", "rest"],
      discover.concepts_of("structure NoShortcut (cost : ℕ → ℕ → ℕ) : Prop where\n  detour : ∀ a b c, cost a c ≤ cost a b + cost b c\n\n"
                           "structure Glorp (M : Type) where\n  mix : M → M → M\n  rest : M\n  mix_assoc : ∀ a b c, mix (mix a b) c = mix a (mix b c)\n\n"
                           "def flip (a : ℕ) : ℕ := a"))
rec = {"properties": [{"name": "Discovery.H1.prop_assoc", "statement": "∀ a b c, mix (mix a b) c = mix a (mix b c)"}],
       "profiles": {"mix": [{"name": "*"}, {"name": "+"}]}}
text = discover.leads(rec)
check("the proposer is told what the parts do and what they behave like",
      "`prop_assoc`: ∀ a b c" in text and "`mix` behaves like `*`, `+`" in text, text)
check("with nothing derived, nothing is said", discover.leads({}) == "")

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
