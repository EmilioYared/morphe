"""A unit told on one stage, after Zachary Huang's explainers (youtube.com/@ZacharyLLM): one picture
of the system stays on screen, and every step changes its state while the narration explains the
change you watch. Tried in the Sandbox as the `explain` task's `stage` variant.

  1. Plan: the stage (what is on screen the whole time, and its state) and the steps (each a header
     "Topic · subtitle", two to four spoken sentences, the change, and the unit's sentence it rests on).
  2. Build: one HTML page in the kit's look (KIT), its script defining `window.STAGE = {steps, show(i)}`.
  3. Check: every step shown in a headless browser (`apps/web/scripts/stage.mjs shots`); script errors,
     then a look at each step's picture for layout, go back for repair.
  4. Voice: each step's narration spoken by Kokoro (`voice.scene_track`), kept as Opus.
  5. Play: the stage is code, so it is kept as code and played live by the app
     (`components/b/StagePlayer.tsx`): the page in a sandboxed frame, each step shown as its voice
     starts. Tens of kilobytes and a little Opus where a recorded video is tens of megabytes. Asked
     for (KE_STAGE_RECORD=1), it is also recorded (`stage.mjs record`) and cut into a video a step.

The model writes HTML, CSS and JavaScript, which it writes far more reliably than Manim.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from pathlib import Path

import claude_cli
from common import ROOT, extract_json

WEB = ROOT / "apps" / "web"
MAX_STEPS = 12
FIX_ROUNDS = 2

# The look every stage shares: his dark ground, a serif header "Topic · subtitle", mono labels, one
# warm accent for what the narration is on now. The page's own CSS may only add layout.
KIT = """
:root { --bg:#17181b; --panel:#1f2125; --panel-2:#26292e; --line:#363a41; --ink:#ebe8e1; --dim:#8e939b;
  --hot:#f2c14e; --cool:#6ea8fe; --violet:#a78bfa; --good:#5fd38d; --bad:#f2777a;
  --serif: Georgia, "Times New Roman", serif; --sans: "Segoe UI", system-ui, sans-serif; --mono: Consolas, "Cascadia Mono", monospace; }
* { box-sizing: border-box; }
html, body { margin:0; width:1280px; height:720px; overflow:hidden; background:var(--bg); color:var(--ink); font:18px/1.4 var(--sans); }
#stage { position:relative; width:1280px; height:720px; padding:34px 48px; }
.hd { font:30px/1.2 var(--serif); margin:0 0 22px; transition:opacity .4s; }
.hd .s { color:var(--dim); }
.hd .s::before { content:" · "; }
.panel { background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:14px 16px; transition:all .5s ease; }
.panel.on { border-color:var(--hot); box-shadow:0 0 0 1px var(--hot); }
.label { font:14px var(--mono); color:var(--dim); }
.num { font:600 34px var(--mono); }
.chip { display:inline-block; font:15px var(--mono); padding:4px 9px; border:1px solid var(--line); border-radius:6px; background:var(--panel-2); transition:all .5s; }
.chip.on { border-color:var(--hot); color:var(--hot); }
.chip.off { opacity:.25; }
.bar { background:var(--cool); border-radius:3px; transition:all .6s ease; }
.bar.on { background:var(--hot); }
.bar.off { opacity:.2; }
.code { font:15px/1.55 var(--mono); background:#141518; border:1px solid var(--line); border-radius:10px; padding:12px 14px; white-space:pre; }
.code .ln { display:block; transition:opacity .4s, background .4s; }
.code .ln.dim { opacity:.3; }
.code .ln.on { background:#f2c14e22; box-shadow:inset 3px 0 var(--hot); }
.src { background:#f4f1e8; color:#1d1d1d; border-radius:8px; padding:12px 16px; font:17px/1.45 var(--serif); max-width:620px; transition:all .5s; }
.src .who { font:13px var(--sans); color:#555; margin-top:6px; }
.src mark { background:#f2c14e88; padding:0 2px; }
.quiz .opt { display:block; margin:6px 0; padding:8px 12px; border:1px solid var(--line); border-radius:8px; background:var(--panel-2); transition:all .4s; }
.quiz .opt.right { border-color:var(--good); color:var(--good); }
.quiz .opt.wrong { opacity:.35; }
.hide { opacity:0; pointer-events:none; }
.fade { transition:opacity .5s, transform .5s; }
"""

PLAN = """You plan a narrated explainer of one unit of a book, in the manner of an explorable explanation:
ONE stage, a single persistent picture of the system or idea the unit is about, stays on screen the
whole time, and every step changes its state while the narration explains the change the viewer
watches. Never a slideshow of unrelated pictures: if a new idea needs a new part, it is added to the
stage, and what was there stays (dimmed if it is not the subject now).

The arc: open on the confusion (the words a newcomer bounces off, or a puzzle with stakes), turn it
into the question, then each idea as a change of state worked on real numbers (real tokens, real
probabilities, real counts), and close on the whole picture with every part named. One step may be a
pop quiz (three options), and the next step reveals the answer on the stage.

Reply with one JSON object and nothing else:
{"title": "...", "question": "the question the explainer answers",
 "stage": {"what": "what is on screen the whole time, its parts and where they sit",
           "state": "the quantities that change from step to step"},
 "steps": [{"header": "Topic", "sub": "subtitle", "narration": ["2 to 4 spoken sentences"],
            "change": "exactly what changes on the stage at this step, with the numbers",
            "quote": "one sentence copied exactly from the unit that this step rests on, or null",
            "quiz": null or {"question": "...", "options": ["...", "...", "..."], "answer": 0}}]}
8 to 12 steps. Narration is spoken: plain sentences, no markup, no symbols read aloud awkwardly."""
PLAN_LOCAL = PLAN

BUILD = """You build the stage of a narrated explainer as ONE HTML page, from its plan. The page is
1280x720 and is recorded as a video while a script calls `window.STAGE.show(0)`, then `show(1)`, and
so on, holding each step while its narration is spoken.

Reply with one ```html block holding only what goes inside <body>: a `<div id="stage">...</div>`, an
optional `<style>` for layout, and a `<script>` that defines

  window.STAGE = { steps: N, show(i) { ... } };

Rules:
- `show(i)` sets the WHOLE state for step i from data (so any step can be shown, in any order), and
  changes are animated by CSS transitions (the kit's classes transition already); no setTimeout chains
  longer than 1.5 s in total.
- The stage persists: build every part once, then show, hide (class `hide`), dim (`off`) or light
  (`on`) parts and change their sizes, numbers and text. Do not rebuild the page per step.
- The header is `<h1 class="hd">Topic<span class="s">subtitle</span></h1>`, changed per step.
- Use the kit's classes and CSS variables (below) for every colour, font and surface; your own CSS
  only places things. Nothing may fall outside 1280x720 or overlap other text; text at least 15px.
- A step with a quote shows it in a `.src` card (the sentence exactly, the phrase that matters in
  <mark>, the book named in `.who`). A quiz shows `.quiz` with its `.opt`s; the next step marks the
  right one `right` and the others `wrong`.
- Plain JavaScript only: no libraries, no network, no images from outside; draw with divs or inline SVG.

THE KIT (already on the page):
""" + KIT
BUILD_LOCAL = BUILD

FIX = """You repair the stage page of a narrated explainer. You are given its plan, the page (what goes
inside <body>), and what is wrong: script errors by step, and layout faults seen in each step's
picture. Fix every problem without changing what the steps teach. Reply with one ```html block, the
whole repaired body, under the same rules:
""" + BUILD.split("Rules:", 1)[1]
FIX_LOCAL = FIX


def html_of(reply: str) -> str:
    m = re.search(r"```html\s*(.*?)```", reply, re.S)
    return (m.group(1) if m else reply).strip()


# The page is played live by the app, in a sandboxed frame: the player posts `{stage: i}` and the
# page shows step i; it says when it is ready and how many steps it has.
BRIDGE = """<script>
addEventListener("message", (e) => { const d = e.data || {}; if (typeof d.stage === "number" && window.STAGE) STAGE.show(d.stage); });
addEventListener("load", () => parent.postMessage({ stageReady: true, steps: (window.STAGE && STAGE.steps) || 0 }, "*"));
</script>"""


def page(body: str, title: str) -> str:
    return ("<!doctype html><html><head><meta charset='utf-8'><title>%s</title><style>%s</style></head>"
            "<body>%s%s</body></html>" % (title.replace("<", ""), KIT, body, BRIDGE))


def opus(wav: str) -> str:
    """A step's voice as Opus in Ogg, about a twelfth of the WAV, the WAV removed. The WAV is kept
    when it cannot be encoded."""
    import av
    out = str(Path(wav).with_suffix(".ogg"))
    try:
        src = av.open(wav)
        dst = av.open(out, "w")
        stream = dst.add_stream("libopus", rate=48000)
        stream.bit_rate = 32000
        resample = av.AudioResampler(format="s16", layout="mono", rate=48000)
        for f in src.decode(src.streams.audio[0]):
            for g in resample.resample(f):
                for p in stream.encode(g):
                    dst.mux(p)
        for p in stream.encode():
            dst.mux(p)
        dst.close()
        src.close()
    except Exception:  # noqa: BLE001 -- an encoder missing here keeps the WAV, which plays too
        return wav
    Path(wav).unlink(missing_ok=True)
    return out


def plan_of(text: str, title: str, model: str, log) -> tuple[dict | None, float]:
    log("Planning the stage")
    r = claude_cli.complete("UNIT: %s\n\n%s" % (title, text), system=PLAN, system_local=PLAN_LOCAL, model=model, cwd=ROOT, timeout=1800)
    try:
        p = extract_json(r["text"])
    except ValueError:
        return None, r.get("cost_usd") or 0
    steps = [s for s in (p.get("steps") or []) if isinstance(s, dict) and s.get("narration")][:MAX_STEPS]
    for s in steps:
        s["narration"] = [str(x) for x in (s["narration"] if isinstance(s["narration"], list) else [s["narration"]])][:5]
    p["steps"] = steps
    return (p if steps else None), r.get("cost_usd") or 0


def run_stage(mode: str, html: Path, out: Path, secs: list[float] | None = None) -> dict:
    node = shutil.which("node")
    if not node:
        return {"error": "node is not installed"}
    args = [node, "scripts/stage.mjs", mode, str(html), str(out)] + ([",".join("%.2f" % s for s in secs)] if secs else [])
    timeout = 120 + int(sum(secs or [0]) * 1.5)
    p = subprocess.run(args, capture_output=True, text=True, encoding="utf-8", cwd=WEB, timeout=timeout)
    try:
        return json.loads(p.stdout.strip().splitlines()[-1])
    except (ValueError, IndexError):
        return {"error": (p.stderr or p.stdout or "no answer")[-400:]}


def cut(frames: list[dict], t0: float, t1: float, out: Path, fps: int = 25) -> str | None:
    """The recorded frames between two moments as a video at a steady rate, each frame held until
    the next one arrived (a screencast sends a frame only when the picture changes)."""
    import av
    from PIL import Image
    if not frames:
        return None
    container = av.open(str(out), mode="w")
    stream = container.add_stream("h264", rate=fps)
    stream.width, stream.height, stream.pix_fmt = 1280, 720, "yuv420p"
    k, n = 0, max(1, round((t1 - t0) * fps))
    for j in range(n):
        t = t0 + j / fps
        while k + 1 < len(frames) and frames[k + 1]["t"] <= t:
            k += 1
        img = Image.open(frames[k]["file"]).convert("RGB")
        if img.size != (1280, 720):
            img = img.resize((1280, 720))
        for pkt in stream.encode(av.VideoFrame.from_image(img)):
            container.mux(pkt)
    for pkt in stream.encode():
        container.mux(pkt)
    container.close()
    return str(out)


def tell(piece: dict, model: str, log, out_dir: Path, eye: str, rel) -> dict:
    """The `stage` variant: the answer is shaped as explainlab's, a beat a step."""
    import explainlab
    import voice
    cost = 0.0
    problems: list[str] = []
    out_dir.mkdir(parents=True, exist_ok=True)
    plan, c = plan_of(piece["text"], piece["title"], model, log)
    cost += c
    if not plan:
        return {"variant": "stage", "scenes": [], "problems": ["no plan could be read"], "cost_usd": cost}
    (out_dir / "plan.json").write_text(json.dumps(plan, indent=1, ensure_ascii=False), encoding="utf-8")
    steps = plan["steps"]
    log("%d steps; building the stage" % len(steps))
    r = claude_cli.complete("THE PLAN\n\n" + json.dumps(plan, ensure_ascii=False, indent=1), system=BUILD, system_local=BUILD_LOCAL,
                            model=model, cwd=ROOT, timeout=1800)
    cost += r.get("cost_usd") or 0
    body = html_of(r["text"])
    html = out_dir / "stage.html"
    notes: list[list[dict]] = [[] for _ in steps]
    shots: dict = {}
    for rnd in range(FIX_ROUNDS + 1):
        html.write_text(page(body, plan.get("title", "")), encoding="utf-8")
        shots = run_stage("shots", html, out_dir / ("shots-r%d" % rnd))
        errs = shots.get("errors") or ([{"step": -1, "error": shots["error"]}] if shots.get("error") else [])
        if shots.get("steps") and shots["steps"] != len(steps):
            errs.append({"step": -1, "error": "STAGE.steps is %s; the plan has %d steps" % (shots["steps"], len(steps))})
        faults = ["step %s: %s" % (e.get("step"), e.get("error")) for e in errs]
        if not errs and rnd < FIX_ROUNDS:
            pics = shots.get("shots") or []
            looked = explainlab.side_by_side(lambda i, f: explainlab.critique(f, steps[i]["narration"], eye, layout=True), pics[:len(steps)])
            for i, (verdict, c) in enumerate(looked):
                cost += c
                notes[i].append(dict(verdict, round=rnd + 1))
                if not verdict["ok"]:
                    faults += ["step %d: %s" % (i, p) for p in verdict["problems"]]
        if not faults or rnd == FIX_ROUNDS:
            if errs:
                problems += faults
            break
        log("Round %d: repairing the stage (%d fault%s)" % (rnd + 1, len(faults), "" if len(faults) == 1 else "s"))
        r = claude_cli.complete("THE PLAN\n\n%s\n\nTHE PAGE\n\n```html\n%s\n```\n\nWHAT IS WRONG\n\n%s" % (
            json.dumps(plan, ensure_ascii=False, indent=1), body, "\n".join("- " + f for f in faults[:40])),
            system=FIX, system_local=FIX_LOCAL, model=model, cwd=ROOT, timeout=1800)
        cost += r.get("cost_usd") or 0
        body = html_of(r["text"]) or body
    if not shots.get("shots"):
        return {"variant": "stage", "title": plan.get("title", ""), "question": plan.get("question", ""), "scenes": [],
                "problems": problems or ["the stage did not draw"], "cost_usd": round(cost, 4)}

    log("Speaking %d steps" % len(steps))
    tracks = explainlab.side_by_side(lambda i, s: voice.scene_track(s["narration"], out_dir / ("step-%02d.wav" % i)), steps)
    holds = [t["seconds"] + 0.6 for t in tracks]
    # The page is played live, so nothing is recorded unless asked (KE_STAGE_RECORD=1): a video
    # a step is tens of megabytes where the page is tens of kilobytes. The voice is kept as Opus.
    rec: dict = {}
    if os.environ.get("KE_STAGE_RECORD") == "1":
        log("Recording the stage, %.0f seconds" % sum(holds))
        rec = run_stage("record", html, out_dir, holds)
        if rec.get("error") or not rec.get("frames"):
            problems.append("the stage could not be recorded: %s" % (rec.get("error") or "no frames"))
    for t in tracks:
        t["file"] = opus(t["file"])
    starts = rec.get("starts") or []
    scenes = []
    for i, s in enumerate(steps):
        video = None
        if rec.get("frames") and i < len(starts):
            t1 = starts[i + 1] if i + 1 < len(starts) else rec["end"]
            silent = cut(rec["frames"], starts[i], t1, out_dir / ("step-%02d.mp4" % i))
            if silent:
                video = explainlab.mux(silent, tracks[i]["file"], out_dir / ("step-%02d-voiced.mp4" % i))
        shot = (shots.get("shots") or [None] * len(steps))[i] if i < len(shots.get("shots") or []) else None
        track = dict(tracks[i])
        scenes.append({"title": "%s · %s" % (s.get("header", ""), s.get("sub", "")) if s.get("sub") else s.get("header", ""),
                       "step": i, "beat": "step", "narration": s["narration"], "change": s.get("change"), "quote": s.get("quote"),
                       "quiz": s.get("quiz"), "video": video, "frame": shot, "audio": track, "hold": round(holds[i], 2),
                       "sync": {"video": holds[i], "voice": track["seconds"], "drift": round(holds[i] - track["seconds"], 2)} if video else None,
                       "rendered": bool(video), "critic": notes[i]})
    for sc in scenes:
        sc["frame"], sc["video"] = rel(sc["frame"]), rel(sc["video"])
        sc["audio"]["file"] = rel(sc["audio"]["file"])
    return {"variant": "stage", "title": plan.get("title", ""), "question": plan.get("question", ""), "scenes": scenes,
            "stage": plan.get("stage"), "page": rel(str(html)), "problems": problems, "cost_usd": round(cost, 4)}
