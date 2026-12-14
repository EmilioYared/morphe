import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from transcribe.merge import assign, build, stamp  # noqa: E402

SEGS = [{"start": 0.0, "end": 10.0, "text": "opening remarks"},
        {"start": 10.0, "end": 20.0, "text": "still the first slide"},
        {"start": 20.0, "end": 30.0, "text": "now the second"}]
SLIDES = [{"index": 0, "start": 0.0, "is_slide": True, "text": "# Title"},
          {"index": 1, "start": 20.0, "is_slide": True, "text": "# Second"}]

RECORD = {"title": "Lecture 1", "audio_seconds": 30.0, "words": 8, "segments": SEGS}


def test_stamp_formats_hours_minutes_seconds():
    assert stamp(0) == "00:00:00"
    assert stamp(3661) == "01:01:01"
    assert stamp(4181.9) == "01:09:41"


def test_every_window_is_assigned_exactly_once():
    got = assign(SEGS, SLIDES)
    placed = [s for v in got.values() for s in v]
    assert len(placed) == len(SEGS)
    assert {id(s) for s in placed} == {id(s) for s in SEGS}


def test_a_straddling_window_goes_to_the_slide_it_spent_longest_on():
    segs = [{"start": 18.0, "end": 24.0, "text": "straddles"}]   # 2s on 0, 4s on 1
    got = assign(segs, SLIDES)
    assert list(got) == [1], got


def test_a_window_overlapping_nothing_falls_to_the_slide_already_showing():
    segs = [{"start": 40.0, "end": 41.0, "text": "after the last slide started"}]
    got = assign(segs, [{"start": 0.0}, {"start": 20.0}])
    assert list(got) == [1]


def test_build_keeps_shown_and_said_in_separate_blocks():
    md = build(RECORD, SLIDES)
    assert "**On screen**" in md and "**Said**" in md
    assert md.index("**On screen**") < md.index("**Said**")
    # Slide text and speech must not end up in one paragraph: a reader has to be
    # able to tell what was read off a screen from what a speech model heard.
    shown = md.split("**On screen**", 1)[1].split("**Said**", 1)[0]
    assert "opening remarks" not in shown
    assert shown.strip() == "# Title"


def test_no_sentence_appears_twice():
    md = build(RECORD, SLIDES)
    for seg in SEGS:
        assert md.count(seg["text"]) == 1, seg["text"]


def test_frontmatter_carries_the_counts():
    md = build(RECORD, SLIDES)
    assert md.startswith("---\n")
    assert 'title: "Lecture 1"' in md
    assert "slides: 2" in md
    assert "duration: 00:00:30" in md


def test_a_failed_slide_pass_still_yields_a_transcript():
    md = build(RECORD, [])
    for seg in SEGS:
        assert seg["text"] in md
    assert "**On screen**" not in md


def test_a_frame_of_the_room_with_nothing_said_is_dropped():
    slides = SLIDES + [{"index": 2, "start": 100.0, "is_slide": False, "text": "blur"}]
    md = build(RECORD, slides)
    assert "[00:01:40]" not in md
    assert "blur" not in md


def test_a_frame_of_the_room_with_speech_keeps_the_speech():
    slides = [{"index": 0, "start": 0.0, "is_slide": False, "text": ""}]
    md = build(RECORD, slides)
    assert "opening remarks" in md
    assert "**On screen**" not in md


REPEAT = [{"index": 0, "start": 0.0, "is_slide": True, "text": "# Scaling Laws"},
          {"index": 1, "start": 30.0, "is_slide": True, "text": "# Other"},
          {"index": 2, "start": 60.0, "is_slide": True, "text": "#  scaling   LAWS "}]
REC2 = {"title": "L", "audio_seconds": 90.0, "words": 3,
        "segments": [{"start": 0.0, "end": 30.0, "text": "a"},
                     {"start": 30.0, "end": 60.0, "text": "b"},
                     {"start": 60.0, "end": 90.0, "text": "c"}]}


def test_a_repeated_slide_is_referenced_not_restated():
    md = build(REC2, REPEAT)
    assert md.count("# Scaling Laws") == 1, "the body must appear once"
    assert "same slide as [00:00:00]" in md


def test_a_repeated_slide_keeps_its_timestamp_and_its_speech():
    md = build(REC2, REPEAT)
    assert "[00:01:00]" in md, "the anchor must survive"
    assert "c" in md.split("[00:01:00]", 1)[1]


def test_frontmatter_counts_distinct_slides_not_captures():
    # Three captures, two distinct decks.
    assert "slides: 2" in build(REC2, REPEAT)


def test_repeat_detection_ignores_case_and_whitespace():
    md = build(REC2, REPEAT)
    # "#  scaling   LAWS " must be recognised as "# Scaling Laws".
    assert "scaling   LAWS" not in md
