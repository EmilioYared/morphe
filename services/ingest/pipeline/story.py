"""A unit told as a story: scenes, each a picture that changes while a few sentences are said.

Beside the tutor, touching nothing of it (`story/PLAN.md` says why). The tutor teaches the author's
text in the author's order and speaks its doubts; a story is made for understanding: what the unit
teaches as *ideas* (each the question it answers, the sentences it rests on wherever they sit in
the unit, what it depends on, the confusion a newcomer will have), told in an arc (a hook with
stakes, the naive attempt and why it fails, the insight, the mechanism on real numbers, the payoff,
a recap), as scenes whose visual changes with the narration.

What keeps it honest is checked by code, not said aloud:

- every quoted sentence is found in the unit (`common.locate`); an idea whose sentences cannot be
  found is marked `grounded: false`, and the scenes built on it carry the mark;
- what comes from outside the unit is allowed and flagged as background on its scene;
- a unit is told after what the learner watched from the sources it is directly linked to by
  citation (it cites them, or they cite it), recalled by name and never taught again; every
  assumption a story makes must trace to a lesson watched, or it is dropped;
- a unit is told after the ones before it: their stories (or, untold, their headings) are in the
  brief, so it recalls what they taught instead of teaching it again, and says what it assumed;
- every visual is checked before it is kept: an equation's steps, a diagram's arrows between its
  own boxes, a figure the unit has, a table's rows of one width; a plot, grid or net by the app's
  own check (`apps/web/scripts/vizcheck.ts`), so a scene that is kept is one the learner will see.

    story.py <book.md> --unit 001-01 [--model sonnet]
    story.py <book.md> --unit 001-01 --show

Writes `packages/tutor/state/<source>/story/<unit>.json`.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from datetime import date, datetime
from pathlib import Path

import claude_cli
from common import ROOT, STATE, book_lines, book_slug, extract_json, locate, read_partition
from teach import CAPTION_CHARS, FIGURE_CAPTION, FIGURE_LINK, _label, figures

BEATS = ["hook", "attempt", "insight", "mechanism", "payoff", "recap"]
VISUALS = {"equation", "diagram", "plot", "grid", "net", "figure", "numbers", "statement"}
WEB = ROOT / "apps" / "web"
MAX_SCENES = 14
UNIT_CHARS = 60000

BRIEF = """You turn one unit of a source (a chapter, a section, a paper) into a short animated
explanation, the way the best explainers do: Grant Sanderson (3Blue1Brown), Steve Brunton, Zachary
Huang. Not a summary and not a lecture in the author's order: a story a newcomer can follow, told in
scenes, each a picture that changes while a few sentences are said.

How they explain, and how you must:
- Start from the problem and why anyone would care, with a concrete case, before any definition.
- Concrete before abstract: real numbers, a small example run by hand, then the general rule as a
  summary of what was just seen.
- One running picture the rest hangs on, built up a piece at a time, never a wall of symbols at once.
- Lean on what a newcomer already knows (a derivative, a neural network, a least-squares fit) and on
  analogy; mark that scene `"background": true` when it brings in what the unit does not say.
- Make the learner predict before you tell them, at least twice in the story.
- Show where the idea is beautiful or surprising, not only that it works.
- Write any symbol or formula in the narration, the predictions and the notes as inline LaTeX
  between dollar signs ($u_t$, $\lambda_1 u u_x$), never as plain text like u_t.
- Speak plainly, in short spoken sentences. Never say what you checked or did not check, never say
  "the author claims" as a hedge, never mention the text you were given. Doubts are not narration.
- Be as short and direct as the ideas allow. Say each thing once. No filler: no "let's dive in", no
  "now here's where it gets interesting", no restating what the last scene said, no praise of the
  idea before it is shown. Every sentence either shows something new or connects two things shown.
  Use fewer scenes when fewer are enough.

First read the unit and list its ideas (at most eight): what each answers, the exact sentences of the
unit it rests on (copied character for character, one sentence each, so they can be found), which
ideas it needs first, and the confusion a newcomer is likely to have about it.

If THE EARLIER LESSONS say what this source has already taught, the learner has watched them. Treat
what they taught as known: recall it in one sentence where it is needed, reuse their running picture
and names, and spend the scenes on what is new in this unit. Never derive again what an earlier
lesson derived. List in "assumes" the earlier ideas you lean on, by the words the earlier lessons
used.

If TAUGHT IN OTHER SOURCES lists lessons the learner watched from papers this source cites, or that
cite it, the same holds across sources: recall what they taught in one sentence, naming the source
("as in Raissi et al."), reuse their notation or say plainly where this source's differs, and make the
story about what this source changes or adds: a new equation, a new difficulty, a change to the
method, a new result. Do not teach again what those lessons taught.

Then tell it in scenes (at most fourteen), in the order that makes it understood, which need not be
the author's. Each scene has a beat, in this order overall though a beat may span several scenes:
hook (a concrete puzzle with stakes), attempt (the obvious approach and why it falls short), insight
(the key idea), mechanism (how it works, on real numbers), payoff (what it buys, a result, why it is
beautiful), recap (the whole picture in a few sentences).

Each scene has 2 to 5 narration sentences and one visual that changes as they are said; its i-th
step goes with the i-th sentence. Visuals:
- {"kind": "equation", "steps": [{"tex": "<LaTeX>", "note": "<a few words>"}, ...]}: a formula
  becoming the next, one step a sentence.
- {"kind": "diagram", "nodes": [{"id": "a", "label": "...", "group": "<optional>"}], "edges":
  [{"from": "a", "to": "b", "label": "<optional>"}], "direction": "right" | "down"}: boxes and
  arrows, revealed in the order listed as the sentences go.
- {"kind": "numbers", "columns": ["...", "..."], "rows": [["...", "..."], ...]}: a small table of
  real values (at most 8 rows).
- {"kind": "figure", "label": "Figure 1"}: the book's own figure, by a label from THE FIGURES.
- {"kind": "statement", "text": "<one sentence held large>"}.
- A live figure the learner can move: {"kind": "plot", "x": [a, b], "curves": [{"f": "<expr>",
  "label": "..."}], "params": [{"name": "k", "from": 0, "to": 5, "value": 1, "label": "..."}],
  "caption": "..."}. Expressions are arithmetic only, in x and declared parameters: + - * / ^,
  brackets, abs sign sqrt exp log log2 log10 sin cos tan atan tanh floor ceil round min max pow relu
  sigmoid step, pi, e. Use one whenever the point is a quantity changing.

A scene may add "predict": {"question": "...", "answer": "..."}, asked before its narration is
shown, with its answer once the learner has guessed. The narration comes after both, so it never
asks the question again or says "guess first"; it goes on from the answer.

Reply with one JSON object and nothing else:
{"title": "<the story's title>", "question": "<the one question the story answers>",
 "assumes": [{"from": "<the unit id of an earlier lesson of this source, or <source>/<unit> for a lesson from another source, as the brief names it>",
              "idea": "<what it taught, which this story recalls instead of teaching>"}],
 "ideas": [{"id": "i1", "idea": "...", "answers": "...", "quotes": ["<exact sentence>", ...],
            "needs": ["i0"], "confusion": "..."}],
 "scenes": [{"id": "s1", "beat": "hook", "title": "...", "narration": ["...", "..."],
             "visual": {...}, "predict": {...}, "ideas": ["i1"], "background": false}]}"""

# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
BRIEF_LOCAL = BRIEF


# ---------------------------------------------------------------- reading the unit


def unit_of(book_md: Path, unit_id: str) -> tuple[dict, str]:
    unit = next((u for u in read_partition(book_md)["units"] if u["id"] == unit_id), None)
    if unit is None:
        raise KeyError("no unit %s in the partition" % unit_id)
    lines = book_lines(book_md)
    return unit, "\n".join(lines[unit["start_line"] - 1:unit["end_line"]])


LOOK_PAST = 10  # lines past an image in which its caption may still come


def unit_figures(text: str) -> list[dict]:
    """The unit's figures, as the tutor finds them, with one more look for a caption it missed.

    A converter can lift the words drawn inside a figure ("Exact Prediction", an axis name) out as
    a line of text between the image and its caption, and the tutor's finder stops at the first
    line that is not a caption. Here an image left unnumbered is looked past short lines like
    those, up to the next image, for a caption that names it. The tutor's finder is not changed.
    """
    figs = figures(text)
    lines = text.replace("\r\n", "\n").split("\n")
    for f in figs:
        if f["numbered"]:
            continue
        at = next((i for i, ln in enumerate(lines) if f["path"] in ln), None)
        if at is None:
            continue
        for nxt in lines[at + 1:at + 1 + LOOK_PAST]:
            t = nxt.strip()
            if FIGURE_LINK.search(t):
                break
            c = FIGURE_CAPTION.match(t)
            if c:
                f.update({"label": _label(c.group(1), c.group(2)), "numbered": True,
                          "caption": t[c.end():].strip(" .:-—")[:CAPTION_CHARS].rstrip()})
                break
            if len(t.split()) > 8:  # a sentence of prose, not a label drawn in the figure
                break
    return figs


# ---------------------------------------------------------------- what other sources taught

SEEN = ROOT / "knowledge" / "seen"
LIBRARY = Path(os.environ.get("KE_LIBRARY") or ROOT / "library")
TITLE_KEY = 25  # a title shorter than this, flattened, matches too much to count as cited


def _key(t: str) -> str:
    return re.sub(r"[^a-z0-9]", "", t.lower())


def source_title(book_md: Path) -> str:
    """A source's title as its own text gives it: the longest of its first headings (a paper's
    title stands among its journal's banner and "Introduction"), else its source.json's, else its
    folder's name. The outline's guess can be the journal's header."""
    try:
        lines = Path(book_md).read_text(encoding="utf-8").splitlines()[:120]
    except OSError:
        lines = []
    heads = [ln.lstrip("#").strip() for ln in lines if ln.startswith("#")][:4]
    best = max(heads, key=len, default="")
    if len(best.split()) >= 4:
        return best
    try:
        return json.loads((Path(book_md).parent / "source.json").read_text(encoding="utf-8")).get("title") or Path(book_md).parent.name
    except (OSError, ValueError):
        return Path(book_md).parent.name


def references_text(book_md: Path) -> str:
    """What a source cites: its text after its last "References" heading, or the whole of it when
    it has none."""
    try:
        text = Path(book_md).read_text(encoding="utf-8")
    except OSError:
        return ""
    heads = list(re.finditer(r"(?m)^#+\s*(References|Bibliography)\b.*$", text))
    return text[heads[-1].start():] if heads else text


def linked(book_md: Path) -> list[dict]:
    """The sources in the library this one is directly linked to by citation, either way: those
    whose title its reference list holds ("cites"), and those whose reference list holds its title
    ("cited by"). Direct links only; a source related but not cited is not found here."""
    own = Path(book_md).resolve()
    own_key = _key(source_title(own))
    own_refs = _key(references_text(own))
    out = []
    for other in sorted(LIBRARY.glob("*/*/book.md")):
        if other.resolve() == own:
            continue
        title = source_title(other)
        k = _key(title)
        if len(k) > TITLE_KEY and k in own_refs:
            out.append({"book_md": other, "title": title, "how": "cites"})
        elif len(own_key) > TITLE_KEY and own_key in _key(references_text(other)):
            out.append({"book_md": other, "title": title, "how": "cited by"})
    return out


def seen_path(source: str, unit_id: str) -> Path:
    return SEEN / source / ("%s.json" % unit_id)


def mark_seen(book_md: Path, unit_id: str, when: str | None = None) -> Path:
    """Record that the learner watched a unit's story to its end: what it taught, as it was then, so
    a story made later from another source can build on it. A story only made, never watched,
    taught nothing."""
    story = json.loads(story_path(book_md, unit_id).read_text(encoding="utf-8"))
    recap = next((s["narration"] for s in reversed(story.get("scenes", [])) if s.get("beat") == "recap"), [])
    rec = {"source": book_slug(book_md), "source_title": source_title(book_md), "unit": unit_id,
           "unit_title": story.get("unit_title", ""), "title": story.get("title", ""), "question": story.get("question", ""),
           "ideas": [d["idea"] for d in story.get("ideas", [])], "recap": recap,
           "watched": when or datetime.now().isoformat(timespec="seconds")}
    out = seen_path(rec["source"], unit_id)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(rec, indent=1, ensure_ascii=False), encoding="utf-8")
    return out


def taught_elsewhere(book_md: Path) -> list[dict]:
    """What the learner watched from the sources this one is directly linked to by citation."""
    out = []
    for link in linked(book_md):
        slug = book_slug(link["book_md"])
        for f in sorted((SEEN / slug).glob("*.json")):
            try:
                d = json.loads(f.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                continue
            out.append({"source": slug, "source_title": link["title"], "how": link["how"], "unit": d.get("unit", f.stem),
                        "unit_title": d.get("unit_title", ""), "question": d.get("question", ""),
                        "ideas": d.get("ideas", []), "recap": d.get("recap", [])})
    return out


def elsewhere_text(items: list[dict]) -> str:
    if not items:
        return "(none: no lesson watched from a source this one cites or is cited by)"
    how = {"cites": "this source cites it", "cited by": "it cites this source"}
    return "\n\n".join("### %s/%s: %s, %s (%s; watched)\nIt answered: %s\nIts ideas:\n%s\nIts recap: %s" % (
        d["source"], d["unit"], d["source_title"], d["unit_title"], how.get(d["how"], d["how"]), d["question"],
        "\n".join("- " + i for i in d["ideas"]), " ".join(d["recap"])) for d in items)


def earlier(book_md: Path, unit_id: str) -> list[dict]:
    """What the units before this one in the source taught, as far as anything recorded says: an
    earlier unit's story (its question, ideas and recap), or, with no story, its headings."""
    units = [u for u in read_partition(book_md)["units"] if u.get("role", "body") == "body"]
    ids = [u["id"] for u in units]
    if unit_id not in ids:
        return []
    lines = book_lines(book_md)
    out = []
    for u in units[:ids.index(unit_id)]:
        f = story_path(book_md, u["id"])
        if f.exists():
            st = json.loads(f.read_text(encoding="utf-8"))
            recap = next((s["narration"] for s in reversed(st.get("scenes", [])) if s.get("beat") == "recap"), [])
            out.append({"unit": u["id"], "title": u.get("title", ""), "told": True, "question": st.get("question", ""),
                        "ideas": [d["idea"] for d in st.get("ideas", [])], "recap": recap})
        else:
            heads = [l.lstrip("#").strip() for l in lines[u["start_line"] - 1:u["end_line"]] if l.startswith("#")]
            out.append({"unit": u["id"], "title": u.get("title", ""), "told": False, "headings": heads[:20]})
    return out


def earlier_text(prior: list[dict]) -> str:
    if not prior:
        return "(none: this is the first unit)"
    parts = []
    for p in prior:
        if p["told"]:
            parts.append("### %s, %s (watched as a story)\nIt answered: %s\nIts ideas:\n%s\nIts recap: %s" % (
                p["unit"], p["title"], p["question"], "\n".join("- " + i for i in p["ideas"]), " ".join(p["recap"])))
        else:
            parts.append("### %s, %s (not told as a story; its headings)\n%s" % (p["unit"], p["title"], "\n".join("- " + h for h in p["headings"])))
    return "\n\n".join(parts)


def message(unit: dict, text: str, figs: list[dict], prior: list[dict] | None = None, elsewhere: list[dict] | None = None) -> str:
    fig_lines = "\n".join("- %s: %s" % (f["label"], f["caption"] or "(no caption)") for f in figs) or "(none)"
    return "## Taught in other sources\n\n%s\n\n## The earlier lessons\n\n%s\n\n## The unit: %s, %s\n\n%s\n\n## The figures\n\n%s" % (
        elsewhere_text(elsewhere or []), earlier_text(prior or []), unit["id"], unit.get("title", ""), text[:UNIT_CHARS], fig_lines)


# ---------------------------------------------------------------- checking a story


def _str(x, n: int = 600) -> str:
    return str(x if x is not None else "").strip()[:n]


def check_visual(v: dict, figs: list[dict]) -> tuple[dict | None, str | None]:
    """A visual as it will be drawn, or why it cannot be. Plots, grids and nets are left to the
    app's own check (`vizcheck`), run on all of a story's at once."""
    if not isinstance(v, dict) or v.get("kind") not in VISUALS:
        return None, "a visual of no known kind"
    k = v["kind"]
    if k == "equation":
        steps = [{"tex": _str(s.get("tex"), 400), "note": _str(s.get("note"), 160)}
                 for s in (v.get("steps") or []) if isinstance(s, dict) and _str(s.get("tex"))]
        return ({"kind": k, "steps": steps[:8]}, None) if steps else (None, "an equation with no steps")
    if k == "diagram":
        nodes = [{"id": _str(n.get("id"), 40), "label": _str(n.get("label"), 80), "group": _str(n.get("group"), 40)}
                 for n in (v.get("nodes") or []) if isinstance(n, dict) and _str(n.get("id"))][:14]
        ids = {n["id"] for n in nodes}
        if not nodes:
            return None, "a diagram with no boxes"
        bad = [e for e in (v.get("edges") or []) if not isinstance(e, dict) or e.get("from") not in ids or e.get("to") not in ids]
        if bad:
            return None, "a diagram arrow between boxes it does not have"
        edges = [{"from": e["from"], "to": e["to"], "label": _str(e.get("label"), 60)} for e in (v.get("edges") or [])][:24]
        return {"kind": k, "nodes": nodes, "edges": edges, "direction": "down" if v.get("direction") == "down" else "right"}, None
    if k == "numbers":
        cols = [_str(c, 40) for c in (v.get("columns") or [])][:6]
        rows = [[_str(c, 40) for c in r] for r in (v.get("rows") or []) if isinstance(r, list)][:8]
        if not cols or not rows or any(len(r) != len(cols) for r in rows):
            return None, "a table whose rows are not as wide as its columns"
        return {"kind": k, "columns": cols, "rows": rows}, None
    if k == "figure":
        label = _str(v.get("label"), 60)
        f = next((f for f in figs if f["label"].lower() == label.lower()), None)
        if not f:
            return None, "a figure the unit does not have (%s)" % label
        return {"kind": k, "label": f["label"], "path": f["path"], "caption": f["caption"]}, None
    if k == "statement":
        t = _str(v.get("text"), 240)
        return ({"kind": k, "text": t}, None) if t else (None, "a statement with no text")
    return dict(v), None  # plot, grid, net: checked by vizcheck below


def vizcheck(specs: list[str]) -> list[dict]:
    """The app's own check of live figures, as the sandbox runs it."""
    if not specs:
        return []
    node = shutil.which("node")
    if not node or not (WEB / "scripts" / "vizcheck.ts").exists():
        return [{"ok": False, "reason": "the live-figure check is not available here"}] * len(specs)
    p = subprocess.run([node, "--experimental-strip-types", "--no-warnings", "scripts/vizcheck.ts"],
                       input=json.dumps(specs), capture_output=True, text=True, encoding="utf-8", cwd=WEB, timeout=60)
    try:
        return json.loads(p.stdout)
    except ValueError:
        return [{"ok": False, "reason": "the check failed: %s" % (p.stderr or "")[:200]}] * len(specs)


def assumed(raw: list, allowed: set[str] | None, problems: list[str]) -> list[dict]:
    """What a story says it recalls instead of teaching, each traced to a lesson the learner
    watched: an earlier unit of this source, or `<source>/<unit>` of a linked one. One that traces
    to nothing is dropped and said; with `allowed` None every one is kept."""
    out = []
    for x in (raw or [])[:12]:
        d = {"from": "", "idea": _str(x, 300)} if isinstance(x, str) else {"from": _str(x.get("from"), 120), "idea": _str(x.get("idea"), 300)} if isinstance(x, dict) else None
        if not d or not d["idea"]:
            continue
        if allowed is not None and d["from"] not in allowed:
            problems.append("an assumption traced to no lesson watched (%s): %s" % (d["from"] or "no source named", d["idea"][:80]))
            continue
        out.append(d)
    return out


def build(raw: dict, text: str, figs: list[dict], check_live=vizcheck, allowed: set[str] | None = None) -> dict:
    """The story as it will be kept: ideas with their sentences found in the unit, scenes whose
    visuals were checked, and what was dropped and why."""
    problems: list[str] = []
    ideas = []
    for i, d in enumerate((raw.get("ideas") or [])[:8], 1):
        if not isinstance(d, dict):
            continue
        quotes, lost = [], 0
        for q in (d.get("quotes") or [])[:4]:
            at = locate(text, str(q))
            if at:
                quotes.append({"text": text[at[0]:at[1]], "at": list(at)})
            else:
                lost += 1
        ideas.append({"id": _str(d.get("id"), 20) or "i%d" % i, "idea": _str(d.get("idea"), 300),
                      "answers": _str(d.get("answers"), 300), "confusion": _str(d.get("confusion"), 300),
                      "needs": [_str(x, 20) for x in (d.get("needs") or [])][:6],
                      "quotes": quotes, "grounded": bool(quotes)})
        if lost:
            problems.append("idea %s: %d sentence%s not found in the unit" % (ideas[-1]["id"], lost, "" if lost == 1 else "s"))
    known = {d["id"] for d in ideas}
    ungrounded = {d["id"] for d in ideas if not d["grounded"]}

    scenes, live, live_at = [], [], []
    for i, s in enumerate((raw.get("scenes") or [])[:MAX_SCENES], 1):
        if not isinstance(s, dict):
            continue
        narration = [_str(x, 500) for x in (s.get("narration") or []) if _str(x)][:6]
        visual, why = check_visual(s.get("visual"), figs)
        sid = _str(s.get("id"), 20) or "s%d" % i
        if not narration:
            problems.append("scene %s dropped: no narration" % sid)
            continue
        if visual is None:
            problems.append("scene %s: %s, shown with its words alone" % (sid, why))
            visual = {"kind": "statement", "text": narration[0][:240]}
        p = s.get("predict")
        predict = ({"question": _str(p.get("question"), 300), "answer": _str(p.get("answer"), 400)}
                   if isinstance(p, dict) and _str(p.get("question")) else None)
        on = [x for x in (s.get("ideas") or []) if x in known]
        scenes.append({"id": sid, "beat": s.get("beat") if s.get("beat") in BEATS else "mechanism",
                       "title": _str(s.get("title"), 120), "narration": narration, "visual": visual,
                       "predict": predict, "ideas": on, "background": bool(s.get("background")),
                       "ungrounded": bool(set(on) & ungrounded)})
        if visual["kind"] in ("plot", "grid", "net"):
            live.append(json.dumps(visual))
            live_at.append(len(scenes) - 1)
    for k, r in zip(live_at, check_live(live)):
        if not r.get("ok"):
            problems.append("scene %s: its live figure cannot be drawn (%s), shown with its words alone" % (scenes[k]["id"], r.get("reason")))
            scenes[k]["visual"] = {"kind": "statement", "text": scenes[k]["narration"][0][:240]}
    return {"title": _str(raw.get("title"), 160), "question": _str(raw.get("question"), 300),
            "assumes": assumed(raw.get("assumes"), allowed, problems),
            "ideas": ideas, "scenes": scenes, "problems": problems}


# ---------------------------------------------------------------- a run


def story_of(reply: str) -> dict | None:
    """The object in the reply that is a story: the first that holds scenes. A reply full of LaTeX
    has braces everywhere, and the first balanced pair of them need not be the story."""
    try:
        first = extract_json(reply)
        if isinstance(first, dict) and first.get("scenes"):
            return first
    except ValueError:
        pass
    dec = json.JSONDecoder()
    at = reply.find("{")
    while at != -1:
        try:
            obj, _ = dec.raw_decode(reply, at)
            if isinstance(obj, dict) and obj.get("scenes"):
                return obj
        except ValueError:
            pass
        at = reply.find("{", at + 1)
    return None


def story_path(book_md: Path, unit_id: str) -> Path:
    return STATE / book_slug(book_md) / "story" / ("%s.json" % unit_id)


def make(book_md: Path, unit_id: str, model: str = "local", log=print) -> dict:
    unit, text = unit_of(book_md, unit_id)
    figs = unit_figures(text)
    prior = earlier(book_md, unit_id)
    told = [p["unit"] for p in prior if p["told"]]
    if prior:
        log("Building on %d earlier unit%s (%s)" % (len(prior), "" if len(prior) == 1 else "s",
                                                   "told as stories: " + ", ".join(told) if told else "none told as a story yet"))
    log("Reading %s for its ideas and telling it as scenes" % unit_id)
    elsewhere = taught_elsewhere(book_md)
    if elsewhere:
        log("Building on %d lesson%s watched from %s" % (len(elsewhere), "" if len(elsewhere) == 1 else "s",
                                                       ", ".join(sorted({d["source_title"][:60] for d in elsewhere}))))
    r = claude_cli.complete(message(unit, text, figs, prior, elsewhere), system=BRIEF, system_local=BRIEF_LOCAL, model=model, cwd=ROOT, timeout=1800)
    out = story_path(book_md, unit_id)
    raw = story_of(r["text"])
    allowed = set(told) | {"%s/%s" % (d["source"], d["unit"]) for d in elsewhere}
    story = build(raw, text, figs, allowed=allowed) if raw else None
    if not story or not story["scenes"]:
        # A story is never replaced by an empty one; the reply is kept to see what went wrong.
        out.parent.mkdir(parents=True, exist_ok=True)
        kept = out.with_suffix(".failed.txt")
        kept.write_text(r.get("text") or "", encoding="utf-8")
        raise SystemExit("the reply held no story that could be read; it is kept in %s, and any story made before is untouched" % kept)
    log("Checking every scene")
    story.update({"after_sources": [{"source": src, "title": next(d["source_title"] for d in elsewhere if d["source"] == src),
                                     "how": next(d["how"] for d in elsewhere if d["source"] == src),
                                     "units": [d["unit"] for d in elsewhere if d["source"] == src]}
                                    for src in sorted({d["source"] for d in elsewhere})]})
    story.update({"unit": unit_id, "unit_title": unit.get("title", ""), "after": told, "made": date.today().isoformat(),
                  "model": model, "cost_usd": round(r.get("cost_usd") or 0, 4)})
    out.parent.mkdir(parents=True, exist_ok=True)
    out.with_suffix(".failed.txt").unlink(missing_ok=True)
    out.write_text(json.dumps(story, indent=1, ensure_ascii=False), encoding="utf-8")
    log("%d scenes from %d ideas, %d problem%s; $%.3f" % (len(story["scenes"]), len(story["ideas"]), len(story["problems"]),
                                                        "" if len(story["problems"]) == 1 else "s", story["cost_usd"]))
    return story


def set_aside(out: Path) -> Path | None:
    """A story about to be made again is kept, not overwritten: moved to `story/replaced/` under
    its unit and the time it is set aside. Its media stay where they are, so it still plays if
    put back."""
    if not out.exists():
        return None
    home = out.parent / "replaced"
    home.mkdir(exist_ok=True)
    kept = home / ("%s.%s.json" % (out.stem, datetime.now().strftime("%Y%m%d-%H%M%S")))
    out.replace(kept)
    return kept


def make_all(book_md: Path, mode: str = "video", model: str = "local", log=print) -> dict:
    """Every body unit's story, one after another, in the partition's order. A unit that already has
    a story is skipped, and one that fails is recorded and the next goes on, so a long run is never
    lost to one unit. Answers what was made, skipped and failed."""
    told = {"video": make_video, "crux": make_crux, "manim": make_manim, "scenes": make}[mode]
    units = [u for u in read_partition(book_md)["units"] if u.get("role", "body") == "body"]
    done: dict[str, list] = {"made": [], "skipped": [], "failed": []}
    for k, u in enumerate(units, 1):
        if story_path(book_md, u["id"]).exists():
            done["skipped"].append(u["id"])
            continue
        log("Unit %d of %d: %s %s" % (k, len(units), u["id"], u.get("title", "")))
        try:
            told(book_md, u["id"], model, log=log)
            done["made"].append(u["id"])
        except (Exception, SystemExit) as e:  # noqa: BLE001 -- one unit's failure must not end the run
            log("  %s failed: %s" % (u["id"], str(e)[:200]))
            done["failed"].append(u["id"])
    log("All units: %d made, %d already had a story, %d failed%s" % (
        len(done["made"]), len(done["skipped"]), len(done["failed"]),
        " (%s)" % ", ".join(done["failed"]) if done["failed"] else ""))
    return done


def make_video(book_md: Path, unit_id: str, model: str = "local", log=print) -> dict:
    """The unit as a story-first video in Manim (`videolab.py`, the sandbox's `video-manim`): a spine
    (a protagonist, one question held to the end, beats in problem order), the script written in
    order with a ledger, an editor that removes repetition and checks claims against the unit, then
    each scene a voiced Manim animation paced to its narration, and the map of sections, narrated.
    Its length is what its ideas need. Kept as the unit's story, `kind: video`, its media under
    `story/media/<unit>/<made>/`; the story it replaces is set aside. A grounded repository's unit is
    told from its chapter."""
    import time

    import explainlab
    import local_llm
    import videolab
    from teach import chapter_of
    unit, text = unit_of(book_md, unit_id)
    text = chapter_of(book_slug(book_md), unit_id) or text
    out = story_path(book_md, unit_id)
    media = out.parent / "media" / unit_id
    run_dir = media / time.strftime("%Y%m%d-%H%M%S")
    run_dir.mkdir(parents=True, exist_ok=True)
    eye = model if local_llm.is_local(model) else "haiku"
    # While it is made, what is ready is kept beside the story as `<unit>.making.json`, so it can be
    # watched from the map on while the rest renders; it goes when the story is kept or the run fails.
    making = out.with_name("%s.making.json" % unit_id)

    def progress(video: dict) -> None:
        tmp = making.with_suffix(".tmp")
        tmp.write_text(json.dumps({"kind": "video", "medium": "manim", "unit": unit_id, "unit_title": unit.get("title", ""),
                                   "title": video.get("title") or "", "question": video.get("question") or "", "video": video,
                                   "scenes": [], "making": True, "media": "media/%s" % unit_id}, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, making)

    try:
        told = videolab.tell({"id": unit_id, "unit": unit_id, "title": unit.get("title", unit_id), "text": text}, model, log, run_dir, eye,
                             lambda p: explainlab.rel(p, media), medium="manim", progress=progress)
    finally:
        making.unlink(missing_ok=True)
    if not told.get("scenes"):
        raise SystemExit("no video could be made: %s" % "; ".join(told.get("problems") or ["nothing was planned"]))
    story = {"kind": "video", "medium": "manim", "unit": unit_id, "unit_title": unit.get("title", ""), "title": told.get("title", ""),
             "question": told.get("question", ""), "video": told["video"], "scenes": told["scenes"], "problems": told.get("problems", []),
             "made": date.today().isoformat(), "model": model, "cost_usd": round(told.get("cost_usd") or 0, 4), "media": "media/%s" % unit_id}
    if set_aside(out):
        log("the earlier story is kept in story/replaced/")
    out.write_text(json.dumps(story, indent=1, ensure_ascii=False), encoding="utf-8")
    v = told["video"]
    log("%.1f minutes, %d of %d scenes drawn; $%.2f" % ((v.get("seconds") or 0) / 60, v.get("drawn") or 0,
                                                       sum(len(s["scenes"]) for s in v.get("sections") or []), story["cost_usd"]))
    return story


def make_manim(book_md: Path, unit_id: str, model: str = "local", log=print) -> dict:
    """The unit told in Manim, as the sandbox's `manim-voice` tells it (`explainlab.py`): a storyboard,
    a Manim scene a beat paced to its narration spoken by Kokoro, render errors fed back, a look at
    each last frame for layout faults, and the voice laid into each video. Kept as this unit's story,
    `kind: manim`, its videos, frames and voices under `story/media/<unit>/`. A beat that would not
    render keeps its words and its voice. Long: minutes a beat on this machine.

    A repository's unit planned the grounded way is told from its chapter in the study (the use case,
    the analogies, the walk through a call), not from its raw code: code is lines to read, and the
    chapter is what there is to show."""
    import explainlab
    from teach import chapter_of
    unit, text = unit_of(book_md, unit_id)
    chapter = chapter_of(book_slug(book_md), unit_id)
    if chapter:
        text = chapter
    out = story_path(book_md, unit_id)
    media = out.parent / "media" / unit_id
    media.mkdir(parents=True, exist_ok=True)
    told = explainlab.explain({"id": unit_id, "unit": unit_id, "title": unit.get("title", unit_id), "text": text},
                              "manim-voice", model, log=log, media=media)
    if not told.get("scenes"):
        raise SystemExit("no story could be made: %s" % "; ".join(told.get("problems") or ["nothing was planned"]))
    story = {"kind": "manim", "unit": unit_id, "unit_title": unit.get("title", ""), "title": told.get("title", ""),
             "question": told.get("question", ""), "scenes": told["scenes"], "problems": told.get("problems", []),
             "made": date.today().isoformat(), "model": model, "cost_usd": round(told.get("cost_usd") or 0, 4),
             "media": "media/%s" % unit_id}
    if set_aside(out):
        log("the earlier story is kept in story/replaced/")
    out.write_text(json.dumps(story, indent=1, ensure_ascii=False), encoding="utf-8")
    drawn = sum(1 for x in story["scenes"] if x.get("video"))
    log("%d beats, %d drawn; $%.3f" % (len(story["scenes"]), drawn, story["cost_usd"]))
    return story


def make_crux(book_md: Path, unit_id: str, model: str = "local", log=print) -> dict:
    """The whole unit told crux first, in Manim, as the sandbox's `manim-crux` tells it
    (`explainlab.crux_board`): from the unit's plan of ideas (made now and kept, as a sitting would,
    if the unit has none), the storyboard opens on the idea the unit turns on and hangs every other
    idea on it, code checking that every idea has a scene before anything is drawn. Kept as this
    unit's story, `kind: manim` told `crux`, its media under `story/media/<unit>/`. Tried in the Sandbox
    against `manim-voice` (set `explain-crux`, 2026-12-04) and taken into the app at the learner's word;
    made the `fast` way since 2026-12-05 (one critic round, Haiku's eye, every scene at once, voices two
    at a time): a fifth quicker in the Sandbox with the same scores."""
    import explainlab
    import local_llm
    import sitting
    unit, text = unit_of(book_md, unit_id)
    title = unit.get("title", unit_id)
    slug = book_slug(book_md)
    kept = sitting.read_plan(slug, unit_id)
    if not kept:
        log("Planning the unit's ideas first")
        kept = sitting.plan_ideas(book_md, unit_id, title, "sonnet" if local_llm.is_local(model) else model)
    plan = {"ideas": [{"title": i.get("title", ""), "crux": i.get("crux", ""), "needs": i.get("needs") or [],
                       "sentences": i.get("sentences") or []} for i in kept.get("ideas") or []]}
    out = story_path(book_md, unit_id)
    media = out.parent / "media" / unit_id
    media.mkdir(parents=True, exist_ok=True)
    told = explainlab.explain({"id": unit_id, "unit": unit_id, "title": title, "text": text, "plan": plan},
                              "manim-crux-fast", model, log=log, media=media)
    if not told.get("scenes"):
        raise SystemExit("no story could be made: %s" % "; ".join(told.get("problems") or ["nothing was planned"]))
    story = {"kind": "manim", "telling": "crux", "unit": unit_id, "unit_title": title, "title": told.get("title", ""),
             "question": told.get("question", ""), "crux": told.get("crux"), "ideas": told.get("ideas", []),
             "scenes": told["scenes"], "problems": told.get("problems", []), "made": date.today().isoformat(), "model": model,
             "cost_usd": round(told.get("cost_usd") or 0, 4), "media": "media/%s" % unit_id}
    if set_aside(out):
        log("the earlier story is kept in story/replaced/")
    out.write_text(json.dumps(story, indent=1, ensure_ascii=False), encoding="utf-8")
    drawn = sum(1 for x in story["scenes"] if x.get("video"))
    covered = {i for x in story["scenes"] if x.get("video") for i in (x.get("ideas") or [])}
    log("%d scenes, %d drawn, %d of %d ideas covered; $%.3f" % (len(story["scenes"]), drawn, len(covered), len(plan["ideas"]), story["cost_usd"]))
    return story


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("book")
    ap.add_argument("--unit", required=True, help="a unit's id, or `all`: every body unit without a story, one after another")
    ap.add_argument("--model", default="local")
    ap.add_argument("--mode", default="video", choices=("video", "crux", "manim", "scenes"),
                    help="video: story first, then Manim (the default): a spine, the script in order, an editor, voiced "
                         "Manim scenes and a narrated map; crux: the whole unit crux first in Manim; manim: the earlier beats in "
                         "Manim; scenes: the earlier scenes the app draws")
    ap.add_argument("--show", action="store_true", help="print the story kept for this unit")
    ap.add_argument("--seen", action="store_true", help="record that the learner watched this unit's story to its end")
    ap.add_argument("--links", action="store_true", help="print the sources this one is directly linked to by citation")
    a = ap.parse_args(argv)
    book = Path(a.book)
    if a.links:
        for l in linked(book):
            print("%-9s %s  (%s)" % (l["how"], l["title"][:90], l["book_md"].parent.name))
        return 0
    if a.seen:
        print(json.dumps({"seen": str(mark_seen(book, a.unit))}))
        return 0
    if a.show:
        f = story_path(book, a.unit)
        print(f.read_text(encoding="utf-8") if f.exists() else "no story for %s yet" % a.unit)
        return 0
    if a.unit == "all":
        make_all(book, a.mode, a.model, log=lambda s: print(s, flush=True))
    elif a.mode == "video":
        make_video(book, a.unit, a.model, log=lambda s: print(s, flush=True))
    elif a.mode == "manim":
        make_manim(book, a.unit, a.model, log=lambda s: print(s, flush=True))
    elif a.mode == "crux":
        make_crux(book, a.unit, a.model, log=lambda s: print(s, flush=True))
    else:
        make(book, a.unit, a.model, log=lambda s: print(s, flush=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
