"""Steps 3 to 5 without Lean or a model: analogies are chosen from different fields, taking turns
between the structure's parts; a lead's theorems are ranked by how like the structure's properties
they are; transferred laws are read and tallied; a transported theorem must go through `corr`;
claims are scored; switches turn each step off."""

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "pipeline"))

import discover  # noqa: E402
import explore as E  # noqa: E402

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


rows = {
    "Real.log": {"module": "Mathlib.Analysis.SpecialFunctions.Log.Basic"},
    "Real.exp": {"module": "Mathlib.Analysis.SpecialFunctions.Exp"},
    "Additive.ofMul": {"module": "Mathlib.Algebra.Group.TypeTags.Basic"},
    "Multiplicative.toAdd": {"module": "Mathlib.Algebra.Group.TypeTags.Basic"},
    "Nat.choose": {"module": "Mathlib.Combinatorics.Choose.Basic"},
}

print("\n-- analogies come from different fields")
check("a lead's field is its module two levels down", E.field_of("Real.log", rows) == "Analysis.SpecialFunctions")
check("an operator is a field of its own", E.field_of("*", rows) == "operator *")
check("a name the index does not know falls back to its namespace", E.field_of("Foo.bar", rows) == "Foo")
prof = {"codeLength": [{"name": "Real.log"}, {"name": "Real.exp"}, {"name": "Additive.ofMul"}, {"name": "Multiplicative.toAdd"}],
        "seqCodeLength": [{"name": "*"}, {"name": "Nat.choose"}]}
picked = E.pick_analogies(prof, rows, k=4)
check("one lead a field: exp is skipped after log, toAdd after ofMul",
      [a["lead"] for a in picked] == ["Real.log", "*", "Additive.ofMul", "Nat.choose"], [a["lead"] for a in picked])
check("taking turns between the parts", [a["part"] for a in picked] == ["codeLength", "seqCodeLength", "codeLength", "seqCodeLength"])
check("at most k", len(E.pick_analogies(prof, rows, k=2)) == 2)
check("no profiles, no analogies", E.pick_analogies({}, rows) == [])
noisy = {"ways": [{"name": "Nat.choose", "score": 10.0}, {"name": "Real.log", "score": 9.0}, {"name": "Metric.ball", "score": 2.0}]}
check("a lead far behind its part's best match is dropped",
      [x["lead"] for x in E.pick_analogies(noisy, rows)] == ["Nat.choose", "Real.log"], E.pick_analogies(noisy, rows))
check("leads without scores are all kept", len(E.pick_analogies({"x": [{"name": "Real.log"}, {"name": "Nat.choose"}]}, rows)) == 2)
check("a theorem in the lead's own name counts as its own", E._own("Real.log_mul", "Real.log") and E._own("Nat.choose_symm", "Nat.choose")
      and not E._own("Real.exp_log", "Real.log"))
check("for an operator, a root law is its own", E._own("mul_comm", "*") and not E._own("Matrix.mul_comm", "*"))

print("\n-- a lead's own theorems, most like the structure's properties first")
words = [
    {"name": "Real.log_mul", "kind": "theorem", "type": "∀ {x y : ℝ}, x ≠ 0 → y ≠ 0 → Real.log (x * y) = Real.log x + Real.log y"},
    {"name": "Real.log_zero", "kind": "theorem", "type": "Real.log 0 = 0"},
    {"name": "Real.log_le_log_iff", "kind": "theorem", "type": "∀ {x y : ℝ}, 0 < x → 0 < y → (Real.log x ≤ Real.log y ↔ x ≤ y)"},
    {"name": "Real.logb_self", "kind": "theorem", "type": "∀ {b : ℝ}, Real.logb b b = 1"},
    {"name": "Real.log", "kind": "def", "type": "ℝ → ℝ"},
]
a = {"lead": "Real.log"}
E.partner_theorems([a], words, ["∀ (p q : ℝ), 0 < p → 0 < q → Discovery.codeLength (p * q) = Discovery.codeLength p + Discovery.codeLength q"])
names = [t["name"] for t in a["theorems"]]
check("the product-to-sum law first, for a structure shown to send products to sums", names[0] == "Real.log_mul", names)
check("only theorems that mention the lead, not its namesakes", "Real.logb_self" not in names and "Real.log" not in names, names)
own = {"lead": "Real.log"}
E.partner_theorems([own], [{"name": "Real.exp_log", "kind": "theorem", "type": "∀ {x : ℝ}, 0 < x → Real.exp (Real.log x) = x"},
                           {"name": "Real.log_exp", "kind": "theorem", "type": "∀ (x : ℝ), Real.log (Real.exp x) = x"}], ["∀ x, f (g x) = x"])
check("the lead's own theorem before one that only mentions it", [t["name"] for t in own["theorems"]][0] == "Real.log_exp", own)
op = {"lead": "*"}
E.partner_theorems([op], [{"name": "mul_comm", "kind": "theorem", "type": "∀ (a b : G), a * b = b * a"},
                          {"name": "add_comm", "kind": "theorem", "type": "∀ (a b : G), a + b = b + a"}], ["∀ a b, f a b = f b a"])
check("an operator lead finds theorems using the operator", [t["name"] for t in op["theorems"]] == ["mul_comm"], op)

print("\n-- transferred laws, read and tallied")
xs = E.transfers_of("", ["xfer_1_1", "xfer_1_2_fails", "xfer_2_1", "helper", "xfer_x"])
check("each transfer with its analogy, theorem and whether it claims a failure",
      [(x["analogy"], x["theorem"], x["fails"]) for x in xs] == [(1, 1, False), (1, 2, True), (2, 1, False)], xs)
an = [{"part": "codeLength", "lead": "Real.log", "field": "Analysis.SpecialFunctions"}, {"part": "seqCodeLength", "lead": "*", "field": "operator *"}]
res = [{"name": "xfer_1_1", "analogy": 1, "theorem": 1, "fails": False, "status": "proved", "statement": "codeLength (p * q) = codeLength p + codeLength q"},
       {"name": "xfer_1_2_fails", "analogy": 1, "theorem": 2, "fails": True, "status": "proved", "statement": "¬ codeLength 0 = 0"},
       {"name": "xfer_2_1", "analogy": 2, "theorem": 1, "fails": False, "status": "refused"}]
E.tally(an, res)
check("held, broke and unsettled, by analogy", (len(an[0]["held"]), len(an[0]["broke"]), len(an[1]["unsettled"])) == (1, 1, 1))
check("strength: laws held, less half for each that failed", an[0]["strength"] == 0.5 and an[1]["strength"] == 0)
text = E.analogies_text(an)
check("the proposer sees the strongest first, with what held and what failed",
      text.index("Real.log") < text.index("`*`") and "holds: codeLength (p * q)" in text and "fails: ¬ codeLength 0" in text, text)
check("and is asked for a correspondence per analogy that held", "at least one correspondence for each analogy that held" in text)
check("no analogies, nothing said", E.analogies_text([]) == "")
check("and the leads list gives way to the tested analogies",
      "Analogies tested" in discover.leads({"analogies": an, "profiles": {"codeLength": [{"name": "Real.log"}]}})
      and "behaves like" not in discover.leads({"analogies": an, "profiles": {"codeLength": [{"name": "Real.log"}]}}))

print("\n-- transport goes through corr")
check("a proof that uses corr", E.through_corr("theorem transported_1 : P := by\n  simpa using (corr X).map_rel_iff", "transported_1", discover._value))
check("a proof from scratch does not", not E.through_corr("theorem transported_1 : 1 + 1 = 2 := by\n  norm_num", "transported_1", discover._value))
check("a name merely containing corr does not", not E.through_corr("theorem transported_1 : P := by\n  exact uncorrelated", "transported_1", discover._value))

print("\n-- scoring")
base = {"status": "proved", "obligation": {"earned": True, "restatement": False, "direct": None, "mathlib": None}, "claims": []}
check("proved, shown, new: one", E.score(base) == 1.0)
check("stated counts less", E.score({**base, "status": "stated"}) == 0.4)
check("a kind not shown counts less", E.score({**base, "obligation": {**base["obligation"], "earned": False}}) == 0.4)
check("a restatement counts little", E.score({**base, "obligation": {**base["obligation"], "restatement": True}}) == 0.3)
check("already Mathlib's counts less", E.score({**base, "obligation": {**base["obligation"], "mathlib": "Set.compl_union"}}) == 0.6)
check("further claims and transported theorems add",
      E.score({**base, "claims": [{"status": "proved", "restatement": False}], "transported": [{"status": "proved"}]}) == 1.25)
check("refused and analogies are worth nothing", E.score({"status": "refused"}) == 0 and E.score({"status": "analogy"}) == 0)
fs = E.found_so_far([{**base, "kind": "duality", "title": "A", "other": "OrderDual", "score": 1.0},
                     {**base, "kind": "equivalence", "title": "B", "other": "x", "score": 0.3, "obligation": {**base["obligation"], "restatement": True}}])
check("the next round sees what was found, best first, with its marks", fs.index("duality: A") < fs.index("equivalence: B") and "a restatement" in fs, fs)

print("\n-- switches")
check("everything on by default, one further round", E.switches(None) == {"profiles": True, "analogies": True, "transport": True, "loop": 1, "close": True})
check("each can be turned off; unknown keys are ignored",
      E.switches({"analogies": False, "loop": 0, "bogus": 1}) == {"profiles": True, "analogies": False, "transport": True, "loop": 0, "close": True})
rec = discover.run({"title": "x", "lean": "", "switches": {"profiles": False}}, model="haiku", log=lambda s: None)
check("a run with nothing to start from still says so", rec["problems"] and rec["hypotheses"] == [])

print("\n-- closing what was half proved")
import discover as D  # noqa: E402
gibbs = "∀ {n : ℕ} (w : Fin n → ℝ) (l : Fin n → ℕ), (∀ (i : Fin n), 0 ≤ w i) → ∑ i, w i = 1 → Discovery.fits l → -∑ i, w i * Real.log (w i) ≤ Discovery.avgLen w l * Real.log 2"
kraft = "∀ {n : ℕ} (c : Fin n → List Bool), Function.Injective c → InformationTheory.IsPrefixFree (Set.range c) → Discovery.fits fun i => (c i).length"
inj = "∀ {n : ℕ}, Function.Injective fun l i => (1 / 2) ^ l i"
eqn = "∀ {n : ℕ} (w : Fin n → ℝ) (l : Fin n → ℕ), Discovery.avgLen w l = w ⬝ᵥ fun i => ↑(l i)"
iff = "∀ (n : ℕ), Discovery.f n = 0 ↔ n = 0"
hyps = [{"title": "Gibbs", "status": "proved", "score": 1.1, "claims": [{"type": kraft, "status": "proved"}],
         "obligation": {"restatement": False, "types": {"a": inj, "b": gibbs, "c": eqn, "d": iff}}},
        {"title": "said again", "status": "proved", "score": 1.0, "claims": [], "obligation": {"restatement": True, "types": {"a": "∀ x, g x ≤ h x"}}},
        {"title": "only stated", "status": "stated", "score": 0.4, "claims": [], "obligation": {"types": {"a": "∀ x, g x ≤ k x"}}}]
qs = E.closing_questions(hyps, D.conclusion_text)
asks = {q["statement"]: q["ask"] for q in qs}
check("an inequality asks for its equality case", "equality" in asks.get(gibbs, ""), asks.get(gibbs))
check("an implication asks for its converse, naming its hypotheses", "converse" in asks.get(kraft, "") and "IsPrefixFree" in asks.get(kraft, ""), asks.get(kraft))
check("an injective map asks for its image", "image" in asks.get(inj, ""))
check("a lambda's => is not read as greater than", eqn not in asks, asks.get(eqn))
check("an iff is closed and asks nothing", iff not in asks)
check("a restatement or a result only stated asks nothing", all(q["of"] == "Gibbs" for q in qs), [q["of"] for q in qs])
check("the hypotheses of an implication are its premises, not its binders",
      E.premises_of(kraft, D.conclusion_text(kraft)) == ["Function.Injective c", "InformationTheory.IsPrefixFree (Set.range c)"], E.premises_of(kraft, D.conclusion_text(kraft)))
check("closing is a step a run takes by default", E.switches(None)["close"] is True and E.switches({"close": False})["close"] is False)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
