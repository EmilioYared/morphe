"""The captions intake, without the network: timed caption lines become the transcript the playlist
stitcher reads, with the video's chapters as headings and a stamp a minute; bracketed asides go."""
import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))

import captions as C  # noqa: E402
import playlist as P  # noqa: E402

ok = fails = 0


def check(name, cond, detail=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   " + name)
    else:
        fails += 1
        print("  FAIL " + name + ("  " + str(detail)[:300] if detail else ""))


with tempfile.TemporaryDirectory() as d:
    d = Path(d)
    j = d / "01-abc.en.json3"
    j.write_text(json.dumps({"events": [
        {"tStartMs": 0, "segs": [{"utf8": "[Translated by Someone] The vector is"}]},
        {"tStartMs": 1500, "segs": [{"utf8": " the root of it all."}]},
        {"tStartMs": 2000, "segs": [{"utf8": "[Music]"}]},
        {"tStartMs": 65000, "segs": [{"utf8": "Now add two vectors."}]},
    ]}), encoding="utf-8")
    lines = C.lines_of(j)
    check("caption lines are read with their times, bracketed asides dropped",
          lines == [(0.0, "The vector is"), (1.5, "the root of it all."), (65.0, "Now add two vectors.")], lines)

    v = {"n": 1, "id": "abc", "title": "Vectors | Chapter 1, Essence of linear algebra", "seconds": 591}
    md = C.transcript(v, lines, [{"start_time": 0, "title": "Three perspectives"}, {"start_time": 60, "title": "Adding vectors"}], "manual")
    check("the transcript carries the stitcher's frontmatter", "duration: 00:09:51" in md and 'captions: "manual"' in md and "words: " in md, md[:200])
    check("the video's chapters become headings, in time", md.index("### Three perspectives") < md.index("### Adding vectors") < md.index("Now add two vectors."))
    check("a stamp starts each minute", "## [00:00:00]" in md and "## [00:01:05]" in md, md)

    tdir = d / "transcripts"
    tdir.mkdir()
    (tdir / "01-abc.md").write_text(md, encoding="utf-8")
    v2 = dict(v, n=2, id="def", title="Linear combinations, span, and basis vectors | Chapter 2, Essence of linear algebra")
    (tdir / "02-def.md").write_text(C.transcript(v2, lines, [], "automatic"), encoding="utf-8")
    made = P.stitch(tdir, "demo", "Essence of linear algebra", d / "book.md", origin="https://youtube.com/playlist?list=x")
    book = (d / "book.md").read_text(encoding="utf-8")
    check("stitched into a book, a chapter a video", made["videos"] == 2 and len(made["chapters"]) == 2)
    check("a one-video chapter is named by its video, not by its position",
          "# Vectors\n" in book and "# Linear combinations, span, and basis vectors\n" in book and "# Lecture 1" not in book, book[:400])
    check("the stamps are folded into comments", "<!-- ke:t 00:01:05 -->" in book and "## [00:01:05]" not in book)

check("a playlist is registered in the tutor's state, never written to the library",
      C.STATE.parts[-3:] == ("packages", "tutor", "state") and not hasattr(C, "LIBRARY"))

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
