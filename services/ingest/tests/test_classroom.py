"""The classroom (unit@v5, workflows/classroom.py): what code checks of an outline and a scene, how a
scene is said in words for the coverage check and the judge, and OpenMAIC's classroom read the same way.

    .venv/Scripts/python.exe tests/test_classroom.py
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
sys.stdout.reconfigure(encoding="utf-8")

from workflows.classroom import check_outline, check_scene, scene_text  # noqa: E402
from classroom_player import openmaic_turns, page  # noqa: E402

FAILED = 0


def check(name: str, ok: bool, detail: str = "") -> None:
    global FAILED
    print("  %s  %s%s" % ("ok  " if ok else "FAIL", name, ("  (%s)" % detail) if detail and not ok else ""))
    FAILED += 0 if ok else 1


SLIDE = {"kind": "slide", "title": "ReLU", "parts": [
    {"id": "p1", "type": "math", "latex": "a[z]=\\max(0,z)"},
    {"id": "p2", "type": "svg", "svg": '<svg viewBox="0 0 10 10"><line x1="0" y1="10" x2="10" y2="0"/><text x="1" y="1">z</text></svg>',
     "alt": "a ramp", "hidden": True}],
    "script": [{"do": "spotlight", "id": "p1"}, {"do": "say", "text": "Negative in, zero out."},
               {"do": "reveal", "id": "p2"}, {"do": "say", "text": "So it bends."}]}

print("outline")
scenes, problems = check_outline({"scenes": [{"title": "a", "sentences": ["1-2"]}], "set_aside": [{"sentences": [3], "why": "a heading"}]},
                                 [{"n": 1}, {"n": 2}, {"n": 3}, {"n": 4}])
check("a sentence in no scene and not set aside is named", problems == ["sentences in no scene and not set aside: 4"], str(problems))
scenes, problems = check_outline({"scenes": [{"title": "a", "sentences": ["1-4"]}]}, [{"n": 1}, {"n": 2}, {"n": 3}, {"n": 4}])
check("an outline that places every sentence passes", not problems and len(scenes) == 1, str(problems))
check("a reply that is no outline is refused", check_outline("nonsense", [{"n": 1}])[1] != [])

print("scenes")
check("a slide whose parts and script agree passes", check_scene(SLIDE, set()) == [], str(check_scene(SLIDE, set())))
bad = check_scene({"kind": "slide", "parts": [{"id": "p1", "type": "svg", "svg": "<svg><g></svg>"}], "script": [{"do": "spotlight", "id": "p9"}]}, set())
check("a drawing that is not XML is refused", any("not well-formed" in x for x in bad), str(bad))
check("a script that says nothing is refused", "the script says nothing" in bad, str(bad))
check("a script pointing at no part is refused", any("'p9'" in x for x in bad), str(bad))
sneaky = check_scene({"kind": "slide", "parts": [{"id": "p1", "type": "svg", "svg": '<svg viewBox="0 0 1 1" onload="x()"></svg>'}],
                      "script": [{"do": "say", "text": "hi"}]}, set())
check("a drawing with an event handler is refused", any("event handlers" in x for x in sneaky), str(sneaky))
fig = check_scene({"kind": "slide", "parts": [{"id": "p1", "type": "figure", "src": "elsewhere.png"}], "script": [{"do": "say", "text": "hi"}]}, {"mine.png"})
check("a figure not the unit's own is refused", any("not one of the unit's figures" in x for x in fig), str(fig))
quiz = {"kind": "quiz", "title": "Check", "questions": [{"q": "ReLU(-2)?", "options": ["0", "-2"], "answer": 0, "why": "clipped"}]}
check("a quiz with an answer among its options passes", check_scene(quiz, set()) == [])
check("a quiz whose answer is no option is refused",
      check_scene({"kind": "quiz", "title": "x", "questions": [{"q": "?", "options": ["a", "b"], "answer": 5}]}, set()) != [])

print("in words")
words = scene_text(SLIDE)
check("a slide is said with its equation, its drawing's labels and its narration",
      "$$a[z]=\\max(0,z)$$" in words and "labels: z" in words and "Narration: Negative in, zero out. So it bends." in words, words)
check("a quiz is said with its answer and why", "Answer: 0. clipped" in scene_text(quiz), scene_text(quiz))

print("OpenMAIC")
stage = {"scenes": [
    {"type": "slide", "order": 1, "title": "ReLU", "content": {"canvas": {"elements": [
        {"type": "text", "content": "<p><strong>ReLU</strong> clips</p>"}, {"type": "latex", "latex": "a=\\max(0,z)"}, {"type": "shape"}]}},
     "actions": [{"type": "spotlight", "elementId": "x"}, {"type": "speech", "text": "It clips."}]},
    {"type": "quiz", "order": 2, "title": "Check", "content": {"questions": [
        {"question": "ReLU(-1)?", "options": [{"label": "0", "value": "A"}, {"label": "-1", "value": "B"}], "answer": ["A"], "analysis": "clipped"}]},
     "actions": []}]}
turns = openmaic_turns(stage)
check("each OpenMAIC scene is a turn", len(turns) == 2)
check("a slide's text, equation and speech are kept, its shapes dropped",
      "ReLU clips" in turns[0]["text"] and "$$a=\\max(0,z)$$" in turns[0]["text"] and "Narration: It clips." in turns[0]["text"], turns[0]["text"])
check("a quiz's options are labelled", "A) 0 | B) -1" in turns[1]["text"], turns[1]["text"])

print("the page")
html = page("Unit", "sub", [SLIDE, quiz])
check("the page carries its scenes and cannot be closed early by them", "const SCENES = " in html and "</script>" not in html.split("const SCENES = ")[1].split(";\n")[0])

print("\n%d failed" % FAILED)
sys.exit(1 if FAILED else 0)
