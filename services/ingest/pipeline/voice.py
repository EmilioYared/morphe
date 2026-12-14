"""A voice for narration: Kokoro-82M, on this machine, through ONNX Runtime (`kokoro-onnx`).

    voice.py "A sentence to say." --out say.wav [--voice af_heart] [--speed 1.0]

Each sentence is spoken on its own, so its length is known exactly: a scene's picture can change as
its sentences do. A scene's track is its sentences with a short pause between, and the timing of
each sentence and, estimated, of each word within it (in proportion to its letters, as
manim-voiceover does when it has no transcription). No network, no cost: the model and voices are
files on D: (`KE_KOKORO_DIR`, default `D:\\dev\\kokoro`). Formulas between dollar signs are read as
their words where Kokoro would stumble ("$\\lambda$" as "lambda"); a voice is for the sandbox for now.
"""
from __future__ import annotations

import argparse
import os
import re
import sys
import threading
import wave
from functools import lru_cache
from pathlib import Path

# KE_KOKORO_DIR, else D:\dev\kokoro where that exists, else inside the repository (git-ignored), so a
# machine without a D: drive needs nothing set: put the two files there.
HOME = Path(os.environ.get("KE_KOKORO_DIR")
            or next((p for p in [r"D:\dev\kokoro"] if Path(p).is_dir()), None)
            or Path(__file__).resolve().parent.parent / ".cache" / "kokoro")
# fp16 when it is there: on this machine's CPU it speaks a scene in 5.6 s, int8 in 45 s (int8's
# quantized layers are slow in onnxruntime on CPUs). DirectML could not run either on the GPU.
MODEL = next((m for m in ("kokoro-v1.0.fp16-gpu.onnx", "kokoro-v1.0.fp16.onnx") if (HOME / m).exists()), "kokoro-v1.0.int8.onnx")
VOICES = "voices-v1.0.bin"
VOICE = "af_heart"
PAUSE = 0.35  # seconds between sentences

SAY = {
    r"\alpha": "alpha", r"\beta": "beta", r"\gamma": "gamma", r"\delta": "delta", r"\epsilon": "epsilon",
    r"\theta": "theta", r"\lambda": "lambda", r"\mu": "mu", r"\pi": "pi", r"\sigma": "sigma", r"\phi": "phi",
    r"\varphi": "phi", r"\omega": "omega", r"\Pi": "pi", r"\Sigma": "sigma", r"\sum": "the sum of", r"\prod": "the product of",
    r"\int": "the integral of", r"\partial": "partial", r"\infty": "infinity", r"\to": "to", r"\rightarrow": "to",
    r"\mathbb{N}": "the naturals", r"\mathbb{R}": "the reals", r"\mathbb{Z}": "the integers", r"\leq": "at most", r"\geq": "at least",
    r"\neq": "is not", r"\equiv": "is equivalent to", r"\cdot": "times", r"\times": "times", r"\in": "in", "=": " equals ",
    "+": " plus ", "^2": " squared", "_": " ", "^": " to the ",
}


def speakable(text: str) -> str:
    """Narration as words Kokoro can say: inline maths spelled out, markup dropped."""
    def maths(m: re.Match) -> str:
        t = m.group(1)
        for k in sorted(SAY, key=len, reverse=True):
            t = t.replace(k, " %s " % SAY[k])
        t = re.sub(r"\\[a-zA-Z]+", " ", t)
        return re.sub(r"[{}\\]", " ", t)
    out = re.sub(r"\$([^$]+)\$", maths, text)
    out = re.sub(r"[*_`#]", "", out)
    return re.sub(r"\s+", " ", out).strip()


@lru_cache(maxsize=1)
def engine():
    from kokoro_onnx import Kokoro
    model, voices = HOME / MODEL, HOME / VOICES
    if not model.exists() or not voices.exists():
        raise FileNotFoundError("Kokoro's files are not in %s (%s, %s)" % (HOME, MODEL, VOICES))
    return Kokoro(str(model), str(voices))


# Scenes are told side by side (explainlab), and one voice engine is shared: it speaks one
# sentence at a time.
SPEAKING = threading.Lock()


def ready() -> str | None:
    """Why a voice cannot be made here, or None."""
    try:
        import kokoro_onnx  # noqa: F401
    except ImportError:
        return "kokoro-onnx is not installed in this Python"
    if not (HOME / MODEL).exists() or not (HOME / VOICES).exists():
        return "Kokoro's model files are not in %s" % HOME
    return None


def say(text: str, voice: str = VOICE, speed: float = 1.0):
    """One sentence as samples (float32, mono) and their rate."""
    with SPEAKING:
        samples, rate = engine().create(speakable(text), voice=voice, speed=speed, lang="en-us")
    return samples, rate


def words_timed(text: str, start: float, seconds: float) -> list[dict]:
    """Each word's estimated start and end within a sentence that starts at `start` and lasts
    `seconds`: in proportion to its letters, a little for each space."""
    words = speakable(text).split()
    weights = [len(w) + 1 for w in words]
    total = sum(weights) or 1
    out, t = [], start
    for w, k in zip(words, weights):
        d = seconds * k / total
        out.append({"word": w, "start": round(t, 3), "end": round(t + d, 3)})
        t += d
    return out


def write_wav(path: Path, samples, rate: int) -> None:
    import numpy as np
    pcm = (np.clip(samples, -1, 1) * 32767).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm.tobytes())


def scene_track(sentences: list[str], path: Path, voice: str = VOICE, speed: float = 1.0) -> dict:
    """A scene's narration as one WAV: its sentences with a pause between, and when each sentence
    and each word is said."""
    import numpy as np
    parts, timing, t, rate = [], [], 0.0, 24000
    for i, s in enumerate(sentences):
        samples, rate = say(s, voice, speed)
        secs = len(samples) / rate
        timing.append({"sentence": i, "start": round(t, 3), "end": round(t + secs, 3), "words": words_timed(s, t, secs)})
        parts.append(samples)
        t += secs
        if i < len(sentences) - 1:
            parts.append(np.zeros(int(PAUSE * rate), dtype=samples.dtype))
            t += PAUSE
    write_wav(path, np.concatenate(parts) if parts else np.zeros(1, dtype="float32"), rate)
    return {"file": str(path), "seconds": round(t, 3), "sentences": timing, "voice": voice}


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("text", nargs="+", help="one or more sentences")
    ap.add_argument("--out", required=True)
    ap.add_argument("--voice", default=VOICE)
    ap.add_argument("--speed", type=float, default=1.0)
    a = ap.parse_args(argv)
    why = ready()
    if why:
        raise SystemExit(why)
    t = scene_track(a.text, Path(a.out), a.voice, a.speed)
    print("%s: %.1fs, %d sentence%s" % (a.out, t["seconds"], len(a.text), "" if len(a.text) == 1 else "s"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
