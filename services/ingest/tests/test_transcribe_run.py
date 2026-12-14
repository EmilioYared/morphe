"""Guards on the last step, which is the one that never gets exercised.

Two runs failed before the kernel produced anything, so `promote` had not once
executed against a real download by the time it was written. It is also the step
where a mistake is quietest: it copies files, and copying the wrong file leaves
a transcript that looks perfectly fine and belongs to a different lecture.
"""

import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from transcribe.run import promote  # noqa: E402


def build(tmp, state):
    raw, out = Path(tmp) / "kaggle", Path(tmp) / "out"
    raw.mkdir(parents=True)
    out.mkdir(parents=True)
    (raw / "transcripts.json").write_text(json.dumps(state), encoding="utf-8")
    (raw / "playlist.json").write_text("[]", encoding="utf-8")
    return raw, out


def test_promotes_only_what_the_manifest_reports_as_ok():
    with tempfile.TemporaryDirectory() as tmp:
        state = {"1": {"index": 1, "ok": True, "file": "01-a.txt"},
                 "2": {"index": 2, "ok": False, "file": "02-b.txt",
                       "error": "download failed"}}
        raw, out = build(tmp, state)
        (raw / "01-a.txt").write_text("good", encoding="utf-8")
        (raw / "02-b.txt").write_text("partial", encoding="utf-8")
        promote(raw, out)
        assert (out / "01-a.txt").read_text(encoding="utf-8") == "good"
        assert not (out / "02-b.txt").exists(), "a failed video must not be promoted"
        assert (out / "transcripts.json").is_file()


def test_a_leftover_from_another_playlist_is_not_promoted():
    with tempfile.TemporaryDirectory() as tmp:
        raw, out = build(tmp, {"1": {"index": 1, "ok": True, "file": "01-a.txt"}})
        (raw / "01-a.txt").write_text("this run", encoding="utf-8")
        (raw / "99-old-lecture.txt").write_text("some other playlist", encoding="utf-8")
        promote(raw, out)
        assert not (out / "99-old-lecture.txt").exists()


def test_a_manifest_entry_whose_file_is_absent_is_survived():
    with tempfile.TemporaryDirectory() as tmp:
        raw, out = build(tmp, {"1": {"index": 1, "ok": True, "file": "missing.txt"}})
        promote(raw, out)          # must not raise
        assert not (out / "missing.txt").exists()


def test_no_manifest_means_nothing_is_promoted():
    with tempfile.TemporaryDirectory() as tmp:
        raw, out = Path(tmp) / "kaggle", Path(tmp) / "out"
        raw.mkdir(parents=True)
        out.mkdir(parents=True)
        (raw / "stray.txt").write_text("x", encoding="utf-8")
        promote(raw, out)          # must not raise
        assert list(out.iterdir()) == []
