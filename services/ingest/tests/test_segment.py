import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from transcribe.segment import parse_silences, plan_windows, stitch  # noqa: E402

FFMPEG = """
[silencedetect @ 0x55f] silence_start: 12.5
[silencedetect @ 0x55f] silence_end: 13.2 | silence_duration: 0.7
[silencedetect @ 0x55f] silence_start: 40.0
[silencedetect @ 0x55f] silence_end: 41.5 | silence_duration: 1.5
"""


def test_parse_pairs_starts_with_ends():
    assert parse_silences(FFMPEG) == [(12.5, 13.2), (40.0, 41.5)]


def test_unclosed_trailing_silence_closed_at_duration():
    s = "silence_start: 55.0\n"
    assert parse_silences(s, duration=60.0) == [(55.0, 60.0)]
    # With no duration there is nothing sensible to close it with.
    assert parse_silences(s) == []


def test_short_audio_is_one_window():
    assert plan_windows(20.0, []) == [(0.0, 20.0)]


def test_windows_tile_the_audio_without_gaps_or_overlap():
    w = plan_windows(300.0, [(t, t + 0.6) for t in range(25, 300, 25)])
    assert w[0][0] == 0.0
    assert abs(w[-1][1] - 300.0) < 1e-9
    for a, b in zip(w, w[1:]):
        assert abs(a[1] - b[0]) < 1e-9, "windows must tile"


def test_cuts_land_inside_silence_when_one_is_available():
    # A silence at 27-29s sits right on the 28s target.
    w = plan_windows(120.0, [(27.0, 29.0), (55.0, 57.0), (83.0, 85.0)])
    assert 27.0 <= w[0][1] <= 29.0


def test_unbroken_speech_falls_back_to_a_hard_cut_at_maximum():
    w = plan_windows(120.0, [], maximum=38.0)
    assert abs(w[0][1] - 38.0) < 1e-9


def test_no_window_exceeds_maximum():
    w = plan_windows(600.0, [(t, t + 0.4) for t in range(10, 600, 37)])
    assert all(e - s <= 38.0 + 1e-9 for s, e in w)


def test_silence_outside_the_allowed_range_is_ignored():
    # Silence at 2s is inside `minimum`, so cutting there would emit a 2s
    # window; the planner must skip it and hard-cut instead.
    w = plan_windows(120.0, [(2.0, 3.0)], minimum=8.0, maximum=38.0)
    assert w[0][1] >= 8.0


def test_trailing_sliver_is_folded_into_the_previous_window():
    w = plan_windows(38.2, [], maximum=38.0)
    assert len(w) == 1 and abs(w[0][1] - 38.2) < 1e-9


def test_stitch_joins_with_spaces_and_drops_empties():
    assert stitch([" hello ", "", None, "world"]) == "hello world"
