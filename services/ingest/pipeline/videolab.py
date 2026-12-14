"""A source as a long-form video, story first, after Zachary Huang's lectures (youtube.com/@ZacharyLLM).
Tried in the Sandbox as the `explain` task's `video` variant.

The first version wrote an outline of the source's headings and six section scripts in parallel, and
the narration came out a tour of the headings, written by writers who never read each other: the
question answered at minute two, seven examples, a fifth of it repeated
(`research/video-narration-review.md`). This one writes a story first and the pictures after it:

  1. Spine: a protagonist with a goal, the question held until the end, one running example, and a
     beat sheet in which every beat is a problem the last one created (problem, why the obvious try
     fails, the idea, worked numbers, payoff). Each beat names what it introduces and relies on and
     the source's headings it covers. Code checks coverage and that nothing is used before it is
     introduced, and asks again once.
  2. Script, in order: each section written as spoken lecture with the script so far and a ledger
     (terms defined, numbers used) before it, ending on the problem the next section opens with, and
     cut into scenes of kinds chosen for their ideas (SCENE_KINDS).
  3. Editor: code finds repeated passages, quotes not in the source and spoken-style faults; a model
     fixes those, and any claim the source does not support, as edits to steps.
  4. Scenes: each its own small HTML page in the stage's kit, built, shown, and repaired once.
  5. The map, by code, narrated: it opens the video with the question, returns before each section
     saying what problem it takes up, and closes it on the answer.
  6. Voice: every step spoken by Kokoro, kept as Opus. A quiz's question step is followed by silence
     to think. A manifest the app plays live; nothing is recorded.
"""
from __future__ import annotations

import html as htmlmod
import json
import re
from pathlib import Path

import claude_cli
import stagelab
from common import ROOT, extract_json, locate

SCENE_KINDS = {
    "wall": "a wall of words: the jargon a newcomer bounces off, scattered, then gathered into what matters",
    "questions": "boxes with question marks, one per idea the video will answer, filled in as answered",
    "vignette": "the protagonist (a simple drawn figure) and the problem in front of them, with its stakes",
    "panel": "an instrument panel: a working model of the mechanism whose state changes step by step",
    "numberline": "a number line or a scale with real values on it, moving as a quantity changes",
    "table": "a small table of real values, rows lit in turn as they are computed",
    "code": "a short piece of code, the line being discussed lit and the rest dimmed",
    "source": "the source's own sentence on a card, the phrase that matters highlighted, beside what it says",
    "compare": "two options side by side, the same input through each, the difference made visible",
    "quiz": "a prediction: a question with three options and time to think; the next step marks the right one and says why",
    "recap": "the parts assembled into one picture, each named",
}

SPEECH = """Spoken-style rules, for every sentence the voice will say:
- One idea a sentence, about 25 words at most. At most three items in a list.
- Numbers spoken one way throughout, in words for decimals ("zero point two seven"), digits for whole numbers.
- A study, company or name only when it matters to the story, and then say why.
- Anything on screen is also said: never "look at this" or "the second option" alone.
- No "in the book" or "the guide says": this is a lecture, not a summary of one.
- Never define again what was already defined; refer back to it by name ("the toy from earlier")."""

SPINE = """You plan a long-form explainer video of a source as a STORY, not a tour of the source's headings.
Write the story first; pictures come later. There is no target length: the video is as long as its
ideas need to get across. Count the ideas the source teaches, and give each beat the spoken words it
needs (a simple idea perhaps 100 to 200 words, a hard one worked on numbers 400 to 700), in "words".

- A protagonist: a concrete person with a concrete goal (a student, an engineer, a researcher, a
  team), and what stands in their way. Keep them through the whole video.
- One question, raised in the opening and answered only at the end.
- One running example drawn from the protagonist's situation, used throughout, and at most one small
  toy for arithmetic, introduced once and referred to by name afterwards.
- Beats in problem order, not the source's order: each beat is a problem the previous beat created or
  left open. Its shape: the problem, why the obvious try fails, the idea, the idea worked on real
  numbers, what it buys. Concepts enter only when the protagonist needs them.
- Each beat lists the terms it introduces (defined there, once) and the terms it relies on (introduced
  by an earlier beat, or known to the audience: list those in "known").
- Every heading of the source below belongs to some beat's "covers".
- Sections group the beats; each section ends on the problem the next one opens with.
- A few beats are predictions: the viewer is asked what will happen before it is shown.

THE SOURCE'S HEADINGS: %(headings)s

Reply with one JSON object and nothing else:
{"title": "...", "question": "...", "protagonist": "who, what they want, what is in the way",
 "running_example": "concretely, with its numbers", "toy": "the small toy, or null",
 "known": ["what the audience already knows"],
 "beats": [{"id": "b1", "problem": "...", "idea": "...", "numbers": "the worked numbers",
            "introduces": ["..."], "relies_on": ["..."], "covers": ["headings copied exactly"], "words": 300,
            "predict": null or "the question the viewer predicts"}],
 "sections": [{"title": "...", "beats": ["b1", "b2"], "opens_with": "the problem this section opens on, in one spoken sentence",
               "hands_off": "the problem left for the next section, in one spoken sentence"}],
 "answer": "the answer to the question, as the last section gives it, in two spoken sentences"}"""
SPINE_LOCAL = SPINE

SCRIPT = """You write one section of a long-form explainer video as a spoken lecture, continuing the script so
far, then cut it into scenes. Follow the spine: the protagonist, the running example, this section's
beats in order. Give the intuition, work the idea on real numbers, clear the confusion a newcomer
has, and say what it buys. Use only what the source says, and its numbers; never invent facts. Open
on the section's problem and end on the problem it hands off (the last section ends on the answer to
the question, back with the protagonist). About %(words)d spoken words, as the beats need. The
ledger lists what was already said: do not say it again.

""" + SPEECH + """

Cut the section into 3 to 6 scenes. Each scene is ONE picture whose state changes over its 1 to 4
steps; each step carries 2 to 5 sentences and says what changes on screen. Choose each scene's kind
for its idea from this repertoire, never the same kind twice in a row:
%(kinds)s

Reply with one JSON object and nothing else:
{"scenes": [{"kind": "...", "title": "Topic", "sub": "subtitle", "beat": "the beat id",
             "picture": "what is on screen through the scene, concretely, with its numbers",
             "quote": "one sentence copied exactly from the source, or null",
             "quiz": null or {"question": "...", "options": ["...", "...", "..."], "answer": 0},
             "steps": [{"narration": ["sentences"], "change": "what changes on screen"}]}],
 "ledger": {"defined": ["terms defined in this section"], "numbers": ["numbers worked in this section"]}}"""
SCRIPT_LOCAL = SCRIPT

EDIT = """You edit the script of a long-form explainer video before it is animated. You are given the
source, the spine, the script as scenes and steps (each step with an id), and the faults code found.
Fix every fault, and also: any sentence that repeats what an earlier step already explained (keep the
first, make the later one refer back in a few words, or cut it); any claim or number the source does
not support (correct it from the source, or cut it); and any sentence that breaks the spoken-style
rules. Do not shorten what is right; do not add new topics.

""" + SPEECH + """

Reply with one JSON object and nothing else:
{"edits": [{"step": "the step id", "narration": ["the step's whole new narration"], "why": "..."}],
 "quotes": [{"scene": "the scene id", "quote": "a corrected quote copied exactly from the source, or null"}]}"""
EDIT_LOCAL = EDIT

BUILD = """You build ONE scene of a long-form explainer video as one HTML page, from its plan. The page is
1280x720 and is played live while a script calls `window.STAGE.show(0)`, then `show(1)`, and so on,
holding each step while its narration is spoken. The scene's kind says what sort of picture it is.
Draw the picture its kind names, as the plan's `picture` describes, so that scenes of different kinds
look different; only the kit's look is shared. When the protagonist appears, draw them the same way
every time: a simple figure, round head, a line body, the shirt in var(--cool).

Reply with""" + stagelab.BUILD.split("Reply with", 1)[1]
BUILD_LOCAL = BUILD

SCENE_FIX_ROUNDS = 1
QUIZ_PAUSE = 4.0


def headings(text: str) -> list[str]:
    """The source's headings that are headings: a page that continues a section can start with a
    number or a formula, which is not something to cover."""
    out = []
    for line in text.splitlines():
        m = re.match(r"^#{1,4}\s+(\S.*)$", line)
        if m and re.search(r"[A-Za-z]{3,}", m.group(1)):
            out.append(m.group(1).strip())
    return out


def uncovered(plan: dict, heads: list[str]) -> list[str]:
    said = " ".join(c.lower() for b in (plan.get("beats") or plan.get("sections") or []) for c in (b.get("covers") or []))
    return [h for h in heads if h.lower() not in said]


def out_of_order(plan: dict) -> list[str]:
    """Terms a beat relies on that no earlier beat introduced and the audience is not said to know,
    and terms introduced twice."""
    known = {t.lower() for t in plan.get("known") or []}
    seen: set[str] = set()
    faults = []
    order = [b for s in plan.get("sections") or [] for b in s.get("beats") or []]
    beats = {b.get("id"): b for b in plan.get("beats") or []}
    for bid in order or list(beats):
        b = beats.get(bid) or {}
        for t in b.get("relies_on") or []:
            if t.lower() not in seen and t.lower() not in known:
                faults.append("%s relies on '%s' before it is introduced" % (bid, t))
        for t in b.get("introduces") or []:
            if t.lower() in seen:
                faults.append("%s introduces '%s' again" % (bid, t))
            seen.add(t.lower())
    return faults


def _words(s: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", s.lower())


def repeats(steps: list[tuple[str, str]], n: int = 7) -> list[str]:
    """Steps that repeat a run of n words an earlier step already said: (step id, text) in order."""
    said: dict[tuple, str] = {}
    faults = []
    for sid, text in steps:
        w = _words(text)
        hit = None
        for i in range(len(w) - n + 1):
            g = tuple(w[i:i + n])
            if g in said and said[g] != sid and hit is None:
                hit = (said[g], " ".join(g))
        for i in range(len(w) - n + 1):
            said.setdefault(tuple(w[i:i + n]), sid)
        if hit:
            faults.append("%s repeats %s: \"%s\"" % (sid, hit[0], hit[1]))
    return faults


def style_faults(steps: list[tuple[str, str]]) -> list[str]:
    faults = []
    for sid, text in steps:
        for sent in re.split(r"(?<=[.!?])\s+", text):
            if len(sent.split()) > 32:
                faults.append("%s: a sentence of %d words: \"%s...\"" % (sid, len(sent.split()), " ".join(sent.split()[:8])))
            if re.search(r"\b\d+\.\d+\b", sent):
                faults.append("%s: a decimal written in digits, said inconsistently: \"%s\"" % (sid, re.search(r"\b\d+\.\d+\b", sent).group(0)))
            if re.search(r"\b(in the book|the book's|the guide says|the guide's)\b", sent, re.I):
                faults.append("%s: refers to the source as a book or guide" % sid)
    return faults


def overview_page(plan: dict) -> str:
    """The map of the video, by code: a box a section, lit as the video reaches it. `show(i)` lights
    section i; i equal to the number of sections shows the whole map done."""
    secs = plan.get("sections") or []
    boxes = "".join('<div class="panel ov" id="ov%d"><div class="label">%02d</div><div class="ovt">%s</div><div class="ovg">%s</div></div>' % (
        i, i + 1, htmlmod.escape(s.get("title", "")), htmlmod.escape(s.get("opens_with") or s.get("goal") or "")) for i, s in enumerate(secs))
    cols = 3 if len(secs) <= 6 else 4
    return ('<div id="stage"><h1 class="hd">%s<span class="s">%s</span></h1>'
            '<div class="ovq">%s</div><div class="ovgrid">%s</div></div>'
            '<style>.ovgrid{display:grid;grid-template-columns:repeat(%d,1fr);gap:14px;margin-top:18px}'
            '.ov{min-height:120px;opacity:.45}.ov.on{opacity:1}.ov.done{opacity:.8}.ov.done .ovt::after{content:"  \\2713";color:var(--good)}'
            '.ovt{font:20px var(--serif);margin:6px 0}.ovg{color:var(--dim);font-size:15px}.ovq{color:var(--dim);font:20px var(--serif)}</style>'
            '<script>window.STAGE={steps:%d,show(i){for(let k=0;k<%d;k++){const e=document.getElementById("ov"+k);'
            'e.classList.toggle("on",k===i);e.classList.toggle("done",k<i);}}};</script>') % (
        htmlmod.escape(plan.get("title", "")), "the map", htmlmod.escape(plan.get("question", "")), boxes, cols, len(secs) + 1, len(secs))


def scene_build(scene: dict, plan: dict, out: Path, model: str, eye: str, log) -> tuple[dict, float]:
    """One scene's page: built, shown, and repaired once for script errors and layout."""
    import explainlab
    cost = 0.0
    ctx = {"video": plan.get("title"), "protagonist": plan.get("protagonist"), "running_example": plan.get("running_example"), "scene": scene}
    r = claude_cli.complete("THE SCENE\n\n" + json.dumps(ctx, ensure_ascii=False, indent=1), system=BUILD, system_local=BUILD_LOCAL,
                            model=model, cwd=ROOT, timeout=1200)
    cost += r.get("cost_usd") or 0
    body = stagelab.html_of(r["text"])
    steps = scene["steps"]
    page = out.with_suffix(".html")
    shots: dict = {}
    faults: list[str] = []
    for rnd in range(SCENE_FIX_ROUNDS + 1):
        page.write_text(stagelab.page(body, scene.get("title", "")), encoding="utf-8")
        shots = stagelab.run_stage("shots", page, out.parent / ("%s-shots" % out.name))
        errs = shots.get("errors") or ([{"step": -1, "error": shots["error"]}] if shots.get("error") else [])
        if shots.get("steps") and shots["steps"] != len(steps):
            errs.append({"step": -1, "error": "STAGE.steps is %s; the scene has %d steps" % (shots["steps"], len(steps))})
        faults = ["step %s: %s" % (e.get("step"), e.get("error")) for e in errs]
        if not errs and rnd < SCENE_FIX_ROUNDS:
            for i, f in enumerate((shots.get("shots") or [])[:len(steps)]):
                verdict, c = explainlab.critique(f, steps[i]["narration"], eye, layout=True)
                cost += c
                if not verdict["ok"]:
                    faults += ["step %d: %s" % (i, p) for p in verdict["problems"]]
        if not faults or rnd == SCENE_FIX_ROUNDS:
            break
        r = claude_cli.complete("THE SCENE\n\n%s\n\nTHE PAGE\n\n```html\n%s\n```\n\nWHAT IS WRONG\n\n%s" % (
            json.dumps(ctx, ensure_ascii=False, indent=1), body, "\n".join("- " + f for f in faults[:30])),
            system=stagelab.FIX, system_local=stagelab.FIX_LOCAL, model=model, cwd=ROOT, timeout=1200)
        cost += r.get("cost_usd") or 0
        body = stagelab.html_of(r["text"]) or body
    log("  scene %s: %s, %d step%s%s" % (out.name, scene.get("kind"), len(steps), "" if len(steps) == 1 else "s",
                                          ", %d fault%s left" % (len(faults), "" if len(faults) == 1 else "s") if faults else ""))
    return {"page": str(page), "shots": shots.get("shots") or [], "faults": faults}, cost


def _clean_scenes(raw) -> list[dict]:
    sc = [x for x in (raw or []) if isinstance(x, dict) and x.get("steps")]
    for x in sc:
        x["steps"] = [st for st in x["steps"] if isinstance(st, dict) and st.get("narration")][:4]
        for st in x["steps"]:
            st["narration"] = [str(n) for n in (st["narration"] if isinstance(st["narration"], list) else [st["narration"]])]
        if x.get("kind") not in SCENE_KINDS:
            x["kind"] = "panel"
    return [x for x in sc if x["steps"]]


def spine(piece: dict, model: str, log) -> tuple[dict, list[str], float]:
    heads = headings(piece["text"])
    args = {"headings": json.dumps(heads, ensure_ascii=False)}
    plan: dict = {}
    cost = 0.0
    faults: list[str] = []
    ask = "SOURCE: %s\n\n%s" % (piece["title"], piece["text"])
    for attempt in range(2):
        r = claude_cli.complete(ask, system=SPINE % args, system_local=SPINE_LOCAL % args, model=model, cwd=ROOT, timeout=1800)
        cost += r.get("cost_usd") or 0
        try:
            plan = extract_json(r["text"])
        except ValueError:
            continue
        faults = ["heading not covered: %s" % h for h in uncovered(plan, heads)] + out_of_order(plan)
        if not faults:
            break
        log("  the spine has %d fault%s; asking again" % (len(faults), "" if len(faults) == 1 else "s"))
        ask = "SOURCE: %s\n\n%s\n\nYOUR LAST SPINE\n\n%s\n\nFIX THESE\n\n%s" % (
            piece["title"], piece["text"], json.dumps(plan, ensure_ascii=False), "\n".join("- " + f for f in faults[:40]))
    return plan, faults, cost


def map_code(plan: dict, at: int, seconds: float, cls: str) -> str:
    """The map as a Manim scene, written by code: a box a section, the one at `at` lit, those before
    it done; `at` equal to the number of sections shows all done. It holds for `seconds`, the length
    of what is said over it."""
    secs = [s.get("title", "") for s in plan.get("sections") or []]
    return '''from manim import *


def wrap(s):
    if len(s) <= 24:
        return s
    cut = s.rfind(" ", 0, len(s) // 2 + 6)
    return s[:cut] + "\\n" + s[cut + 1:] if cut > 0 else s


class %(cls)s(Scene):
    def construct(self):
        titles = %(titles)s
        at = %(at)d
        head = Text(%(title)s, font_size=30).to_edge(UP, buff=0.4)
        if head.width > 12.5:
            head.scale_to_fit_width(12.5)
        boxes = VGroup()
        for i, t in enumerate(titles):
            colour = YELLOW if i == at else (GREEN if i < at else GREY_B)
            box = RoundedRectangle(width=3.7, height=1.5, corner_radius=0.15, stroke_color=colour,
                                   stroke_width=4 if i == at else 2)
            label = Text(wrap("%%02d  %%s" %% (i + 1, t)), font_size=20, color=WHITE if i <= at else GREY_B, line_spacing=0.8)
            if label.width > 3.3:
                label.scale_to_fit_width(3.3)
            label.move_to(box)
            if i > at:
                box.set_stroke(opacity=0.5)
                label.set_opacity(0.5)
            boxes.add(VGroup(box, label))
        boxes.arrange_in_grid(cols=3, buff=0.35).next_to(head, DOWN, buff=0.6)
        if boxes.height > 5.2:
            boxes.scale_to_fit_height(5.2)
        self.play(FadeIn(head), LaggedStart(*[FadeIn(b) for b in boxes], lag_ratio=0.15), run_time=1.5)
        if at < len(titles):
            self.play(Indicate(boxes[at], color=YELLOW), run_time=1.0)
        self.wait(max(0.5, %(seconds).2f - 2.5))
''' % {"cls": cls, "titles": json.dumps(secs, ensure_ascii=False), "at": at, "title": json.dumps(plan.get("title", ""), ensure_ascii=False),
       "seconds": seconds}


def animation_of(scene: dict, plan: dict) -> str:
    """What the Manim writer is asked to animate for one scene: its kind, what is on screen, and each
    step's change in order, each paced with that step's sentences."""
    lines = ["KIND: %s: %s" % (scene.get("kind"), SCENE_KINDS.get(scene.get("kind"), "")),
             "TITLE: %s%s" % (scene.get("title", ""), " · " + scene["sub"] if scene.get("sub") else ""),
             "ON SCREEN THROUGH THE SCENE: %s" % scene.get("picture", ""), "STEPS, in order, each paced with its sentences:"]
    n = 1
    for k, st in enumerate(scene["steps"]):
        m = n + len(st["narration"]) - 1
        lines.append("  %d. sentences %d to %d: %s" % (k + 1, n, m, st.get("change", "")))
        n = m + 1
    if scene.get("quote"):
        lines.append("SHOW ON A CARD, the phrase that matters highlighted: \"%s\"" % scene["quote"])
    if scene.get("quiz"):
        q = scene["quiz"]
        lines.append("A PREDICTION: show the question and its three options while they are asked, wait about four "
                     "seconds, then mark option %d right and the others faded. Question: %s Options: %s" % (
                         int(q.get("answer") or 0) + 1, q.get("question", ""), " | ".join(q.get("options") or [])))
    lines.append("THE PROTAGONIST, when shown: a simple figure (a circle head, a line body), always drawn the same way, in BLUE. "
                 "The running example: %s" % (plan.get("running_example") or ""))
    lines.append("A persistent picture: build it once and change it step by step; do not clear the screen between steps.")
    return "\n".join(lines)


def in_manim(plan: dict, script: list[list[dict]], problems: list[str], cost: float, n_edits: int, repeats_left: int,
             out_dir: Path, model: str, eye: str, rel, log, progress=None) -> dict:
    """The story-first script, each scene animated in Manim with its narration spoken in it (Kokoro)
    and the animation paced to the voice, render errors and layout faults repaired
    (`explainlab.manim_scene`), several scenes at a time; the map drawn by code (`map_code`) and
    spoken. The manifest's scenes carry a voiced video each. The map is made first, and `progress`,
    when given, is handed the manifest as it stands after the map and after every scene, scenes not
    yet made marked `pending`, so it can be watched while the rest is made."""
    import explainlab
    import voice
    why = explainlab.manim_ready()
    if why:
        return {"variant": "video-manim", "scenes": [], "problems": [why], "cost_usd": cost}
    secs = plan["sections"]
    flat = [(si, ci, x) for si, sec in enumerate(script) for ci, x in enumerate(sec)]
    spoken = sum(len(" ".join(n for st in x["steps"] for n in st["narration"]).split()) for _, _, x in flat)
    log("%d scenes, %d spoken words; animating them in Manim, %d at a time" % (len(flat), spoken, explainlab.PARALLEL))

    def one(k, t):
        si, ci, x = t
        beat = {"title": x.get("title", ""), "narration": [n for st in x["steps"] for n in st["narration"]], "animation": animation_of(x, plan)}
        return explainlab.manim_scene(k, beat, out_dir, model, log, eye, voiced=True)

    # The map first: it opens the video, so with it there is something to watch at once.
    lines = [[plan.get("question", "")] + ([secs[0].get("opens_with")] if secs[0].get("opens_with") else [])]
    lines += [[s.get("opens_with") or s.get("title", "")] for s in secs[1:]]
    lines.append([plan.get("answer") or "That is the whole picture."])
    log("The map: %d moments" % len(lines))
    maps = []
    for m, said in enumerate(lines):
        cls = "Map%02d" % m
        track = voice.scene_track(said, out_dir / ("%s.wav" % cls))
        video, frame, err = explainlab.render_manim(map_code(plan, m, track["seconds"] + 0.6, cls), cls, out_dir)
        voiced = explainlab.mux(video, track["file"], out_dir / ("%s-voiced.mp4" % cls)) if video else None
        if not video:
            problems.append("the map %d did not render: %s" % (m, (err or "")[-200:]))
        track["file"] = rel(track["file"])
        maps.append({"video": rel(voiced), "frame": rel(frame), "audio": track, "lines": said})

    def partial(made: dict) -> dict:
        """The manifest as it stands: the map, the scenes made so far, the rest pending."""
        m = {"medium": "manim", "title": plan.get("title"), "question": plan.get("question"), "map": maps, "sections": [], "making": True}
        for k, (si, ci, x) in enumerate(flat):
            if si == len(m["sections"]):
                m["sections"].append({"title": secs[si].get("title", ""), "goal": secs[si].get("opens_with"), "scenes": []})
            d = made.get(k)
            audio = dict(d[0]["audio"]) if d and d[0].get("audio") else None
            if audio:
                audio["file"] = rel(audio["file"])
            m["sections"][si]["scenes"].append({"kind": x.get("kind"), "title": x.get("title"), "sub": x.get("sub"),
                                                "video": rel(d[0].get("video")) if d else None, "frame": rel(d[0].get("frame")) if d else None,
                                                "audio": audio, "pending": d is None, "steps": [{"narration": st["narration"]} for st in x["steps"]]})
        m.update({"seconds": round(sum(mp["audio"]["seconds"] for mp in maps) + sum((s.get("audio") or {}).get("seconds", 0)
                                                                                  for sec in m["sections"] for s in sec["scenes"]), 1),
                  "words": spoken, "kinds": sorted({x.get("kind") for _, _, x in flat}), "ready": len(made), "of": len(flat)})
        return m

    made: dict = {}
    if progress:
        progress(partial(made))

    def finished(k, d):
        made[k] = d
        if progress:
            progress(partial(made))

    done = explainlab.side_by_side(one, flat, on_each=finished)

    manifest = {"medium": "manim", "title": plan.get("title"), "question": plan.get("question"), "protagonist": plan.get("protagonist"),
                "running_example": plan.get("running_example"), "map": maps, "sections": []}
    scenes_flat: list[dict] = []
    for k, ((si, ci, x), (d, c)) in enumerate(zip(flat, done)):
        cost += c
        if si == len(manifest["sections"]):
            manifest["sections"].append({"title": secs[si].get("title", ""), "goal": secs[si].get("opens_with"), "scenes": []})
        video, frame = rel(d.get("video")), rel(d.get("frame"))
        audio = dict(d["audio"]) if d.get("audio") else None
        if audio:
            audio["file"] = rel(audio["file"])
        if not d.get("video"):
            problems.append("scene %d (%s) did not render" % (k + 1, x.get("title", "")))
        manifest["sections"][si]["scenes"].append({"kind": x.get("kind"), "title": x.get("title"), "sub": x.get("sub"), "quote": x.get("quote"),
                                                   "video": video, "frame": frame, "audio": audio, "sync": d.get("sync"),
                                                   "steps": [{"narration": st["narration"]} for st in x["steps"]]})
        scenes_flat.append({"title": "%s · %s" % (x.get("title", ""), x.get("sub", "")), "kind": x.get("kind"), "beat": x.get("kind"),
                            "narration": [n for st in x["steps"] for n in st["narration"]], "frame": frame, "video": video,
                            "rendered": bool(video), "audio": audio, "sync": d.get("sync"), "critic": d.get("critic") or [],
                            "errors": d.get("errors") or []})
    seconds = sum((s["audio"] or {}).get("seconds", 0) for s in scenes_flat) + sum(m["audio"]["seconds"] for m in maps)
    drawn = sum(1 for s in scenes_flat if s["rendered"])
    manifest.update({"seconds": round(seconds, 1), "words": spoken, "kinds": sorted({x.get("kind") for _, _, x in flat}),
                     "drawn": drawn, "edits": n_edits, "repeats_left": repeats_left})
    (out_dir / "video.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False), encoding="utf-8")
    log("%.1f minutes, %d of %d scenes drawn; $%.2f" % (seconds / 60, drawn, len(flat), cost))
    return {"variant": "video-manim", "title": plan.get("title", ""), "question": plan.get("question", ""), "scenes": scenes_flat,
            "video": manifest, "problems": problems, "cost_usd": round(cost, 4)}


def tell(piece: dict, model: str, log, out_dir: Path, eye: str, rel, medium: str = "web", progress=None) -> dict:
    """The `video` variant (`video-manim`: its scenes in Manim). Answers explainlab's shape (a scene
    a step, for the judge) and the manifest the player plays (`video`). It has no target length: it
    is as long as its ideas need, each beat given the words the spine says it needs."""
    import explainlab
    import voice
    cost = 0.0
    problems: list[str] = []
    out_dir.mkdir(parents=True, exist_ok=True)
    # KE_VIDEO_SCRIPT: an earlier run's script.json, its spine and edited script taken as they are, so
    # two media are compared on the very same words (and the story is not paid for twice).
    import os
    again = os.environ.get("KE_VIDEO_SCRIPT")
    if again:
        kept = json.loads(Path(again).read_text(encoding="utf-8"))
        log("The script of %s, taken as it is" % Path(again).parent.name)
        (out_dir / "script.json").write_text(json.dumps(dict(kept, taken_from=str(again)), indent=1, ensure_ascii=False), encoding="utf-8")
        if medium == "manim":
            return in_manim(kept["spine"], kept["script"], ["the script was taken from %s" % Path(again).parent.name], 0.0,
                            len((kept.get("edits") or {}).get("edits") or []), 0, out_dir, model, eye, rel, log)
    log("The spine: the story, and the words each idea needs")
    plan, faults, c = spine(piece, model, log)
    cost += c
    if not plan.get("sections"):
        return {"variant": "video", "scenes": [], "problems": ["no spine could be read"], "cost_usd": cost}
    problems += ["spine: " + f for f in faults]
    secs = plan["sections"]
    beats = {b.get("id"): b for b in plan.get("beats") or []}
    need = sum(int(b.get("words") or 300) for b in beats.values())
    log("%d sections, %d beats, about %d words (%.0f minutes); writing the script in order" % (len(secs), len(beats), need, need / 150))

    kinds = "\n".join("- %s: %s" % kv for kv in SCENE_KINDS.items())
    script: list[list[dict]] = []
    ledger = {"defined": [], "numbers": []}
    so_far: list[str] = []
    for i, s in enumerate(secs):
        ask = {"spine": {k: plan.get(k) for k in ("title", "question", "protagonist", "running_example", "toy", "answer")},
               "sections": [x.get("title") for x in secs], "this_section": s, "number": i + 1, "last": i == len(secs) - 1,
               "beats": [beats.get(b) for b in s.get("beats") or [] if beats.get(b)], "ledger": ledger}
        r = claude_cli.complete("THE SPINE AND THIS SECTION\n\n%s\n\nTHE SCRIPT SO FAR\n\n%s\n\nTHE SOURCE\n\n%s" % (
            json.dumps(ask, ensure_ascii=False, indent=1), "\n".join(so_far) or "(this is the first section)", piece["text"]),
            system=SCRIPT % {"words": sum(int((beats.get(b) or {}).get("words") or 300) for b in s.get("beats") or []), "kinds": kinds},
            system_local=SCRIPT_LOCAL % {"words": sum(int((beats.get(b) or {}).get("words") or 300) for b in s.get("beats") or []), "kinds": kinds},
            model=model, cwd=ROOT, timeout=1800)
        cost += r.get("cost_usd") or 0
        try:
            got = extract_json(r["text"])
        except ValueError:
            got = {}
        sc = _clean_scenes(got.get("scenes"))
        if not sc:
            problems.append("section %d had no script that could be read" % (i + 1))
        for k in ("defined", "numbers"):
            ledger[k] += [str(x) for x in ((got.get("ledger") or {}).get(k) or [])]
        so_far += [" ".join(" ".join(st["narration"]) for st in x["steps"]) for x in sc]
        script.append(sc)
        log("  section %d: %d scenes" % (i + 1, len(sc)))

    # The editor: code finds the faults it can, a model fixes them and what code cannot see.
    ids = [("s%d-c%d-t%d" % (si, ci, ti), st) for si, sec in enumerate(script) for ci, x in enumerate(sec) for ti, st in enumerate(x["steps"])]
    texts = [(sid, " ".join(st["narration"])) for sid, st in ids]
    found = repeats(texts) + style_faults(texts)
    for si, sec in enumerate(script):
        for ci, x in enumerate(sec):
            if x.get("quote") and not locate(piece["text"], x["quote"]):
                found.append("s%d-c%d: its quote is not in the source: \"%s\"" % (si, ci, x["quote"][:80]))
    log("Editing the script: %d fault%s found by code" % (len(found), "" if len(found) == 1 else "s"))
    view = [{"scene": "s%d-c%d" % (si, ci), "title": x.get("title"), "quote": x.get("quote"),
             "steps": [{"step": "s%d-c%d-t%d" % (si, ci, ti), "narration": st["narration"]} for ti, st in enumerate(x["steps"])]}
            for si, sec in enumerate(script) for ci, x in enumerate(sec)]
    r = claude_cli.complete("THE SPINE\n\n%s\n\nTHE SCRIPT\n\n%s\n\nFAULTS FOUND BY CODE\n\n%s\n\nTHE SOURCE\n\n%s" % (
        json.dumps({k: plan.get(k) for k in ("title", "question", "protagonist", "running_example", "answer")}, ensure_ascii=False),
        json.dumps(view, ensure_ascii=False, indent=1), "\n".join("- " + f for f in found[:80]) or "(none)", piece["text"]),
        system=EDIT, system_local=EDIT_LOCAL, model=model, cwd=ROOT, timeout=1800)
    cost += r.get("cost_usd") or 0
    try:
        edits = extract_json(r["text"])
    except ValueError:
        edits = {}
        problems.append("the editor's reply could not be read; the script is unedited")
    by_id = dict(ids)
    n_edits = 0
    for e in edits.get("edits") or []:
        st = by_id.get(e.get("step"))
        if st is not None and e.get("narration"):
            st["narration"] = [str(x) for x in (e["narration"] if isinstance(e["narration"], list) else [e["narration"]])]
            n_edits += 1
    scenes_by = {"s%d-c%d" % (si, ci): x for si, sec in enumerate(script) for ci, x in enumerate(sec)}
    for q in edits.get("quotes") or []:
        x = scenes_by.get(q.get("scene"))
        if x is not None:
            x["quote"] = q.get("quote") if q.get("quote") and locate(piece["text"], q["quote"]) else None
    for x in scenes_by.values():
        if x.get("quote") and not locate(piece["text"], x["quote"]):
            x["quote"] = None
    after = repeats([(sid, " ".join(st["narration"])) for sid, st in ids])
    log("  %d step%s edited; %d repeat%s left" % (n_edits, "" if n_edits == 1 else "s", len(after), "" if len(after) == 1 else "s"))
    (out_dir / "script.json").write_text(json.dumps({"spine": plan, "script": script, "faults": found, "edits": edits}, indent=1, ensure_ascii=False), encoding="utf-8")
    if medium == "manim":
        return in_manim(plan, script, problems, cost, n_edits, len(after), out_dir, model, eye, rel, log, progress)

    flat = [(si, ci, x) for si, sec in enumerate(script) for ci, x in enumerate(sec)]
    spoken = sum(len(" ".join(n for st in x["steps"] for n in st["narration"]).split()) for _, _, x in flat)
    log("%d scenes, %d spoken words; building them" % (len(flat), spoken))
    built = explainlab.side_by_side(lambda _, t: scene_build(t[2], plan, out_dir / ("s%d-c%d" % (t[0], t[1])), model, eye, log), flat)
    for b, c in built:
        cost += c
        problems += b["faults"][:2]
    ov = out_dir / "overview.html"
    ov.write_text(stagelab.page(overview_page(plan), "the map"), encoding="utf-8")
    ov_shots = stagelab.run_stage("shots", ov, out_dir / "overview-shots").get("shots") or []

    # The map is narrated: the question first, then each section's opening problem, then the answer.
    map_lines = [[plan.get("question", "")] + ([secs[0].get("opens_with")] if secs[0].get("opens_with") else [])]
    map_lines += [[s.get("opens_with") or s.get("title", "")] for s in secs[1:]]
    map_lines.append([plan.get("answer") or "That is the whole picture."])
    lines = [st["narration"] for _, _, x in flat for st in x["steps"]]
    log("Speaking %d steps and %d map lines" % (len(lines), len(map_lines)))
    tracks = explainlab.side_by_side(lambda j, n: voice.scene_track(n, out_dir / ("v%03d.wav" % j)), lines + map_lines)
    for t in tracks:
        t["file"] = stagelab.opus(t["file"])
    step_tracks, map_tracks = tracks[:len(lines)], tracks[len(lines):]

    def track(t):
        t = dict(t)
        t["file"] = rel(t["file"])
        return t

    manifest = {"title": plan.get("title"), "question": plan.get("question"), "protagonist": plan.get("protagonist"),
                "running_example": plan.get("running_example"), "overview": rel(str(ov)),
                "map_voice": [track(t) for t in map_tracks], "map_lines": map_lines, "sections": []}
    scenes_flat: list[dict] = []
    j = 0
    for si, sec in enumerate(script):
        entry = {"title": secs[si].get("title", ""), "goal": secs[si].get("opens_with"), "scenes": []}
        for ci, x in enumerate(sec):
            b = built[next(n for n, t in enumerate(flat) if t[0] == si and t[1] == ci)][0]
            steps = []
            for n, st in enumerate(x["steps"]):
                tr = track(step_tracks[j])
                pause = QUIZ_PAUSE if x.get("kind") == "quiz" and n == 0 and len(x["steps"]) > 1 else 0
                steps.append({"narration": st["narration"], "change": st.get("change"), "audio": tr, "pause": pause})
                shot = b["shots"][n] if n < len(b["shots"]) else None
                scenes_flat.append({"title": "%s · %s" % (x.get("title", ""), x.get("sub", "")), "kind": x.get("kind"),
                                    "beat": x.get("kind"), "narration": st["narration"], "frame": rel(shot), "video": None,
                                    "rendered": bool(shot), "audio": tr, "critic": []})
                j += 1
            entry["scenes"].append({"kind": x.get("kind"), "title": x.get("title"), "sub": x.get("sub"), "quote": x.get("quote"),
                                    "page": rel(b["page"]), "steps": steps})
        manifest["sections"].append(entry)
    seconds = sum(t["seconds"] for t in tracks)
    kinds_used = [x.get("kind") for _, _, x in flat]
    manifest.update({"seconds": round(seconds, 1), "words": spoken, "kinds": sorted(set(kinds_used)),
                     "map_frames": [rel(f) for f in ov_shots], "repeats_left": len(after), "edits": n_edits})
    (out_dir / "video.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False), encoding="utf-8")
    log("%.1f minutes, %d scenes of %d kinds, %d words; $%.2f" % (seconds / 60, len(flat), len(set(kinds_used)), spoken, cost))
    return {"variant": "video", "title": plan.get("title", ""), "question": plan.get("question", ""), "scenes": scenes_flat,
            "video": manifest, "problems": problems, "cost_usd": round(cost, 4)}
