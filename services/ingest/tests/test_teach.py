"""The teach prompt, without a model and without a learner.

The prompt is assembled from four config files, and the way it goes wrong
is not that it fails to build -- it builds every time. It goes wrong by
drifting from the documents it claims to be reading: a knob added to
`4-teach.md` and never wired here, a mode table that reaches the model
with no row selected, an invariant that quietly stops being carried.

So most of what is checked here is agreement between the prompt and the
spec, rather than the prompt's own shape.
"""
import json
import re
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REPO = ROOT.parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "pipeline"))

import pipeline.teach as T  # noqa: E402
from pipeline.teach import (MODES, PACE, PRACTICE, READS,  # noqa: E402
                            brief, figures, load_interaction,
                            load_knobs, load_ladder, plan,
                            lesson, resume, settings)
from pipeline.teachable import assemble, sentences  # noqa: E402

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


def c(cid, layer="model", rung=4, section="1.1 A", label=None):
    return {"id": cid, "label": label or cid, "layer": layer, "rung": rung,
            "section": section}


print("\n-- the knobs this stage reads are in Knobs.md")

knobs = load_knobs()
for k in READS:
    check("`%s` exists in Knobs.md" % k, k in knobs)
check("every knob this stage reads has a default",
      all(knobs[k].get("default") is not None for k in READS if k in knobs))

print("\n-- a knob is resolved, never offered")

s = settings()
b = brief(s, load_interaction(), load_ladder())
check("the active explanation mode is named", "`explanation_mode` is **direct**" in b)
# `4-teach.md` records a whole session lost to a four-row table with no row
# selected, so the other three modes must not be in the prompt at all.
for other in ("socratic", "laddered", "analogy_first"):
    check("  and `%s` does not appear" % other, other not in b)
b2 = brief(settings({"explanation_mode": "socratic"}), load_interaction(), load_ladder())
check("overriding swaps which one is named",
      "`explanation_mode` is **socratic**" in b2 and "**direct**" not in b2)
check("every mode has prompt text", set(MODES) == set(knobs["explanation_mode"]["values"]))
check("every practice mode has prompt text",
      set(PRACTICE) == set(knobs["practice_mode"]["values"]))
check("every pace has a bound", set(PACE) == set(knobs["pace"]["values"]))

print("\n-- and a knob that is not this stage's is refused")
for bad, why in [({"abstraction_target": "meta"}, "another stage's knob"),
                 ({"pace": "quick"}, "a value the knob does not have"),
                 ({"nonsense": "1"}, "no such knob")]:
    try:
        settings(bad)
        check(why, False, "accepted %s" % bad)
    except ValueError:
        check(why, True)

print("\n-- the invariants reach the prompt, all of them")
inter = load_interaction()
for inv in inter["invariants"]:
    head = " ".join(inv.split())[:46]
    check("carries: %s..." % head[:38], head in " ".join(b.split()))
check("and the escape line is verbatim",
      " ".join(load_ladder()["unfamiliar_term_escape"]["line"].split())
      in " ".join(b.split()))
check("the first-encounter rung cap is stated",
      "rung %d" % inter["checkpoint_rung"]["first_encounter_max"] in b)
check("the hint floor marks where to start", "→ start here" in b)
check("the round-trip cap is stated",
      str(inter["batching"]["hard_cap_round_trips_per_chapter"]) in b)

print("\n-- the brief teaches segments, and concepts are off")
check("a beat is one segment", "One beat is one segment" in b)
check("every segment is checked before the next",
      "at the end of every segment" in " ".join(b.split()))
check("exercises are set as work, not skipped",
      "set an exercise as work" in " ".join(b.split()))
check("the tutor is told to name where the next sitting starts",
      "name the segment the next" in " ".join(b.split()))
for gone in ("## The layers", "separate pass extracted", "## Deferring", "banded"):
    check("  and `%s` is gone" % gone, gone not in b)

print("\n-- the lesson is built from the segments, whole and in order")
_tmp = Path(tempfile.mkdtemp())
_state = T.STATE
try:
    T.STATE = _tmp / "state"
    _book = _tmp / "book.md"
    _sents = ["Sentence number %d here." % i for i in range(1, 11)]
    _body = "\n\n".join(["# Ch", "<!-- ke:chapter {} -->"] + _sents)
    _head = '---\nbook: "seg-test"\n---\n'
    _book.write_text(_head + _body + "\n", encoding="utf-8", newline="")
    _all = (_head + _body + "\n").split("\n")
    _first = 4
    _last = len(_all) - 1
    _lines = _all[_first - 1:_last]
    _unit = {"id": "001-01", "chapter": 1, "chapter_title": "Ch", "title": "Ch", "part": 1,
             "parts": 1, "words": 40, "role": "body", "start_line": _first, "end_line": _last,
             "pages": {"pdf": [1, 2]}}
    (_tmp / "partition.json").write_text(
        json.dumps({"units": [_unit], "chapters": []}), encoding="utf-8")

    # Segmenting is a block a flow may leave out (2026-12-05): a unit not segmented is one beat, the whole unit.
    _whole = plan(_book, "001-01")
    check("a unit with no segments is taught as one segment, the whole unit", len(_whole["segments"]) == 1, len(_whole["segments"]))

    _text = "\n".join(_lines)
    _nums = sentences(_lines, _first)
    # Six segments, one sentence each, then the rest.
    _segs = assemble(_text, _nums, [1, 2, 3, 4, 5], _first)
    _dir = T.STATE / "seg-test" / "segments"
    _dir.mkdir(parents=True)
    _file = _dir / "001-01.seg.json"
    _file.write_text(json.dumps({
        "text_sha256": T.hashlib.sha256(_text.encode("utf-8")).hexdigest(),
        "segments": _segs}), encoding="utf-8")

    _p = plan(_book, "001-01")
    check("a beat per segment, up to the pace bound",
          [x["n"] for x in _p["beats"]] == [1, 2, 3, 4], _p["beats"])
    check("and the rest wait for a later sitting",
          [x["n"] for x in _p["next_sitting"]] == [5, 6], _p["next_sitting"])
    check("a slower pace teaches fewer",
          len(plan(_book, "001-01", {"pace": "slow"})["beats"]) == 2)
    check("the beats carry no text, so the plan stays small", "text" not in _p["beats"][0])
    check("a segment says how it opens", _p["beats"][1]["opening"].startswith("Sentence"))
    check("nothing about the learner is read", _p["profile"]["confidence"] == "none")

    _l = lesson(_p)
    check("every sentence of the unit reaches the lesson",
          all(x in _l for x in _sents), [x for x in _sents if x not in _l])
    check("including those past this sitting's bound", "Sentence number 10 here." in _l)
    check("in the author's order",
          [_l.index(x) for x in _sents] == sorted(_l.index(x) for x in _sents))
    check("each segment is marked in the text",
          "===== Segment 1 of 6" in _l and "===== Segment 6 of 6" in _l)
    check("a pipeline marker never reaches the lesson", "ke:chapter" not in _l)
    check("the bound is stated", "at most 4 segments" in " ".join(_l.split()))
    check("and what is left is not to be compressed", "do not compress" in _l)
    check("no concept, layer or band reaches it",
          not any(w in _l for w in ("concept", "rung", "floor", "ceiling", "Already covered")),
          [w for w in ("concept", "rung", "floor", "ceiling", "Already covered") if w in _l])

    _cont = lesson(_p, {"seq": 1, "round_trips": 8, "dropped": 0, "chars": 4,
                        "tail": [{"role": "tutor", "text": "Next is segment 5."}]})
    check("a continuation starts where the close says",
          "Start at the segment the earlier sitting's close names" in _cont)
    check("and is not told to teach from segment 1",
          "This sitting teaches segments 1 to" not in _cont)

    _book.write_text(_head + _body.replace("number 3", "number 33") + "\n",
                     encoding="utf-8", newline="")
    _teach = T
    _needed = _teach.segments_needed
    _teach.segments_needed = lambda _b: True
    try:
        plan(_book, "001-01")
        check("segments cut from older text are refused when the tutor teaches by segments", False)
    except ValueError as e:
        check("segments cut from older text are refused when the tutor teaches by segments", "segment it again" in str(e), e)
    _teach.segments_needed = lambda _b: False
    try:
        _whole = plan(_book, "001-01")["segments"]
        check("and read as the whole unit when the tutor takes it whole (the classroom)",
              len(_whole) == 1 and "number 33" in _whole[0]["text"], [s.get("n") for s in _whole])
    except ValueError as e:
        check("and read as the whole unit when the tutor takes it whole (the classroom)", False, e)
    _teach.segments_needed = _needed
finally:
    T.STATE = _state
    import shutil as _sh
    _sh.rmtree(_tmp, ignore_errors=True)

print("\n-- the figure index")
# The converter writes the image and then the caption, and the number is
# only in the caption: the link carries empty alt text and a content-hash
# filename. Pairing the two is the whole of how "show me Figure 12.7" can
# be answered, so it is checked against the shape MinerU actually emits.
MATERIAL = "\n".join([
    "TEXT:",
    "",
    "## 12.4 Transformer layers",
    "",
    "Self-attention is just one part of a larger transformer layer.",
    "",
    "![](<UDL 02 09 26 C/p0226-0250_images/b9edf0df.jpg>)",
    "",
    "Figure 12.7 Transformer layer. The input consists of a $D \\times N$ matrix.",
    "",
    "other) followed by a fully connected network.",
    "",
    "![](<UDL 02 09 26 C/p0226-0250_images/cf37035b.jpg>)",
    "",
    "Figure 12.12 Training GPT3-type decoder network.",
    "",
])
f = figures(MATERIAL)
check("every image in the unit is found", len(f) == 2, f)
check("a figure is named by the caption under it",
      [x["label"] for x in f] == ["Figure 12.7", "Figure 12.12"], f)
check("and carries the path that embeds it",
      f[0]["path"].endswith("b9edf0df.jpg"), f[0])
# The angle brackets are the converter's doing -- the folder has spaces in
# it -- and they are not part of the path.
check("the angle brackets are not part of the path",
      "<" not in f[0]["path"] and ">" not in f[0]["path"], f[0])
check("the caption is kept, without the label repeated in it",
      f[0]["caption"].startswith("Transformer layer"), f[0])

# A decorative or caption-less image is still returned. Dropping it would
# have the tutor tell the learner a figure does not exist while it is
# sitting in the text it was handed.
g = figures("TEXT:\n\n![](<A/b_images/c.jpg>)\n\nJust prose, not a caption.\n")
check("an uncaptioned image is kept, not dropped", len(g) == 1, g)
check("and is marked as unnumbered", g[0]["numbered"] is False, g[0])

check("a unit with no images has no figure section", figures("TEXT:\n\nprose\n") == [])

import shutil
import tempfile

print("\n-- pairing a figure with the caption that names it")
# MinerU emits a page's blocks in reading order, so on a page carrying both
# a figure and a table the table's HTML lands between the image and the
# caption naming it. Stopping at the first non-blank line cost Figure 8 its
# number, and an unnumbered figure can never answer "show me Figure 8".
SPLIT = "\n".join([
    "TEXT:", "",
    "![](<P/p_images/fig8.jpg>)", "",
    "<table><tr><td>Prompt set 1</td><td>Prompt set 2</td></tr></table>", "",
    "Figure 8: Self-consistency improves accuracy across tasks.", "",
])
check("a table between a figure and its caption does not cost it its number",
      [x["label"] for x in figures(SPLIT)] == ["Figure 8"], figures(SPLIT))
check("and the caption is kept without the colon the label ended on",
      figures(SPLIT)[0]["caption"].startswith("Self-consistency"), figures(SPLIT))

# Two images in a row means the first one's caption never came; reading on
# would hand it the second one's.
_g = figures("TEXT:\n\n![](<P/a.jpg>)\n\n![](<P/b.jpg>)\n\nFigure 3: The second.\n")
check("a figure is never given the next figure's caption",
      [x["label"] for x in _g] == ["Unnumbered figure", "Figure 3"], _g)

# "Fig. 7" and "Figure 7" are one figure, so a unit that prints one and
# cites the other does not end up with two names for it.
check("an abbreviated caption still names the figure",
      figures("TEXT:\n\n![](<P/a.jpg>)\n\nFig. 7 The decoder.\n")[0]["label"] == "Figure 7")

# A unit is the teaching boundary: what it may show is what is printed in
# it. A figure its prose cites but that is printed in another unit is not
# offered here -- that cross-unit structure is the global map's job, and
# putting it in a lesson's figure list showed unit 2's summary diagram in
# unit 1's opening beat.
CITES_AWAY = "TEXT:\n\nFigure 1 illustrates the method, overleaf.\n"
check("a figure printed in another unit is not offered to this one",
      figures(CITES_AWAY) == [], figures(CITES_AWAY))



# A unit with no pictures used to produce no figures section at all, which
# left the tutor unable to tell an empty list from a list that never
# arrived -- so it guessed, and told a learner "the figure list for this
# unit didn't come through with the material". That is a claim about a
# broken pipeline, made about a unit that simply has no figures. An
# absence has to be stated to be distinguishable from a failure.
_PLAN = {"unit": "001-01", "title": "T", "chapter": 1, "chapter_title": "Intro",
         "pages": [1, 1], "words": 10, "knobs": settings(None),
         "profile": {"confidence": "none", "bands": {}},
         "segments": [{"n": 1, "words": 4, "text": "Just prose, no pictures."}],
         "beats": [], "next_sitting": [],
         "material": "TEXT:\n\nJust prose, no pictures.\n"}
_bare = lesson(_PLAN)
check("a unit with no figures is told it has none, not left to guess",
      "This unit has none" in _bare)
check("and is told the absence is not a loading failure",
      "nothing was lost on the way here" in _bare, _bare[-400:])

_PLAN_FIG = dict(_PLAN, material="TEXT:\n\n![](<P/a_images/b.jpg>)\n\nFigure 3: A picture.\n")
_withfig = lesson(_PLAN_FIG)
check("a unit that has one is not told it has none",
      "This unit has none" not in _withfig)
check("and the figure is listed for it to embed", "Figure 3" in _withfig)

print("\n-- the handoff a continuation opens with")
# The carried text quotes the earlier sitting's own limit back at the model
# ("this is the eighth round trip, which is the limit for this sitting").
# Handed that as context with nothing to frame it, a model stops on its
# first turn -- so saying whose limit it was is load-bearing, not padding.
H = {"seq": 1, "round_trips": 8, "dropped": 12, "chars": 60,
     "tail": [{"role": "tutor", "text": "This is the eighth round trip, the limit."},
              {"role": "learner", "text": "let us continue with the rest"}]}
r = "\n".join(resume(H))
check("the sitting is numbered from the one it follows", "sitting 2" in r, r[:200])
check("the earlier sitting's round trips are named", "spent 8 round" in r, r[:400])
check("the new budget is declared as full and current",
      "budget is full and starts now" in r and "is spent; it is not" in r, r[:800])
check("the carried close is reproduced verbatim",
      "This is the eighth round trip, the limit." in r)
check("and the learner's last words with it", "let us continue with the rest" in r)
check("turns left behind are owned up to, with the count",
      "12 earlier turns are not" in r, r)
check("re-opening the unit at beat one is ruled out", "beat one" in r)
# A handoff that carried everything must not claim otherwise.
check("nothing is said about dropped turns when none were dropped",
      "are not" not in "\n".join(resume(dict(H, dropped=0))))

# --- the carried count ------------------------------------------------
#
# The close a tutor writes at the cap ends on a count of its own
# exchanges, and that sentence is carried verbatim into the next
# sitting. fly-in 001-01 sitting 2 read it and continued the arithmetic:
# "the eighth and last exchange" on its second turn, "reached its
# eight-exchange cap" on its third -- two exchanges of eight. Nothing
# enforced it; the tutor was counting the sitting before it.
#
# The general warning before the carried text did not hold, so the
# position is now also stated after it, in digits.

CARRIED = dict(H, tail=[{"role": "tutor", "text":
    "Good. *Sitting note:* this is roughly the seventh of eight "
    "exchanges I can run in one sitting."}])
c = "\n".join(resume(CARRIED))

check("the carried count is still reproduced, not censored",
      "seventh of eight" in c, c[-400:])
check("this sitting's own position is stated after it, not only before",
      c.index("Your position") > c.index("seventh of eight"), c[-600:])
check("and it is a number, because it has to outweigh one",
      "**8**" in c and "spent **none**" in c, c[-600:])
check("counting its own turns is what it is told to do",
      "count your own turns" in c, c[-600:])
check("continuing the carried arithmetic is ruled out by name",
      "continue its arithmetic" in c, c[-600:])

# The cap line in the rules is read next to the carried count, so it
# says whose round trips it means.
rl = b
check("the cap is scoped to this sitting's own round trips",
      "of your own, in this sitting" in rl, rl[-500:])
check("and an earlier sitting's are excluded explicitly",
      "do not count" in rl, rl[-500:])

# --------------------------------------------------------- who asks

print("\n-- questions: on_request lets the learner ask, segment by segment")

inter_, ladder_ = load_interaction(), T.load_ladder()
for fn in (T.brief, T.brief_local):
    for mode in MODES:
        b = fn(T.settings({"questions": "on_request", "explanation_mode": mode}),
               inter_, ladder_, "web-desk")
        check("%s, %s: no checkpoints, hints or question rules" % (fn.__name__, mode),
              "## Checking" not in b and "## Hints" not in b
              and "End every question with exactly this line" not in b)
        check("%s, %s: one segment a turn, then asks only what is unclear"
              % (fn.__name__, mode),
              "one segment a turn" in b and "anything in that" in b
              and "leave out the independent attempt" in b)
    off = fn(T.settings({"questions": "off"}), inter_, ladder_, "web-desk")
    check("%s, off: asks nothing" % fn.__name__,
          "## No questions" in off and "## Checking" not in off)
    d = fn(T.settings({}), inter_, ladder_, "web-desk")
    check("%s, the default still checks, unchanged" % fn.__name__,
          "## Checking" in d and "learner asks" not in d
          and "leave out the independent attempt" not in d)
check("questions is a knob this stage reads", "questions" in READS)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
