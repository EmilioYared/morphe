"""Explain: a unit told as an animated explanation, the ways the app tells one, judged by what a learner would see.

A piece is one unit, frozen with its own copy of the text (from a library source, `Papers/<folder>/
<unit>`, a repository's plan, `state:<slug>/<unit>`, a correspondence a discovery run found,
`discovery:<run id>#<claim>`, read as `explain.py` reads it, or a node kept from a sitting,
`node:<source>/<unit>/<sitting>/<node>`, read as Diagrams shows it) and a quiz written once on it (six questions,
each settled by a sentence found in the unit): the key, kept while the text is unchanged.

Variants, on Claude (`--workflow`), each one the app tells with: `manim-voice` (a storyboard, a Manim
scene a beat paced to its voice, rendered with errors fed back, then looked at and repaired: a
finding explained, and the active flow's story), `manim-crux-fast` (the whole unit crux first, the
Story stage's crux style) with `manim-crux` its baseline, `video-manim` (the story-first video) and
`story` (the scenes the app draws). See `explainlab.py`.

Scored by a judge that sees only the frames and the narration: the share of the quiz it answers
right from them, and its ratings of clarity and of whether the pictures show what the words say;
and, by code, the share of scenes that were drawn at all.
"""
from __future__ import annotations

import hashlib
import os
from pathlib import Path

import explainlab
from common import ROOT, STATE, book_lines, read_partition

TASK, LABEL = "explain", "Visual explanation"
#: What the app tells with (the Story stage's styles, a finding explained) and the crux video's baseline.
VARIANTS = ("manim-voice", "manim-crux-fast", "manim-crux", "video-manim", "story")
METRICS = [{"key": "points", "label": "Points taught (the key)"}, {"key": "points_by_picture", "label": "Points the pictures carry"},
           {"key": "coverage", "label": "Covers the unit"}, {"key": "quiz_pictures", "label": "Quiz from the pictures alone"}, {"key": "quiz", "label": "Quiz from frames and words"},
           {"key": "matches", "label": "Pictures match words"}, {"key": "direct", "label": "Gets to the point"}]
FACTS = [{"key": "scenes", "label": "Scenes", "unit": "scenes"}, {"key": "words", "label": "Words said", "unit": "words"}]
LIBRARY = Path(os.environ["KE_LIBRARY"]) if os.environ.get("KE_LIBRARY") else ROOT / "library"


def _book(ref: str) -> tuple[Path, str]:
    where, unit = ref.rsplit("/", 1)
    if where.startswith("state:"):
        return STATE / where[len("state:"):] / "book.md", unit
    return LIBRARY / where / "book.md", unit


DISCOVERIES = Path(os.environ["KE_DISCOVERIES"]) if os.environ.get("KE_DISCOVERIES") else ROOT / "discoveries"
KNOWLEDGE = ROOT / "knowledge" / "taught"


def node_text(n: dict) -> str:
    """A kept node as Diagrams reads it: the tutor's words, the book's sentence, the mathematics and
    its reading, its symbols, and how it was framed."""
    m = n.get("math") or {}
    lines = ["WHAT WAS TAUGHT: %s" % n.get("title", ""), "The tutor said: %s" % n.get("taught", "")]
    if n.get("book_quote"):
        lines.append("The book says: %s" % n["book_quote"])
    if m.get("statement"):
        lines.append("As mathematics: %s" % m["statement"])
    if m.get("plain"):
        lines.append("In words: %s" % m["plain"])
    for s in m.get("symbols") or []:
        lines.append("Symbol %s: %s" % (s.get("symbol", ""), s.get("meaning", "")))
    framing = (n.get("categorical") or {}).get("framing")
    if framing:
        lines.append("Its shape, as taught: %s" % framing)
    return "\n".join(lines)


SOURCES = ROOT / "services" / "ingest" / "sandbox" / "sources"


def _special(ref: str) -> tuple[str, str, str] | None:
    """A correspondence or a kept node as (unit id, title, text); None for a unit of a source.
    `file:<name>` is a whole document kept for the sandbox alone, `sandbox/sources/<name>/book.md`
    (a PDF's text, say, that is tried here before it is ever added to the library)."""
    if ref.startswith("file:"):
        name = ref[len("file:"):]
        f = (SOURCES / name / "book.md").resolve()
        if SOURCES.resolve() not in f.parents:
            raise KeyError("no such sandbox source: %s" % name)
        text = f.read_text(encoding="utf-8")
        first = next((l[2:].strip() for l in text.splitlines() if l.startswith("# ")), name)
        return name, first, text
    if ref.startswith("discovery:"):
        import json
        import explain
        rid, _, n = ref[len("discovery:"):].partition("#")
        run = json.loads((DISCOVERIES / ("%s.json" % rid)).read_text(encoding="utf-8"))
        h = run["hypotheses"][int(n)]
        return "claim-%s" % n, h.get("title", ""), explain.material(run, h)
    if ref.startswith("node:"):
        import json
        source, unit, seq, node = ref[len("node:"):].split("/")
        rec = json.loads((KNOWLEDGE / source / ("%s.json" % unit)).read_text(encoding="utf-8"))
        n = next(x for x in rec["sittings"][seq]["nodes"] if x["id"] == node)
        return node, n.get("title", node), node_text(n)
    return None


def freeze(ref: str, old: dict | None) -> dict:
    special = _special(ref)
    if special:
        unit_id, title, text = special
        sha = hashlib.sha256(text.encode("utf-8")).hexdigest()
        old = old or {}
        key = old.get("key") if old.get("text_sha256") == sha else None
        if not key:
            quiz, cost = explainlab.make_quiz(text, title)
            key = {"quiz": quiz, "cost_usd": cost}
        return {"id": ref, "unit": unit_id, "title": title, "text": text, "text_sha256": sha, "key": key}
    book_md, unit_id = _book(ref)
    unit = next((u for u in read_partition(book_md)["units"] if u["id"] == unit_id), None)
    if unit is None:
        raise KeyError("no unit %s in %s" % (unit_id, book_md))
    text = "\n".join(book_lines(book_md)[unit["start_line"] - 1:unit["end_line"]])
    sha = hashlib.sha256(text.encode("utf-8")).hexdigest()
    old = old or {}
    key = old.get("key") if old.get("text_sha256") == sha else None
    if not key:
        quiz, cost = explainlab.make_quiz(text, unit.get("title", unit_id))
        key = {"quiz": quiz, "cost_usd": cost}
    plan = old.get("plan") if old.get("text_sha256") == sha else None
    return {"id": ref, "unit": unit_id, "title": unit.get("title", unit_id), "text": text, "text_sha256": sha, "key": key,
            "plan": plan or frozen_plan(book_md, unit_id, unit.get("title", unit_id))}


def frozen_plan(book_md: Path, unit_id: str, title: str) -> dict:
    """The unit's plan of ideas, frozen with the piece so the crux variant is measured against fixed
    ideas: the source's own plan when it has one, else one made now (on Sonnet) and not kept in the
    source's state. Only what the storyboard and the coverage score read is frozen."""
    from common import book_slug
    import sitting
    kept = sitting.read_plan(book_slug(book_md), unit_id) or sitting.plan_ideas(book_md, unit_id, title, "sonnet", write=False)
    return {"ideas": [{"title": i.get("title", ""), "crux": i.get("crux", ""), "needs": i.get("needs") or [],
                       "sentences": i.get("sentences") or []} for i in kept.get("ideas") or []],
            "from": "the source's plan" if sitting.read_plan(book_slug(book_md), unit_id) else "made for the sandbox"}


def coverage(item: dict, answer: dict | None) -> tuple[float | None, bool | None]:
    """The share of the piece's ideas with a scene that was drawn, and whether the first scene is on
    the crux: by code, for an answer whose scenes say which ideas they cover (manim-crux)."""
    ideas = ((item.get("plan") or {}).get("ideas")) or []
    scenes = (answer or {}).get("scenes") or []
    if not ideas or not any(s.get("ideas") for s in scenes):
        return None, None
    drawn = {x for s in scenes if s.get("rendered") for x in (s.get("ideas") or [])}
    share = sum(1 for k in range(len(ideas)) if "I%d" % (k + 1) in drawn) / len(ideas)
    crux = (answer or {}).get("crux")
    first = next((s for s in scenes if not s.get("roadmap")), None)
    return round(share, 3), bool(first and crux and crux in (first.get("ideas") or []))


def run(item: dict, model: str, version: str | None) -> dict:
    import local_llm
    if local_llm.is_local(model):
        raise RuntimeError("the visual mode's laboratory runs on Claude (its critic and judge look at pictures)")
    a = explainlab.explain(item, version or VARIANTS[0], model, log=lambda *_: None)
    return {"answer": a, "problems": a.get("problems") or [], "cost_usd": a.get("cost_usd") or 0, "model": model, "trace": None}


def score(item: dict, answer: dict | None) -> dict:
    scenes = (answer or {}).get("scenes") or []
    if not scenes:
        return {"usable": False, "quiz": 0.0, "matches": 0.0, "rendered": 0.0}
    rendered = sum(1 for s in scenes if s.get("frame")) / len(scenes)
    j = explainlab.judge(answer, (item.get("key") or {}).get("quiz") or [])
    if "error" in j:
        # One more try before the piece scores 0: a reply that could not be read is not a verdict.
        again = explainlab.judge(answer, (item.get("key") or {}).get("quiz") or [])
        again["judge_cost_usd"] = (again.get("judge_cost_usd") or 0) + (j.get("judge_cost_usd") or 0)
        j = again
    if "error" in j:
        return {"usable": True, "quiz": 0.0, "quiz_pictures": 0.0, "matches": 0.0, "rendered": rendered, "scenes": len(scenes),
                "judge_error": j["error"], "judge_cost_usd": j["judge_cost_usd"]}
    drift = [s["sync"]["drift"] for s in scenes if s.get("sync")]
    cov, crux_first = coverage(item, answer)
    words = sum(len(" ".join(s.get("narration") or []).split()) for s in scenes)
    # The same point-by-point key the tutor is scored on, when the piece has one (`explain.py key <set>`).
    pts = {}
    key_points = (item.get("key") or {}).get("points") or []
    if key_points:
        pj = explainlab.point_judge(answer, key_points)
        j["judge_cost_usd"] = (j.get("judge_cost_usd") or 0) + (pj.get("cost_usd") or 0)
        pts = ({"points": pj["points"], "points_by_picture": pj["by_picture"], "point_marks": pj["marks"]}
               if "error" not in pj else {"points_error": pj["error"]})
    return {"usable": True, **pts, "quiz": j["quiz"], "quiz_pictures": j.get("quiz_pictures", 0.0), "pictures_right": j.get("pictures_right"),
            "drift": round(sum(drift) / len(drift), 2) if drift else None, "matches": (j["matches"] - 1) / 4, "frame_scores": j.get("frames", []), "clear": (j["clear"] - 1) / 4,
            "faithful": (j["faithful"] - 1) / 4, "rendered": rendered,
            **({"coverage": cov, "crux_first": crux_first} if cov is not None else {}),
            **({"first_scene_s": answer["times"]["first_scene"], "board_s": answer["times"]["board"], "all_s": answer["times"]["all"],
                "watch_s": round(sum((s.get("sync") or {}).get("video", 0) for s in scenes), 1),
                "steps_s": {k: round(sum((s.get("times") or {}).get(k, 0) for s in scenes), 1) for k in ("voice", "code", "render", "critic", "repair")}}
               if (answer or {}).get("times") else {}), "scenes": len(scenes), "right": j["right"], "words": words,
            **({"direct": (j["direct"] - 1) / 4} if j.get("direct") else {}),
            "asked": j["asked"], "why": j["why"], "judge_cost_usd": j["judge_cost_usd"]}


def summarize(rows: list[dict]) -> dict:
    return {"scenes": sum(r["score"].get("scenes", 0) for r in rows), "words": sum(r["score"].get("words", 0) for r in rows)}


def line(item: dict, answer, sc: dict) -> str:
    return "%d scenes, %.0f%% drawn%s%s; quiz %d of %d from frames and words, %s from the pictures alone; pictures match words %.0f%%%s" % (
        sc.get("scenes", 0), 100 * sc["rendered"],
        "; %.0f%% of the key's points taught, %.0f%% by the pictures" % (100 * sc["points"], 100 * sc["points_by_picture"]) if sc.get("points") is not None else "",
        "; covers %.0f%% of the ideas%s" % (100 * sc["coverage"], ", crux first" if sc.get("crux_first") else "") if sc.get("coverage") is not None else "",
        sc.get("right", 0), sc.get("asked", 0), sc.get("pictures_right", "?"), 100 * sc["matches"],
        "; voice drift %.1fs a beat" % sc["drift"] if sc.get("drift") is not None else "")


def main() -> None:
    """`python pipeline/sandbox_tasks/explain.py key <set>`: give every piece that has none the
    point-by-point key the tutor is scored on, so a video and a tutor are judged against the same points."""
    import argparse
    import json
    import sys

    import unitplan
    from sandbox_tasks import unit as unit_task
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=main.__doc__)
    ap.add_argument("cmd", choices=["key"])
    ap.add_argument("set")
    a = ap.parse_args()
    from sandbox import SETS
    path = SETS / ("%s.json" % a.set)
    doc = json.loads(path.read_text(encoding="utf-8"))
    for item in doc["items"]:
        if (item.get("key") or {}).get("points"):
            continue
        k = unit_task.make_key({"title": item["title"], "sentences": unitplan.text_sentences(item["text"])})
        item.setdefault("key", {}).update(points=k["points"], points_cost_usd=k["cost_usd"])
        print("%s: %d points, $%.2f" % (item["id"], len(k["points"]), k["cost_usd"]), flush=True)
        path.write_text(json.dumps(doc, indent=1, ensure_ascii=False), encoding="utf-8", newline="")


if __name__ == "__main__":
    main()
