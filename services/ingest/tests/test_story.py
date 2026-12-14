"""Stories, without a model: an idea's sentences are found in the unit or the idea is marked; every
visual is checked before it is kept, and a scene whose visual cannot be drawn keeps its words; the
arc's beats are known ones; the story is written where the app reads it."""

import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "pipeline"))

import story as S  # noqa: E402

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


text = """# Physics-informed neural networks

We approximate the solution u(t, x) by a deep neural network.
Automatic differentiation gives the derivatives of the network with respect to its inputs.
The residual f is then a network that shares the parameters of u.

![](<images/abc.jpg>)
Figure 1: The network u and the residual f.
"""
figs = S.figures(text)
check("the unit's figure is found with its number", figs and figs[0]["label"].lower().startswith("figure 1"), figs)

print("\n-- visuals are checked before they are kept")
v, why = S.check_visual({"kind": "equation", "steps": [{"tex": "f = u_t + N[u]", "note": "the residual"}, {"tex": ""}]}, figs)
check("an equation keeps its steps with text", v and len(v["steps"]) == 1, v)
check("a diagram arrow to a box it does not have is refused",
      S.check_visual({"kind": "diagram", "nodes": [{"id": "a", "label": "u"}], "edges": [{"from": "a", "to": "z"}]}, figs)[0] is None)
d, _ = S.check_visual({"kind": "diagram", "nodes": [{"id": "a", "label": "u"}, {"id": "b", "label": "f"}], "edges": [{"from": "a", "to": "b"}], "direction": "sideways"}, figs)
check("a well-formed diagram is kept, its direction one of two", d and d["direction"] == "right" and len(d["edges"]) == 1, d)
check("a table whose rows are not as wide as its columns is refused",
      S.check_visual({"kind": "numbers", "columns": ["t", "u"], "rows": [["0", "1", "2"]]}, figs)[0] is None)
f, _ = S.check_visual({"kind": "figure", "label": "figure 1"}, figs)
check("a figure the unit has is kept with its path, whatever its case", f and f["path"] == "images/abc.jpg", f)
check("a figure it does not have is refused", S.check_visual({"kind": "figure", "label": "Figure 9"}, figs)[0] is None)
check("an unknown kind is refused", S.check_visual({"kind": "hologram"}, figs)[0] is None)

print("\n-- a story, built")
raw = {"title": "Teaching physics to a network", "question": "How can a network obey an equation it was never shown solved?",
       "ideas": [{"id": "i1", "idea": "u is a network", "quotes": ["We approximate the solution u(t, x) by a deep neural network."]},
                 {"id": "i2", "idea": "made up", "quotes": ["A sentence the unit never says."]}],
       "scenes": [
           {"id": "s1", "beat": "hook", "title": "A pendulum", "narration": ["Picture a pendulum.", "You know its law."],
            "visual": {"kind": "statement", "text": "What if the network knew the law?"}, "ideas": ["i1"],
            "predict": {"question": "Can it learn without data?", "answer": "Partly."}},
           {"id": "s2", "beat": "flashback", "title": "x", "narration": ["Here."], "visual": {"kind": "figure", "label": "Figure 7"}, "ideas": ["i2", "nope"]},
           {"id": "s3", "beat": "mechanism", "title": "A plot", "narration": ["Drag k."],
            "visual": {"kind": "plot", "x": [0, 1], "curves": [{"f": "exec(1)", "label": "bad"}]}},
           {"id": "s4", "beat": "recap", "title": "no words", "narration": [], "visual": {"kind": "statement", "text": "x"}},
       ]}
st = S.build(raw, text, figs, check_live=lambda specs: [{"ok": False, "reason": "unknown name exec"}] * len(specs))
check("an idea whose sentence is found is grounded, with where it is",
      st["ideas"][0]["grounded"] and st["ideas"][0]["quotes"][0]["at"][0] == text.index("We approximate"), st["ideas"][0])
check("an idea none of whose sentences are found is marked", st["ideas"][1]["grounded"] is False)
check("a scene with no narration is dropped", [s["id"] for s in st["scenes"]] == ["s1", "s2", "s3"], [s["id"] for s in st["scenes"]])
check("a predict is kept", st["scenes"][0]["predict"]["answer"] == "Partly.")
check("an unknown beat becomes mechanism", st["scenes"][1]["beat"] == "mechanism")
check("ideas a scene names that the story lacks are dropped", st["scenes"][1]["ideas"] == ["i2"])
check("a scene on an ungrounded idea carries the mark", st["scenes"][1]["ungrounded"] and not st["scenes"][0]["ungrounded"])
check("a missing figure leaves the scene its words", st["scenes"][1]["visual"]["kind"] == "statement")
check("a live figure the app would not draw leaves the scene its words",
      st["scenes"][2]["visual"]["kind"] == "statement" and any("live figure" in p for p in st["problems"]), st["problems"])
check("what was lost is said", any("not found in the unit" in p for p in st["problems"]) and any("dropped" in p for p in st["problems"]))

print("\n-- kept where the app reads it")
was = S.book_slug
S.book_slug = lambda b: "a-paper"
try:
    p = S.story_path(Path("library/Papers/x/book.md"), "001-01")
finally:
    S.book_slug = was
check("under the source's state, story/<unit>.json", p == S.STATE / "a-paper" / "story" / "001-01.json", p)

print("\n-- a caption past the words drawn in a figure")
drawn = """Some prose.

![](<images/one.jpg>)

Exact Prediction

Fig. 1. Schrodinger equation: Top: Predicted solution.

![](<images/two.jpg>)

This sentence of prose is long enough that it cannot be a label inside a figure at all.

Fig. 2. Never reached.
"""
uf = S.unit_figures(drawn)
check("a caption below a figure's own words still names it", uf[0]["label"] == "Figure 1" and uf[0]["caption"].startswith("Schrodinger"), uf[0])
check("prose between an image and a caption stops the look", not uf[1]["numbered"], uf[1])

print("\n-- the story is found in a reply full of braces")
reply = 'The residual is $f = u_{t} + \\mathcal{N}[u]$ and {"note": 1}.\n```json\n{"title": "T", "scenes": [{"id": "s1", "narration": ["$\\frac{a}{b}$"]}]}\n```'
got = S.story_of(reply)
check("the object holding scenes is the one taken", got and got["title"] == "T", got)
check("a reply with no story gives none", S.story_of('{"title": "only a title"}') is None)

print("\n-- a unit is told after the ones before it")
told = [{"unit": "001-01", "title": "Intro", "told": True, "question": "How?", "ideas": ["f is a network sharing u's weights"], "recap": ["Data is scarce.", "Physics is known."]},
        {"unit": "001-02", "title": "Example", "told": False, "headings": ["3.2 Discrete time"]}]
m = S.message({"id": "001-03", "title": "Next"}, "text", [], told)
check("an earlier story's ideas and recap are in the brief", "f is a network sharing u's weights" in m and "Data is scarce. Physics is known." in m, m[:300])
check("an untold unit is given by its headings", "not told as a story" in m and "3.2 Discrete time" in m)
check("the first unit is told it is first", "this is the first unit" in S.message({"id": "001-01", "title": "x"}, "t", [], []))
check("the earlier lessons come before the unit", m.index("The earlier lessons") < m.index("The unit:"))
st2 = S.build({"assumes": ["the residual network", ""], "scenes": []}, text, figs, check_live=lambda s: [])
check("what a story assumed is kept, in one shape whatever form it came in", st2["assumes"] == [{"from": "", "idea": "the residual network"}], st2["assumes"])

print("\n-- what other sources taught, by citation")
import tempfile  # noqa: E402
tmp = Path(tempfile.mkdtemp())
lib = tmp / "library" / "Papers"
(lib / "old").mkdir(parents=True)
(lib / "new").mkdir(parents=True)
(lib / "far").mkdir(parents=True)
(lib / "old" / "book.md").write_text("---\nbook: old\n---\n\n# Physics-informed neural networks: a framework for solving PDEs\n\n## 1. Introduction\ntext\n", encoding="utf-8")
(lib / "new" / "book.md").write_text("---\nbook: new\n---\n\n# Introduction\n\n## Soil water infiltration with physics-informed networks\n\nbody\n\n# References\n\n32. Raissi, M. Physics-informed neural networks: A framework for solving PDEs. J. Comput. Phys.\n", encoding="utf-8")
(lib / "far" / "book.md").write_text("# A book about something else entirely, with no citations\n\n# References\n\nnothing relevant\n", encoding="utf-8")
was = (S.LIBRARY, S.SEEN, S.STATE, S.book_slug)
S.LIBRARY, S.SEEN, S.STATE = tmp / "library", tmp / "seen", tmp / "state"
S.book_slug = lambda b: Path(b).parent.name
try:
    check("a paper's title is its longest early heading, not \"Introduction\"", S.source_title(lib / "new" / "book.md").startswith("Soil water"), S.source_title(lib / "new" / "book.md"))
    links = {l["book_md"].parent.name: l["how"] for l in S.linked(lib / "new" / "book.md")}
    check("a source its reference list names is linked as cited", links == {"old": "cites"}, links)
    back = {l["book_md"].parent.name: l["how"] for l in S.linked(lib / "old" / "book.md")}
    check("and the link is found from the other side as cited by", back == {"new": "cited by"}, back)
    (S.STATE / "old" / "story").mkdir(parents=True)
    (S.STATE / "old" / "story" / "001-01.json").write_text(json.dumps({"unit_title": "PINNs", "title": "T", "question": "Q",
        "ideas": [{"idea": "the residual f is a network"}], "scenes": [{"beat": "recap", "narration": ["f is zero where u obeys the law."]}]}), encoding="utf-8")
    check("nothing is taught from a source before its story is watched", S.taught_elsewhere(lib / "new" / "book.md") == [])
    S.mark_seen(lib / "old" / "book.md", "001-01", when="2026-11-20T00:00:00")
    got = S.taught_elsewhere(lib / "new" / "book.md")
    check("a watched story of a cited source is taught elsewhere", len(got) == 1 and got[0]["ideas"] == ["the residual f is a network"] and got[0]["how"] == "cites", got)
    m = S.message({"id": "001-01", "title": "x"}, "t", [], [], got)
    check("it is in the brief with its source and how they are linked", "old/001-01" in m and "this source cites it" in m and "f is zero where u obeys the law." in m)
    probs = []
    kept = S.assumed([{"from": "old/001-01", "idea": "residual"}, {"from": "nowhere/9", "idea": "made up"}, "loose words"], {"old/001-01"}, probs)
    check("an assumption traced to a watched lesson is kept; one traced to nothing is dropped and said",
          [k["from"] for k in kept] == ["old/001-01"] and len(probs) == 2, (kept, probs))
finally:
    S.LIBRARY, S.SEEN, S.STATE, S.book_slug = was

print("\n-- the visual mode in Manim")
import explainlab  # noqa: E402
tmp2 = Path(tempfile.mkdtemp())
book2 = tmp2 / "Papers" / "demo" / "book.md"
book2.parent.mkdir(parents=True)
book2.write_text("# T\nA residual measures the misfit.\n", encoding="utf-8")
(book2.parent / "partition.json").write_text(json.dumps({"book": "book.md", "units": [{"id": "001-01", "title": "Residuals", "start_line": 2, "end_line": 2}]}), encoding="utf-8")
asked = {}


def fake_explain(piece, variant, model, log=None, media=None):
    asked.update(variant=variant, model=model, media=media, text=piece["text"])
    return {"title": "Misfit", "question": "q", "cost_usd": 0, "problems": [],
            "scenes": [{"title": "s", "narration": ["One."], "video": "Beat01-voiced.mp4", "frame": "Beat01.png", "audio": {"file": "Beat01.wav"}}]}


was2 = (S.STATE, S.book_slug, explainlab.explain)
S.STATE, S.book_slug, explainlab.explain = tmp2 / "state", (lambda b: "demo"), fake_explain
try:
    told = S.make_manim(book2, "001-01", "local", log=lambda *_: None)
finally:
    S.STATE, S.book_slug, explainlab.explain = was2
kept = json.loads((tmp2 / "state" / "demo" / "story" / "001-01.json").read_text(encoding="utf-8"))
check("the unit is told as manim-voice, on the model asked for", asked["variant"] == "manim-voice" and asked["model"] == "local" and "residual" in asked["text"], asked)
check("its media are kept beside the story", Path(asked["media"]) == tmp2 / "state" / "demo" / "story" / "media" / "001-01")
import teach  # noqa: E402
was3 = (S.STATE, S.book_slug, explainlab.explain, teach.STATE)
S.STATE, S.book_slug, explainlab.explain, teach.STATE = tmp2 / "state", (lambda b: "demo"), fake_explain, tmp2 / "state"
(tmp2 / "state" / "demo" / "codeplan.json").write_text(json.dumps({"approach": "grounded", "units": [{"id": "001-01", "abstraction": 0}]}), encoding="utf-8")
(tmp2 / "state" / "demo" / "codestudy.json").write_text(json.dumps({"chapters": [{"abstraction": 0, "markdown": "# Chapter 1: the misfit, as a story"}]}), encoding="utf-8")
try:
    S.make_manim(book2, "001-01", "local", log=lambda *_: None)
finally:
    S.STATE, S.book_slug, explainlab.explain, teach.STATE = was3
check("a grounded repository's unit is told from its chapter, not its code", asked["text"] == "# Chapter 1: the misfit, as a story", asked["text"][:60])
(tmp2 / "state" / "demo" / "story").mkdir(parents=True, exist_ok=True)
(tmp2 / "state" / "demo" / "story" / "001-01.json").write_text('{"title": "told"}', encoding="utf-8")
(book2.parent / "partition.json").write_text(json.dumps({"book": "book.md", "units": [
    {"id": "001-01", "title": "Residuals", "start_line": 2, "end_line": 2, "role": "body"},
    {"id": "002-01", "title": "Fails", "start_line": 2, "end_line": 2},
    {"id": "003-01", "title": "Index", "start_line": 2, "end_line": 2, "role": "back"},
    {"id": "004-01", "title": "Later", "start_line": 2, "end_line": 2, "role": "body"}]}), encoding="utf-8")
calls = []


def fake_one(book, unit_id, model, log=None):
    calls.append(unit_id)
    if unit_id == "002-01":
        raise SystemExit("no story could be made")


was5 = (S.STATE, S.book_slug, S.make_manim)
S.STATE, S.book_slug, S.make_manim = tmp2 / "state", (lambda b: "demo"), fake_one
try:
    ran = S.make_all(book2, "manim", "sonnet", log=lambda *_: None)
finally:
    S.STATE, S.book_slug, S.make_manim = was5
check("all units: one at a time, those with a story skipped, a failure recorded and the run going on, back matter left",
      calls == ["002-01", "004-01"] and ran == {"made": ["004-01"], "skipped": ["001-01"], "failed": ["002-01"]}, (calls, ran))
_out = tmp2 / "state" / "demo" / "story" / "009-01.json"
_out.write_text('{"title": "old"}', encoding="utf-8")
_kept = S.set_aside(_out)
check("a story made again keeps the earlier one in story/replaced/, not overwritten",
      not _out.exists() and _kept.parent.name == "replaced" and _kept.name.startswith("009-01.")
      and json.loads(_kept.read_text(encoding="utf-8"))["title"] == "old" and S.set_aside(_out) is None, _kept)
import videolab  # noqa: E402
told_with = {}


def fake_tell(piece, model, log, out_dir, eye, rel, medium="web", progress=None):
    told_with.update(text=piece["text"], model=model, eye=eye, medium=medium, out=out_dir)
    # Part made: the map and one scene of two, handed over so it can be watched early.
    if progress:
        progress({"title": "T", "question": "Q?", "sections": [{"title": "A", "scenes": [{"video": "x.mp4", "pending": False}, {"video": None, "pending": True}]}],
                  "making": True, "ready": 1, "of": 2})
        mk = out_dir.parent.parent.parent / "001-01.making.json"
        told_with["making_seen"] = json.loads(mk.read_text(encoding="utf-8")) if mk.exists() else None
    return {"title": "T", "question": "Q?", "cost_usd": 3.2, "problems": [],
            "scenes": [{"title": "s", "narration": ["One."], "video": "x/Beat01-voiced.mp4"}],
            "video": {"medium": "manim", "sections": [{"title": "A", "scenes": [{"video": "x/Beat01-voiced.mp4", "steps": []}]}], "seconds": 60, "drawn": 1}}


was6 = (S.STATE, S.book_slug, videolab.tell, teach.STATE)
S.STATE, S.book_slug, videolab.tell, teach.STATE = tmp2 / "state", (lambda b: "demo"), fake_tell, tmp2 / "state"
try:
    vid = S.make_video(book2, "001-01", "sonnet", log=lambda *_: None)
finally:
    S.STATE, S.book_slug, videolab.tell, teach.STATE = was6
check("while a video is made, what is ready is kept beside the story to be watched, and goes when it is kept",
      (told_with.get("making_seen") or {}).get("video", {}).get("ready") == 1 and told_with["making_seen"].get("making") is True
      and not (told_with["out"].parent.parent.parent / "001-01.making.json").exists(), told_with.get("making_seen"))
check("the default story is the story-first video in Manim, from the chapter when there is one, Haiku's eye on Claude",
      told_with["medium"] == "manim" and told_with["eye"] == "haiku" and told_with["text"].startswith("# Chapter 1")
      and vid["kind"] == "video" and vid["video"]["medium"] == "manim" and told_with["out"].parent.name == "001-01", (told_with, vid.get("kind")))
check("the story says it is Manim, and where its media are", kept["kind"] == "manim" and kept["media"] == "media/001-01" and kept["scenes"][0]["video"] == "Beat01-voiced.mp4", kept)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
