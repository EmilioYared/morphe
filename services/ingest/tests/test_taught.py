"""What a sitting taught: extraction held to the tutor's and the book's words, the form in dependent
type theory checked for its shape, each node sent to the checker its content needs, and the record
kept per sitting. The model is scripted; Lean and Agda are not run."""
import json
import shutil
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
# The checks print mathematics (≤, ∃, ≡); Windows' console encoding has none of it.
sys.stdout.reconfigure(encoding="utf-8")
import claude_cli  # noqa: E402
import taught as T  # noqa: E402

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok  ", label)
    else:
        fails += 1
        print("  FAIL", label, extra)


UNIT = "A shallow network computes a weighted sum of activated linear functions of the input."
TUTOR = ("Think of each hidden unit as a line. The network first applies a linear map to the input, "
         "then the activation, then another linear map to the output. That is all a shallow network is.")
SENT = {**T.numbered(UNIT, "B"), **T.numbered(TUTOR, "T")}
check("sentences are numbered by where they come from", SENT["B1"].startswith("A shallow network") and SENT["T1"].startswith("Think of each"), SENT)

print("\n-- the form, in homotopy type theory, keeping its shape")
good = {"framing": "composite", "evidence": "T2", "why": "three maps in order",
        "context": [{"name": "D", "type": "ℕ"}],
        "declarations": [{"name": "Input", "kind": "type", "signature": "Input : Type", "level": "set"},
                         {"name": "Hidden", "kind": "family", "signature": "Hidden : ℕ → Type", "level": "set"},
                         {"name": "net", "kind": "function", "signature": "net : Input → ℝ"},
                         {"name": "lin1", "kind": "function", "signature": "lin1 : Input → ℝ"},
                         {"name": "relu", "kind": "function", "signature": "relu : ℝ → ℝ"},
                         {"name": "lin2", "kind": "function", "signature": "lin2 : ℝ → ℝ"}],
        "shape": {"composites": [{"name": "layers", "chain": ["lin1", "relu", "lin2"]}],
                  "squares": [{"law": "net_comp", "left": ["net"], "right": ["lin1", "relu", "lin2"]}]},
        "laws": [{"name": "relu_def", "statement": "∀ (z : ℝ) → relu z ≡ max 0 z", "about": ["relu"], "evidence": "T1"},
                 {"name": "net_comp", "statement": "net ≡ lin2 ∘ relu ∘ lin1", "about": ["net"], "evidence": "T2"}],
        "needs": [], "also_fits": [{"framing": "morphism"}]}
check("a well-formed form holds", T.check_form(good, SENT) == [], T.check_form(good, SENT))


def broken(**change):
    d = json.loads(json.dumps(good))
    for k, v in change.items():
        d[k] = v
    return T.check_form(d, SENT)


check("evidence is a sentence's number, never copied text", any("evidence" in p for p in broken(evidence="the author never wrote this")))
check("a signature reads `name : type`", any("signature" in p for p in broken(declarations=[{"name": "f", "kind": "function", "signature": "g : A → B"}])))
check("a declaration is of a known kind", any("kind" in p for p in broken(declarations=[{"name": "f", "kind": "vibe", "signature": "f : A"}])))
check("a law written in words is refused",
      any("written in words" in p for p in broken(laws=[{"name": "l", "statement": "every element is built in a type", "about": [], "evidence": "T1"}])))
check("a law about nothing declared is refused",
      any("do not have" in p for p in broken(laws=[{"name": "l", "statement": "g ≡ h", "about": ["g"], "evidence": "T1"}])))
check("names are unique", any("more than one" in p for p in broken(context=[{"name": "net", "type": "Type"}])))
check("needs are of the named kinds", any("needs" in p for p in broken(needs=["magic"])))
check("another framing that fits is never the taught one", any("also_fits" in p for p in broken(also_fits=[{"framing": "composite"}])))
check("a type is given its level", any("level" in p for p in broken(declarations=[{"name": "Input", "kind": "type", "signature": "Input : Type"}])))
check("so is a type variable of the context", any("level" in p for p in broken(context=[{"name": "A", "type": "Type"}])))
check("a composite's maps must compose",
      any("does not compose" in p for p in broken(shape={"composites": [{"name": "c", "chain": ["relu", "lin1"]}], "squares": []})))
check("a composite is made of declared maps",
      any("does not declare" in p for p in broken(shape={"composites": [{"name": "c", "chain": ["lin1", "ghost"]}], "squares": []})))
check("a square's sides run between the same types",
      any("same types" in p for p in broken(shape={"composites": [], "squares": [{"law": "net_comp", "left": ["relu"], "right": ["lin1", "relu"]}]})))
check("a square is joined by a law of the form",
      any("must name" in p for p in broken(shape={"composites": [], "squares": [{"law": "nope", "left": ["net"], "right": ["net"]}]})))
check("a commutative framing must show its square",
      any("square" in p for p in broken(framing="commutative", shape={"composites": [{"name": "layers", "chain": ["lin1", "relu", "lin2"]}], "squares": []})))
check("a composite framing must show its chain", any("chain" in p for p in broken(shape={"composites": [], "squares": []})))
hi = json.loads(json.dumps(good)); hi["declarations"][0]["level"] = "higher"
check("a type marked higher must say what it needs", any("marked higher" in p for p in T.check_form(hi, SENT)))
hi["needs"] = ["higher-paths"]
check("higher paths need a law about paths between paths", any("paths between paths" in p for p in T.check_form(hi, SENT)))
hi["laws"].append({"name": "loop", "statement": "∀ (p q : x ≡ x) → p ≡ q", "about": ["Input"], "evidence": "T1"})
check("and a law with ≡ inside ≡ is one", not any("paths between" in p for p in T.check_form(hi, SENT)), T.check_form(hi, SENT))
check("univalence needs an equivalence in the form", any("equivalence" in p for p in broken(needs=["univalence"])))
claim = json.loads(json.dumps(good)); claim["declarations"][0]["level"] = "higher"; claim["needs"] = ["higher-paths"]; claim["framing"] = "hott"
down, notes = T.demote(claim)
check("a claim no law shows is taken back: the need dropped, the type a set",
      down["needs"] == [] and down["declarations"][0]["level"] == "set" and len(notes) == 3 and T.check_form(down, SENT) == [], notes)
check("and with nothing above set level, a HoTT framing goes to Lean", T.route(down)[0] == "lean", T.route(down))
r = T.resolve(good, SENT)
check("the sentences pointed at are written out beside their numbers",
      r["evidence"] == SENT["T2"] and r["laws"][0]["evidence"] == SENT["T1"] and r["laws"][0]["evidence_id"] == "T1")

print("\n-- each node to the checker its content needs")
check("ordinary mathematics goes to Lean", T.checker_for(good) == "lean")
check("a HoTT framing alone, every type a set, still goes to Lean", T.checker_for({**good, "framing": "hott"}) == "lean")
check("so does content that needs univalence, whatever its framing", T.checker_for({**good, "needs": ["univalence"]}) == "agda")
up = json.loads(json.dumps(good)); up["declarations"][0]["level"] = "higher"
check("and a type above set level, since Lean's equality is a proposition", T.route(up) == ("agda", "`Input` is above set level"), T.route(up))
check("and the route says why Lean is faithful", "set or a proposition" in T.route(good)[1])

print("\n-- each law its own declaration, quoting its own sentence")
named = [{"name": "relu-def"}, {"name": "net_comp"}]
check("every law of the form arrives under its own name", T.check_named(["relu_def", "net_comp"], named) == [])
check("a law left out of the translation is named", "`net_comp`" in " ".join(T.check_named(["relu_def"], named)))
check("Agda's signatures are read for names", T.agda_names("relu-def : Type\nrelu-def = Type\n  net-comp : A ≡ A") == ["relu-def", "net-comp"])
law = [{"statement": "s", "evidence": SENT["T1"]}, {"statement": "t", "evidence": SENT["T2"]}]
one = "/-- a.\n> " + SENT["T1"] + " -/\ntheorem a : True := trivial"
check("fewer quoted theorems than laws is refused", any("2 law(s)" in p for p in T.check_theorems(one, law, UNIT + TUTOR)))
same = one + "\n/-- b.\n> " + SENT["T1"] + " -/\ntheorem b : True := trivial"
check("two quoting one sentence that states one law are refused", any("same sentence" in p for p in T.check_theorems(same, law, UNIT + TUTOR)))
two = one + "\n/-- b.\n> " + SENT["T2"] + " -/\ntheorem b : True := trivial"
check("each law stated with its own sentence holds", T.check_theorems(two, law, UNIT + TUTOR) == [])
twice = [{"statement": "s", "evidence": SENT["T1"]}, {"statement": "t", "evidence": SENT["T1"]}]
check("a sentence that states two laws may be quoted by both", T.check_theorems(same, twice, UNIT + TUTOR) == [])
helper = "/-- A step on the way. -/\ntheorem helper : True := trivial\n" + two
check("a helper lemma with no quote is allowed", T.check_theorems(helper, law, UNIT + TUTOR) == [])
agda = "module _ (A : Type) where\n  -- a helper\n  h : A → A\n  h x = x\n\n  -- > " + SENT["T1"] + "\n  l1 : Type\n  l1 = A\n\n  postulate\n    -- > " + SENT["T2"] + "\n    l2 : A\n"
check("in Agda, a law's quote is the comment right above its signature",
      T.agda_quoted(agda) == [{"name": "l1", "quote": SENT["T1"]}, {"name": "l2", "quote": SENT["T2"]}], T.agda_quoted(agda))
check("and the same rules hold", T.check_quoted(T.agda_quoted(agda), law, UNIT + TUTOR) == [])
check("an Agda draft may not set pragmas", T.agda_lint("{-# TERMINATING #-}\nf : Type") != [])
check("or declare a module of its own", T.agda_lint("module Evil where") != [] and T.agda_lint("module _ (A : Type) where") == [])

print("\n-- each law settled: proved, true by definition, or admitted")
LEANC = """noncomputable def E (h : ℝ) : ℝ := 2 * h
def pFwd : ℝ := 1
/-- x. -/
theorem order : pFwd = 1 := rfl
/-- x. -/
theorem unfolds : E 1 = 2 := by unfold E; norm_num
/-- x. -/
theorem halving (h : ℝ) : E (h / 2) = E h / 2 := by
  unfold E
  ring
/-- x. -/
theorem uses_mathlib (h : ℝ) : E h = h * 2 := by simp [E, mul_comm]
/-- x. -/
theorem hard : E 0 = 0 := by sorry
"""
laws5 = [{"name": n} for n in ("order", "unfolds", "halving", "uses_mathlib", "hard", "gone")]
got = T.settled(LEANC, "lean", laws5)
check("a claim defined into existence is true by definition, not proved", got["order"] == "by definition", got)
check("so is a law whose proof only unfolds the draft's own definitions", got["unfolds"] == "by definition", got)
check("a proof with a step of its own is proved", got["halving"] == "proved" and got["uses_mathlib"] == "proved", got)
check("a sorry is admitted, and a law not stated is missing", got["hard"] == "admitted" and got["gone"] == "missing", got)
AGDAC = """open import Cubical.Data.Sigma

is-a-type : (A : Type) → A → A → Type
is-a-type A x y = x ≡ y

module _ {A : Type} where
  elements : (x y : A) → (p : x ≡ y) → Σ (x ≡ y) (λ q → q ≡ p)
  elements x y p = p , refl

  same : (x : A) → x ≡ x
  same x = refl

  postulate
    deep : (x : A) → x ≡ x
"""
got = T.settled(AGDAC, "agda", [{"name": n} for n in ("is-a-type", "elements", "same", "deep")])
check("in Agda, a law that is itself a type, or refl, is true by definition",
      got["is-a-type"] == "by definition" and got["same"] == "by definition", got)
check("a term that does some work is proved, a postulate admitted", got["elements"] == "proved" and got["deep"] == "admitted", got)

print("\n-- a recursion, recorded in the shape")
rec = json.loads(json.dumps(good))
rec["declarations"].append({"name": "dd", "kind": "function", "signature": "dd : ℕ → ℝ"})
rec["laws"] += [{"name": "dd0", "statement": "dd 0 ≡ 1", "about": ["dd"], "evidence": "T1"},
                {"name": "ddS", "statement": "∀ (k : ℕ) → dd (k + 1) ≡ 2 * dd k", "about": ["dd"], "evidence": "T1"}]
rec["shape"]["recursions"] = [{"of": "dd", "on": "k", "base": ["dd0"], "step": ["ddS"]}]
check("a recursion whose base and step are laws about it holds", T.check_form({**rec, "framing": "recursive"}, SENT) == [],
      T.check_form({**rec, "framing": "recursive"}, SENT))
bad = json.loads(json.dumps(rec)); bad["shape"]["recursions"] = [{"of": "dd", "on": "k", "base": ["dd0"], "step": ["dd0"]}]
check("a step must define a case from smaller ones", any("both sides" in p for p in T.check_form(bad, SENT)))
bad["shape"]["recursions"] = [{"of": "dd", "on": "k", "base": ["nope"], "step": ["ddS"]}]
check("its laws must be laws of the form", any("not a law" in p for p in T.check_form(bad, SENT)))
bad["shape"]["recursions"] = []
check("a recursive framing must show its recursion", any("recursion" in p for p in T.check_form({**bad, "framing": "recursive"}, SENT)))

print("\n-- extraction keeps to the words that were written")
doc = {"nodes": [{"title": "shallow net", "taught": "The network first applies a linear map to the input",
                  "book_quote": "A shallow network computes a weighted sum"},
                 {"title": "invented", "taught": "A network is a kind of magic box that learns.",
                  "book_quote": "A shallow network computes a weighted sum"}]}
p = T.check_extract(doc, UNIT, TUTOR)
check("words the tutor never wrote are refused", len(p) == 1 and "invented" in p[0], p)

print("\n-- structure: what is not stated as mathematics but has its shape")
st = {"title": "edges", "kind": "structure", "structure": "decision", "taught": "Think of each hidden unit as a line.", "book_quote": ""}
check("a structure only the tutor states needs no book sentence", T.check_extract({"nodes": [st]}, UNIT, TUTOR) == [], T.check_extract({"nodes": [st]}, UNIT, TUTOR))
check("its shape is one of four", any("structure" in p for p in T.check_extract({"nodes": [{**st, "structure": "vibe"}]}, UNIT, TUTOR)))
check("a node of mathematics still needs its book sentence", T.check_extract({"nodes": [{**st, "kind": "mathematics"}]}, UNIT, TUTOR) != [])
items = [{"what": "a", "why": "x"}, {"what": "b", "why": "y"}]
check("every set-aside item lands once", T.check_reconsider({"nodes": [{**st, "from": 1}], "still_not": [{"from": 2, "why": "z"}]}, items, UNIT, TUTOR) == [])
check("an item left out is named", any("[2]" in p for p in T.check_reconsider({"nodes": [{**st, "from": 1}], "still_not": []}, items, UNIT, TUTOR)))
check("an item set aside twice is named", any("more than once" in p for p in T.check_reconsider(
    {"nodes": [{**st, "from": 1}], "still_not": [{"from": 2, "why": "z"}, {"from": 2, "why": "w"}]}, items, UNIT, TUTOR)))
st2 = {**st, "title": "two", "taught": "That is all a shallow network is."}
check("a bundled item may give several nodes, and keep its rest set aside", T.check_reconsider(
    {"nodes": [{**st, "from": 1}, {**st2, "from": 1}], "still_not": [{"from": 1, "why": "the rest"}, {"from": 2, "why": "z"}]},
    items, UNIT, TUTOR) == [])
rep_laws = [{"name": "lowConf", "support": "reported", "evidence": SENT["T1"]}, {"name": "edge", "evidence": SENT["T2"]}]
LEANR = "/-- c.\n> " + SENT["T1"] + " -/\ndef lowConf : Prop := ∀ x : ℕ, x = x  \n/-- e.\n> " + SENT["T2"] + " -/\ntheorem edge : True := trivial\n"
check("a reported law is a proposition stated, quoted like a theorem", T.check_theorems(LEANR, rep_laws, UNIT + TUTOR) == [], T.check_theorems(LEANR, rep_laws, UNIT + TUTOR))
PROVED = LEANR.replace("def lowConf : Prop :=", "theorem lowConf :")
check("a reported law proved as a theorem is refused", any("never prove" in p for p in T.check_theorems(PROVED, rep_laws, UNIT + TUTOR)))
check("and it is marked as the book says, never proved", T.settled(LEANR, "lean", rep_laws) == {"lowConf": "the book says", "edge": "by definition"},
      T.settled(LEANR, "lean", rep_laws))
check("in Agda too", T.settled("lowConf : Type\nlowConf = ℕ\n", "agda", rep_laws[:1]) == {"lowConf": "the book says"})
sf = json.loads(json.dumps(good)); sf["structure"] = {"kind": "order", "law": "relu_def"}
check("a form's structure names one of its laws", T.check_form(sf, SENT) == [])
sf["structure"] = {"kind": "order", "law": "nope"}
check("or it is refused", any("structure" in p for p in T.check_form(sf, SENT)))

print("\n-- a whole sitting, scripted")
tmp = Path(tempfile.mkdtemp())
real = (claude_cli.complete, T.STATE, T.HOME, T.autoformal.unit_text, T.autoformal.FORMAL, T.autoformal.lean_check, T.agda_check, T.AGDA_EXE)
try:
    T.STATE, T.HOME = tmp / "state", tmp / "taught"
    T.autoformal.FORMAL = tmp / "formal"
    T.autoformal.lean_check = lambda source, offset, name: []
    T.agda_check = lambda source, offset, rel: []
    T.AGDA_EXE = Path(__file__)  # it exists; the check itself is scripted above
    sit = T.sitting_path("abook", "001-01", 1)
    sit.parent.mkdir(parents=True)
    sit.write_text(json.dumps({"turns": [{"role": "tutor", "text": TUTOR + " " + TUTOR}, {"role": "learner", "text": "ok"}]}), encoding="utf-8")
    book = tmp / "book.md"
    book.write_text('---\nbook: "abook"\n---\n\n# One\n\n' + UNIT + "\n", encoding="utf-8")
    T.autoformal.unit_text = lambda b, u: ({"id": u, "title": "Shallow networks"}, UNIT)

    def fake(message, system=None, system_local=None, model=None, **k):
        if system is T.EXTRACT:
            return {"text": json.dumps({"nodes": [doc["nodes"][0], {"title": "hott one", "taught": "That is all a shallow network is.",
                                                                     "book_quote": "weighted sum of activated linear functions"}],
                                        "not_math": [{"what": "think of it as a line", "why": "an analogy"}]}), "cost_usd": 0.01}
        if system is T.MATH:
            return {"text": json.dumps({"statement": "$f(x) = W_2\\,a(W_1 x)$", "plain": "The network applies a linear map, an activation and another linear map.",
                                        "symbols": [{"symbol": "W_1", "meaning": "first weights"}]}), "cost_usd": 0.01}
        if system is T.FORM:
            hott = message.startswith("## What the tutor taught\n\nThat is all")
            form = json.loads(json.dumps({**good, "also_fits": []}))
            if hott:  # a circle, say: a higher inductive type, above set level
                form.update(framing="hott", needs=["higher-inductive"])
                form["declarations"][0]["level"] = "higher"
            return {"text": json.dumps(form), "cost_usd": 0.01}
        if system is T.LEAN:
            lean = ("/-- ReLU.\n> %s -/\ntheorem relu_def : True := by sorry\n"
                    "/-- The composite.\n> %s -/\ntheorem net_comp : True := trivial\n") % (SENT["T1"], SENT["T2"])
            return {"text": "```lean\n" + lean + "```", "cost_usd": 0.02}
        if system is T.AGDA:
            agda = "-- > %s\nrelu-def : Type\nrelu-def = Type\n\n-- > %s\nnet-comp : Type\nnet-comp = Type\n" % (SENT["T1"], SENT["T2"])
            return {"text": "```agda\n" + agda + "```", "cost_usd": 0.02}
        raise AssertionError("unexpected step")

    claude_cli.complete = fake
    out = T.run(book, "001-01", 1, "sonnet", lean_model="sonnet", log=lambda m: None)
    rec = json.loads((T.HOME / "abook" / "001-01.json").read_text(encoding="utf-8"))
    nodes = rec["sittings"]["1"]["nodes"]
    check("each taught item is a node, in the tutor's words, with where they are", nodes[0]["taught"] == doc["nodes"][0]["taught"] and nodes[0]["taught_at"])
    check("what mathematics cannot state is kept apart, with why", rec["sittings"]["1"]["not_math"][0]["why"] == "an analogy")
    check("each node has its form, which holds", nodes[0]["categorical"]["holds"] and nodes[0]["categorical"]["declarations"])
    check("ordinary mathematics was checked in Lean, a proof admitted", nodes[0]["check"]["checker"] == "lean" and nodes[0]["check"]["status"] == "admitted", nodes[0]["check"])
    check("and its file is written under Formal/Taught", (tmp / "formal" / "Formal" / "Taught").exists())
    check("a HoTT node was checked in Agda", nodes[1]["check"]["checker"] == "agda" and nodes[1]["check"]["status"] == "checked", nodes[1]["check"])
    check("the run says what it cost and how each node fared", out["cost_usd"] > 0 and out["checked"] == {"lean admitted": 1, "agda checked": 1}, out)
    rec["sittings"]["2"] = {"nodes": [{"id": "S2-N1"}]}
    (T.HOME / "abook" / "001-01.json").write_text(json.dumps(rec), encoding="utf-8")
    T.run(book, "001-01", 1, "sonnet", lean_model=None, log=lambda m: None)
    rec = json.loads((T.HOME / "abook" / "001-01.json").read_text(encoding="utf-8"))
    check("extracting a sitting again replaces only what came from it", "2" in rec["sittings"] and len(rec["sittings"]["1"]["nodes"]) == 2)
    check("without a model for checking, nothing is checked", all("check" not in n for n in rec["sittings"]["1"]["nodes"]))
    before = json.loads((T.HOME / "abook" / "001-01.json").read_text(encoding="utf-8"))["sittings"]["1"]["nodes"]
    out = T.redo(book, "001-01", 1, ["S1-N2"], "sonnet", "sonnet", log=lambda m: None)
    after = json.loads((T.HOME / "abook" / "001-01.json").read_text(encoding="utf-8"))["sittings"]["1"]
    check("a redo checks only the nodes named", "check" in after["nodes"][1] and "check" not in after["nodes"][0], out)
    check("and leaves what was taught and its mathematics as they were",
          after["nodes"][1]["taught"] == before[1]["taught"] and after["nodes"][1]["math"] == before[1]["math"])
    check("the record says what was redone", after["redone"][-1]["nodes"] == ["S1-N2"])
    try:
        T.redo(book, "001-01", 1, ["S1-N9"], log=lambda m: None)
        check("a node that is not there is refused", False)
    except T.TaughtRefused as e:
        check("a node that is not there is refused, naming those that are", "S1-N1" in str(e), e)
    def fake_reconsider(message, system=None, system_local=None, model=None, **k):
        if system is T.RECONSIDER:
            return {"text": json.dumps({"nodes": [{"title": "pick by place", "kind": "structure", "structure": "decision",
                                                   "taught": "Think of each hidden unit as a line.", "book_quote": "", "from": 1}],
                                        "still_not": []}), "cost_usd": 0.01}
        return fake(message, system, system_local, model, **k)

    claude_cli.complete = fake_reconsider
    before = json.loads((T.HOME / "abook" / "001-01.json").read_text(encoding="utf-8"))["sittings"]["1"]
    out = T.reconsider(book, "001-01", 1, "sonnet", "sonnet", log=lambda m: None)
    after = json.loads((T.HOME / "abook" / "001-01.json").read_text(encoding="utf-8"))["sittings"]["1"]
    new = after["nodes"][-1]
    check("a set-aside item that passes the test becomes a structure node after the others",
          len(after["nodes"]) == len(before["nodes"]) + 1 and new["kind"] == "structure" and new["structure"] == "decision"
          and new["id"] == "S1-N3", out)
    check("it is taken through the three steps", new.get("math") and new["categorical"]["holds"] and new.get("check"))
    check("it says what it was set aside as", new["from_set_aside"]["why"] == "an analogy")
    check("and it is no longer set aside", after["not_math"] == [] and after["reconsidered"][-1]["kept"] == ["S1-N3"])
    check("the nodes kept before are untouched", after["nodes"][:2] == before["nodes"])
finally:
    claude_cli.complete, T.STATE, T.HOME, T.autoformal.unit_text, T.autoformal.FORMAL, T.autoformal.lean_check, T.agda_check, T.AGDA_EXE = real
    shutil.rmtree(tmp, ignore_errors=True)

print("\n-- a check's lesson, read as a sitting numbered from 100")
ctmp = Path(tempfile.mkdtemp())
saved_state = T.STATE
T.STATE = ctmp
try:
    f = ctmp / "src" / "frontier" / "001-01.json"
    f.parent.mkdir(parents=True)
    old = {"turns": [{"who": "tutor", "segment": 1, "text": "the first check's lesson"}]}
    f.write_text(json.dumps({"earlier": [old], "turns": [{"who": "tutor", "segment": 2, "text": "taught now"},
                                                         {"who": "you", "text": "my answer"}]}), encoding="utf-8")
    check("a unit's newest check is 100 plus its earlier ones", T.check_seq("src", "001-01") == 101)
    now = T.lesson("src", "001-01", 101)
    check("the newest check reads as tutor and learner turns",
          now == {"turns": [{"role": "tutor", "text": "taught now"}, {"role": "learner", "text": "my answer"}]}, now)
    check("an earlier check keeps its own number", T.tutor_text(T.lesson("src", "001-01", 100)) == "the first check's lesson")
    check("a number past the newest is no lesson", T.lesson("src", "001-01", 102) is None)
    check("a sitting below 100 that does not exist is none", T.lesson("src", "001-01", 1) is None)
finally:
    T.STATE = saved_state
    shutil.rmtree(ctmp, ignore_errors=True)

print("\n-- a whole unit: every sitting read as one, every segment accounted for, each idea judged")
import tempfile as _tf
import teach as _teach
_held = (T.unit_sittings, T.autoformal.unit_text, T.ask, T.with_retry, T.node_steps, T.HOME, T.book_slug, _teach.prompt)
_home = Path(_tf.mkdtemp())
_segs = [{"n": 1, "text": "Vectors are everywhere in physics and computing alike, so it pays to be precise."},
         {"n": 2, "text": "A vector in the plane is a pair of numbers, its coordinates, written as a column."},
         {"n": 3, "text": "To add two vectors, add their coordinates one by one, in order."}]
_tutor = "A vector here is a pair of numbers, its coordinates, written as a column. Adding vectors adds their coordinates one by one."
_calls = []


def _extract(message, system, system_local, model, check):
    _calls.append(("extract", message))
    if "## Already kept" in message:
        # Asked about segment 3 alone, after the first answer passed it by.
        return {"nodes": [{"title": "Vector addition", "taught": "Adding vectors adds their coordinates one by one.",
                           "book_quote": "To add two vectors, add their coordinates one by one, in order."}]}, [], 0.02, 1
    return {"nodes": [{"title": "Vector as coordinates", "segments": [2],
                       "taught": "A vector here is a pair of numbers, its coordinates, written as a column.",
                       "book_quote": "A vector in the plane is a pair of numbers, its coordinates, written as a column."},
                      {"title": "A worked example", "segments": [2],
                       "taught": "A vector here is a pair of numbers, its coordinates, written as a column.",
                       "book_quote": "A vector in the plane is a pair of numbers, its coordinates, written as a column."}],
            "skipped": [{"segment": 1, "why": "motivation"}]}, [], 0.03, 1


try:
    T.unit_sittings = lambda slug, unit: [{"turns": [{"role": "tutor", "text": _tutor[:80]}]},
                                          {"turns": [{"role": "tutor", "text": _tutor[80:] + " " + _tutor}]}]
    T.autoformal.unit_text = lambda book, unit: ({"id": unit, "title": "Vectors"}, "\n".join(s["text"] for s in _segs))
    _teach.prompt = lambda book, unit: {"plan": {"segments": _segs}}
    T.with_retry = _extract
    T.ask = lambda message, system, system_local, model: (_calls.append(("judge", message)) or (
        {"keep": "worked example" not in message, "why": "w"}, 0.01, ""))
    T.node_steps = lambda node, *a, **k: 0.05
    T.HOME = _home
    T.book_slug = lambda book_md: "x"
    out = T.run_unit(Path("x/book.md"), "001-01", "sonnet", "sonnet", log=lambda *_: None)
    entry = json.loads((_home / "x" / "001-01.json").read_text(encoding="utf-8"))["sittings"][str(T.UNIT_SEQ)]
    kinds = [k for k, _ in _calls]
    check("one extraction over the whole unit, its segments numbered, both sittings read as one",
          kinds[0] == "extract" and "===== Segment 3 =====" in _calls[0][1] and "Adding vectors adds" in _calls[0][1])
    check("a segment passed by silently is asked about alone", entry["asked_again"] == [3] and kinds[1] == "extract"
          and "===== Segment 3 =====" in _calls[1][1] and "===== Segment 2 =====" not in _calls[1][1], kinds)
    check("each idea is judged; one set aside is not kept", [j["keep"] for j in entry["judged"]] == [True, False, True], entry["judged"])
    check("kept ideas carry their segments, under the whole unit's entry",
          entry["whole_unit"] and entry["sittings_read"] == 2 and [n["segments"] for n in entry["nodes"]] == [[2], [3]]
          and [n["id"] for n in entry["nodes"]] == ["S0-N1", "S0-N2"], entry["nodes"])
    check("a skipped segment keeps its reason", entry["skipped"] == [{"segment": 1, "why": "motivation"}], entry["skipped"])
    check("the extractor is told every segment must be accounted for", "Every segment must be accounted for" in T.EXTRACT_UNIT
          and '"skipped"' in T.EXTRACT_UNIT and T.EXTRACT_UNIT_LOCAL == T.EXTRACT_UNIT)
finally:
    (T.unit_sittings, T.autoformal.unit_text, T.ask, T.with_retry, T.node_steps, T.HOME, T.book_slug, _teach.prompt) = _held

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
