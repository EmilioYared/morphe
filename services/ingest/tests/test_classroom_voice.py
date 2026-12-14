"""A classroom voiced on demand: which phrases, where the clips go, and picking up where it stopped.
No model: the voice is a stand-in that returns silence."""
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))

import classroom_voice as CV  # noqa: E402

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


SCENES = [
    {"kind": "slide", "script": [{"do": "reveal", "id": "a"}, {"do": "say", "text": "First, **the idea**."},
                                 {"do": "spotlight", "id": "a"}, {"do": "say", "text": "Then $\\lambda$ appears."}]},
    {"kind": "quiz", "intro": "Answer these two.", "questions": []},
    {"kind": "slide", "script": [{"do": "say", "text": "First, **the idea**."}, {"do": "say", "text": "  "}]},
]

print("\n-- what is said")
check("each slide's say steps and each quiz's opening line, in order, each once",
      CV.phrases(SCENES) == ["First, **the idea**.", "Then $\\lambda$ appears.", "Answer these two."], CV.phrases(SCENES))
check("bold marks are not read aloud; maths is left to the voice", CV.spoken("First, **the idea**.") == "First, the idea.")

with tempfile.TemporaryDirectory() as t:
    state = Path(t) / "state"
    CV.STATE = state
    book = Path(t) / "book.md"
    book.write_text('---\nbook: "my-course"\n---\n\n# One\n', encoding="utf-8")
    sit = state / "my-course" / "sittings"
    sit.mkdir(parents=True)
    (sit / "001-01-2.json").write_text(json.dumps({"whole": {"scenes": SCENES}}), encoding="utf-8")
    (sit / "002-01.json").write_text(json.dumps({"turns": [{"role": "tutor", "text": "x"}]}), encoding="utf-8")

    said = []

    def fake_say(text, who="af_heart", speed=1.0):
        import numpy as np
        said.append(text)
        return np.zeros(2400, dtype="float32"), 24000

    CV.voice.say = fake_say

    print("\n-- making it")
    m = CV.make(book, "001-01", 2)
    out = state / "my-course" / "voice" / "001-01-2"
    check("every phrase becomes a clip, in the sitting's own folder", m["finished"] and m["done"] == m["total"] == 3
          and all((out / c["file"]).exists() for c in m["clips"].values()), m)
    check("the manifest maps each phrase's text to its clip and length",
          m["clips"]["Answer these two."]["file"] == "p003.wav" and m["clips"]["Answer these two."]["seconds"] == 0.1)
    check("the voice is given the words, not the marks", said[0] == "First, the idea.", said)
    check("what was written is what is read back",
          json.loads((out / "manifest.json").read_text(encoding="utf-8"))["done"] == 3)

    print("\n-- again")
    said.clear()
    m2 = CV.make(book, "001-01", 2)
    check("a phrase already voiced is not voiced again", not said and m2["done"] == 3, said)
    (out / "p002.wav").unlink()
    m3 = CV.make(book, "001-01", 2)
    check("a clip that went missing is made again, and only it", said == ["Then $\\lambda$ appears."], said)
    m4 = CV.make(book, "001-01", 2, "am_adam")
    check("another voice starts afresh", len(said) == 4 and m4["voice"] == "am_adam", said)

    print("\n-- refused")
    try:
        CV.make(book, "002-01", 1)
        check("a sitting that is not a classroom is refused", False)
    except SystemExit as e:
        check("a sitting that is not a classroom is refused", "not a classroom" in str(e))

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
