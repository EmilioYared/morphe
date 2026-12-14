"""Why did Canary transcribe English lectures as romanised gibberish?

Half the Category Theory playlist came back as strings like "vibhagatinde
composability udayam identity udayam" -- real technical terms embedded in
syllables that are not English. The failure is not uniform: the seven videos
whose audio yielded almost no detected silence are perfectly clean, while eight
of the thirteen that were cut at silence are badly affected.

Two explanations fit that split, and they imply opposite fixes:

  A. **The prompt does not anchor the language.** "Transcribe the following:"
     says nothing about English, so the model is free to drift. If so, naming
     the language fixes it everywhere and costs nothing.
  B. **Windows that begin in silence trigger the drift.** Silence-cut windows
     start just after a pause; hard-cut windows never do. If so, the cure is in
     how windows are cut, and the prompt is irrelevant.

So: one video, one model load, the same ten minutes of audio transcribed four
ways -- {silence-cut, fixed-cut} x {bare prompt, language-anchored}. The
English-stopword ratio of each separates them. Guessing between A and B and
re-running twenty videos on the guess is the expensive way to find out.
"""

from __future__ import annotations

import json
from pathlib import Path

SEGMENT_SRC = (Path(__file__).with_name("segment.py")).read_text(encoding="utf-8")

CONFIG = r'''# --- config -------------------------------------------------------------
TARGET  = "13-"     # filename prefix of the worst-affected video
MINUTES = 10        # how much of it to use
WINDOW  = 28.0
MAXWIN  = 38.0
BATCH   = 8
MODEL   = "nvidia/canary-qwen-2.5b"
'''

SETUP = r'''# --- setup ---------------------------------------------------------------
import json, os, pathlib, re, subprocess, sys, time

OUT = pathlib.Path("/kaggle/working"); WORK = pathlib.Path("/tmp/lang")
WORK.mkdir(parents=True, exist_ok=True)
RESULT = {}

def sh(cmd, timeout=3600):
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=timeout)
    return r.returncode, (r.stdout or "") + (r.stderr or "")

def save():
    (OUT / "lang_probe.json").write_text(json.dumps(RESULT, indent=1), encoding="utf-8")

print(sh('pip install -q -U "nemo_toolkit[asr]" 2>&1 | tail -2')[1], flush=True)
print(sh('pip install -q -U --no-deps "torchao>=0.16" 2>&1 | tail -2')[1], flush=True)

mount = pathlib.Path("/kaggle/input")
src = next(iter(sorted(p for p in mount.rglob(TARGET + "*")
                       if p.suffix.lower() in (".webm", ".m4a", ".mp4"))), None)
assert src, "no audio matching %r under /kaggle/input" % TARGET
print("audio:", src.name, flush=True)

WAV = WORK / "a.wav"
sh('ffmpeg -y -v error -t %d -i "%s" -ac 1 -ar 16000 -c:a pcm_s16le "%s"'
   % (MINUTES * 60, src, WAV))
rc, out = sh('ffprobe -v error -show_entries format=duration -of csv=p=0 "%s"' % WAV)
DUR = float(out.strip() or 0)
print("clip: %.1f min" % (DUR / 60), flush=True)
'''

PLAN = r'''# --- two ways of cutting the same audio ---------------------------------
sys.path.insert(0, "/tmp")
pathlib.Path("/tmp/segment.py").write_text(SEGMENT_SRC, encoding="utf-8")
from segment import parse_silences, plan_windows

rc, out = sh('ffmpeg -i "%s" -af silencedetect=noise=-30dB:d=0.35 -f null - 2>&1' % WAV)
SIL = parse_silences(out, duration=DUR)
SILENCE_CUT = plan_windows(DUR, SIL, target=WINDOW, maximum=MAXWIN)
# No silences supplied -> every window is a hard cut at the ceiling, which is
# exactly what the seven clean videos got by accident.
FIXED_CUT = plan_windows(DUR, [], target=WINDOW, maximum=MAXWIN)
print("silences detected: %d" % len(SIL), flush=True)
print("silence-cut windows: %d | fixed-cut windows: %d"
      % (len(SILENCE_CUT), len(FIXED_CUT)), flush=True)
RESULT["silences"] = len(SIL)
RESULT["plans"] = {"silence_cut": len(SILENCE_CUT), "fixed_cut": len(FIXED_CUT)}
save()
'''

WORKER_SRC = r'''
import json, pathlib, re, subprocess, sys, time
import torch

CFG = json.loads(pathlib.Path("/tmp/cfg.json").read_text())
WORK = pathlib.Path("/tmp/lang")
cc = torch.cuda.get_device_capability(0)
DTYPE = torch.bfloat16 if cc[0] >= 8 else torch.float16

from nemo.collections.speechlm2.models import SALM
model = SALM.from_pretrained(CFG["model"])
try:
    model = model.to(dtype=DTYPE)
except Exception as e:
    print("dtype cast refused:", repr(e)[:120], flush=True)
model = model.to("cuda").eval()
print("model loaded", flush=True)

STOP = set(("the of and to a in is that it we this you have so for are as be on not "
            "with can what if or an there but they one all from at will about which").split())
def en_ratio(t):
    w = re.findall(r"[a-z']+", t.lower())
    return round(sum(1 for x in w if x in STOP) / len(w), 3) if w else 0.0

def clips(plan, tag):
    d = WORK / tag
    subprocess.run(["rm", "-rf", str(d)])
    d.mkdir(parents=True, exist_ok=True)
    out = []
    for i, (s, e) in enumerate(plan):
        f = "%s/w%04d.wav" % (d, i)
        subprocess.run('ffmpeg -y -v error -ss %.3f -t %.3f -i "%s" -ac 1 -ar 16000 '
                       '-c:a pcm_s16le "%s"' % (s, e - s, WORK / "a.wav", f), shell=True)
        out.append(f)
    return out

def transcribe(files, prompt):
    texts = []
    for b in range(0, len(files), CFG["batch"]):
        chunk = files[b:b + CFG["batch"]]
        with torch.inference_mode():
            ans = model.generate(
                prompts=[[{"role": "user", "content": prompt + model.audio_locator_tag,
                           "audio": [f]}] for f in chunk],
                max_new_tokens=256)
        texts += [model.tokenizer.ids_to_text(r.cpu()).strip() for r in ans]
    return texts

PROMPTS = {
    "bare": "Transcribe the following: ",
    "anchored": "Transcribe the following English speech into English text: ",
}
res = {}
for cut_name, plan in json.loads(pathlib.Path("/tmp/plans.json").read_text()).items():
    files = clips([tuple(p) for p in plan], cut_name)
    for p_name, prompt in PROMPTS.items():
        t0 = time.time()
        texts = transcribe(files, prompt)
        joined = " ".join(texts)
        key = "%s + %s" % (cut_name, p_name)
        res[key] = {"en_ratio": en_ratio(joined), "words": len(joined.split()),
                    "seconds": round(time.time() - t0, 1),
                    "sample": joined[:400]}
        print("%-26s en=%.3f  words=%d" % (key, res[key]["en_ratio"],
                                           res[key]["words"]), flush=True)
pathlib.Path("/tmp/variants.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
'''

RUN = r'''# --- four variants, one model load --------------------------------------
pathlib.Path("/tmp/cfg.json").write_text(json.dumps(
    {"model": MODEL, "batch": BATCH}), encoding="utf-8")
pathlib.Path("/tmp/plans.json").write_text(json.dumps(
    {"silence_cut": SILENCE_CUT, "fixed_cut": FIXED_CUT}), encoding="utf-8")
pathlib.Path("/tmp/worker.py").write_text(WORKER_SRC, encoding="utf-8")

p = subprocess.Popen([sys.executable, "-u", "/tmp/worker.py"],
                     stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
for line in p.stdout:
    print(line, end="", flush=True)
p.wait()

vp = pathlib.Path("/tmp/variants.json")
RESULT["variants"] = json.loads(vp.read_text()) if vp.is_file() else {"error": "no result"}
save()
'''

REPORT = r'''# --- verdict -------------------------------------------------------------
v = RESULT.get("variants") or {}
print("\n%-26s %9s %7s" % ("variant", "en-ratio", "words"))
for k in sorted(v):
    if isinstance(v[k], dict) and "en_ratio" in v[k]:
        print("%-26s %9.3f %7d" % (k, v[k]["en_ratio"], v[k]["words"]))
print("\n(a clean English transcript scores ~0.25-0.40; the broken videos scored ~0.05)")
for k in sorted(v):
    if isinstance(v[k], dict) and "sample" in v[k]:
        print("\n--- %s ---\n%s" % (k, v[k]["sample"][:300]))
print()
print(json.dumps({k: x for k, x in RESULT.items() if k != "variants"}, indent=1)[:600])
'''

CELLS = [("code", CONFIG), ("code", SETUP),
         ("code", "SEGMENT_SRC = r'''%s'''\n\nWORKER_SRC = r'''%s'''\n"
                  % (SEGMENT_SRC, WORKER_SRC)),
         ("code", PLAN), ("code", RUN), ("code", REPORT)]


def build() -> dict:
    cells = []
    for kind, src in CELLS:
        cell = {"cell_type": kind, "metadata": {},
                "source": src.rstrip("\n").splitlines(keepends=True)}
        if kind == "code":
            cell.update(execution_count=None, outputs=[])
        cells.append(cell)
    return {"cells": cells, "nbformat": 4, "nbformat_minor": 5,
            "metadata": {"kernelspec": {"name": "python3", "language": "python",
                                        "display_name": "Python 3"},
                         "language_info": {"name": "python"}}}
