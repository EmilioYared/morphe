"""Searching by shape and by meaning, without Lean, a model or the network. A statement's shape
ignores its names and keeps its operators; the index ranks a rare shared shape above a common one;
LeanSearch's answer is read into rows; what Lean prints for `#check` is read back as statements;
the three searches merge taking turns, each name once with every search that found it."""

import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "pipeline"))

import discover  # noqa: E402
import leansearch  # noqa: E402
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


same = lambda a, b: sorted(shapes.of(a)) == sorted(shapes.of(b))

print("\n-- a shape is what is left when the names are gone")
check("renaming every name leaves the shape", same("∀ (f : ℕ → ℕ) (a b : ℕ), f (a + b) = f a + f b", "∀ (g : ℤ → ℤ) (x y : ℤ), g (x + y) = g x + g y"))
check("the two sides of a sum may be swapped", same("∀ (f : ℕ → ℕ) (a b : ℕ), f (a + b) = f a + f b", "∀ (f : ℕ → ℕ) (a b : ℕ), f (a + b) = f b + f a"))
check("the two sides of an inequality may not", not same("∀ (a b : ℕ), a ≤ b", "∀ (a b : ℕ), b + 0 ≤ a"))
check("another operator is another shape", not same("∀ (f : ℕ → ℕ) (a b : ℕ), f (a + b) = f a + f b", "∀ (f : ℕ → ℕ) (a b : ℕ), f (a * b) = f a + f b"))
check("an instance argument is boilerplate", same("∀ {α : Type} [inst : LE α] (a b : α), a ≤ b ↔ b ≤ a", "∀ {β : Type u_1} [inst : Preorder β] (x y : β), x ≤ y ↔ y ≤ x"))
t = shapes.parse("∀ {b : ℝ} (s : Finset α) (f : α → ℝ), (∀ x ∈ s, f x ≠ 0) → Real.logb b (∏ i ∈ s, f i) = ∑ i ∈ s, Real.logb b (f i)")
check("a bound name is a variable, a constant is a constant", "('var', 's')" in repr(t) and "('const', 'Real.logb')" in repr(t), repr(t))
check("a big operator binds its index", "'∏'" in repr(t) and "'∑'" in repr(t))
check("the conclusion is found under binders and hypotheses", shapes.conclusion(t)[0] == "=", shapes.conclusion(t))
check("what cannot be read is kept, not lost", shapes.parse("⟪ x , y ⟫ ⋆ weird") is not None)

print("\n-- the index ranks a rare shared shape first")
rows = [{"name": "map_add", "kind": "theorem", "f": shapes.of("∀ (f : M → N) (x y : M), f (x + y) = f x + f y")},
        {"name": "add_comm", "kind": "theorem", "f": shapes.of("∀ (a b : G), a + b = b + a")},
        {"name": "le_refl", "kind": "theorem", "f": shapes.of("∀ (a : α), a ≤ a")}] + \
       [{"name": "filler%d" % i, "kind": "theorem", "f": shapes.of("∀ (a b : α), a = b")} for i in range(20)]
ix = shapes.ShapeIndex.from_rows(rows, min_df=1)
hit = ix.search(shapes.of("∀ (g : ℤ → ℤ) (p q : ℤ), g (p + q) = g p + g q"), k=3)
check("a homomorphism finds the homomorphism", hit and hit[0]["name"] == "map_add", hit)
check("a kind not asked for is left out", ix.search(shapes.of("∀ (a : α), a ≤ a"), kinds=("def",)) == [])
with tempfile.TemporaryDirectory() as tmp:
    w = Path(tmp) / "words.jsonl"
    w.write_text('{"name": "map_add", "kind": "theorem", "type": "∀ (f : M → N) (x y : M), f (x + y) = f x + f y"}\n', encoding="utf-8")
    n = shapes.build(w, Path(tmp) / "shapes")
    back = shapes.ShapeIndex.load(Path(tmp) / "shapes")
    check("built from the word index and loaded back", n == 1 and back and back.names == ["map_add"])
    saved = shapes.ShapeIndex.from_rows(rows, min_df=1)
    saved.save(Path(tmp) / "again")
    again = shapes.ShapeIndex.load(Path(tmp) / "again")
    q = shapes.of("∀ (g : ℤ → ℤ) (p q : ℤ), g (p + q) = g p + g q")
    check("saved and loaded, it answers the same", again.search(q, k=3) == saved.search(q, k=3))
    kept = shapes.ShapeIndex.from_rows(rows)
    check("built for use, a feature only one statement has is kept: a query sharing it points at that one", any(c == 1 for _, c in kept.vocab.values()))

print("\n-- LeanSearch's answer, read")
answer = [[{"result": {"name": ["Real", "logb_prod"], "kind": "theorem", "type": "∀ ...", "informal_description": "log of a product"}, "distance": 0.2},
           {"result": {"name": ["Real", "log_prod"], "kind": "theorem", "type": "∀ ..."}, "distance": 0.3}],
          [{"result": {"name": ["Real", "logb_prod"], "kind": "theorem"}, "distance": 0.1}]]
r = leansearch.rows(answer, ["log of a product", "again"])
check("names joined, each once, with the query that found it", [x["name"] for x in r] == ["Real.logb_prod", "Real.log_prod"] and r[0]["query"] == "log of a product", r)
check("its description is kept", r[0]["doc"] == "log of a product")
check("nothing asked, nothing sent", leansearch.search([]) == ([], None))
check("a malformed answer is no rows", leansearch.rows({"error": "x"}, ["q"]) == [])

print("\n-- what Lean prints for #check, read back")
base = "/-- d -/\nnoncomputable def codeLength (p : ℝ) : ℝ := -Real.logb 2 p\n\nstructure Keeps (f : ℤ → ℤ) : Prop where\n  keeps : ∀ a, f a = f a\n\ntheorem t : True := trivial"
c = discover.checks(base)
check("a definition's statement and its defining equation", "#check @Discovery.codeLength" in c and "#check @Discovery.codeLength.eq_1" in c, c)
check("a structure's constructor", "#check @Discovery.Keeps.mk" in c)
check("a theorem's statement", "#check @Discovery.t" in c and len(c) == 5, c)
out = "\n".join([
    ".drafts/D.lean:9:0: info: Discovery.codeLength.eq_1 : ∀ (p : ℝ),",
    "  Discovery.codeLength p = -Real.logb 2 p",
    "Discovery.t : True",
    ".drafts/D.lean:12:0: info: @Discovery.Adjoint : {α β : Type} → [inst : Preorder α] → Prop",
    ".drafts/D.lean:11:0: warning: declaration uses 'sorry'",
])
s = discover.stated(out)
check("each statement, over several lines", s == [{"name": "Discovery.codeLength.eq_1", "statement": "∀ (p : ℝ), Discovery.codeLength p = -Real.logb 2 p"}, {"name": "Discovery.t", "statement": "True"}, {"name": "Discovery.Adjoint", "statement": "{α β : Type} → [inst : Preorder α] → Prop"}], s)
check("a statement with too little shape is not searched", discover.by_shape([{"name": "x", "statement": "ℝ → ℝ"}]) == [])

print("\n-- the three searches, merged")


class Ix:
    rows = [{"name": "A", "kind": "theorem", "type": "ta"}, {"name": "B", "kind": "def", "type": "tb"}, {"name": "C", "kind": "theorem", "type": "tc"}]


discover._names = None
got = {"shape": [{"name": "A"}, {"name": "B"}], "meaning": [{"name": "C"}, {"name": "A"}], "words": [{"name": "B"}]}
m = discover.merged(got, Ix())
check("taking turns: shape, meaning, words", [x["name"] for x in m] == ["A", "C", "B"], m)
check("each name with every search that found it", m[0]["by"] == ["shape", "meaning"] and m[2]["by"] == ["words", "shape"], m)
check("its type from the local index", m[1]["type"] == "tc")
discover._names = None

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
