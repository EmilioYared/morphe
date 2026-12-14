"""A whole unit taught as a classroom (unit@v5, 2026-12-06): slides whose parts the narration points
at, and quizzes between ideas, after OpenMAIC (github.com/THU-MAIC/OpenMAIC, MIT).

What it borrows: a lesson is data, not video. A scene is a slide of parts, each with an id (a line of
text, a list, an equation, a table, a drawing in SVG, the book's own figure, code) and a script that
reveals and spotlights those parts as the narration reaches them, so the voice stays short and the
picture carries the idea; a player plays it with no model calls. Quizzes sit between ideas.

What it changes: the teaching is the model's own (the learner's call, 2026-12-06): any order,
analogies and examples from outside the unit, its own pictures. What is held is coverage: an outline
in which every sentence of the unit is a scene's or set aside with a reason (checked by code), every
scene written with the whole unit in view (OpenMAIC writes each from its outline line alone), and a
check of everything taught against every sentence, with scenes added for what it missed.

Flow: outline, checked by code (once more if a sentence is unplaced); scenes written four at a time,
each checked by code (ids, references, drawings that parse) and repaired once; the coverage check
(Haiku); scenes added for what was missed.

Result: `turns` (each scene said in words, for the judge) and `scenes` (for the player).
"""
from __future__ import annotations

import json
import re
import threading
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor

from workflow import Trace, register

FLOW_V5 = {
    "nodes": [
        {"id": "outline", "kind": "model", "label": "Outline the classroom: scenes, each the sentences it covers", "at": [0, 0],
         "match": ["outline", "outline again"]},
        {"id": "placed", "kind": "code", "label": "Every sentence in a scene or set aside", "at": [1, 0], "match": ["outline checked*"]},
        {"id": "scenes", "kind": "model", "label": "Write each scene: a slide and its script, or a quiz (four at a time)", "at": [2, 0],
         "match": ["scene *"]},
        {"id": "checked", "kind": "code", "label": "Ids, references and drawings that parse; one repair", "at": [3, 0],
         "match": ["check scene *", "scene * repair"]},
        {"id": "cover", "kind": "model", "label": "Everything taught against every sentence (Haiku)", "at": [4, 0], "match": ["cover", "cover checked"]},
        {"id": "add", "kind": "model", "label": "Scenes for what it missed", "at": [5, 0], "match": ["add"]},
        {"id": "end", "kind": "end", "label": "The classroom", "at": [6, 0]},
    ],
    "edges": [["outline", "placed", ""], ["placed", "outline", "unplaced, once"], ["placed", "scenes", ""],
              ["scenes", "checked", ""], ["checked", "cover", ""], ["cover", "add", "missed or wrong"],
              ["cover", "end", "nothing missed"], ["add", "end", ""]],
}

FREEDOM = """## HOW YOU TEACH

You are teaching one unit of a source to one adult learner, as a classroom: slides you narrate and quizzes between ideas. The teaching is yours. You do not have to follow the source's order, its examples or its way of explaining: choose the order that makes the ideas clearest, start where the learner's understanding should start, and use your own examples, analogies and pictures, from outside the unit when they help. What you must do is cover everything the unit teaches: every definition, claim, reason, step, example's point, result and caveat, so that a learner who finished the classroom would know all of it. Nothing false, and nothing the unit contradicts."""

OUTLINE = FREEDOM + """

## NOW: THE OUTLINE

Plan the classroom as scenes, in the order the learner will meet them. A scene is a slide (one idea, or one step of one, that a slide and a minute of narration can carry) or a quiz (two to four questions on what the scenes just before it taught, after each main idea). Ten to twenty scenes for a unit of a few thousand words; more when it teaches more.

Every numbered sentence of the unit goes to the scenes that teach it (a sentence may go to several), or to "set_aside" with a reason when it teaches nothing (a heading, a credit, a reference to another chapter, a figure's file name).

Reply with JSON only:
{"scenes": [{"kind": "slide" or "quiz", "title": "...", "purpose": "what the learner gets from it, in one sentence", "approach": "how you will explain it: the example, analogy or picture", "sentences": [3, 4, "7-9"]}], "set_aside": [{"sentences": [1], "why": "..."}]}"""

SCENE = FREEDOM + """

## NOW: ONE SCENE

You are given the whole unit, the classroom's outline, and the scene to write. Write that scene only, teaching what its sentences teach, in the way its outline line says (improve on it if you see a better way). The scenes before and after it teach their own parts: do not repeat them.

A slide is a 16:9 page of at most six parts, laid out by the player in reading order, top to bottom (a part may say "side": "left" or "right" to sit in two columns). Its script is what happens while it plays: "reveal" shows a part that starts hidden, "spotlight" lights a part while the next sentences are said, "say" is narration. Point, then speak: reveal or spotlight a part, then say what it shows. The narration is spoken: one to three sentences a "say", plain words, never reading the slide aloud word for word, never "in this slide". The slide carries the idea: the equation, the drawing, the numbers; the voice says why.

Parts ("id" is yours: "p1", "p2", ...):
- {"id", "type": "text", "text": "..."}: one or two lines. **bold** and $inline maths$ allowed.
- {"id", "type": "bullets", "items": ["...", "..."]}: at most five short items.
- {"id", "type": "math", "latex": "..."}: one displayed equation, KaTeX.
- {"id", "type": "table", "header": ["...", "..."], "rows": [["...", "..."]]}: real numbers when the idea is numerical.
- {"id", "type": "svg", "svg": "<svg viewBox=\\"0 0 W H\\" ...>...</svg>", "alt": "what the drawing shows"}: your own drawing (axes and plotted lines, a network of nodes and arrows, a diagram). Well-formed XML, a viewBox, no script, text in <text> elements, colours from #1f2937 (ink), #2563eb (blue), #dc2626 (red), #16a34a (green), #d97706 (amber), #9ca3af (grey). Compute coordinates carefully: a plotted function's points must be its true values, scaled.
- {"id", "type": "figure", "src": "<one of the unit's figure paths, exactly>", "caption": "..."}: the book's own figure.
- {"id", "type": "code", "code": "..."}.
Add "hidden": true to a part the script reveals.

A quiz is two to four questions on what the scenes before it taught, each with three or four options, the index of the right one (from 0), and why it is right; a "say" before it introduces it in a sentence.

Reply with JSON only, one of:
{"kind": "slide", "title": "...", "parts": [...], "script": [{"do": "reveal", "id": "p2"}, {"do": "spotlight", "id": "p1"}, {"do": "say", "text": "..."}]}
{"kind": "quiz", "title": "...", "intro": "...", "questions": [{"q": "...", "options": ["...", "..."], "answer": 0, "why": "..."}]}"""

REPAIR = "\n\nYour scene below has problems, listed after it. Write the whole scene again with each fixed. Reply with JSON only."

ADD = FREEDOM + """

## NOW: WHAT THE CLASSROOM MISSED

A check of the whole classroom against the unit found the points below missing or wrong. Write one to three new scenes (slides, under the rules for a scene) that teach each missing point and correct each error, to be played at the end before the closing. Reply with JSON only: {"scenes": [<scene>, ...]}, each scene as a single scene is written."""

PARTS = ("text", "bullets", "math", "table", "svg", "figure", "code")
WORKERS = 4


def _json(text: str):
    from common import extract_json
    try:
        return extract_json(text or "")
    except (ValueError, TypeError):
        return None


def _numbers(value) -> set[int]:
    import unitplan
    return set(unitplan.refs(value))


def check_outline(doc, sents: list[dict]) -> tuple[list[dict], list[str]]:
    if not isinstance(doc, dict) or not isinstance(doc.get("scenes"), list) or not doc["scenes"]:
        return [], ["the reply is not an outline of scenes"]
    scenes = [s for s in doc["scenes"] if isinstance(s, dict) and s.get("title")]
    placed = set()
    for s in scenes:
        placed |= _numbers(s.get("sentences") or [])
    for x in doc.get("set_aside") or []:
        if isinstance(x, dict):
            placed |= _numbers(x.get("sentences") or [])
    unplaced = [s["n"] for s in sents if s["n"] not in placed and s.get("kind") != "blank"]
    return scenes, (["sentences in no scene and not set aside: %s" % ", ".join(map(str, unplaced))] if unplaced else [])


def check_scene(sc, figures: set[str]) -> list[str]:
    if not isinstance(sc, dict) or sc.get("kind") not in ("slide", "quiz"):
        return ["the reply is not a slide or a quiz"]
    out = []
    if sc["kind"] == "quiz":
        qs = sc.get("questions") or []
        if not qs:
            out.append("a quiz with no questions")
        for k, q in enumerate(qs, 1):
            opts = q.get("options") or []
            if not q.get("q") or len(opts) < 2:
                out.append("question %d needs a question and at least two options" % k)
            if not isinstance(q.get("answer"), int) or not 0 <= q["answer"] < len(opts):
                out.append("question %d's answer is not the index of one of its options" % k)
        return out
    parts = sc.get("parts") or []
    if not parts:
        out.append("a slide with no parts")
    ids = set()
    for p in parts:
        pid = str(p.get("id") or "")
        if not pid or pid in ids:
            out.append("every part needs an id of its own (%r)" % pid)
        ids.add(pid)
        kind = p.get("type")
        if kind not in PARTS:
            out.append("part %s has an unknown type %r" % (pid, kind))
        elif kind == "svg":
            svg = str(p.get("svg") or "")
            try:
                root = ET.fromstring(svg)
                if not root.tag.endswith("svg") or not root.get("viewBox"):
                    out.append("part %s: the drawing needs an <svg> root with a viewBox" % pid)
                if "script" in svg.lower() or re.search(r"\son\w+=", svg):
                    out.append("part %s: no script or event handlers in a drawing" % pid)
            except ET.ParseError as e:
                out.append("part %s: the drawing is not well-formed XML (%s)" % (pid, e))
        elif kind == "figure" and p.get("src") not in figures:
            out.append("part %s: %r is not one of the unit's figures" % (pid, p.get("src")))
        elif kind == "math" and not str(p.get("latex") or "").strip():
            out.append("part %s: an empty equation" % pid)
    script = sc.get("script") or []
    if not any(s.get("do") == "say" and str(s.get("text") or "").strip() for s in script):
        out.append("the script says nothing")
    for s in script:
        if s.get("do") in ("reveal", "spotlight") and s.get("id") not in ids:
            out.append("the script points at %r, which is not a part" % s.get("id"))
        elif s.get("do") not in ("reveal", "spotlight", "say"):
            out.append("the script has an unknown step %r" % s.get("do"))
    return out


def _svg_words(svg: str) -> str:
    return " ".join(t.strip() for t in re.findall(r"<text[^>]*>([^<]*)</text>", svg or "") if t.strip())


def scene_text(sc: dict) -> str:
    """A scene in words, as the coverage check and the judge read it: the slide's parts, then what is said."""
    out = ["## %s" % sc.get("title", "")]
    if sc.get("kind") == "quiz":
        if sc.get("intro"):
            out.append(sc["intro"])
        for k, q in enumerate(sc.get("questions") or [], 1):
            opts = q.get("options") or []
            right = opts[q["answer"]] if isinstance(q.get("answer"), int) and 0 <= q["answer"] < len(opts) else "?"
            out.append("Q%d. %s\nOptions: %s\nAnswer: %s. %s" % (k, q.get("q", ""), " | ".join(map(str, opts)), right, q.get("why", "")))
        return "\n\n".join(out)
    for p in sc.get("parts") or []:
        kind = p.get("type")
        if kind == "text":
            out.append(str(p.get("text", "")))
        elif kind == "bullets":
            out.append("\n".join("- %s" % x for x in p.get("items") or []))
        elif kind == "math":
            out.append("$$%s$$" % p.get("latex", ""))
        elif kind == "table":
            head = p.get("header") or []
            rows = p.get("rows") or []
            out.append("\n".join(["| %s |" % " | ".join(map(str, head)), "|%s|" % "---|" * len(head)]
                                 + ["| %s |" % " | ".join(map(str, r)) for r in rows]))
        elif kind == "svg":
            words = _svg_words(p.get("svg", ""))
            out.append("[drawing: %s%s]" % (p.get("alt", ""), ("; labels: " + words) if words else ""))
        elif kind == "figure":
            out.append("[the book's figure: %s]" % p.get("caption", ""))
        elif kind == "code":
            out.append("```\n%s\n```" % p.get("code", ""))
    said = " ".join(str(s.get("text", "")).strip() for s in sc.get("script") or [] if s.get("do") == "say")
    out.append("Narration: " + said)
    return "\n\n".join(out)


def _unit_message(title: str, sents: list[dict], figures: list[dict], seen: str, earlier: str) -> str:
    import unitplan
    out = ["# UNIT: %s" % title, "", "## THE UNIT'S SENTENCES", "", unitplan.numbered(sents), "", "## THE UNIT'S FIGURES", ""]
    out += (["- src: `%s` (%s)" % (f["path"], f["label"]) for f in figures] if figures else ["None."])
    out += ["", "## WHAT THE LEARNER HAS SEEN", "", seen or "Nothing recorded."]
    if earlier:
        out += ["", "## EARLIER UNITS OF THIS SOURCE", "", earlier]
    return "\n".join(out)


def _outline_text(scenes: list[dict]) -> str:
    return "\n".join("%d. [%s] %s: %s (approach: %s; sentences %s)" % (
        k, s.get("kind"), s.get("title"), s.get("purpose", ""), s.get("approach", ""), s.get("sentences"))
        for k, s in enumerate(scenes, 1))


@register("unit", "v5", "The unit as a classroom, after OpenMAIC: slides whose parts the narration reveals and "
                        "spotlights, quizzes between ideas, played without video. The teaching is the model's own "
                        "(order, examples, pictures); coverage is held by an outline that places every sentence, "
                        "scenes written with the whole unit in view, and a check with scenes added for what it missed.",
          FLOW_V5)
def v5(inp: dict, model: str, t: Trace) -> dict:
    import teach
    import unitplan
    from workflows.unit import COVER_MODEL, _ask_with

    p = inp["plan"]
    sents = inp["sentences"]
    figures = teach.figures(p.get("material") or "")
    srcs = {f["path"] for f in figures}
    unit = _unit_message(p["title"], sents, figures, inp.get("seen") or "", inp.get("earlier") or "")
    lock = threading.Lock()

    # The outline: every sentence placed, asked once more if one is not.
    doc = _json(t.ask("outline", unit, OUTLINE, timeout=900).get("text"))
    scenes, problems = check_outline(doc, sents)
    t.note("outline checked", ok=not problems, scenes=len(scenes), problems=problems)
    if problems:
        again = "%s\n\n## YOUR OUTLINE\n\n%s\n\n## ITS PROBLEMS\n\n- %s\n\nWrite the whole outline again with each fixed." % (
            unit, json.dumps(doc, ensure_ascii=False)[:20000], "\n- ".join(problems))
        doc2 = _json(t.ask("outline again", again, OUTLINE, timeout=900).get("text"))
        scenes2, problems2 = check_outline(doc2, sents)
        t.note("outline checked again", ok=not problems2, scenes=len(scenes2), problems=problems2)
        if scenes2:
            scenes = scenes2
    if not scenes:
        return {"failed": "no outline of scenes"}
    outline = _outline_text(scenes)

    def write(k: int, line: dict) -> dict:
        ask = "%s\n\n## THE CLASSROOM'S OUTLINE\n\n%s\n\n## THE SCENE TO WRITE: %d\n\n%s" % (
            unit, outline, k, json.dumps(line, ensure_ascii=False))
        reply = t.ask("scene %d" % k, ask, SCENE, timeout=900).get("text") or ""
        sc = _json(reply)
        bad = check_scene(sc, srcs)
        with lock:
            t.note("check scene %d" % k, ok=not bad, problems=bad)
        if bad:
            fix = "%s\n\n## YOUR SCENE\n\n%s\n\n## ITS PROBLEMS\n\n- %s" % (ask, reply[:30000], "\n- ".join(bad))
            sc2 = _json(t.ask("scene %d repair" % k, fix, SCENE + REPAIR, timeout=900).get("text"))
            bad2 = check_scene(sc2, srcs)
            with lock:
                t.note("check scene %d again" % k, ok=not bad2, problems=bad2)
            if not bad2 or (isinstance(sc2, dict) and len(bad2) < len(bad)):
                sc = sc2
        if not isinstance(sc, dict):
            sc = {"kind": "slide", "title": line.get("title", ""), "parts": [{"id": "p1", "type": "text", "text": line.get("purpose", "")}],
                  "script": [{"do": "say", "text": line.get("purpose", "")}], "broken": True}
        sc.setdefault("title", line.get("title", ""))
        return sc

    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        written = list(pool.map(lambda kv: write(*kv), list(enumerate(scenes, 1))))

    # Coverage: everything taught, against every sentence; scenes added for what was missed.
    whole = "\n\n".join(scene_text(s) for s in written)
    c = unitplan.read_cover(_ask_with(t, "cover", unitplan.cover_all_message(sents, whole), unitplan.COVER, COVER_MODEL).get("text") or "")
    t.note("cover checked", ok=not (c["missing"] or c["wrong"]), **c)
    if c["missing"] or c["wrong"]:
        ask = "%s\n\n## THE CLASSROOM'S OUTLINE\n\n%s\n\n## WHAT IT MISSED OR GOT WRONG\n\n- %s" % (
            unit, outline, "\n- ".join(["missed: " + x for x in c["missing"]] + ["wrong: " + x for x in c["wrong"]]))
        more = _json(t.ask("add", ask, ADD + "\n\n" + SCENE.split("## NOW: ONE SCENE", 1)[1], timeout=900).get("text"))
        extra = [s for s in (more or {}).get("scenes") or [] if not check_scene(s, srcs)]
        t.note("added", ok=bool(extra), scenes=len(extra))
        last_is_close = written and written[-1].get("kind") == "slide" and len(written) > 2
        at = len(written) - 1 if last_is_close else len(written)
        written[at:at] = extra

    return {"turns": [{"sitting": 1, "text": scene_text(s), "title": s.get("title")} for s in written],
            "scenes": written, "outline": scenes,
            "reply": {"cost_usd": t.cost, "model": t.answered_by or model}}
