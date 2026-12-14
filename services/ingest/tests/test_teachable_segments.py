"""The teachable-segment stage, without spending a model call.

What is checked is the part that decides whether an answer holds together: what
counts as a sentence, what is refused, and that the segments rejoin to the unit's
exact text whatever the model chose.
"""
import itertools
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "pipeline"))

from pipeline.teachable import (BRIEF, assemble, boundaries_of, blocks, sentence_kind,  # noqa: E402
                                sentences, validate)

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s %s" % (label, extra))


UNIT = """# 3 Shallow networks

<!-- ke:chapter {"i": 3} -->

## 3.1 The first idea?

A paragraph that opens. It has two sentences, e.g. this one, as in Fig. 3 of Smith et al. (2020).

The value is $x. Y$ here. And the rate is 3.5 percent! Is it?

$$
y = a x.

Z = b
$$

```python
x = 1. Y

y = 2
```

![](<a b/fig.jpg>)

Figure 3.1 A caption with no full stop

| a. B | c |
|---|---|

## 3.2 Empty heading

### 3.2.1 Nested heading

Text under both.

Problem 3.1 Show that it holds.
""".split("\n")
TEXT = "\n".join(UNIT)
FIRST = 100
got = sentences(UNIT, FIRST)
said = [TEXT[s["start"]:s["end"]].strip() for s in got]

print("sentences")
check("numbered from one", [s["n"] for s in got] == list(range(1, len(got) + 1)))
check("they cover the text with nothing left over",
      got[0]["start"] == 0 and got[-1]["end"] == len(TEXT)
      and all(a["end"] == b["start"] for a, b in zip(got, got[1:])))
check("a heading stays with the sentence after it, even ending in ?",
      said[0].startswith("# 3 Shallow") and "A paragraph that opens." in said[0], said[0])
check("abbreviations and citations do not end a sentence",
      any("e.g. this one" in s and "Fig. 3" in s and "et al. (2020)." in s for s in said), said)
check("a stop inside inline maths does not end a sentence",
      any("$x. Y$ here." in s for s in said), said)
check("a decimal does not end a sentence", any("3.5 percent!" in s for s in said), said)
check("! and ? do", any(s == "Is it?" for s in said), said)
check("a display equation is one sentence, blank line included",
      any(s.startswith("$$") and "Z = b" in s and s.endswith("$$") for s in said), said)
check("a fence is one sentence", any(s.startswith("```") and "y = 2" in s for s in said), said)
check("an image is one sentence", any(s.startswith("![](") for s in said), said)
check("a caption with no full stop is one sentence",
      any(s == "Figure 3.1 A caption with no full stop" for s in said), said)
check("a table is one sentence", any(s.startswith("| a. B") and "---" in s for s in said), said)
check("stacked headings travel with their text",
      any("3.2 Empty" in s and "3.2.1 Nested" in s and "Text under both." in s for s in said), said)
check("an exercise is a sentence like any other", any(s.startswith("Problem 3.1") for s in said), said)
check("no text is no sentences", sentences(["", "  "], 1) == [])
check("blocks keep book lines", blocks(UNIT, FIRST)[0]["start_line"] == FIRST)
check("an unclosed display loses no text",
      "tail" in "\n".join(b["text"] for b in blocks(["$$", "x", "", "tail"], 1)))

print("validate")
n = 10
good = {"boundaries": [{"after_sentence": 3}, {"after_sentence": 7}]}
check("a good answer has no problems", validate(good, n) == [])
check("an empty list means one segment", validate({"boundaries": []}, n) == [])
check("no list is refused", validate({"segments": []}, n))
check("a reply that is not an object is refused", validate([], n))
check("order must rise", validate({"boundaries": [{"after_sentence": 5}, {"after_sentence": 5}]}, n))
check("it cannot go backwards", validate({"boundaries": [{"after_sentence": 5}, {"after_sentence": 2}]}, n))
check("zero is refused", validate({"boundaries": [{"after_sentence": 0}]}, n))
check("past the end is refused", validate({"boundaries": [{"after_sentence": 11}]}, n))
check("a string is refused", validate({"boundaries": [{"after_sentence": "3"}]}, n))
check("true is not a sentence number", validate({"boundaries": [{"after_sentence": True}]}, n))
check("a bare number is refused", validate({"boundaries": [3]}, n))
check("naming the unit's own end is harmless",
      validate({"boundaries": [{"after_sentence": 10}]}, n) == []
      and boundaries_of({"boundaries": [{"after_sentence": 10}]}, n) == [])

print("assemble")
# The promise is structural, so it is checked over every choice of boundaries.
count = len(got)
tried = 0
broken = []
for r in range(0, 5):
    for cuts in itertools.combinations(range(1, count), r):
        tried += 1
        segs = assemble(TEXT, got, list(cuts), FIRST)
        joined = "".join(TEXT[s["char_start"]:s["char_end"]] for s in segs)
        fine = (joined == TEXT and len(segs) == len(cuts) + 1
                and all(s["start_line"] <= s["end_line"] for s in segs)
                and sum(s["words"] for s in segs) == len(TEXT.split()))
        if not fine:
            broken.append(cuts)
check("all %d choices rejoin to the exact text, no word lost" % tried, not broken, broken[:2])
one = assemble(TEXT, got, [2], FIRST)
check("sentence ranges are carried",
      (one[0]["first_sentence"], one[0]["last_sentence"], one[1]["first_sentence"]) == (1, 2, 3))
check("no concepts or names are asked for",
      "after_sentence" in BRIEF and '"title"' not in BRIEF and '"teaches"' not in BRIEF)

check("a sentence is marked as what it is: figure, exercise, maths, code or prose",
      [sentence_kind(s) for s in ["See ![a plot](fig1.png) here.", "**Exercise 2.1** Show it.", "$$\nx^2\n$$",
                                  "```\nprint(1)\n```", "A vector is an arrow."]]
      == ["figure", "exercise", "math", "code", "prose"])

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
