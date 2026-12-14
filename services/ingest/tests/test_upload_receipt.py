"""The upload receipt is the thing that stops a flaky connection re-sending
hundreds of megabytes it has already sent. It only earns that if the
fingerprint it writes is the same one it later compares against -- and the
first version was not: it counted the receipt file in its own size total, so it
was absent when written and present when read, and never matched.

These tests pin the fingerprint's own stability, which is the property that
makes the check worth having.
"""

import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))


def fingerprint(stage: Path, ref: str, receipt_name: str = ".uploaded.json"):
    """The shape used by run_slides.upload -- kept here so the invariant is
    tested rather than the network call around it."""
    payload = [p for p in stage.iterdir() if p.is_file() and p.name != receipt_name]
    return {"ref": ref, "files": sorted(p.name for p in payload),
            "size": sum(p.stat().st_size for p in payload)}


def test_fingerprint_is_unchanged_by_writing_the_receipt():
    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp)
        (stage / "part1.mp4").write_bytes(b"x" * 1000)
        (stage / "transcripts.json").write_text("{}", encoding="utf-8")
        before = fingerprint(stage, "u/d")
        (stage / ".uploaded.json").write_text(json.dumps(before), encoding="utf-8")
        assert fingerprint(stage, "u/d") == before, \
            "writing the receipt must not change the thing the receipt records"


def test_a_changed_payload_is_detected():
    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp)
        (stage / "part1.mp4").write_bytes(b"x" * 1000)
        before = fingerprint(stage, "u/d")
        (stage / "part1.mp4").write_bytes(b"x" * 2000)
        assert fingerprint(stage, "u/d") != before


def test_an_added_file_is_detected():
    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp)
        (stage / "part1.mp4").write_bytes(b"x" * 1000)
        before = fingerprint(stage, "u/d")
        (stage / "part2.mp4").write_bytes(b"y" * 10)
        assert fingerprint(stage, "u/d") != before


def test_a_different_dataset_ref_is_detected():
    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp)
        (stage / "a.mp4").write_bytes(b"x")
        assert fingerprint(stage, "u/one") != fingerprint(stage, "u/two")


def remote_check(want_files, remote_listing):
    """The shape used by run_slides/run.upload_audio to decide a skip.

    dataset-metadata.json describes the upload rather than being part of it, so
    Kaggle consumes it and never lists it. Comparing against it made the check
    permanently false and re-sent a 412 MB dataset that was already there.
    """
    expected = [n for n in want_files if n != "dataset-metadata.json"]
    return bool(remote_listing) and all(n in remote_listing for n in expected)


LISTING = "name,size\n01-a.webm,100\n02-b.webm,200\nvideos.json,30\n"


def test_upload_metadata_absent_remotely_does_not_block_the_skip():
    want = ["01-a.webm", "02-b.webm", "videos.json", "dataset-metadata.json"]
    assert remote_check(want, LISTING) is True


def test_a_genuinely_missing_audio_file_blocks_the_skip():
    want = ["01-a.webm", "02-b.webm", "03-c.webm", "videos.json"]
    assert remote_check(want, LISTING) is False


def test_an_empty_listing_never_permits_a_skip():
    assert remote_check(["01-a.webm"], "") is False
