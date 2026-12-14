"""The narration's voice, without the model: formulas are said as words, each sentence's length is
measured from its own audio, sentences are joined with a pause, every word gets a time inside its
sentence, and the track is a WAV of the right length."""

import sys
import tempfile
import wave
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "pipeline"))

import numpy as np  # noqa: E402

import voice as V  # noqa: E402

ok = 0
fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok  ", label)
    else:
        fails += 1
        print("  FAIL", label, extra)


print("-- what is said")
check("a formula is said in words", V.speakable("Then $\\lambda u_x = 0$ holds.") == "Then lambda u x equals 0 holds.", V.speakable("Then $\\lambda u_x = 0$ holds."))
check("markup is dropped", V.speakable("**Bold** and `code`") == "Bold and code")
check("the naturals by name", "the naturals" in V.speakable("over $\\mathbb{N}$"))

print("\n-- timing")
w = V.words_timed("a bb", 1.0, 2.0)
check("words fill their sentence in proportion to their letters", w[0]["start"] == 1.0 and w[-1]["end"] == 3.0 and w[1]["end"] - w[1]["start"] > w[0]["end"] - w[0]["start"], w)


class Fake:
    """A stand-in engine: one second of silence a sentence, two for a long one."""

    def create(self, text, voice, speed, lang):
        return np.zeros(24000 * (2 if len(text) > 20 else 1), dtype="float32"), 24000


real = V.engine
V.engine = lambda: Fake()
try:
    with tempfile.TemporaryDirectory() as d:
        out = Path(d) / "s.wav"
        t = V.scene_track(["Short.", "A much longer sentence here."], out)
        check("each sentence timed from its own audio, with a pause between",
              [(x["start"], x["end"]) for x in t["sentences"]] == [(0.0, 1.0), (1.35, 3.35)] and t["seconds"] == 3.35, t["sentences"])
        with wave.open(str(out)) as wf:
            secs = wf.getnframes() / wf.getframerate()
        check("the WAV is as long as the track says", abs(secs - 3.35) < 0.01, secs)
        check("words are timed inside their sentence", t["sentences"][1]["words"][0]["start"] == 1.35)
finally:
    V.engine = real

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
