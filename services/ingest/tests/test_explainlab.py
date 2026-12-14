"""The visual mode's laboratory, without a model, a browser or Manim: the quiz keeps only questions a
sentence of the unit settles; the critic's repair keeps a scene only when its new visual passes the
story's own checks; Manim's code is read from the reply and its render errors go back to the coder;
a frame the critic fails is repaired and looked at again; the judge scores the quiz from what it was
shown, and the sandbox task reads its pieces from a library source or a repository's plan."""

import json
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "pipeline"))

import explainlab as X  # noqa: E402
from sandbox_tasks import explain as T  # noqa: E402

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


text = "A residual measures how far the network is from obeying the equation. Training pushes the residual towards zero."
real_complete, real_look = X.claude_cli.complete, X.claude_cli.look

print("-- the quiz")
X.claude_cli.complete = lambda msg, **kw: {"text": json.dumps({"questions": [
    {"question": "What does a residual measure?", "options": ["a", "b", "c", "d"], "answer": 1, "rests_on": "A residual measures how far the network is from obeying the equation."},
    {"question": "Invented?", "options": ["a", "b", "c", "d"], "answer": 0, "rests_on": "A sentence the unit never had."},
    {"question": "Three options", "options": ["a", "b", "c"], "answer": 0, "rests_on": "Training pushes the residual towards zero."},
]}), "cost_usd": 0.02}
quiz, cost = X.make_quiz(text, "PINN")
check("a question settled by a sentence of the unit is kept; one settled by nothing, or malformed, is not",
      len(quiz) == 1 and quiz[0]["answer"] == 1 and cost == 0.02, quiz)

scene = {"id": "s1", "beat": "insight", "title": "t", "narration": ["One.", "Two."], "visual": {"kind": "statement", "text": "x"}}

print("\n-- the critic")
X.claude_cli.look = lambda msg, images, **kw: {"text": '{"ok": false, "problems": ["the label overlaps the arrow"]}', "cost_usd": 0.005}
v, c = X.critique("frame.png", ["One."], "sonnet")
check("a verdict is read", v == {"ok": False, "problems": ["the label overlaps the arrow"]} and c == 0.005, v)
X.claude_cli.look = lambda msg, images, **kw: {"text": "I could not decide", "cost_usd": 0}
check("an unreadable verdict passes the frame and says so", X.critique("f.png", ["x"], "sonnet")[0].get("unread"))

print("\n-- Manim: code read, errors fed back, the critic's problems repaired")
check("code is read from its block", X.code_of("Here:\n```python\nfrom manim import *\nclass A(Scene): pass\n```\nDone") == "from manim import *\nclass A(Scene): pass\n")
calls = []
renders = iter([(None, None, "NameError: Circel"), ("v.mp4", "f1.png", ""), ("v2.mp4", "f2.png", "")])
looks = iter([{"ok": False, "problems": ["formula cut off at the right edge"]}, {"ok": True, "problems": []}])


def fake_complete(msg, **kw):
    calls.append((kw["system"], msg))
    return {"text": "```python\nclass Beat01(Scene): pass\n```", "cost_usd": 0.03}


X.claude_cli.complete = fake_complete
real_render, real_critique = X.render_manim, X.critique
X.render_manim = lambda code, cls, out, timeout=240: next(renders)
X.critique = lambda frame, narration, model, layout=False: (next(looks), 0.005)
try:
    done, cost = X.manim_scene(0, {"title": "t", "narration": ["One."], "animation": "a circle"}, Path("."), "sonnet", lambda *_: None)
finally:
    X.render_manim, X.critique = real_render, real_critique
check("the render error went back to the coder", any(s == X.FIX_CODE and "NameError: Circel" in m for s, m in calls))
check("the critic's problem went back, and the repaired render was kept", any("formula cut off" in m for _, m in calls) and done["frame"] == "f2.png" and done["video"] == "v2.mp4", done)
check("its history and the critic's rounds are recorded", len(done["errors"]) == 1 and [c["ok"] for c in done["critic"]] == [False, True])
check("the cost is every call's", abs(cost - (0.03 * 3 + 0.005 * 2)) < 1e-9, cost)

print("\n-- Manim paced by its voice")
import voice as V  # noqa: E402
asked = []
real_track, real_render2, real_crit2, real_secs, real_mux = V.scene_track, X.render_manim, X.critique, X.video_seconds, X.mux
V.scene_track = lambda sentences, path, voice_name="af_heart", speed=1.0: {"file": str(X.MEDIA / "t" / "Beat01.wav"), "seconds": 5.2, "voice": "af_heart",
                                                                     "sentences": [{"sentence": 0, "start": 0.0, "end": 2.0, "words": []}, {"sentence": 1, "start": 2.35, "end": 5.2, "words": []}]}
X.claude_cli.complete = lambda msg, **kw: (asked.append((kw["system"], msg)) or {"text": "```python\nclass Beat01(Scene): pass\n```", "cost_usd": 0.03})
X.render_manim = lambda code, cls, out, timeout=240: ("v.mp4", "f.png", "")
layouts = []
X.critique = lambda frame, narration, model, layout=False: (layouts.append((model, layout)) or ({"ok": True, "problems": []}, 0.001))
X.video_seconds = lambda path: 5.0
X.mux = lambda video, wav, out: str(out)
try:
    done, _ = X.manim_scene(0, {"title": "t", "narration": ["One.", "Two."], "animation": "a"}, X.MEDIA / "t", "sonnet", lambda *_: None, "haiku", True)
finally:
    V.scene_track, X.render_manim, X.critique, X.video_seconds, X.mux = real_track, real_render2, real_crit2, real_secs, real_mux
check("the coder is told each sentence's start and end, and the total", "sentence 2: 2.35 to 5.20" in asked[0][1] and "Total: 5.20 s" in asked[0][1] and X.TIMED in asked[0][0])
check("its critic looks at layout only, with Haiku", layouts == [("haiku", True)], layouts)
check("the drift between video and voice is measured, and the voice laid in", done["sync"] == {"video": 5.0, "voice": 5.2, "drift": 0.2} and done["video"].endswith("Beat01-voiced.mp4"), done["sync"])
check("the scene keeps its spoken track", done["audio"]["file"].endswith("Beat01.wav"))

print("\n-- the judge")
quiz2 = [{"question": "q1", "options": ["a", "b", "c", "d"], "answer": 1}, {"question": "q2", "options": ["a", "b", "c", "d"], "answer": 3}]
seen = {}


def fake_look(msg, images, **kw):
    seen.update(msg=msg, images=images)
    return {"text": json.dumps({"answers": [1, -1], "frames": [9], "clear": 4, "faithful": 5, "why": "w"}), "cost_usd": 0.04}


X.claude_cli.look = fake_look
answer = {"scenes": [{"title": "A", "narration": ["One."], "frame": "run/a.png"}, {"title": "B", "narration": ["Two."], "frame": None}]}
j = X.judge(answer, quiz2)
check("it sees the frames that were drawn, and the words of the scene that was not", len(seen["images"]) == 1 and "THE QUIZ" in seen["msg"], seen)
check("the quiz is scored against the key, 'does not say' as wrong", j["quiz"] == 0.5 and j["right"] == 1)
check("ratings are held to 1..5, and the pictures are scored frame by frame", j["matches"] == 5 and j["frames"] == [5] and j["clear"] == 4, j)
check("the quiz is asked again from the pictures alone, with no words", "THE SENTENCES" not in seen["msg"] and j["quiz_pictures"] == 0.5 and j["pictures_right"] == 1, (seen["msg"][:80], j))
words_seen = []
X.claude_cli.look = lambda msg, images, **kw: (words_seen.append(msg) or {"text": json.dumps({"answers": [1, 3], "frames": [4], "clear": 3, "faithful": 3}), "cost_usd": 0.02})
both = X.judge(answer, quiz2)
check("the first look has the words, the second has none", "NO PICTURE (B): Two." in words_seen[0] and "THE SENTENCES" not in words_seen[1])
check("both looks are paid for", abs(both["judge_cost_usd"] - 0.04) < 1e-9 and both["quiz_pictures"] == 1.0)
X.claude_cli.look = lambda msg, images, **kw: {"text": json.dumps({"answers": [], "frames": [4], "clear": 3, "faithful": 3}), "cost_usd": 0}
two = {"scenes": [{"title": "A", "narration": ["One."], "frame": "a.png"}, {"title": "B", "narration": ["Two."], "frame": "b.png"}]}
check("a frame the judge left unscored counts as showing nothing", X.judge(two, quiz2)["frames"] == [4, 1])

print("\n-- side by side")
order = []


def fake_prefer(msg, images, **kw):
    order.append(msg.split("\n")[0])
    # A judge that always likes whatever it is shown first.
    return {"text": '{"better": "A", "why": "w"}', "cost_usd": 0.01}


X.claude_cli.look = fake_prefer
first = {"scenes": [{"title": "x", "narration": ["first one"], "frame": "a.png"}]}
second = {"scenes": [{"title": "y", "narration": ["second one"], "frame": "b.png"}]}
check("A shown first is read as the first explanation", X.prefer(first, second)["better"] == "first")
check("swapped, A is the second explanation", X.prefer(first, second, swap=True)["better"] == "second")
with tempfile.TemporaryDirectory() as d:
    ra, rb = Path(d) / "ra.json", Path(d) / "rb.json"
    ra.write_text(json.dumps({"id": "ra", "items": [{"id": "p1", "answer": first}]}), encoding="utf-8")
    rb.write_text(json.dumps({"id": "rb", "items": [{"id": "p1", "answer": second}]}), encoding="utf-8")
    real_home = X.HOME
    X.HOME = Path(d)
    (Path(d) / "runs").mkdir()
    try:
        out = X.arena(ra, rb)
    finally:
        X.HOME = real_home
    check("a judge that only likes whatever comes first is caught as a split", out["tally"] == {"first": 0, "second": 0, "same": 0, "split": 1}, out["tally"])
    check("each piece is voted on twice, A first then B first", len(out["votes"][0]["votes"]) == 2 and out["cost_usd"] == 0.02)

print("\n-- the story the app draws")
real_tell, real_photo = X.tell, X.photograph
X.tell = lambda text, unit, model: ({"title": "t", "question": "q", "problems": [], "scenes": [dict(scene)]}, 0.1)
X.photograph = lambda scenes, tag: [str(X.MEDIA / "t" / "f.png") for _ in scenes]
try:
    out = X.explain({"id": "p", "unit": "001-01", "title": "T", "text": text}, "story", "sonnet", log=lambda *_: None)
finally:
    X.tell, X.photograph = real_tell, real_photo
check("the story is told and each scene photographed", out["variant"] == "story" and out["scenes"][0]["rendered"] and out["cost_usd"] == 0.1, out)

print("\n-- the sandbox task")
real_judge = X.judge
X.judge = lambda a, q, model="sonnet": {"quiz": 0.5, "right": 1, "asked": 2, "clear": 3, "matches": 5, "faithful": 4, "why": "w", "judge_cost_usd": 0.04}
try:
    sc = T.score({"key": {"quiz": quiz2}}, answer)
finally:
    X.judge = real_judge
check("scored: quiz, pictures matching words, scenes drawn", sc["quiz"] == 0.5 and sc["matches"] == 1.0 and sc["rendered"] == 0.5 and sc["judge_cost_usd"] == 0.04, sc)
check("no scenes, unusable", T.score({}, {"scenes": []})["usable"] is False)
with tempfile.TemporaryDirectory() as d:
    book = Path(d) / "Papers" / "demo"
    book.mkdir(parents=True)
    (book / "book.md").write_text("# Title\n" + text + "\nOther.\n", encoding="utf-8")
    (book / "partition.json").write_text(json.dumps({"book": "book.md", "units": [{"id": "001-01", "title": "Residuals", "start_line": 2, "end_line": 2}]}), encoding="utf-8")
    real_lib, real_quiz = T.LIBRARY, X.make_quiz
    T.LIBRARY = Path(d)
    X.make_quiz = lambda t, title, model="sonnet": ([{"question": "q"}], 0.02)
    try:
        piece = T.freeze("Papers/demo/001-01", None)
        again = T.freeze("Papers/demo/001-01", dict(piece, key={"quiz": [{"question": "kept"}]}))
    finally:
        T.LIBRARY, X.make_quiz = real_lib, real_quiz
    check("a piece holds its unit's text and a quiz", piece["text"] == text and piece["key"]["quiz"] == [{"question": "q"}], piece)
    check("frozen again over the same text, the quiz written before is kept", again["key"]["quiz"] == [{"question": "kept"}])
check("a repository's unit is read from its plan's state folder", T._book("state:fly-in/001-01")[0].parts[-2:] == ("fly-in", "book.md"))
with tempfile.TemporaryDirectory() as d:
    kn = Path(d) / "pinn" / "001-01.json"
    kn.parent.mkdir(parents=True)
    kn.write_text(json.dumps({"sittings": {"1": {"nodes": [{"id": "n2", "title": "The residual", "taught": "It measures the misfit.",
                                                           "book_quote": "f is the residual.", "math": {"statement": "$f = u_t + N[u]$", "plain": "f is zero on a solution",
                                                           "symbols": [{"symbol": "f", "meaning": "the residual"}]}, "categorical": {"framing": "map"}}]}}}), encoding="utf-8")
    disc = Path(d) / "20261117-000000-abcd.json"
    disc.write_text(json.dumps({"title": "S", "input": "def s := 1", "hypotheses": [{"kind": "duality", "title": "C reverses order", "other": "o", "mapping": "m",
                                                                                     "why": "w", "lean": "theorem t : True := trivial", "status": "proved"}]}), encoding="utf-8")
    real_k, real_d, real_quiz2 = T.KNOWLEDGE, T.DISCOVERIES, X.make_quiz
    T.KNOWLEDGE, T.DISCOVERIES = Path(d), Path(d)
    X.make_quiz = lambda t, title, model="sonnet": ([{"question": title}], 0.01)
    try:
        node = T.freeze("node:pinn/001-01/1/n2", None)
        claim = T.freeze("discovery:20261117-000000-abcd#0", None)
    finally:
        T.KNOWLEDGE, T.DISCOVERIES, X.make_quiz = real_k, real_d, real_quiz2
    check("a kept node is read as Diagrams shows it", node["title"] == "The residual" and "The tutor said: It measures the misfit." in node["text"]
          and "As mathematics: $f = u_t + N[u]$" in node["text"] and "Symbol f: the residual" in node["text"], node["text"])
    check("a correspondence is read as an explanation of a finding reads it", claim["unit"] == "claim-0" and "THE CLAIM: C reverses order" in claim["text"]
          and claim["key"]["quiz"] == [{"question": "C reverses order"}])

X.claude_cli.complete, X.claude_cli.look = real_complete, real_look
check("a storyboard's beats: scenes or beats, narration as a list or one string",
      [b["narration"] for b in X.storyboard_beats({"beats": [{"narration": "One. Two."}, {"narration": []}, "x"]})] == [["One.", "Two."]]
      and X.storyboard_beats({"scenes": None}) == [] and X.storyboard_beats([]) == [])
import time as _t  # noqa: E402
_s = _t.time()
_out = X.side_by_side(lambda i, x: (_t.sleep(0.2), (i, x * 2))[1], [5, 6, 7])
check("scenes are made side by side, their answers kept in order", _out == [(0, 10), (1, 12), (2, 14)] and _t.time() - _s < 0.5, (_out, _t.time() - _s))
import stagelab  # noqa: E402
check("a stage's page is read from its html block and wrapped in the kit",
      stagelab.html_of('Here.\n```html\n<div id="stage"></div>\n```') == '<div id="stage"></div>'
      and ":root" in stagelab.page("<div id=stage></div>", "T") and "<div id=stage></div>" in stagelab.page("<div id=stage></div>", "T"))
check("a stage's page answers the player: it shows the step posted to it",
      "STAGE.show(d.stage)" in stagelab.page("<div></div>", "T") and "stageReady" in stagelab.page("<div></div>", "T"))
import videolab  # noqa: E402
_o = {"title": "T", "question": "Q?", "sections": [{"title": "A", "goal": "g", "covers": ["Temperature", "Top-k"]}, {"title": "B", "covers": ["Top-p"]}]}
check("a video's outline must cover every heading of the unit",
      videolab.uncovered(_o, ["Temperature", "Top-k", "Top-p", "Structured Outputs"]) == ["Structured Outputs"]
      and videolab.headings("## Sampling\ntext\n### Top-k\n#x") == ["Sampling", "Top-k"])
check("a spine is refused when a beat uses a term before it is introduced, or introduces it twice",
      videolab.out_of_order({"known": ["probability"], "beats": [{"id": "b1", "introduces": ["logit"], "relies_on": ["probability"]},
                                                              {"id": "b2", "introduces": ["logit"], "relies_on": ["softmax"]}],
                             "sections": [{"beats": ["b1", "b2"]}]}) == ["b2 relies on 'softmax' before it is introduced", "b2 introduces 'logit' again"])
check("a step that repeats seven words an earlier step said is found",
      videolab.repeats([("a", "logits do not sum to one and they can even be negative"), ("b", "Remember, logits do not sum to one and they can even be negative.")])
      == ['b repeats a: "logits do not sum to one and"'] and videolab.repeats([("a", "one two three"), ("b", "four five six")]) == [])
check("spoken-style faults are found: long sentences, decimals in digits, calling the source a book",
      len(videolab.style_faults([("a", "Softmax gives 0.27 here. " + "word " * 40 + ". In the book it is so.")])) == 3)
check("a heading that is a number or a formula is not something to cover",
      videolab.headings("## A11.1 LeJEPA in one sentence\n## 2 3600 ⋅\n## 0.7702 0.0000\n## B2.5 SIGReg loss") == ["A11.1 LeJEPA in one sentence", "B2.5 SIGReg loss"])
check("its map is drawn by code, a box a section, and steps through them",
      'id="ov1"' in videolab.overview_page(_o) and "steps:3" in videolab.overview_page(_o))
check("a scene is built to its kind, in the stage's kit", "kind" in videolab.BUILD and "THE KIT" in videolab.BUILD)
_mc = videolab.map_code({"title": "T", "sections": [{"title": "A"}, {"title": "B"}]}, 1, 6.0, "Map01")
compile(_mc, "map", "exec")
check("the map in Manim is written by code, valid Python, the section asked for lit", "class Map01(Scene)" in _mc and "at = 1" in _mc and '"A", "B"' in _mc)
_an = videolab.animation_of({"kind": "quiz", "title": "Guess", "picture": "bars", "steps": [{"narration": ["a", "b"], "change": "ask"}, {"narration": ["c"], "change": "reveal"}],
                             "quiz": {"question": "Which?", "options": ["x", "y", "z"], "answer": 1}}, {"running_example": "galaxies"})
check("a scene is asked of Manim step by step, each change with its sentences, a quiz waited on",
      "1. sentences 1 to 2: ask" in _an and "2. sentences 3 to 3: reveal" in _an and "mark option 2 right" in _an)
check("the explain task's variants are the ways the app tells, and the crux video's baseline",
      set(__import__("sandbox_tasks.explain", fromlist=["VARIANTS"]).VARIANTS) == {"manim-voice", "manim-crux-fast", "manim-crux", "video-manim", "story"})
import os as _os  # noqa: E402
_was = _os.environ.pop("KE_STORY_PARALLEL", None)
try:
    check("scenes are made up to six at a time, fewer when memory or cores are short, never fewer than two",
          [X.parallel(free=f, cores=12) for f in (20, 4.2, 2.0, 0.5)] == [6, 6, 2, 2] and X.parallel(free=20, cores=6) == 3)
    _os.environ["KE_STORY_PARALLEL"] = "1"
    check("KE_STORY_PARALLEL sets it outright", X.parallel(free=20, cores=12) == 1)
finally:
    _os.environ.pop("KE_STORY_PARALLEL", None)
    if _was is not None:
        _os.environ["KE_STORY_PARALLEL"] = _was
_seen = []
check("each scene is told of as it finishes, and the answers keep their order",
      X.side_by_side(lambda i, x: x * 2, [1, 2, 3, 4, 5], on_each=lambda i, a: _seen.append((i, a))) == [2, 4, 6, 8, 10]
      and sorted(_seen) == [(0, 2), (1, 4), (2, 6), (3, 8), (4, 10)])

# The crux storyboard (2026-12-04): the whole unit, crux first, each idea of the plan given a scene.
_plan = {"ideas": [{"title": "Transformations move space", "crux": "a", "needs": [], "sentences": [1, 2]},
                   {"title": "Linear means lines stay lines", "crux": "b", "needs": ["Transformations move space"], "sentences": [3]},
                   {"title": "Where i-hat and j-hat land", "crux": "c", "needs": ["Linear means lines stay lines"], "sentences": [4, 5]}]}
_good = {"crux": "I3", "scenes": [
    {"id": "s1", "ideas": ["I3"], "narration": ["x."]},
    {"id": "s2", "ideas": ["I1"], "hang": "where the basis lands is where space goes", "narration": ["y."]},
    {"id": "s3", "ideas": ["I2"], "hang": "that is why two vectors are enough", "narration": ["z."]}]}
check("a storyboard that opens on the crux and gives every idea a hung scene passes", X.check_crux_board(_good, _plan) == [], X.check_crux_board(_good, _plan))
_miss = {"crux": "I3", "scenes": [{"id": "s1", "ideas": ["I3"], "narration": ["x."]}, {"id": "s2", "ideas": ["I1"], "narration": ["y."]}]}
_p = X.check_crux_board(_miss, _plan)
check("an idea with no scene is named, and a scene off the crux that does not hang on it is caught",
      any("I2 (Linear means lines stay lines)" in p for p in _p) and any("s2 is not about the crux" in p for p in _p), _p)
_late = {"crux": "I3", "scenes": [{"id": "s1", "ideas": ["I1"], "hang": "h", "narration": ["y."]}] + _good["scenes"][:1] + _good["scenes"][2:]}
check("the first scene must be the crux", any("first scene must show the crux" in p for p in X.check_crux_board(_late, _plan)))
check("a crux that is not one of the plan's ideas is refused", any("not one of the plan's ideas" in p for p in X.check_crux_board(dict(_good, crux="I9"), _plan)))
_many = {"crux": "I3", "scenes": [{"id": "s%d" % k, "ideas": ["I3"], "narration": ["x."]} for k in range(9)]}
_pm = X.check_crux_board(_many, _plan)
check("too many scenes, and an idea in more than two, are caught", any("more than the 8" in p for p in _pm) and any("more than two scenes: I3" in p for p in _pm), _pm)
check("the plan is read as I1 to In, needs named by number",
      "I2 Linear means lines stay lines" in X.plan_brief(_plan) and "needs: I1" in X.plan_brief(_plan) and "needs: nothing before it" in X.plan_brief(_plan))
_item = {"plan": _plan}
_ans = {"crux": "I3", "scenes": [dict(s, rendered=k != 2) for k, s in enumerate(_good["scenes"])]}
check("coverage counts only ideas with a drawn scene, and sees the crux first",
      T.coverage(_item, _ans) == (round(2 / 3, 3), True), T.coverage(_item, _ans))
check("an answer whose scenes say nothing of ideas has no coverage score", T.coverage(_item, {"scenes": [{"rendered": True}]}) == (None, None))

# The faster ways in use (2026-12-05): every crux scene at once; the tutor teaches a unit in one reply (unit@v4).
check("scenes can be made at a chosen width", X.side_by_side(lambda i, x: x + 1, [1, 2, 3], workers=3) == [2, 3, 4])
import unitplan as _U  # noqa: E402
check("a one-shot unit is cut into turns at its break lines, loosely written", _U.oneshot_turns("a\n---next---\nb\n -- next --\n\nc\n") == ["a", "b", "c"])
check("a one-shot unit's words are about the unit's, within 600 and 5000",
      _U.oneshot_budget([{"words": 100}]) == 600 and _U.oneshot_budget([{"words": 2000}]) == 1800 and _U.oneshot_budget([{"words": 9000}]) == 5000)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
