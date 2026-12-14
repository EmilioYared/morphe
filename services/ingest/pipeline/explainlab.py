"""The visual mode's laboratory: a unit explained three ways and judged the same way, in the sandbox.

What is tried here comes from the 2025-26 work on generated explanations:

- `story`: the story stage as the app has it (`story.py`): scenes of a few sentences, each with a
  picture drawn by the app's own player from JSON. The baseline.
- `critic`: the same story, then render, look, repair. Each scene is photographed as the app draws
  it, a vision model checks the picture against its sentences (overlap, cut or unreadable text, a
  picture that does not show what is said: ManiBench's "visual-logic drift"), and a scene that
  fails is rewritten and checked again (after Code2Video's critic, OmniManim's post-render repair
  and the Stanford math-visual-aids loop).
- `manim`: a planner writes the storyboard and narration, a coder writes one Manim scene per beat
  (after TheoremExplainAgent); each is rendered, Manim's errors go back to the coder (ManimAgent's
  renderer in the loop), and the last frame goes to the same critic.

Each critic variant has a cheaper twin, `critic-haiku` and `manim-haiku`: Haiku looks at the
frames, Sonnet still writes and repairs.

- `manim-crux`: the whole unit, crux first, in Manim paced by its voice. The storyboard is made from
  the unit's plan of ideas (`unitplan.py`): it opens on the idea the unit turns on, worked through, and
  hangs every other idea on it, reusing its picture. Code checks that every idea of the plan has a
  scene before anything is drawn, and the model repairs what is missing (the learner's request,
  2026-12-04: crux visuals that cover the whole unit).
- `manim-voice`: Manim paced by its voice. Each beat's sentences are spoken first (Kokoro,
  `voice.py`), the coder is told how long each one lasts, the voice is laid into the video, and how
  far the two drift apart is measured. Its critic looks at layout only (overlap, cut or tiny text,
  off the frame), where it found real faults, and with Haiku's eye.

One judge for all of them (after PresentEval and Code2Video's TeachQuiz): it is shown only what a
learner would see, the frames and the narration, and answers a quiz frozen with the piece, then
rates clarity and whether the pictures show what the words say.

Frames and videos are written under `sandbox/runs/media/` (git-ignored); nothing else is written.
Narration is text in a run; `explainlab.py voice <run>` speaks it afterwards with Kokoro (`voice.py`).
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

import claude_cli
from common import ROOT, extract_json, locate
import story

HOME = ROOT / "services" / "ingest" / "sandbox"
MEDIA = HOME / "runs" / "media"
FRAMES = HOME / "runs" / "frames"
WEB = ROOT / "apps" / "web"
TEX = Path(os.environ.get("KE_TEX_BIN") or r"D:\dev\TinyTeX\bin\windows")
APP = os.environ.get("KE_APP") or "http://127.0.0.1:3110"
MAX_SCENES = 8
CRITIC_ROUNDS = 2
CODE_ROUNDS = 3


# ------------------------------------------------------------------ the quiz, frozen with a piece

QUIZ = """You write a short quiz on one unit of a source, to test whether someone understood it from an
explanation of it. Write 6 multiple-choice questions on the unit's central ideas (not trivia, not
names or numbers of sections): each with 4 options, exactly one right, and the exact sentence of the
unit that settles it, copied character for character.
Reply with JSON only: {"questions": [{"question": "...", "options": ["...", "...", "...", "..."],
"answer": 0, "rests_on": "<exact sentence>"}]}"""
QUIZ_LOCAL = QUIZ


def make_quiz(text: str, title: str, model: str = "sonnet") -> tuple[list[dict], float]:
    """Six questions whose settling sentence is found in the unit; one not found is dropped."""
    r = claude_cli.complete("UNIT: %s\n\n%s" % (title, text), system=QUIZ, system_local=QUIZ_LOCAL, model=model, cwd=ROOT, timeout=900)
    try:
        raw = extract_json(r["text"]).get("questions") or []
    except (ValueError, AttributeError):
        raw = []
    out = []
    for q in raw:
        opts = q.get("options") or []
        if not isinstance(opts, list) or len(opts) != 4 or not isinstance(q.get("answer"), int) or not 0 <= q["answer"] < 4:
            continue
        if not locate(text, str(q.get("rests_on", ""))):
            continue
        out.append({"question": str(q["question"]), "options": [str(o) for o in opts], "answer": q["answer"], "rests_on": q["rests_on"]})
    return out, r.get("cost_usd") or 0


# ------------------------------------------------------------------ the story, as the app makes it


def tell(text: str, unit: dict, model: str) -> tuple[dict | None, float]:
    """The story stage's own brief and checks, on this unit, with no figures (a frame has no source
    to load them from, and Manim has none either)."""
    r = claude_cli.complete(story.message(unit, text, [], [], []), system=story.BRIEF, system_local=story.BRIEF_LOCAL,
                            model=model, cwd=ROOT, timeout=1800)
    raw = story.story_of(r["text"])
    told = story.build(raw, text, []) if raw else None
    if told:
        told["scenes"] = told["scenes"][:MAX_SCENES]
    return told, r.get("cost_usd") or 0


def app_up() -> bool:
    import urllib.request
    try:
        urllib.request.urlopen(APP + "/sandbox/frame?f=ping", timeout=10)
        return True
    except Exception:  # noqa: BLE001
        return False


def photograph(scenes: list[dict], tag: str) -> list[str | None]:
    """Each scene's picture as the app draws it, every step shown: a PNG under media/<tag>/, or None."""
    FRAMES.mkdir(parents=True, exist_ok=True)
    out = MEDIA / tag
    out.mkdir(parents=True, exist_ok=True)
    names = []
    for i, s in enumerate(scenes):
        n = "%s-%02d" % (tag, i)
        (FRAMES / ("%s.json" % n)).write_text(json.dumps(s, ensure_ascii=False), encoding="utf-8")
        names.append(n)
    node = shutil.which("node")
    if not node or not app_up():
        return [None] * len(scenes)
    p = subprocess.run([node, "scripts/frames.mjs", APP, str(out), *names], capture_output=True, text=True,
                       encoding="utf-8", cwd=WEB, timeout=60 + 20 * len(names))
    try:
        ok = set(json.loads(p.stdout.strip().splitlines()[-1])["ok"])
    except (ValueError, IndexError, KeyError):
        ok = set()
    return [str(out / ("%s.png" % n)) if n in ok else None for n in names]


# ------------------------------------------------------------------ the critic: look and repair

CRITIC = """You check one frame of an animated explanation against what is said over it. You see the
picture as it was drawn and read its sentences. Check, strictly:
- layout: elements overlapping each other, text cut off, text too small to read, an empty or
  near-empty picture, things drawn off the edge;
- fit: whether the picture shows what the sentences say (the boxes, formulas, curves or values they
  name), and nothing that contradicts them;
- correctness: a formula or value that is wrong.
Reply with JSON only: {"ok": true|false, "problems": ["<one specific problem, where it is>", ...]}.
ok is true only when there is nothing to fix."""
CRITIC_LOCAL = CRITIC

CRITIC_LAYOUT = """You check one frame of an animation for layout faults only, not for what it means.
Check, strictly: elements overlapping each other, text or formulas cut off by the edge, text too
small to read, things drawn off the frame, labels colliding with lines.
Reply with JSON only: {"ok": true|false, "problems": ["<one specific fault, where it is>", ...]}.
ok is true only when there is nothing to fix."""
CRITIC_LAYOUT_LOCAL = CRITIC_LAYOUT


def critique(frame: str, narration: list[str], model: str, layout: bool = False) -> tuple[dict, float]:
    brief, local = (CRITIC_LAYOUT, CRITIC_LAYOUT_LOCAL) if layout else (CRITIC, CRITIC_LOCAL)
    r = claude_cli.look("THE SENTENCES SAID OVER THIS FRAME:\n" + "\n".join("- " + s for s in narration),
                        [frame], system=brief, system_local=local, model=model, cwd=ROOT, timeout=600)
    try:
        v = extract_json(r["text"])
        verdict = {"ok": bool(v.get("ok")), "problems": [str(x) for x in (v.get("problems") or [])][:8]}
    except (ValueError, AttributeError):
        verdict = {"ok": True, "problems": [], "unread": True}
    return verdict, r.get("cost_usd") or 0


# ------------------------------------------------------------------ Manim

PLAN = story.BRIEF.split("Each scene has 2 to 5 narration sentences")[0] + """Each scene has 2 to 5 narration
sentences and a description of the animation that goes with them: what appears, moves or transforms
as each sentence is said, concretely enough for an animator to build it in Manim (shapes, axes,
formulas in LaTeX, arrows, labels, positions). At most eight scenes.
Reply with JSON only: {"title": "...", "question": "...", "scenes": [{"id": "s1", "beat": "hook",
"title": "...", "narration": ["...", "..."], "animation": "<what to draw and how it moves>"}]}"""
PLAN_LOCAL = PLAN

CODE = """You write one Manim Community Edition scene (Python, `from manim import *`) for one beat of an
animated explanation. You are given its narration and a description of the animation.
- One class, named exactly as asked, subclassing Scene, with `construct`.
- Pace it to the narration: about three seconds a sentence, with self.wait() between steps.
- 16:9 frame; keep everything inside it (x within -6.5..6.5, y within -3.5..3.5); never let text
  or formulas overlap; scale long formulas down; at most ~6 objects on screen at once.
- MathTex/Tex for formulas (a LaTeX install is present); Text for words. Dark background (default).
- Only documented Manim CE API; no external files, images, sounds or network.
Reply with the Python code only, in one ```python block."""
CODE_LOCAL = CODE

TIMED = """
The narration is spoken, and its timing is fixed: you are given when each sentence starts and ends.
Build the animation so that what goes with each sentence happens while it is said, and so that the
scene lasts the whole narration: play the animations for a sentence, then self.wait() for what is
left of it. Keep a running total of the seconds you have used; the scene's total must equal the
narration's length, within a quarter of a second."""

FIX_CODE = """You fix a Manim Community Edition scene. You are given its code and either the error
Manim raised when rendering it, or problems a reviewer saw in its last frame. Return the whole
corrected file, same class name, in one ```python block. Keep what works; change only what the
error or the problems require."""
FIX_CODE_LOCAL = FIX_CODE


def code_of(reply: str) -> str:
    m = re.search(r"```(?:python)?\n(.*?)```", reply, re.S)
    return (m.group(1) if m else reply).strip() + "\n"


def manim_ready() -> str | None:
    """Why Manim cannot render here, or None."""
    try:
        import manim  # noqa: F401
    except ImportError:
        return "Manim is not installed in this Python"
    return None


def render_manim(code: str, cls: str, out: Path, timeout: int = 240) -> tuple[str | None, str | None, str]:
    """Render a scene at low quality: (video path, last frame path, error text). LaTeX comes from
    TinyTeX on D:, put first on the PATH for Manim alone."""
    out.mkdir(parents=True, exist_ok=True)
    src = out / ("%s.py" % cls)
    src.write_text(code, encoding="utf-8")
    env = dict(os.environ)
    if TEX.is_dir():
        env["PATH"] = str(TEX) + os.pathsep + env.get("PATH", "")
    p = subprocess.run([sys.executable, "-m", "manim", "render", "-ql", "--disable_caching", "--media_dir", str(out / "m"),
                        "-o", cls, str(src), cls], capture_output=True, text=True, encoding="utf-8", errors="replace",
                       cwd=str(out), env=env, timeout=timeout)
    vids = sorted((out / "m").rglob("%s.mp4" % cls))
    if p.returncode != 0 or not vids:
        err = (p.stderr or "") + (p.stdout or "")
        return None, None, err[-2500:]
    video = out / ("%s.mp4" % cls)
    shutil.copyfile(vids[0], video)
    frame = out / ("%s.png" % cls)
    try:
        last_frame(video, frame)
    except Exception as e:  # noqa: BLE001
        return str(video), None, "no last frame: %s" % e
    return str(video), str(frame), ""


def last_frame(video: Path, png: Path) -> None:
    import av
    with av.open(str(video)) as c:
        last = None
        for f in c.decode(video=0):
            last = f
        if last is None:
            raise ValueError("the video has no frames")
        last.to_image().save(str(png))


def manim_scene(i: int, s: dict, out: Path, model: str, log, eye: str | None = None, voiced: bool = False,
                rounds: int | None = None) -> tuple[dict, float]:
    """One beat: (spoken first, when `voiced`), code, render with errors fed back, then look and repair.
    `rounds` is how many times the critic may send it back. How long each step took is kept under `times`."""
    cls = "Beat%02d" % (i + 1)
    cost = 0.0
    track = None
    times: dict[str, float] = {"voice": 0.0, "code": 0.0, "render": 0.0, "critic": 0.0, "repair": 0.0}
    t = time.time()

    def lap(key):
        nonlocal t
        now = time.time()
        times[key] = round(times[key] + now - t, 1)
        t = now

    brief, local, timing = CODE, CODE_LOCAL, ""
    if voiced:
        import voice
        out.mkdir(parents=True, exist_ok=True)
        # Kokoro runs on the CPU: nine voices at once took a minute each, two at a time a few seconds.
        with VOICES:
            track = voice.scene_track(s["narration"], out / ("%s.wav" % cls))
        brief, local = CODE + TIMED, CODE_LOCAL + TIMED
        timing = "\n\nTIMING (seconds):\n%s\nTotal: %.2f s" % ("\n".join(
            "sentence %d: %.2f to %.2f" % (x["sentence"] + 1, x["start"], x["end"]) for x in track["sentences"]), track["seconds"])
        lap("voice")
    r = claude_cli.complete("CLASS NAME: %s\n\nNARRATION:\n%s\n\nANIMATION:\n%s%s" % (cls, "\n".join(s["narration"]), s.get("animation", ""), timing),
                            system=brief, system_local=local, model=model, cwd=ROOT, timeout=900)
    cost += r.get("cost_usd") or 0
    code = code_of(r["text"])
    lap("code")
    history = []
    video = frame = None
    for attempt in range(CODE_ROUNDS):
        video, frame, err = render_manim(code, cls, out)
        lap("render")
        if video:
            break
        history.append({"round": attempt + 1, "error": err[-600:]})
        log("  beat %d: render failed, repairing (%d of %d)" % (i + 1, attempt + 1, CODE_ROUNDS))
        r = claude_cli.complete("THE CODE:\n```python\n%s```\n\nTHE ERROR:\n%s" % (code, err), system=FIX_CODE, system_local=FIX_CODE_LOCAL,
                                model=model, cwd=ROOT, timeout=900)
        cost += r.get("cost_usd") or 0
        code = code_of(r["text"])
        lap("repair")
    critic = []
    for rnd in range(CRITIC_ROUNDS if rounds is None else rounds):
        if not frame:
            break
        verdict, c = critique(frame, s["narration"], eye or model, layout=voiced)
        cost += c
        lap("critic")
        critic.append(dict(verdict, round=rnd + 1))
        if verdict["ok"] or not verdict["problems"]:
            break
        log("  beat %d: the critic found %d problem%s, repairing" % (i + 1, len(verdict["problems"]), "" if len(verdict["problems"]) == 1 else "s"))
        r = claude_cli.complete("THE CODE:\n```python\n%s```\n\nPROBLEMS SEEN IN ITS LAST FRAME:\n%s" % (code, "\n".join("- " + p for p in verdict["problems"])),
                                system=FIX_CODE, system_local=FIX_CODE_LOCAL, model=model, cwd=ROOT, timeout=900)
        cost += r.get("cost_usd") or 0
        new = code_of(r["text"])
        lap("repair")
        v2, f2, err = render_manim(new, cls, out)
        lap("render")
        if v2:
            code, video, frame = new, v2, f2
        else:
            history.append({"round": "critic %d" % (rnd + 1), "error": err[-600:]})
            break
    sync = None
    if voiced and video and track:
        # The voice laid into the video; how far apart their lengths are is the drift.
        seconds = video_seconds(video)
        sync = {"video": round(seconds, 2), "voice": track["seconds"], "drift": round(abs(seconds - track["seconds"]), 2)}
        try:
            video = mux(video, track["file"], out / ("%s-voiced.mp4" % cls))
        except Exception as e:  # noqa: BLE001
            sync["mux_error"] = str(e)[:200]
    return {"title": s.get("title", ""), "beat": s.get("beat", ""), "narration": s["narration"], "animation": s.get("animation", ""),
            "code": code, "video": video, "frame": frame, "rendered": bool(video), "errors": history, "critic": critic,
            "sync": sync, "audio": dict(track) if track else None, "times": times}, cost


def video_seconds(path: str) -> float:
    import av
    with av.open(str(path)) as c:
        st = c.streams.video[0]
        if st.duration and st.time_base:
            return float(st.duration * st.time_base)
        return float(c.duration or 0) / 1_000_000


def mux(video: str, wav: str, out: Path) -> str:
    """The video with the voice as its sound: the picture copied as it is, the voice encoded as AAC."""
    import av
    with av.open(str(video)) as vin, av.open(str(wav)) as ain, av.open(str(out), "w") as o:
        vs_in = vin.streams.video[0]
        vs = o.add_stream_from_template(vs_in) if hasattr(o, "add_stream_from_template") else o.add_stream(template=vs_in)
        rate = ain.streams.audio[0].rate or 24000
        aus = o.add_stream("aac", rate=rate)
        for packet in vin.demux(vs_in):
            if packet.dts is None:
                continue
            packet.stream = vs
            o.mux(packet)
        for frame in ain.decode(audio=0):
            frame.pts = None
            for p in aus.encode(frame):
                o.mux(p)
        for p in aus.encode(None):
            o.mux(p)
    return str(out)


# ------------------------------------------------------------------ the three variants


def rel(path: str | None, base: Path | None = None) -> str | None:
    """A media path as the app asks for it: relative to the folder the media was written in
    (the sandbox's media/, unless a story keeps its own)."""
    return Path(path).relative_to(base or MEDIA).as_posix() if path else None


# Scenes are independent, so they are made side by side: each one's model calls wait on the
# network and its render on one core. Up to six at once, fewer when memory is short: a Manim render
# with its LaTeX takes about 0.7 GB, and what is free is read when the run starts.
# KE_STORY_PARALLEL sets it outright; 1 makes them one after another again.
SCENE_GB = 0.7
MOST = 6


def free_gb() -> float | None:
    """Memory free for new work, in GB, or None when it cannot be read. Stdlib only."""
    try:
        if sys.platform == "win32":
            import ctypes

            class Status(ctypes.Structure):
                _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong), ("ullTotalPhys", ctypes.c_ulonglong),
                            ("ullAvailPhys", ctypes.c_ulonglong), ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                            ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong), ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]
            st = Status()
            st.dwLength = ctypes.sizeof(Status)
            ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(st))
            return st.ullAvailPhys / 1024 ** 3
        return os.sysconf("SC_AVPHYS_PAGES") * os.sysconf("SC_PAGE_SIZE") / 1024 ** 3
    except Exception:
        return None


def parallel(free: float | None = None, cores: int | None = None) -> int:
    """How many scenes to make at once: KE_STORY_PARALLEL if set, else up to six, no more than half
    the cores and what free memory holds, and never fewer than two."""
    if os.environ.get("KE_STORY_PARALLEL"):
        return max(1, int(os.environ["KE_STORY_PARALLEL"]))
    free = free_gb() if free is None else free
    cores = (os.cpu_count() or 4) if cores is None else cores
    room = MOST if free is None else int(free / SCENE_GB)
    return max(2, min(MOST, cores // 2, room))


PARALLEL = parallel()


#: How many scene voices are made at once, whatever the scenes' parallelism (2026-12-05).
VOICES = __import__("threading").BoundedSemaphore(int(os.environ.get("KE_VOICES", "2")))


def side_by_side(fn, items: list, on_each=None, workers: int | None = None) -> list:
    """`fn(i, item)` for every item, PARALLEL at a time (or `workers`); the answers in the items' order.
    `on_each(i, answer)` is told of each as it finishes, one at a time, so what is done can be shown early."""
    workers = workers or PARALLEL
    if workers == 1 or len(items) < 2:
        out = []
        for i, x in enumerate(items):
            out.append(fn(i, x))
            if on_each:
                on_each(i, out[-1])
        return out
    import threading
    from concurrent.futures import ThreadPoolExecutor, as_completed
    told = threading.Lock()
    out: list = [None] * len(items)
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = {pool.submit(fn, i, x): i for i, x in enumerate(items)}
        for f in as_completed(futures):
            i = futures[f]
            out[i] = f.result()
            if on_each:
                with told:
                    on_each(i, out[i])
    return out


CRUX = """You storyboard an animated explanation of one whole unit of a source, crux first. You are given the unit's text and its plan: every idea the unit teaches, numbered I1 to In, each with its own one-sentence crux, the ideas it needs, and how many sentences of the unit it covers.

First choose the unit's crux: the one idea the rest of the unit turns on, the one that, once seen, makes the others follow from it. It is often not the first idea in the source.

Then tell the whole unit as a sequence of scenes:
- Open on the crux, shown and worked through on real values in one or two scenes: what it is, the picture that makes it obvious, one concrete case with numbers.
- Then every other idea, each hung on the crux: its scene's first sentence says how it follows from or extends the crux, and its animation reuses the crux's picture where it can (the same axes, the same grid, the same object), transforming it rather than starting over.
- Every idea of the plan appears in at least one scene, and no idea in more than two. Put an idea after the ideas it needs.
- No greeting, no hook, no recap, no "in this video": say what the thing is, show it once, say nothing twice.

Each scene has 2 to 5 narration sentences and a description of the animation that goes with them: what appears, moves or transforms as each sentence is said, concretely enough for an animator to build it in Manim (shapes, axes, formulas in LaTeX, arrows, labels, positions).

Reply with JSON only: {"title": "...", "question": "<the question the crux answers>", "crux": "I2", "scenes": [{"id": "s1", "ideas": ["I2"], "hang": "<for a scene not about the crux: how this follows from the crux>", "title": "...", "narration": ["...", "..."], "animation": "<what to draw and how it moves>"}]}"""
CRUX_LOCAL = CRUX
CRUX_REPAIR = """Your storyboard has the problems listed under ITS PROBLEMS. Reply with the whole storyboard again, as JSON in the same shape, fixing exactly those problems and keeping what was right."""
CRUX_REPAIR_LOCAL = CRUX_REPAIR
CRUX_ROUNDS = 2


def crux_limit(n_ideas: int) -> int:
    """How many scenes a crux storyboard may have: two an idea at most, and the crux's own two."""
    return min(16, 2 * n_ideas + 2)


def plan_brief(plan: dict) -> str:
    """The plan as the storyboarder reads it: I1 to In, each with its crux, what it needs, its size."""
    titles = [i.get("title", "") for i in plan.get("ideas") or []]
    lines = []
    for k, i in enumerate(plan.get("ideas") or []):
        needs = [("I%d" % (titles.index(n) + 1)) if n in titles else n for n in i.get("needs") or []]
        lines.append("I%d %s\n   crux: %s\n   needs: %s\n   sentences: %d" % (
            k + 1, i.get("title", ""), i.get("crux", ""), ", ".join(needs) or "nothing before it", len(i.get("sentences") or [])))
    return "\n".join(lines)


def check_crux_board(board: dict, plan: dict) -> list[str]:
    """What is wrong with a crux storyboard, by code: the crux is one of the plan's ideas and the first
    scene shows it; every idea has a scene and none more than two; every scene names an idea of the
    plan, and one not about the crux says how it hangs on it; not too many scenes."""
    ideas = plan.get("ideas") or []
    ids = ["I%d" % (k + 1) for k in range(len(ideas))]
    if not isinstance(board, dict):
        return ["no storyboard could be read"]
    problems = []
    crux = board.get("crux")
    if crux not in ids:
        problems.append("the crux %r is not one of the plan's ideas (%s)" % (crux, ", ".join(ids)))
    scenes = [s for s in (board.get("scenes") or []) if isinstance(s, dict)]
    if not scenes:
        return problems + ["there are no scenes"]
    limit = crux_limit(len(ideas))
    if len(scenes) > limit:
        problems.append("%d scenes, more than the %d this unit may have" % (len(scenes), limit))
    covered: dict[str, int] = {}
    for k, s in enumerate(scenes):
        name = s.get("id") or "scene %d" % (k + 1)
        its = [x for x in (s.get("ideas") or []) if x in ids]
        if not its:
            problems.append("%s names no idea of the plan" % name)
        for x in its:
            covered[x] = covered.get(x, 0) + 1
        if crux in ids and crux not in its and not str(s.get("hang") or "").strip():
            problems.append("%s is not about the crux and does not say how it hangs on it" % name)
        if not s.get("narration"):
            problems.append("%s has no narration" % name)
    if crux in ids and crux not in (scenes[0].get("ideas") or []):
        problems.append("the first scene must show the crux, %s" % crux)
    missing = [x for x in ids if not covered.get(x)]
    if missing:
        problems.append("these ideas have no scene: %s" % "; ".join("%s (%s)" % (x, ideas[int(x[1:]) - 1].get("title", "")) for x in missing))
    over = [x for x in ids if covered.get(x, 0) > 2]
    if over:
        problems.append("these ideas have more than two scenes: %s" % ", ".join(over))
    return problems


def crux_board(piece: dict, model: str, log=print) -> tuple[dict, list[str], float]:
    """The crux storyboard for a piece with a plan: asked, checked by code, repaired up to twice. The
    least wrong board is kept, with what is still wrong with it."""
    plan = piece.get("plan") or {}
    asked = "UNIT: %s\n\n## ITS PLAN (%d ideas)\n\n%s\n\n## THE UNIT\n\n%s" % (
        piece["title"], len(plan.get("ideas") or []), plan_brief(plan), piece["text"])
    cost, board, problems = 0.0, {}, ["no storyboard could be read"]
    for attempt in range(1 + CRUX_ROUNDS):
        if attempt == 0:
            log("Planning the storyboard, crux first")
            r = claude_cli.complete(asked, system=CRUX, system_local=CRUX_LOCAL, model=model, cwd=ROOT, timeout=1800)
        else:
            log("Repairing the storyboard (%d problem%s)" % (len(problems), "" if len(problems) == 1 else "s"))
            again = "%s\n\n## YOUR STORYBOARD\n\n%s\n\n## ITS PROBLEMS\n\n- %s\n\n%s" % (
                asked, json.dumps(board, ensure_ascii=False), "\n- ".join(problems), CRUX_REPAIR)
            r = claude_cli.complete(again, system=CRUX, system_local=CRUX_LOCAL, model=model, cwd=ROOT, timeout=1800)
        cost += r.get("cost_usd") or 0
        try:
            got = extract_json(r["text"])
        except ValueError:
            continue
        found = check_crux_board(got, plan)
        if not board or len(found) <= len(problems):
            board, problems = got, found
        if not problems:
            break
    return board, problems, cost


def storyboard_beats(plan, limit: int = MAX_SCENES) -> list:
    """The beats of a storyboard that can be told: each a scene with narration. Takes `scenes` or
    `beats`, and narration given as one string as well as a list of sentences."""
    if not isinstance(plan, dict):
        return []
    out = []
    for x in (plan.get("scenes") or plan.get("beats") or []):
        if not isinstance(x, dict):
            continue
        n = x.get("narration")
        if isinstance(n, str):
            n = [t.strip() for t in re.split(r"(?<=[.!?])\s+", n) if t.strip()]
        if n:
            x["narration"] = n
            out.append(x)
    return out[:limit]


def explain(piece: dict, variant: str, model: str = "local", log=print, media: Path | None = None) -> dict:
    """`media`: where frames, videos and voices are written, the sandbox's media/ unless given (a
    story keeps its own beside it); every path in the answer is relative to it."""
    base = Path(media) if media else MEDIA
    tag = "%s-%s-%s" % (time.strftime("%Y%m%d-%H%M%S"), variant, re.sub(r"[^\w-]+", "_", piece["id"])[-40:])
    # Flags after the base: `haiku`, Haiku as the eye (the writing and the repairs stay with `model`);
    # `voice`, Manim paced by its spoken narration, with Haiku's eye on layout alone.
    name = variant
    variant, *flags = variant.split("-")
    voiced = "voice" in flags
    # The eye: Haiku when asked for (or for a voiced run on Claude); the local model looks for itself.
    import local_llm
    eye = model if local_llm.is_local(model) else "haiku" if ("haiku" in flags or voiced) else model
    cost = 0.0
    problems: list[str] = []
    if variant == "story":
        log("Telling the unit as a story")
        told, c = tell(piece["text"], {"id": piece["unit"], "title": piece["title"]}, model)
        cost += c
        if not told or not told["scenes"]:
            return {"variant": variant, "scenes": [], "problems": ["no story could be read"], "cost_usd": cost}
        scenes = told["scenes"]
        frames = photograph(scenes, tag)
        if not any(frames):
            problems.append("the app at %s did not draw the frames; is it running?" % APP)
        out = [dict(s, frame=rel(f), video=None, rendered=bool(f), critic=[]) for s, f in zip(scenes, frames)]
        return {"variant": name, "title": told["title"], "question": told["question"], "scenes": out, "problems": problems + told["problems"],
                "ideas": told.get("ideas", []), "assumes": told.get("assumes", []), "cost_usd": round(cost, 4)}

    if variant == "video":
        # A long-form video, script first, in Manim: sections, scenes of many kinds (videolab.py).
        import videolab
        told = videolab.tell(piece, model, log, base / tag, model if local_llm.is_local(model) else "haiku", lambda p: rel(p, base),
                             medium="manim")
        return dict(told, variant=name)

    if variant == "manim" and "crux" in flags:
        why = manim_ready()
        if why:
            return {"variant": name, "scenes": [], "problems": [why], "cost_usd": 0}
        plan = piece.get("plan") or {}
        if not plan.get("ideas"):
            return {"variant": name, "scenes": [], "problems": ["the piece has no plan of ideas to cover"], "cost_usd": 0}
        # `fast`: the critic sends a scene back once at most, Haiku is the eye, and every scene is made at once.
        fast = "fast" in flags
        started = time.time()
        board, still, cost = crux_board(piece, model, log)
        board_s = round(time.time() - started, 1)
        beats = storyboard_beats(board, crux_limit(len(plan["ideas"])))
        if not beats:
            return {"variant": name, "scenes": [], "problems": ["no crux storyboard with a usable scene"] + still, "cost_usd": cost}
        out_dir = base / tag
        workers = min(len(beats), 8) if fast else min(PARALLEL, len(beats))
        crux_eye = ("haiku" if not local_llm.is_local(model) else model) if fast else eye
        log("%d scenes for %d ideas, %d at a time" % (len(beats), len(plan["ideas"]), workers))
        finished: dict[int, float] = {}

        def one_crux(i, s):
            log("Scene %d of %d: %s" % (i + 1, len(beats), s.get("title", "")))
            s["narration"] = [str(x) for x in s["narration"]][:6]
            got = manim_scene(i, s, out_dir, model, log, crux_eye, True, rounds=1 if fast else None)
            finished[i] = round(time.time() - started, 1)
            return got

        scenes = []
        for s, (done, c) in zip(beats, side_by_side(one_crux, beats, workers=workers)):
            cost += c
            done["frame"], done["video"] = rel(done["frame"], base), rel(done["video"], base)
            if done.get("audio"):
                done["audio"]["file"] = rel(done["audio"]["file"], base)
            # What each scene covers stays with it, for the coverage score.
            done["ideas"], done["hang"] = list(s.get("ideas") or []), s.get("hang", "")
            scenes.append(done)
        # When the learner could start watching: the first scene done, and every scene before each one done.
        ready = [max(finished.get(j, 0) for j in range(k + 1)) for k in range(len(beats))]
        return {"variant": name, "title": board.get("title", ""), "question": board.get("question", ""), "crux": board.get("crux"),
                "ideas": [i.get("title", "") for i in plan["ideas"]], "scenes": scenes, "problems": problems + still, "cost_usd": round(cost, 4),
                "times": {"board": board_s, "first_scene": ready[0] if ready else None, "all": round(time.time() - started, 1),
                          "ready": ready, "workers": workers}}

    if variant == "manim":
        why = manim_ready()
        if why:
            return {"variant": variant, "scenes": [], "problems": [why], "cost_usd": 0}
        # A small model now and then answers with no usable beat (seen on the local model, 2026-11-22,
        # and fine when asked again): ask up to three times before giving up.
        plan, beats = {}, []
        for attempt in range(3):
            log("Planning the storyboard" + (" again" if attempt else ""))
            r = claude_cli.complete("UNIT: %s\n\n%s" % (piece["title"], piece["text"]), system=PLAN, system_local=PLAN_LOCAL, model=model, cwd=ROOT, timeout=1800)
            cost += r.get("cost_usd") or 0
            try:
                plan = extract_json(r["text"])
            except ValueError:
                continue
            beats = storyboard_beats(plan)
            if beats:
                break
        if not beats:
            return {"variant": variant, "scenes": [], "problems": ["no storyboard with a usable beat, in three tries"], "cost_usd": cost}
        out_dir = base / tag
        log("%d beats, %d at a time" % (len(beats), min(PARALLEL, len(beats))))

        def one(i, s):
            log("Beat %d of %d: %s" % (i + 1, len(beats), s.get("title", "")))
            s["narration"] = [str(x) for x in s["narration"]][:6]
            return manim_scene(i, s, out_dir, model, log, eye, voiced)

        scenes = []
        for i, (done, c) in enumerate(side_by_side(one, beats)):
            cost += c
            done["frame"], done["video"] = rel(done["frame"], base), rel(done["video"], base)
            if done.get("audio"):
                done["audio"]["file"] = rel(done["audio"]["file"], base)
            if done.get("sync"):
                log("  beat %d: video %.1fs against voice %.1fs" % (i + 1, done["sync"]["video"], done["sync"]["voice"]))
            scenes.append(done)
        return {"variant": name, "title": plan.get("title", ""), "question": plan.get("question", ""), "scenes": scenes,
                "problems": problems, "cost_usd": round(cost, 4)}
    raise ValueError("no variant %s" % variant)


# ------------------------------------------------------------------ the judge

JUDGE = """You watched an animated explanation of a unit: you are shown its frames, in order, and the
sentences said over each. Use only what you were shown, not what you know. First answer the quiz:
for each question, the index (0-3) of the option the explanation supports, or -1 if it does not
say. Then score each frame on its own, 1 to 5, for how well its picture shows what is said over
it: 1 the picture shows none of it or contradicts it, 2 a fragment, 3 the main thing but loosely or
cluttered, 4 clearly, 5 clearly and in a way that adds understanding the words alone would not
give. Use the whole range: most frames are not 4. Then rate the whole, 1 to 5: clear (would a
newcomer follow it), faithful (nothing wrong or invented as far as you can tell) and direct (it gets
straight to the point: the idea said early and plainly, shown once, nothing said twice, no filler).
Reply with JSON only: {"answers": [0, 2, -1, ...], "frames": [3, 5, 2, ...], "clear": 4, "faithful": 5,
"direct": 3, "why": "<two sentences>"}"""
JUDGE_LOCAL = JUDGE

PICTURES = """You are shown the frames of an animated explanation of a unit, in order, with nothing said
over them. From the pictures alone, answer the quiz: for each question, the index (0-3) of the
option the pictures support, or -1 if they do not show it. Do not use what you know; a question the
pictures do not answer is -1.
Reply with JSON only: {"answers": [0, -1, ...]}"""
PICTURES_LOCAL = PICTURES


def judge(answer: dict, quiz: list[dict], model: str = "sonnet") -> dict:
    scenes = answer.get("scenes") or []
    frames = [str(MEDIA / s["frame"]) for s in scenes if s.get("frame")]
    said = "\n".join("FRAME %d (%s): %s" % (k + 1, s.get("title", ""), " ".join(s["narration"]))
                     for k, s in enumerate([s for s in scenes if s.get("frame")]))
    unseen = "\n".join("NO PICTURE (%s): %s" % (s.get("title", ""), " ".join(s["narration"])) for s in scenes if not s.get("frame"))
    qs = "\n".join("%d. %s\n%s" % (k + 1, q["question"], "\n".join("   %d) %s" % (j, o) for j, o in enumerate(q["options"])))
                   for k, q in enumerate(quiz))
    msg = "THE SENTENCES:\n%s\n%s\n\nTHE QUIZ:\n%s" % (said, unseen, qs)
    r = (claude_cli.look(msg, frames, system=JUDGE, system_local=JUDGE_LOCAL, model=model, cwd=ROOT, timeout=900) if frames
         else claude_cli.complete(msg, system=JUDGE, system_local=JUDGE_LOCAL, model=model, cwd=ROOT, timeout=900))
    try:
        v = extract_json(r["text"])
    except ValueError:
        return {"error": "the judge's reply could not be read", "judge_cost_usd": r.get("cost_usd") or 0}
    got = list(v.get("answers") or [])
    right = sum(1 for q, a in zip(quiz, got) if a == q["answer"])
    rate = lambda x: max(1, min(5, int(x or 1)))  # noqa: E731
    per = [rate(x) for x in (v.get("frames") or [])][:len(frames)]
    # A frame the judge did not score counts as showing nothing; a scene not drawn is not a frame.
    per += [1] * (len(frames) - len(per))
    matches = sum(per) / len(per) if per else 1
    out = {"quiz": right / len(quiz) if quiz else 0.0, "right": right, "asked": len(quiz), "clear": rate(v.get("clear")),
           "matches": matches, "frames": per, "faithful": rate(v.get("faithful")), **({"direct": rate(v["direct"])} if v.get("direct") else {}), "why": str(v.get("why", ""))[:600],
           "judge_cost_usd": r.get("cost_usd") or 0}
    # What the pictures teach on their own: the same quiz, from the frames with no words.
    if frames and quiz:
        p = claude_cli.look("THE QUIZ:\n%s" % qs, frames, system=PICTURES, system_local=PICTURES_LOCAL, model=model, cwd=ROOT, timeout=900)
        out["judge_cost_usd"] += p.get("cost_usd") or 0
        try:
            got2 = list(extract_json(p["text"]).get("answers") or [])
            out["pictures_right"] = sum(1 for q, a in zip(quiz, got2) if a == q["answer"])
            out["quiz_pictures"] = out["pictures_right"] / len(quiz)
        except (ValueError, AttributeError):
            out["quiz_pictures"] = 0.0
            out["pictures_error"] = "the pictures-only reply could not be read"
    return out


# ------------------------------------------------------------------ side by side (after PresentArena)

POINTS = """You watched an animated explanation of a unit: you are shown its frames, in order, and the
sentences said over each. You are given the answer key: every point the unit teaches, numbered P1 to Pn.
For each point, say whether a viewer would come away with it, and from what:
- "picture": the frames show it (on screen, in any words or symbols), whatever is said;
- "voice": only the sentences said carry it;
- "both": the frames and the sentences each carry it;
- "partly": it is touched on, but a viewer would not come away with all of it;
- "no": it is not taught.
Judge what you were shown, not what you know. Reply with JSON only:
{"points": [{"p": 1, "taught": "picture"}, {"p": 2, "taught": "no"}]}"""
POINTS_LOCAL = POINTS


def point_judge(answer: dict, points: list[dict], model: str = "sonnet") -> dict:
    """The video against the same point-by-point key the tutor is scored on (2026-12-05): each point
    taught by the picture, the voice, both, partly or not at all, from the frames and what is said over
    them. Answers `points` (the share taught, partly counted half), `by_picture` (the share the frames
    carry) and the marks, or `error`."""
    scenes = answer.get("scenes") or []
    drawn = [s for s in scenes if s.get("frame")]
    frames = [str(MEDIA / s["frame"]) for s in drawn]
    said = "\n".join("FRAME %d (%s): %s" % (k + 1, s.get("title", ""), " ".join(s["narration"])) for k, s in enumerate(drawn))
    unseen = "\n".join("NO PICTURE (%s): %s" % (s.get("title", ""), " ".join(s["narration"])) for s in scenes if not s.get("frame"))
    key = "\n".join("P%d. %s" % (k, p["point"]) for k, p in enumerate(points, 1))
    msg = "THE SENTENCES:\n%s\n%s\n\nTHE ANSWER KEY:\n%s" % (said, unseen, key)
    cost = 0.0
    marks: dict[int, str] = {}
    for _ in range(2):
        r = (claude_cli.look(msg, frames, system=POINTS, system_local=POINTS_LOCAL, model=model, cwd=ROOT, timeout=900) if frames
             else claude_cli.complete(msg, system=POINTS, system_local=POINTS_LOCAL, model=model, cwd=ROOT, timeout=900))
        cost += r.get("cost_usd") or 0
        for m in re.finditer(r'\{\s*"p"\s*:\s*"?P?(\d+)"?\s*,\s*"taught"\s*:\s*"(\w+)"', r.get("text") or ""):
            marks[int(m.group(1))] = m.group(2).lower()
        if len(marks) >= len(points) / 2:
            break
    if len(marks) < len(points) / 2:
        return {"error": "the judge marked too few points", "cost_usd": cost}
    got = [marks.get(k, "no") for k in range(1, len(points) + 1)]
    taught = sum(1 for x in got if x in ("picture", "voice", "both")) + 0.5 * sum(1 for x in got if x == "partly")
    return {"points": round(taught / len(points), 3),
            "by_picture": round(sum(1 for x in got if x in ("picture", "both")) / len(points), 3),
            "marks": got, "cost_usd": cost}


PREFER = """You are shown two animated explanations of the same unit, A and B: each one's frames in order,
then the sentences said over each. Which would teach a newcomer this unit better: clearer pictures
that show what is said, a better order, fewer errors? Judge the explanations, not their length.
Reply with JSON only: {"better": "A" | "B" | "same", "why": "<three sentences: what each does well or badly>"}"""
PREFER_LOCAL = PREFER


def prefer(first: dict, second: dict, model: str = "sonnet", swap: bool = False) -> dict:
    """Which of two explanations teaches better, seen side by side. Asked with `swap` too, A and B
    exchanged, so a preference for whichever comes first shows as a disagreement."""
    a, b = (second, first) if swap else (first, second)
    frames, lines = [], []
    for label, ans in (("A", a), ("B", b)):
        shown = [s for s in ans.get("scenes") or [] if s.get("frame")]
        frames += [str(MEDIA / s["frame"]) for s in shown]
        lines.append("EXPLANATION %s: frames %d to %d\n%s" % (label, len(frames) - len(shown) + 1, len(frames),
                     "\n".join("  %d. %s" % (k + 1, " ".join(s["narration"])) for k, s in enumerate(shown))))
    r = claude_cli.look("\n\n".join(lines), frames, system=PREFER, system_local=PREFER_LOCAL, model=model, cwd=ROOT, timeout=900)
    try:
        v = extract_json(r["text"])
        better = {"A": "second" if swap else "first", "B": "first" if swap else "second"}.get(str(v.get("better")).upper(), "same")
    except (ValueError, AttributeError):
        v, better = {}, "unread"
    return {"better": better, "why": str(v.get("why", ""))[:800], "cost_usd": r.get("cost_usd") or 0}


def arena(run_a: Path, run_b: Path, model: str = "sonnet") -> dict:
    """Every piece the two runs share, voted on twice (A first, then B first): which is better."""
    ra, rb = (json.loads(Path(x).read_text(encoding="utf-8")) for x in (run_a, run_b))
    by = {i["id"]: i for i in rb["items"]}
    votes = []
    for it in ra["items"]:
        other = by.get(it["id"])
        if not (it.get("answer") and other and other.get("answer")):
            continue
        one = prefer(it["answer"], other["answer"], model)
        two = prefer(it["answer"], other["answer"], model, swap=True)
        agreed = one["better"] if one["better"] == two["better"] else "split"
        votes.append({"id": it["id"], "verdict": agreed, "votes": [one, two]})
    tally = {k: sum(1 for v in votes if v["verdict"] == k) for k in ("first", "second", "same", "split")}
    out = {"a": ra["id"], "b": rb["id"], "model": model, "votes": votes, "tally": tally,
           "cost_usd": round(sum(x["cost_usd"] for v in votes for x in v["votes"]), 4)}
    # Votes are kept apart from runs, which the sandbox lists.
    (HOME / "runs" / "arena").mkdir(parents=True, exist_ok=True)
    (HOME / "runs" / "arena" / ("%s-vs-%s.json" % (ra["id"], rb["id"]))).write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8")
    return out


def give_voice(run_id: str, voice_name: str | None = None, log=print) -> dict:
    """Every scene of a finished run, spoken by Kokoro on this machine: a WAV beside its frames, and
    when each sentence and word is said, written into the run. No model is asked; no cost."""
    import voice
    why = voice.ready()
    if why:
        raise SystemExit(why)
    path = HOME / "runs" / ("%s.json" % run_id)
    run = json.loads(path.read_text(encoding="utf-8"))
    spoken = 0
    for it in run["items"]:
        ans = it.get("answer") or {}
        tag = "%s-voice-%s" % (run_id[:15], re.sub(r"[^\w-]+", "_", it["id"])[-40:])
        out = MEDIA / tag
        out.mkdir(parents=True, exist_ok=True)
        for k, sc in enumerate(ans.get("scenes") or []):
            log("  %s, scene %d" % (it["id"][-40:], k + 1))
            t = voice.scene_track(sc["narration"], out / ("scene%02d.wav" % k), voice_name or voice.VOICE)
            sc["audio"] = dict(t, file=rel(t["file"]))
            spoken += 1
    path.write_text(json.dumps(run, indent=1, ensure_ascii=False), encoding="utf-8")
    return {"run": run_id, "scenes": spoken}


if __name__ == "__main__":
    import argparse
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description="The visual mode's laboratory, by hand.")
    sub = ap.add_subparsers(dest="cmd", required=True)
    ar = sub.add_parser("arena", help="two explain runs side by side: which teaches better, piece by piece")
    ar.add_argument("run_a")
    ar.add_argument("run_b")
    ar.add_argument("--model", default="sonnet")
    vo = sub.add_parser("voice", help="speak every scene of a run with Kokoro, on this machine")
    vo.add_argument("run")
    vo.add_argument("--voice")
    a = ap.parse_args()
    if a.cmd == "voice":
        print(give_voice(a.run, a.voice))
    else:
        out = arena(HOME / "runs" / ("%s.json" % a.run_a), HOME / "runs" / ("%s.json" % a.run_b), a.model)
        for v in out["votes"]:
            print("%-55s %s" % (v["id"][:55], v["verdict"]))
        print("first (%s) %d, second (%s) %d, same %d, split %d; $%.3f" % (out["a"], out["tally"]["first"], out["b"], out["tally"]["second"],
                                                                         out["tally"]["same"], out["tally"]["split"], out["cost_usd"]))
