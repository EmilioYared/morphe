"""Builds the Kaggle notebook that turns a YouTube URL into transcripts.

The whole job runs on the kernel: the probe established that Kaggle can reach
YouTube, so audio is fetched and converted there and nothing crosses this
machine's connection except the finished text. That is the difference between a
10-hour playlist being a download problem and it being a non-problem.

Shape of the run, and why:

  * **One model load for the whole playlist.** Loading Canary is minutes; doing
    it per video would cost more than the transcription.
  * **A subprocess worker.** A batch kernel has no "restart session", so the
    notebook process must not be the one that imported torch before pip touched
    its neighbours. It also means an OOM kills the worker, not the run.
  * **Written as it goes.** Each video's text lands in /kaggle/working the
    moment it is done, so a death in video 8 still returns videos 1-7.
  * **A retry pass.** The book pipeline lost nine chapters to a single engine
    death before it grew one; the same lesson applies to a nine-video playlist.
"""

from __future__ import annotations

import json
from pathlib import Path

SEGMENT_SRC = (Path(__file__).with_name("segment.py")).read_text(encoding="utf-8")

CONFIG = r'''# --- config -------------------------------------------------------------
SOURCE     = "dataset"   # "dataset": audio arrives mounted, already downloaded
                         # "kernel":  the kernel fetches it from YouTube itself,
                         #            which YouTube currently refuses (0/3)
URL        = "https://www.youtube.com/playlist?list=PLangBM27OtEA"
MODEL      = "nvidia/canary-qwen-2.5b"
WINDOW     = 28.0     # seconds of audio per request, aimed for
MAX_WINDOW = 38.0     # hard ceiling; a window this long means unbroken speech
MIN_WINDOW = 8.0
BATCH      = 8        # windows per generate() call
LIMIT      = 0        # transcribe at most this many videos; 0 = the whole list
'''

SETUP = r'''# --- setup ---------------------------------------------------------------
import json, os, pathlib, re, subprocess, sys, time

OUT = pathlib.Path("/kaggle/working")
WORK = pathlib.Path("/tmp/audio"); WORK.mkdir(parents=True, exist_ok=True)
STATE = OUT / "transcripts.json"

def sh(cmd, timeout=3600):
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=timeout)
    return r.returncode, (r.stdout or "") + (r.stderr or "")

print(sh("pip install -q -U yt-dlp 2>&1 | tail -2")[1], flush=True)

# NeMo is not in the Kaggle image. It installs in well under a minute because
# the image already carries nearly all of its dependencies -- which is exactly
# what once made it look preinstalled.
t = time.time()
rc, out = sh('pip install -q -U "nemo_toolkit[asr]" 2>&1 | tail -3', timeout=2400)
print("nemo install rc=%d in %.1f min" % (rc, (time.time() - t) / 60), flush=True)

# peft then refuses to build Canary's LoRA adapter against the image's torchao
# 0.10. --no-deps because torchao's only requirement is torch, and a plain -U
# would pull a new torch over the image's CUDA build mid-kernel.
print(sh('pip install -q -U --no-deps "torchao>=0.16" 2>&1 | tail -2')[1], flush=True)

rc, out = sh('python -c "import torch; print(torch.__version__, torch.cuda.is_available())"')
print("torch:", out.strip()[:80], flush=True)
assert "True" in out, "the installs left torch without CUDA -- stopping before the GPU hours go"

rc, out = sh("ffmpeg -version 2>&1 | head -1")
print("ffmpeg:", out.strip()[:60], flush=True)
assert rc == 0, "no ffmpeg on this image -- audio cannot be resampled"
'''

RESOLVE = r'''# --- 1: what are we transcribing? ---------------------------------------
if SOURCE == "dataset":
    # The audio was downloaded on the machine that drove this run and shipped as
    # a Dataset, because YouTube refuses Kaggle's IPs. videos.json travelled
    # with it, so there is no metadata call to make here.
    # rglob, not iterdir: Kaggle does not always mount a dataset as a directory
    # named after it directly under /kaggle/input -- one run found only a
    # 'datasets' wrapper there. Searching for the manifest works whatever the
    # nesting turns out to be.
    mount = pathlib.Path("/kaggle/input")
    manifest = next(iter(sorted(mount.rglob("videos.json"))), None)
    assert manifest, ("SOURCE='dataset' but no videos.json under /kaggle/input; "
                      "found: %s" % [str(p) for p in sorted(mount.rglob("*"))[:20]])
    root = manifest.parent
    VIDEOS = json.loads(manifest.read_text(encoding="utf-8"))
    for v in VIDEOS:
        hit = root / v["audio_file"]
        if not hit.is_file():      # same reason: do not assume the layout
            hit = next(iter(sorted(mount.rglob(v["audio_file"]))), hit)
        v["audio"] = str(hit)
    missing = [v["audio_file"] for v in VIDEOS if not os.path.isfile(v["audio"])]
    assert not missing, "audio missing from the dataset: %s" % missing[:5]
    print("audio mounted at", root)
    title = root.name
else:
    # --flat-playlist keeps this to one metadata call instead of touching every
    # video. A single-video URL comes back as a one-entry list, which is what
    # makes the playlist and single-video cases the same code path.
    rc, out = sh('yt-dlp -J --flat-playlist --no-warnings "%s" 2>/dev/null' % URL, timeout=600)
    info = json.loads(out[out.index("{"):]) if "{" in out else {}
    entries = [e for e in (info.get("entries") or ([info] if info.get("id") else []))
               if e and e.get("id")]
    if LIMIT:
        entries = entries[:LIMIT]

    def slug(s, n=60):
        s = re.sub(r"[^A-Za-z0-9]+", "-", (s or "").strip()).strip("-").lower()
        return (s[:n].rstrip("-") or "untitled")

    VIDEOS = [{"index": i + 1, "id": e["id"],
               "title": (e.get("title") or e["id"])[:200],
               "duration": e.get("duration") or 0,
               "stem": "%02d-%s" % (i + 1, slug(e.get("title") or e["id"]))}
              for i, e in enumerate(entries)]
    title = info.get("title", URL)

total = sum(v.get("duration") or 0 for v in VIDEOS)
print("%s\n%d video(s), %.1f h of audio\n" % (title, len(VIDEOS), total / 3600))
for v in VIDEOS:
    print("  %2d. %-70s %5.1f min" % (v["index"], v["title"][:70], (v.get("duration") or 0) / 60))
(OUT / "playlist.json").write_text(json.dumps(VIDEOS, indent=1), encoding="utf-8")
assert VIDEOS, "no videos to transcribe"
'''

WORKER_SRC = r'''
"""Runs on the kernel, in its own process. Loads the model once, then works
through the playlist writing each transcript as it finishes."""
import json, os, pathlib, re, subprocess, sys, time

OUT = pathlib.Path("/kaggle/working")
WORK = pathlib.Path("/tmp/audio")
CFG = json.loads(pathlib.Path("/tmp/config.json").read_text())
VIDEOS = json.loads(pathlib.Path("/tmp/videos.json").read_text())

sys.path.insert(0, "/tmp")
from segment import parse_silences, plan_windows, stitch

def sh(cmd, timeout=3600):
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=timeout)
    return r.returncode, (r.stdout or "") + (r.stderr or "")

import torch
cc = torch.cuda.get_device_capability(0)
print("gpu:", torch.cuda.get_device_name(0), "cc %d.%d" % cc, flush=True)
# Turing has no bf16 silicon -- torch reports it as supported and emulates it,
# which is correctness-preserving and slow. fp16 is the native path there.
DTYPE = torch.bfloat16 if cc[0] >= 8 else torch.float16
print("dtype:", DTYPE, flush=True)

from nemo.collections.speechlm2.models import SALM
t0 = time.time()
model = SALM.from_pretrained(CFG["model"])
try:
    model = model.to(dtype=DTYPE)
except Exception as e:
    print("dtype cast refused (%s); staying with the loaded precision" % e, flush=True)
model = model.to("cuda").eval()
print("model loaded in %.1f min" % ((time.time() - t0) / 60), flush=True)
PROMPT = "Transcribe the following: " + model.audio_locator_tag


def fetch(video):
    """Get this video's audio as a 16 kHz mono wav, and its true duration."""
    import shutil
    for p in WORK.glob("*"):
        shutil.rmtree(p) if p.is_dir() else p.unlink(missing_ok=True)

    if video.get("audio"):
        # Already here, mounted read-only from the Dataset.
        return resample(pathlib.Path(video["audio"]))

    url = "https://www.youtube.com/watch?v=" + video["id"]
    # YouTube serves a Kaggle node sometimes and refuses it as a bot other
    # times -- observed two served, one refused within an hour. The refusal is
    # not argued with; it is simply waited out, backing off, because on this
    # evidence it clears. A video that is refused every time is reported as
    # failed and the playlist carries on without it.
    out, got, waits = "", [], [60, 180, 420]
    for attempt, wait in enumerate([0] + waits):
        if wait:
            print("   refused as a bot; waiting %ds before attempt %d"
                  % (wait, attempt + 1), flush=True)
            time.sleep(wait)
        rc, out = sh('yt-dlp -f "bestaudio/best" -o "%s/a.%%(ext)s" --no-playlist '
                     '--no-warnings --retries 10 --fragment-retries 10 "%s" 2>&1 | tail -5'
                     % (WORK, url), timeout=2400)
        got = sorted(WORK.glob("a.*"))
        if got:
            break
        if "not a bot" not in out and "Sign in to confirm" not in out:
            break      # a different failure; backing off will not help
    if not got:
        raise RuntimeError("download failed: " + out[-400:])
    return resample(got[0])


def resample(src):
    """Anything ffmpeg can open -> the 16 kHz mono wav the model expects."""
    wav = WORK / "a16k.wav"
    rc, out = sh('ffmpeg -y -i "%s" -ac 1 -ar 16000 -c:a pcm_s16le "%s" 2>&1 | tail -3'
                 % (src, wav))
    if not wav.is_file():
        raise RuntimeError("resample failed: " + out[-400:])
    rc, out = sh('ffprobe -v error -show_entries format=duration -of csv=p=0 "%s"' % wav)
    return wav, float(out.strip() or 0)


def windows_for(wav, duration):
    # silencedetect writes its findings to stderr and decodes the whole file,
    # which is far cheaper than the model pass that follows.
    rc, out = sh('ffmpeg -i "%s" -af silencedetect=noise=-30dB:d=0.35 -f null - 2>&1' % wav,
                 timeout=1800)
    sil = parse_silences(out, duration=duration)
    win = plan_windows(duration, sil, target=CFG["window"],
                       minimum=CFG["min_window"], maximum=CFG["max_window"])
    return sil, win


def transcribe(wav, windows):
    """Cut each window to its own file and run them through the model in batches."""
    clips = WORK / "clips"
    clips.mkdir(exist_ok=True)
    for i, (s, e) in enumerate(windows):
        sh('ffmpeg -y -v error -ss %.3f -t %.3f -i "%s" -ac 1 -ar 16000 '
           '-c:a pcm_s16le "%s/w%05d.wav"' % (s, e - s, wav, clips, i))

    # Carry the window index alongside the file. Dropping a missing clip from a
    # flat list would shift every later transcript one window earlier -- text
    # silently attributed to the wrong timestamp, which nothing downstream could
    # detect. Results are placed back by index instead.
    texts = [""] * len(windows)
    pending = [(i, "%s/w%05d.wav" % (clips, i)) for i in range(len(windows))]
    pending = [(i, f) for i, f in pending if os.path.isfile(f)]
    if len(pending) != len(windows):
        print("    %d of %d clips did not extract" % (len(windows) - len(pending),
                                                      len(windows)), flush=True)

    def run(files):
        with torch.inference_mode():
            ans = model.generate(
                prompts=[[{"role": "user", "content": PROMPT, "audio": [f]}]
                         for f in files],
                max_new_tokens=CFG["max_new_tokens"])
        return [model.tokenizer.ids_to_text(row.cpu()).strip() for row in ans]

    for b in range(0, len(pending), CFG["batch"]):
        chunk = pending[b:b + CFG["batch"]]
        try:
            got = run([f for _, f in chunk])
        except Exception as e:
            # A batch can die on an OOM or on one unlucky window. Retrying the
            # windows singly costs throughput for this batch only, and loses 28
            # seconds of the lecture instead of the rest of it.
            print("\n    batch at window %d failed (%s); one at a time"
                  % (chunk[0][0], repr(e)[:120]), flush=True)
            torch.cuda.empty_cache()
            got = []
            for _, f in chunk:
                try:
                    got.extend(run([f]))
                except Exception as e2:
                    print("    window %s lost: %s" % (f, repr(e2)[:100]), flush=True)
                    got.append("")
                    torch.cuda.empty_cache()
        for (i, _), text in zip(chunk, got):
            texts[i] = text
        print("    %d/%d windows" % (min(b + CFG["batch"], len(pending)), len(pending)),
              end="\r", flush=True)
    for _, f in pending:
        pathlib.Path(f).unlink(missing_ok=True)
    return texts


# The check that was missing. A YouTube auto-dub transcribes perfectly: correct
# word count, 100% window coverage, no empty windows, plausible speaking rate --
# and it is in Telugu. Volume statistics cannot see it. The share of tokens that
# are common English function words can: English prose runs 0.25-0.40, and a
# transcript of another language scores under 0.05 even when technical terms
# survive in it.
_STOPWORDS = set((
    "the of and to a in is that it we this you have so for are as be on not with "
    "can what if or an there but they one all from at will about which when then "
    "would our here now just like some these has was do how no other more than"
).split())


def english_ratio(text):
    words = re.findall(r"[a-z']+", (text or "").lower())
    if not words:
        return 0.0
    return round(sum(1 for w in words if w in _STOPWORDS) / len(words), 3)


def load_state():
    p = OUT / "transcripts.json"
    return json.loads(p.read_text()) if p.is_file() else {}


def save_state(state):
    (OUT / "transcripts.json").write_text(json.dumps(state, indent=1), encoding="utf-8")


state = load_state()
for v in VIDEOS:
    key = str(v["index"])
    if state.get(key, {}).get("ok"):
        print("%2d. %-50s already done" % (v["index"], v["title"][:50]), flush=True)
        continue
    print("\n%2d. %s" % (v["index"], v["title"][:80]), flush=True)
    rec = {"index": v["index"], "id": v["id"], "title": v["title"], "ok": False}
    t = time.time()
    try:
        wav, dur = fetch(v)
        rec["audio_seconds"] = round(dur, 1)
        print("   %.1f min of audio" % (dur / 60), flush=True)

        sil, win = windows_for(wav, dur)
        rec["silences"] = len(sil)
        rec["windows"] = len(win)
        hard = sum(1 for s, e in win if e - s >= CFG["max_window"] - 0.05)
        rec["hard_cuts"] = hard
        print("   %d windows (%d cut in speech, not silence)" % (len(win), hard), flush=True)

        tg = time.time()
        texts = transcribe(wav, win)
        gpu = time.time() - tg
        body = stitch(texts)

        (OUT / (v["stem"] + ".txt")).write_text(body + "\n", encoding="utf-8")
        ratio = english_ratio(body)
        rec["english_ratio"] = ratio
        if ratio < 0.15:
            rec["warning"] = ("looks like it is not English (ratio %.3f) -- most "
                              "likely a YouTube auto-dub was downloaded instead "
                              "of the original track" % ratio)
            print("   WARNING: %s" % rec["warning"], flush=True)
        rec.update(ok=True, chars=len(body), words=len(body.split()),
                   gpu_seconds=round(gpu, 1),
                   rtfx=round(dur / gpu, 1) if gpu else None,
                   minutes=round((time.time() - t) / 60, 1),
                   file=v["stem"] + ".txt",
                   segments=[{"start": round(s, 2), "end": round(e, 2), "text": x}
                             for (s, e), x in zip(win, texts)])
        print("   %d words, RTFx %.1f, %.1f min wall" %
              (rec["words"], rec["rtfx"] or 0, rec["minutes"]), flush=True)
    except Exception as e:
        import traceback
        rec.update(ok=False, error=repr(e)[:300], tb=traceback.format_exc()[-1200:])
        print("   FAILED: %s" % repr(e)[:200], flush=True)
    state[key] = rec
    save_state(state)

ok = sum(1 for r in state.values() if r.get("ok"))
print("\n%d/%d transcribed" % (ok, len(VIDEOS)), flush=True)
'''

RUN = r'''# --- 2: transcribe --------------------------------------------------------
pathlib.Path("/tmp/segment.py").write_text(SEGMENT_SRC, encoding="utf-8")
pathlib.Path("/tmp/worker.py").write_text(WORKER_SRC, encoding="utf-8")
pathlib.Path("/tmp/videos.json").write_text(json.dumps(VIDEOS), encoding="utf-8")
pathlib.Path("/tmp/config.json").write_text(json.dumps({
    "model": MODEL, "window": WINDOW, "min_window": MIN_WINDOW,
    "max_window": MAX_WINDOW, "batch": BATCH, "max_new_tokens": 256,
}), encoding="utf-8")

def run_worker(label):
    print("\n===== %s =====" % label, flush=True)
    p = subprocess.Popen([sys.executable, "-u", "/tmp/worker.py"],
                         stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    for line in p.stdout:
        print(line, end="", flush=True)
    return p.wait()

rc = run_worker("pass 1")

# The worker skips anything already marked ok, so a second pass costs only the
# videos that died -- and it reloads the model, which is what clears a wedged
# CUDA context. One retry: if a video fails twice it is failing for a reason.
state = json.loads(STATE.read_text()) if STATE.is_file() else {}
missing = [v for v in VIDEOS if not state.get(str(v["index"]), {}).get("ok")]
if missing:
    print("\n%d video(s) still missing -- retrying" % len(missing), flush=True)
    rc = run_worker("pass 2 (retry)")
'''

REPORT = r'''# --- verdict --------------------------------------------------------------
state = json.loads(STATE.read_text()) if STATE.is_file() else {}
rows = sorted(state.values(), key=lambda r: r["index"])
ok = [r for r in rows if r.get("ok")]
audio = sum(r.get("audio_seconds", 0) for r in ok)
gpu = sum(r.get("gpu_seconds", 0) for r in ok)

print("%d/%d transcribed | %.1f h of audio in %.1f h of GPU | overall RTFx %.1f\n"
      % (len(ok), len(rows), audio / 3600, gpu / 3600, (audio / gpu) if gpu else 0))
for r in rows:
    if r.get("ok"):
        print("  %2d. %-42s %6d words  en=%.2f  RTFx %5.1f  %d/%d hard%s"
              % (r["index"], r["title"][:42], r["words"],
                 r.get("english_ratio") or 0, r.get("rtfx") or 0,
                 r.get("hard_cuts", 0), r.get("windows", 0),
                 "  <-- NOT ENGLISH" if (r.get("english_ratio") or 1) < 0.15 else ""))
    else:
        print("  %2d. %-46s FAILED %s" % (r["index"], r["title"][:46],
                                          (r.get("error") or "")[:60]))

print()
for p in sorted(OUT.iterdir()):
    print("  %8.2f MB  %s" % (p.stat().st_size / 1e6, p.name))
'''

CELLS = [("code", CONFIG), ("code", SETUP), ("code", RESOLVE),
         ("code", "SEGMENT_SRC = r'''%s'''\n\nWORKER_SRC = r'''%s'''\n"
                  % (SEGMENT_SRC, WORKER_SRC)),
         ("code", RUN), ("code", REPORT)]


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


if __name__ == "__main__":
    out = Path(__file__).with_name("kaggle_transcribe.ipynb")
    out.write_text(json.dumps(build(), indent=1), encoding="utf-8")
    print("wrote %s (%d cells)" % (out, len(CELLS)))
