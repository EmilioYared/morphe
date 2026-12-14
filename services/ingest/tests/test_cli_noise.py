"""The client's own chatter must never reach a parser.

`kg` returns stdout and stderr together, so anything the Kaggle client prints
to stderr arrives in front of the answer. When the client began warning
"Looks like you're using an outdated `kaggle` version", that line took the
first position in every reply -- and nothing in `kaggle_api` reads a whole
reply. It tests the *first word* of `datasets status` and treats each line of
`datasets files -v` as a file name.

The result: a dataset that was ready read as not-ready for the whole 900 s
cap, and a 535-page book failed fifteen minutes in, having never reached the
GPU. Nothing in this repo had changed; a client release had moved one line.

These tests pin the boundary, not the call sites, because the boundary is what
makes all of them correct at once.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from pipeline.kaggle_api import _denag, parse_dataset_files  # noqa: E402

NAG = (
    "Warning: Looks like you're using an outdated `kaggle` version "
    "(installed: 2.2.4), please consider upgrading to the latest version (2.2.5)"
)


def test_the_nag_is_stripped():
    assert _denag(NAG + "\nready") == "ready"


def test_a_status_survives_as_its_first_word():
    """The exact check `wait_dataset_ready` and `upload_dataset` both make."""
    assert _denag(NAG + "\nready").strip().lower().startswith("ready")


def test_an_answer_with_no_nag_is_untouched():
    assert _denag("ready") == "ready"


def test_a_genuine_warning_is_kept():
    """Only the version nag is noise. Hiding every `Warning:` would trade one
    silent failure for another."""
    out = _denag("Warning: something genuinely wrong\nready")
    assert "genuinely wrong" in out


def test_an_empty_reply_stays_empty():
    assert _denag("") == ""


def test_a_multi_line_answer_keeps_its_lines():
    assert _denag(NAG + "\na\nb\nc") == "a\nb\nc"


def test_the_nag_is_not_a_file_name():
    """`parse_dataset_files` adds every unrecognised line as a name, so an
    unstripped nag became a phantom file -- which reads as 'the upload is
    incomplete' and re-sends it."""
    listing = _denag(NAG + "\nname,size,creationDate\nbook.pdf,9236968,2026-10-24")
    names, token = parse_dataset_files(listing)
    assert names == {"book.pdf"} and token is None


def test_an_unstripped_nag_would_have_been_caught_here():
    """The failing case, stated outright: without `_denag` the warning is a
    file name and the status is not `ready`."""
    raw = NAG + "\nname,size,creationDate\nbook.pdf,9236968,2026-10-24"
    names, _ = parse_dataset_files(raw)
    assert len(names) == 2 and not raw.lower().startswith("ready")
