"""Workflows run as named versions with every step recorded; the sandbox scores them against a key.

No model is called: `claude_cli.complete` is replaced by a fake. The set is a small one written
here, never the keyed sets in `sandbox/sets/`.
"""
import json
import shutil
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import claude_cli  # noqa: E402
import local_llm  # noqa: E402
import sandbox as S  # noqa: E402
from sandbox_tasks import segment as SEG  # noqa: E402
import teachable  # noqa: E402
import workflow  # noqa: E402

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok  ", label)
    else:
        fails += 1
        print("  FAIL", label, extra)


replies: list = []
seen: list = []


def fake(message, system=None, model=None, cwd=None, timeout=900, on_text=None, system_local=None, local=None):
    seen.append({"system": system, "system_local": system_local, "local": local, "model": model})
    r = replies.pop(0)
    if isinstance(r, Exception):
        raise r
    return {"text": r, "cost_usd": 0.0, "model": "local:test", "output_tokens": 5}


real_complete, real_ready = claude_cli.complete, local_llm.ready
claude_cli.complete = fake
local_llm.ready = lambda opener=None, model="local": None
tmp = Path(tempfile.mkdtemp())
real_sets, real_runs = S.SETS, S.RUNS
S.SETS, S.RUNS = tmp / "sets", tmp / "runs"
try:
    print("-- a workflow is a named version, and its steps are recorded")
    flows = workflow.versions("segment")
    check("segmentation has v1", "v1" in flows, list(flows))
    check("and v1 is the one in use", workflow.active("segment") == "v1")
    replies[:] = ['{"boundaries": [{"after_sentence": 3}]}']
    out, trace = workflow.run("segment", {"prompt": "x", "count": 6}, "local")
    check("its answer is the cuts", out == {"cuts": [3], "problems": []}, out)
    check("the trace names the workflow", trace["workflow"] == "segment@v1")
    check("and every step: ask, then check", [s["step"] for s in trace["steps"]] == ["ask", "check answer"], trace["steps"])
    check("the model step keeps the reply", "after_sentence" in trace["steps"][0]["reply"])
    check("v1 asks with the local brief", seen[-1]["system_local"] == teachable.BRIEF_LOCAL)

    print("\n-- a refused answer gets one second chance, kept only if better")
    replies[:] = ['{"boundaries": [{"after_sentence": 9}]}', '{"boundaries": [{"after_sentence": 2}]}']
    out, trace = workflow.run("segment", {"prompt": "x", "count": 6}, "local")
    check("the second answer was kept", out["cuts"] == [2], out)
    check("and the trace says so", trace["steps"][-1] == {"step": "choose", "kind": "code", "ok": True, "kept": "second answer"},
          trace["steps"][-1])
    replies[:] = ["not json", "still not json"]
    out, trace = workflow.run("segment", {"prompt": "x", "count": 6}, "local")
    check("two bad answers give no cuts, with the problem", out["cuts"] is None and out["problems"], out)
    replies[:] = [claude_cli.ClaudeError("offline")]
    out, trace = workflow.run("segment", {"prompt": "x", "count": 6}, "local")
    check("a model that cannot be reached fails the run, recorded", "failed" in out and not trace["steps"][-1]["ok"], trace)
    try:
        workflow.run("segment", {"prompt": "x", "count": 6}, "local", "v999")
        check("an unknown version is refused", False)
    except KeyError:
        check("an unknown version is refused", True)

    print("\n-- the app's segmentation goes through it for the local model only")
    replies[:] = ['{"boundaries": []}']
    a = teachable.ask_cuts("x", 4, "local")
    check("local: through the workflow", a["workflow"] == "segment@v1" and a["trace"])
    replies[:] = ['{"boundaries": [{"after_sentence": 1}]}']
    a = teachable.ask_cuts("x", 4, "haiku")
    check("Claude: asked directly", a["workflow"] is None and a["cuts"] == [1], a)

    print("\n-- scoring against a key")
    text = "\n\n".join("Sentence number %d is here." % i for i in range(1, 21))
    item = {"id": "B/001-01", "book": "B", "unit": "001-01", "title": "T", "chapter": 1, "chapter_title": "C",
            "words": 100, "first_line": 1, "text": text, "key": {"must": [5, 12], "may": [16]}}
    sents = SEG.numbered(item)
    check("the item has its sentences", len(sents) == 20, len(sents))
    perfect = SEG.score(item, [5, 12], sents)
    check("the key's own musts score 1", perfect["f1"] == 1.0 and perfect["recall"] == 1.0, perfect)
    near = SEG.score(item, [6, 11, 16], sents)
    check("a cut within the tolerance counts, and a may is allowed", near["recall"] == 1.0 and near["precision"] == 1.0, near)
    off = SEG.score(item, [5, 9], sents)
    check("a cut where the key has nothing costs precision", off["precision"] == 0.5 and off["recall"] == 0.5, off)
    check("a missing answer scores zero", SEG.score(item, None, sents) == {"usable": False, "f1": 0.0, "recall": 0.0, "precision": 0.0})
    check("each cut finds one must, not two", SEG._match([5], [4, 6], 2) == 1)
    one = SEG.score(item, [], sents)
    check("no cuts finds no musts", one["recall"] == 0.0 and one["segments"] == 1, one)

    print("\n-- partition is scored exactly, and inventing chapters is the failure")
    from sandbox_tasks import partition as PA, tutor as TU
    part = {"key": {"divisions": [0, 5, 9]}}
    check("finding every chapter scores 1", PA.score(part, [0, 5, 9])["f1"] == 1.0)
    half = PA.score(part, [0, 5, 7])
    check("a wrong heading costs precision, a missed one recall",
          half["invented"] == 1 and half["missed"] == 1 and abs(half["f1"] - 2 / 3) < 0.01, half)
    none = {"key": {"divisions": []}}
    check("a chapter holding none, and none named, scores 1", PA.score(none, [])["f1"] == 1.0)
    check("naming any there scores 0", PA.score(none, [3])["f1"] == 0.0)
    check("no answer is unusable", PA.score(part, None)["usable"] is False)
    labelled = {"key": {"divisions": []}, "at_start": [0, 1]}
    check("a heading where the chapter starts changes no cut, so naming it costs nothing",
          PA.score(labelled, [0])["f1"] == 1.0 and PA.score(labelled, [0, 4])["invented"] == 1)

    print("\n-- a tutor's turn: checks, tools, and a judge")
    real_drawable, real_judge, real_audit = TU.drawable, TU.judge, TU.sitting.audit
    TU.drawable = lambda specs: [{"ok": "bad" not in s, "kind": "plot", "reason": "uses zz"} for s in specs]
    TU.judge = lambda titem, text: {"model": "judge", "cost_usd": 0.01, "verdicts": {
        k: {"ok": k != "pitched", "why": "w"} for k in TU.JUDGE_KEYS}}
    TU.sitting.audit = lambda text, p, inter, ladder, cid, due: {"checks": {"open_prose": True, "escape_line": False,
                                                                             "worked_numbers": None}, "words": 120, "questions": 1}
    try:
        lesson = "![Figure 1](<B/fig1.jpg>)\nThis sitting teaches segments 1 to 1."
        titem = {"plan": {"segments": [{"n": 1, "text": "s"}], "beats": [{"n": 1}], "knobs": {}}, "lesson": lesson, "key": {"figure": "expected"}}
        turn = "Look:\n```viz\n{good}\n```\n![Figure 1](<B/fig1.jpg>)\nWhat do you see?"
        sc = TU.score(titem, turn)
        check("a check that does not apply is not counted", sc["checks"] == 0.5, sc)
        check("an expected figure, drawn, and a listed embed score full tools", sc["tools"] == 1.0, sc)
        check("the judge's verdicts give its share", sc["judge"] == 0.75, sc)
        check("overall is the mean of the three", sc["overall"] == round((0.5 + 1.0 + 0.75) / 3, 3), sc)
        check("the judge's cost is kept with the piece", sc["judge_cost_usd"] == 0.01)
        drew_none = TU.score({**titem, "key": {"figure": "expected"}}, "No figure here. What do you see?")
        check("an expected figure not drawn scores no tools", drew_none["tools"] == 0.0, drew_none)
        unwanted = TU.score({**titem, "key": {"figure": "none"}}, turn)
        check("a figure where none is wanted scores no tools", unwanted["tools"] < 1.0, unwanted)
        broken = TU.score({**titem, "key": {"figure": "optional"}}, "```viz\n{bad}\n```\n![x](<B/made-up.jpg>) ok?")
        check("an undrawable figure and an invented embed both cost", broken["tools"] == 0.0 and broken["bad_embeds"], broken)
        TU.judge = lambda titem, text: {"model": "judge", "cost_usd": 0.01, "verdicts": {
            k: {"ok": k not in ("pitched", "direct"), "why": "w"} for k in TU.JUDGE_KEYS + TU.EXTRA_KEYS}}
        sd = TU.score(titem, turn)
        check("whether it gets to the point is its own metric, outside the judge's share",
              sd["direct"] == 0.0 and sd["judge"] == 0.75 and sd["overall"] == sc["overall"], sd)
    finally:
        TU.drawable, TU.judge, TU.sitting.audit = real_drawable, real_judge, real_audit

    print("\n-- the tutor's opening: v1 asks with the brief as it is")
    import workflow
    asked_v1 = []
    real_ask = workflow.Trace.ask
    workflow.Trace.ask = lambda self, name, message, system, **kw: (asked_v1.append(system) or {"text": "A turn.", "ms": 1})
    try:
        res_v1, _ = workflow.run("tutor", {"message": "lesson", "system": "THE BRIEF"}, "sonnet", "v1")
    finally:
        workflow.Trace.ask = real_ask
    check("v1 asks with the brief as it is", asked_v1 == ["THE BRIEF"] and res_v1["text"] == "A turn.", asked_v1)
    old_knobs = {k: v for k, v in TU.teach.settings().items() if k != "questions"}
    old_brief, _ = TU._briefs({"plan": {"knobs": old_knobs}})
    check("a piece frozen before a knob existed is briefed with that knob's default", old_brief == TU._briefs({"plan": {"knobs": TU.teach.settings()}})[0])

    print("\n-- one medium, crux first: tutor@v5 and v6")
    import hybrid
    lesson = ("Plan.\n===== Segment 1 of 2 (10 words) =====\nA matrix records where the basis vectors land.\n"
              "===== Segment 2 of 2 (8 words) =====\nThe determinant is how areas scale.\n")
    good = {"crux": "A matrix records where the basis vectors land.", "rests_on": ["A matrix records where the basis vectors land."],
            "needs": [], "picture": "a plane", "ladder": [{"layer": "crux", "segments": [1]}, {"layer": "area", "segments": [2]}]}
    check("a crux whose quote is found and whose layers place every segment is used", hybrid.check_crux(good, lesson, 2) == [])
    bad = dict(good, rests_on=["A matrix is a spreadsheet."], ladder=[{"layer": "crux", "segments": [1, 1]}])
    bp = hybrid.check_crux(bad, lesson, 2)
    check("an invented quote, a missing segment and a segment placed twice are each named",
          any("not in the lesson" in x for x in bp) and any("not in any layer: 2" in x for x in bp) and any("more than one layer: 1" in x for x in bp), bp)
    check("the segments are counted from the lesson's own headers", hybrid.lesson_segments(lesson) == 2)
    ok_draw = lambda specs: [{"ok": True} for _ in specs]
    check("a plain turn passes", hybrid.check_turn("A matrix records where the basis vectors land. Say it back?", ok_draw) == [])
    lint = hybrid.check_turn("Let's dive in. " + "word " * 400 + "\n```viz\n{}\n```", lambda specs: [{"ok": False, "reason": "bad"}])
    check("filler, length and an undrawable picture are each named",
          any("filler" in x for x in lint) and any("words" in x for x in lint) and any("will not draw" in x for x in lint), lint)
    check("a sentence said twice is caught",
          any("said twice" in x for x in hybrid.filler("The basis vectors land on new columns here. The basis vectors land on new columns here.")))
    check("no source seen is said so", hybrid.seen_brief("no-such-source").startswith("Nothing yet"))

    real_ask, real_draw = workflow.Trace.ask, TU.drawable
    hreplies = iter([json.dumps(good), "A transformation is a function. A matrix records where the basis vectors land. Say it back?"])
    asked5 = []
    workflow.Trace.ask = lambda self, name, message, system, **kw: (asked5.append((name, system)) or {"text": next(hreplies)})
    TU.drawable = ok_draw
    try:
        out5, _ = workflow.run("tutor", {"message": lesson, "system": "BRIEF", "twin": "claude"}, "sonnet", "v5")
    finally:
        workflow.Trace.ask, TU.drawable = real_ask, real_draw
    check("v6: a turn opening with a label is refused; one opening with the crux passes",
          any("opens with a label" in x for x in hybrid.check_turn("**Crux:** a matrix records where the basis vectors land.", ok_draw, labels=True))
          and any("opens with a label" in x for x in hybrid.check_turn("Two terms first. A gradient is a slope.", ok_draw, labels=True))
          and hybrid.check_turn("A matrix, a grid of numbers, records where the basis vectors land.", ok_draw, labels=True) == [])
    check("read straight through, an opening's say-back is taken out and nothing else changes",
          hybrid.SAY_BACK in hybrid.RULES_GLOSS and hybrid.SAY_BACK not in hybrid.without_questions(hybrid.RULES_GLOSS)
          and hybrid.without_questions(hybrid.RULES_GLOSS).replace(hybrid.NO_SAY_BACK, hybrid.SAY_BACK) == hybrid.RULES_GLOSS)
    check("v5 is not held to the label rule", hybrid.check_turn("**Crux:** a matrix records where the basis vectors land.", ok_draw) == [])
    check("the earlier units of a source that cannot be read are empty, not an error", hybrid.earlier_units("no-such-book/001-01") == "")
    check("v5 asks with the term-first rules, and keeps v3's checks", any(n == "turn" and hybrid.RULES_TERM in sysm for n, sysm in asked5)
          and out5["text"].startswith("A transformation is a function"), [n for n, _ in asked5])

    print("\n-- a named workflow runs on Claude too")
    import sandbox as SB
    seen_versions = []
    real_run, real_score, real_load = TU.run, TU.score, SB.load_set
    TU.run = lambda item, model, version: (seen_versions.append(version) or {"answer": "t", "problems": [], "cost_usd": 0, "trace": None})
    TU.score = lambda item, answer: {"usable": True, "overall": 1.0}
    SB.load_set = lambda name: {"name": name, "task": "tutor", "items": [{"id": "x/001-01", "title": "T"}]}
    real_runs_dir = SB.RUNS
    SB.RUNS = tmp / "vruns"
    try:
        r3 = SB.run("any", "sonnet", "v5", log=lambda *_: None)
        try:
            SB.run("any", "sonnet", "v9", log=lambda *_: None)
            refused = False
        except SystemExit:
            refused = True
    finally:
        TU.run, TU.score, SB.load_set, SB.RUNS = real_run, real_score, real_load, real_runs_dir
    check("v5 reaches the task on Claude, and the run names it", seen_versions == ["v5"] and r3["workflow"] == "tutor@v5", (seen_versions, r3.get("workflow")))
    check("a workflow that does not exist is refused, not run as the default", refused)
    viz = TU.drawable(['{"kind":"plot","title":"t","x":[-1,1],"curves":[{"f":"k*x"}],"params":[{"name":"k","from":0,"to":2,"value":1}]}',
                       '{"kind":"plot","x":[0,1],"curves":[{"f":"zz*x"}]}'])
    check("the app's own check draws a sound figure and refuses an undeclared name",
          viz[0]["ok"] is True and viz[1]["ok"] is False and "zz" in viz[1]["reason"], viz)

    print("\n-- a run writes only inside the sandbox")
    (tmp / "sets").mkdir()
    (tmp / "sets" / "tiny.json").write_text(json.dumps({"name": "tiny", "task": "segment", "items": [item]}), encoding="utf-8")
    replies[:] = ['{"boundaries": [{"after_sentence": 5}, {"after_sentence": 12}]}']
    run = S.run("tiny", "local", log=lambda *_: None)
    check("it is scored", run["summary"]["f1"] == 1.0 and run["summary"]["usable"] == 1, run["summary"])
    check("it names the workflow", run["workflow"] == "segment@v1")
    check("it is written to the runs folder", (tmp / "runs" / ("%s.json" % run["id"])).exists())
    listed = S.listing()
    check("and listed", listed["runs"][0]["id"] == run["id"] and listed["sets"][0]["keyed"] == 1, listed["sets"])
    (tmp / "runs" / "probe-x.json").write_text(json.dumps({"id": "probe-x", "summary": {"items": 1}, "items": [{"id": "a", "answers": []}]}), encoding="utf-8")
    check("a probe's samples are not listed as a run", all(r["id"] != "probe-x" for r in S.listing()["runs"]))
    local_llm.ready = lambda opener=None, model="local": "Ollama is not running"
    try:
        S.run("tiny", "local", log=lambda *_: None)
        check("a run without the local model is not started", False)
    except SystemExit:
        check("a run without the local model is not started", True)
finally:
    claude_cli.complete, local_llm.ready = real_complete, real_ready
    S.SETS, S.RUNS = real_sets, real_runs
    shutil.rmtree(tmp, ignore_errors=True)

print("\n-- form: a node's laws, shape and route against its key")
from sandbox_tasks import form as FORMT  # noqa: E402
fkey = {"laws": {"must": [["B1", "T4"], ["B3"]], "may": ["T9"]}, "defines": ["B1"], "shape": ["square"], "checker": "lean"}
fitem = {"id": "x/001-01/1/S1-N1", "key": fkey}
fform = {"holds": True, "checker": "lean", "laws": [{"evidence_id": "T4"}, {"evidence_id": "T9"}],
         "shape": {"composites": [], "squares": [{"law": "l"}], "recursions": []}}
sc = FORMT.score(fitem, fform)
check("a law in either sentence of a group finds it; a may is not counted wrong",
      sc["recall"] == 0.5 and sc["precision"] == 1.0 and sc["missed"] == 1 and sc["invented"] == 0, sc)
check("shape and route are compared exactly", sc["shape"] == 1.0 and sc["route"] == 1.0)
sided = {**fform, "shape": {"composites": [{"name": "l", "chain": ["f", "g"]}], "squares": [{"law": "l", "left": ["f", "g"], "right": ["h"]}]}}
check("a composite that is a square's side is part of the square", FORMT.shapes(sided) == {"square"}, FORMT.shapes(sided))
check("the score is the mean of laws F1, shape and route", abs(sc["score"] - (sc["f1"] + 2) / 3) < 0.002, sc)
wrong = {**fform, "checker": "agda", "laws": fform["laws"] + [{"evidence_id": "B40"}], "shape": {"composites": [{"name": "c"}]}}
sc2 = FORMT.score(fitem, wrong)
check("a law resting on a sentence the key does not allow is invented", sc2["invented"] == 1 and sc2["precision"] < 1, sc2)
check("the wrong shape or checker scores nothing for it", sc2["shape"] == 0.0 and sc2["route"] == 0.0)
check("a form that does not hold is unusable", FORMT.score(fitem, {"holds": False})["usable"] is False)

print("\n-- discover: a blind structure, scored by what Lean checked")
from sandbox_tasks import discover as DISC  # noqa: E402
ditem = DISC.freeze("blind3/dials", None)
check("a blind item freezes with its Lean and its key", ditem["id"] == "blind3/dials" and "dials" in ditem["lean"] and ditem["key"]["expect"])
check("a key already written is kept over the same Lean",
      DISC.freeze("blind3/dials", {**ditem, "key": {"expect": "mine"}})["key"]["expect"] == "mine")
found = {"hypotheses": [{"title": "CRT", "status": "proved", "claims": [],
                         "obligation": {"earned": True, "restatement": False, "types": {"corr": "ZMod (m * n) ≃+* ZMod m × ZMod n"}}}]}
sc = DISC.score(ditem, found)
check("a proved correspondence naming the partner is found", sc["result"] == "hit" and sc["score"] == 1.0 and sc["hit"] == 1.0, sc)
check("no answer is unusable", DISC.score(ditem, None)["usable"] is False)
check("a task with no local workflow is listed with none active", S.listing()["workflows"]["discover"]["active"] is None)

print("\n-- frontier: a check before teaching, and a turn at the first segment missed")
from sandbox_tasks import frontier as FRT  # noqa: E402
fsegs = [{"n": 1, "words": 40, "text": "A vector is an arrow that starts at the origin of the plane."},
         {"n": 2, "words": 50, "text": "The span of two vectors is every combination of them you can reach."}]


def fake_frontier(message, system=None, model=None, cwd=None, timeout=900, on_text=None, system_local=None, local=None):
    if "short check a learner takes" in (system or ""):
        if "still need a question" not in message:
            return {"text": json.dumps({"questions": [
                {"segment": 1, "question": "What is a vector here?", "answer": "An arrow from the origin.",
                 "quote": "an arrow that starts at the origin"},
                {"segment": 2, "question": "What is a span?", "answer": "All combinations.", "quote": "not in the text at all, invented"}]})}
        return {"text": json.dumps({"questions": [{"segment": 2, "question": "What is a span?", "answer": "All combinations.",
                                                   "quote": "every combination of them you can reach"}]})}
    if "You mark" in (system or ""):
        return {"text": json.dumps({"marks": [{"id": 1, "right": True, "why": "says arrow from origin"}]})}
    if "middle of a lesson" in (system or ""):
        return {"text": ("NEXT:" if "NEXT SEGMENT:\n" in message else "LAST:") + message.split("THE LEARNER ANSWERED:\n")[1][:12]}
    return {"text": "You already know what a vector is. The span is every combination you can reach. What is the span of one vector?"}


real_complete = claude_cli.complete
claude_cli.complete = fake_frontier
try:
    out, tr = workflow.run("frontier", {"title": "Vectors", "segments": fsegs}, "haiku", "v1")
    check("a question whose quote is not in its segment is asked again", [q["segment"] for q in out["questions"]] == [1, 2]
          and any(st["step"] == "check again" for st in tr["steps"]), out)
    out2, tr2 = workflow.run("frontier", {"title": "Vectors", "segments": fsegs, "questions": out["questions"],
                                          "answers": {1: "an arrow from the origin", 2: "I don't know"}}, "haiku", "v1")
    check("a blank answer is wrong without asking a model, a right one makes its segment known",
          out2["known"] == [1] and out2["frontier"] == 2 and sum(1 for st in tr2["steps"] if st["step"] == "mark") == 1, out2)
    out3, _ = workflow.run("frontier", {"title": "Vectors", "taught": fsegs[0], "turn": "What is a vector?",
                                        "said": "an arrow, I think", "next": fsegs[1]}, "haiku", "v1")
    out4, _ = workflow.run("frontier", {"title": "Vectors", "taught": fsegs[1], "turn": "What is a span?",
                                        "said": "every combination", "next": None}, "haiku", "v1")
    check("a reply is answered with the next missed segment, or the unit closed when none is left",
          out3["text"] == "NEXT:an arrow, I" and out4["text"].startswith("LAST:every"), (out3, out4))
finally:
    claude_cli.complete = real_complete
fitem2 = {"id": "x/1", "title": "Vectors", "segments": fsegs}
fans = {"questions": out["questions"], "learner_knows": [1], "known": [1], "frontier": 2, "text": out2["text"]}
sc = FRT.score(fitem2, fans)
check("a right diagnosis and a short turn that asks score full marks", sc["overall"] == 1.0 and sc["spared_words"] == 40, sc)
sc = FRT.score(fitem2, {**fans, "known": [1, 2], "frontier": None})
check("a segment wrongly found known is counted and lowers the diagnosis", sc["false_known"] == [2] and sc["diagnosis"] == 0.5, sc)
check("a closing task counts as asking", FRT.asks("Some teaching.\n\nExplain in your own words why the span is a plane."))
check("a turn that only tells does not", not FRT.asks("Some teaching.\n\nThe span is a plane."))

import frontier as FCLI  # noqa: E402
ftmp = Path(tempfile.mkdtemp())
saved_fl = (FCLI.STATE, FCLI._unit, FCLI._run, FCLI.teach.book_slug)
FCLI.STATE, FCLI.teach.book_slug = ftmp, (lambda _b: "src")
FCLI._unit = lambda _b, _u: ("Vectors", fsegs)
made = iter(["first", "second", "third"])
FCLI._run = lambda inp, model, draft=None: ({"questions": [{"id": 1, "segment": 1, "question": next(made), "answer": "a"}], "unasked": []},
                                {"model": "fake", "cost_usd": 0})
try:
    FCLI.check(Path("x/book.md"), "001-01", "fake")
    FCLI.save(Path("x/book.md"), "001-01", {**FCLI.load(Path("x/book.md"), "001-01"), "answers": {"1": "mine"}})
    check("a check is kept until asked again", FCLI.check(Path("x/book.md"), "001-01", "fake")["questions"][0]["question"] == "first")
    FCLI.check(Path("x/book.md"), "001-01", "fake", again=True)
    rec = FCLI.check(Path("x/book.md"), "001-01", "fake", again=True)
    check("a new check keeps every earlier one, answers and all, oldest first",
          rec["questions"][0]["question"] == "third" and [e["questions"][0]["question"] for e in rec["earlier"]] == ["first", "second"]
          and rec["earlier"][0]["answers"] == {"1": "mine"} and "earlier" not in rec["earlier"][1], rec)
    # Known in full: the harder question waits for its answer, and that answer closes the unit.
    FCLI.save(Path("x/book.md"), "001-01", {**rec, "known": [1, 2], "missed": [], "done": True,
                                           "turns": [{"who": "tutor", "segment": None, "text": "Harder: why?"}]})
    check("a unit known in full stays open for its harder question", FCLI.load(Path("x/book.md"), "001-01")["done"] is False)
    seen = {}
    FCLI._run = lambda inp, model, draft=None: (seen.update(inp) or {"text": "Right, and that is the unit."}, {"model": "fake", "cost_usd": 0})
    rec = FCLI.reply(Path("x/book.md"), "001-01", "fake", "because of the span")
    check("its answer is replied to against the whole unit, and the unit closes",
          rec["done"] is True and seen["next"] is None and "arrow" in seen["taught"]["text"] and "span" in seen["taught"]["text"]
          and [t["who"] for t in rec["turns"]] == ["tutor", "you", "tutor"], rec)
finally:
    FCLI.STATE, FCLI._unit, FCLI._run, FCLI.teach.book_slug = saved_fl
    shutil.rmtree(ftmp, ignore_errors=True)

# A turn on the local model streams into a draft the page reads; the draft is gone when it ends.
dtmp = Path(tempfile.mkdtemp())
draft = dtmp / "frontier" / "001-01.draft.txt"
seen_draft = []


def fake_stream(message, system=None, model=None, cwd=None, timeout=900, on_text=None, system_local=None, local=None):
    if on_text:
        on_text("half a turn")
        seen_draft.append(draft.read_text(encoding="utf-8") if draft.exists() else None)
    return {"text": "a whole turn"}


real_complete = claude_cli.complete
claude_cli.complete = fake_stream
try:
    out, _ = FCLI._run({"title": "Vectors", "taught": fsegs[0], "turn": "What is a vector?", "said": "an arrow", "next": None},
                       "local", draft)
    check("a turn on the local model is readable while it is written, and its draft is gone after",
          seen_draft == ["half a turn"] and not draft.exists() and out["text"] == "a whole turn", (seen_draft, draft.exists()))
    seen_draft.clear()
    FCLI._run({"title": "Vectors", "taught": fsegs[0], "turn": "What is a vector?", "said": "an arrow", "next": None}, "haiku", draft)
    check("a model that does not stream writes no draft", seen_draft == [] and not draft.exists(), seen_draft)
finally:
    claude_cli.complete = real_complete
    shutil.rmtree(dtmp, ignore_errors=True)

# One switch for what is in use: the ordinary opening and the crux-first one, both in active.json.
import json as _json  # noqa: E402

import workflow as _wf  # noqa: E402

_names = _json.loads(_wf.ACTIVE.read_text(encoding="utf-8"))
check("active.json names the crux-first tutor", _names.get("tutor.crux") in _wf.versions("tutor"), _names)
check("active('tutor', 'crux') reads it", _wf.active("tutor", "crux") == _names["tutor.crux"])
check("active('tutor') is still the ordinary opening", _wf.active("tutor") == _names["tutor"])
check("a mode the file does not name falls back to the task's", _wf.active("tutor", "nowhere") == _names["tutor"])

# A candidate's own copy of the app runs over the same sets, into the same runs.
import subprocess as _sp  # noqa: E402

_got = _sp.run([sys.executable, "-c", "import sandbox; print(sandbox.SETS); print(sandbox.RUNS)"],
               cwd=str(Path(__file__).resolve().parents[1] / "pipeline"), capture_output=True, text=True,
               env={**os.environ, "KE_SANDBOX_SETS": "X:/sets", "KE_SANDBOX_RUNS": "X:/runs"}).stdout.split()
check("KE_SANDBOX_SETS and KE_SANDBOX_RUNS point the Sandbox elsewhere", [Path(x) for x in _got] == [Path("X:/sets"), Path("X:/runs")], _got)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
