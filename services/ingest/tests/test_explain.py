"""A finding explained, without a model: the record becomes material whose lines can be quoted;
the verdict is written by code from the record, never by the model; a sentence calling a claim
proved that Lean did not prove is taken out; tables are marked as illustrations; the explanation is
written beside the record and never replaced by an empty one."""

import json
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "pipeline"))

import explain as E  # noqa: E402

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


claim = {
    "kind": "duality", "title": "Code length reverses the order of probability",
    "other": "Real.logb monotonicity, with the order on (0,∞) reversed", "other_from": "mathlib",
    "mapping": "The map p ↦ codeLength p sends the order on probabilities to the opposite order on bits.",
    "assumptions": ["0 < p", "p ≤ q"], "preserves": ["order, reversed"],
    "why": "logb 2 is monotone on positive reals, and negation reverses an order.",
    "lean": "theorem codeLength_antitone {p q : ℝ} (hp : 0 < p) (hpq : p ≤ q) :\n    codeLength q ≤ codeLength p := by\n  linarith",
    "status": "proved", "errors": [], "problems": [], "rounds": 1,
    "obligation": {"types": {"corr": "Antitone codeLength"}, "earned": True, "why": "", "axioms": []},
    "claims": [{"name": "claim_zero", "type": "codeLength 1 = 0", "status": "proved"}],
}
run = {"title": "Code length as summed surprise", "input": "noncomputable def codeLength (p : ℝ) : ℝ := -Real.logb 2 p",
       "hypotheses": [claim]}

print("-- the record as material")
m = E.material(run, claim)
check("the structure's Lean is in it", "noncomputable def codeLength" in m)
check("the map, what it keeps and Lean's type are lines of it",
      all(x in m for x in ["The map: The map p", "Preserves: order, reversed", "Lean's type of corr: Antitone codeLength",
                           "A further claim, claim_zero: codeLength 1 = 0"]), m)

print("\n-- the verdict is code's, from the record")
v = E.verdict(claim)
check("proved and shown as its kind", v[0].startswith("Lean proves this claim") and "as a duality, as claimed" in v[1], v)
check("its further claims are counted", any("1 further claim" in x for x in v), v)
check("stated is never called proved", "admitted" in E.verdict(dict(claim, status="stated"))[0])
check("refused stays a conjecture", "refused" in E.verdict(dict(claim, status="refused"))[0])
check("an analogy is a likeness only", "likeness" in E.verdict(dict(claim, kind="analogy", status="analogy"))[0])
check("a proof of something else is said",
      "not a duality as claimed" in " ".join(E.verdict(dict(claim, obligation={"types": {}, "earned": False, "why": "its type is a plain map"}))))
check("the verdict scene holds corr's type", E.shown(claim) == "corr : Antitone codeLength")
check("without it, the claim's whole statement, not its proof",
      E.shown(dict(claim, obligation=None)) == "theorem codeLength_antitone {p q : ℝ} (hp : 0 < p) (hpq : p ≤ q) : codeLength q ≤ codeLength p",
      E.shown(dict(claim, obligation=None)))

print("\n-- a sentence beyond the verdict is taken out")
scenes = [{"id": "s1", "narration": ["Code length goes down as probability goes up.", "Lean proved this."],
           "visual": {"kind": "numbers", "columns": ["p"], "rows": [["0.5"]]}}]
problems: list = []
E.honest(scenes, "stated", problems)
check("the claim of proof is gone when only stated", scenes[0]["narration"] == ["Code length goes down as probability goes up."] and problems, scenes)
check("a table is an illustration", scenes[0]["visual"].get("illustration") is True)
scenes2 = [{"id": "s1", "narration": ["Lean proved this."], "visual": {"kind": "statement", "text": "x"}}]
E.honest(scenes2, "proved", [])
check("a proved claim may be called proved", scenes2[0]["narration"] == ["Lean proved this."])

print("\n-- a run, with the model's reply given")
reply = json.dumps({
    "title": "Likelier means shorter", "question": "Why does a likelier outcome get a shorter code?",
    "ideas": [{"id": "i1", "idea": "the map reverses order", "quotes": ["Preserves: order, reversed", "a line the record never had"]}],
    "scenes": [{"id": "s1", "beat": "hook", "title": "Two orders",
                "narration": ["A likely outcome costs few bits.", "This is established beyond doubt."],
                "visual": {"kind": "diagram", "nodes": [{"id": "p", "label": "p"}, {"id": "c", "label": "codeLength p"}],
                           "edges": [{"from": "p", "to": "c"}]},
                "ideas": ["i1"]}]})
with tempfile.TemporaryDirectory() as d:
    rec = Path(d) / "20261117-234815-test.json"
    rec.write_text(json.dumps(dict(run, hypotheses=[dict(claim, status="stated")])), encoding="utf-8")
    seen: dict = {}

    def fake(msg, **kw):
        seen.update(kw, msg=msg)
        return {"text": reply, "cost_usd": 0.05}

    real = E.claude_cli.complete
    E.claude_cli.complete = fake
    try:
        E.make(rec, 0, log=lambda s: None)
    finally:
        E.claude_cli.complete = real
    check("both briefs are passed", seen.get("system") == E.BRIEF and seen.get("system_local") == E.BRIEF_LOCAL)
    check("the record is what the model reads", "THE CLAIM: Code length reverses" in seen["msg"])
    path = E.explain_path(rec, 0)
    check("written beside the record", path.exists() and path.name == "20261117-234815-test.explain-0.json", path)
    kept = json.loads(path.read_text(encoding="utf-8"))
    check("a quote found in the record is kept, one not found is said",
          len(kept["ideas"][0]["quotes"]) == 1 and any("not found" in p for p in kept["problems"]), kept["ideas"])
    check("the model's 'established' is taken out of a stated claim",
          "This is established beyond doubt." not in kept["scenes"][0]["narration"], kept["scenes"][0])
    last = kept["scenes"][-1]
    check("the last scene is code's verdict", last["id"] == "verdict" and last["by_code"] and "admitted" in last["narration"][0], last)
    check("it records what it explains", kept["claim"] == 0 and kept["status"] == "stated" and kept["cost_usd"] == 0.05)

    E.claude_cli.complete = lambda msg, **kw: {"text": "no json here", "cost_usd": 0}
    try:
        E.make(rec, 0, log=lambda s: None)
        check("an unreadable reply stops the run", False)
    except SystemExit:
        check("an unreadable reply stops the run", True)
    finally:
        E.claude_cli.complete = real
    check("and the explanation made before is untouched",
          json.loads(path.read_text(encoding="utf-8"))["title"] == "Likelier means shorter")
    try:
        E.make(rec, 5, log=lambda s: None)
        check("a claim the run does not have is refused", False)
    except SystemExit:
        check("a claim the run does not have is refused", True)

print("-- the claim in Manim")
import explainlab  # noqa: E402
with tempfile.TemporaryDirectory() as d:
    rec = Path(d) / "20261117-234815-test.json"
    rec.write_text(json.dumps(dict(run, hypotheses=[dict(claim, status="stated")])), encoding="utf-8")
    asked: dict = {}

    def fake_explain(piece, variant, model, log=None, media=None):
        asked.update(variant=variant, text=piece["text"], media=media)
        return {"title": "T", "question": "Q", "cost_usd": 1.2, "problems": [],
                "scenes": [{"title": "s", "narration": ["One."], "video": "Beat01-voiced.mp4"}]}

    real = explainlab.explain
    explainlab.explain = fake_explain
    try:
        E.make_manim(rec, 0, "sonnet", log=lambda s: None)
    finally:
        explainlab.explain = real
    kept = json.loads(E.explain_path(rec, 0).read_text(encoding="utf-8"))
    check("told as manim-voice, ending on what Lean decided, written by code",
          asked["variant"] == "manim-voice" and "WHAT LEAN DECIDED" in asked["text"] and kept["verdict"] == E.verdict(dict(claim, status="stated")))
    check("kept as a Manim explanation, its media beside the record",
          kept["medium"] == "manim" and kept["media"] == "20261117-234815-test.explain-0-media" and Path(asked["media"]).name == kept["media"]
          and kept["claim_title"] == claim["title"] and kept["kind"] == claim["kind"], kept)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
