"""The upload success/failure classifier.

Written after a real failure. A 342 MB upload of 68 audio files completed,
the dataset listed every file, and the pipeline raised "Kaggle session
expired during upload" and threw the run away.

The check was `"401" in low or "forbidden" in low` over the kaggle client's
combined stdout and stderr. Three digits anywhere in a few hundred lines of
upload chatter match that: a transfer rate of 401kB/s, a byte count, one of
the base64 continuation tokens the client prints. The error then discarded
the client's output, so nothing in the log could contradict it.

Two rules come out of that, and these are the tests:

  1. A substring search for a status code is not a diagnosis. Match the
     phrases that actually mean authentication failed.
  2. Whether an upload worked is a question about the dataset, not about
     the wording of the output. Verify before refusing.

No network: `_landed` takes its listing from an injected function.
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from pipeline.kaggle_api import KaggleError            # noqa: E402
from transcribe import run as R                        # noqa: E402

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s %s" % (label, extra))


print("\n-- noise that must NOT be read as an auth failure")
# Every one of these is output a successful upload can produce.
for text, why in [
    ("100%|####| 342M/342M [11:01<00:00, 401kB/s]", "a 401kB/s transfer rate"),
    ("Next Page Token = CfDJ8401aXMNClPzcySXY5U7w", "a token containing 401"),
    ("uploaded 4013 files", "a count containing 401"),
    ("Starting upload for file 03-forbidden-knowledge.m4a", "a filename"),
    ("Upload successful: 342MB", "a plain success"),
    ("", "no output at all"),
]:
    check(why, not R._looks_like_auth_failure(text.lower()), repr(text))

print("\n-- what a real auth failure says")
for text, why in [
    ("Authentication required to call the Kaggle API", "the client's own message"),
    ("HTTP 401 Unauthorized", "a status line"),
    ("403 Forbidden", "a 403"),
    ("invalid_grant: refresh token expired", "an OAuth rejection"),
]:
    check(why, R._looks_like_auth_failure(text.lower()), repr(text))

print("\n-- did it land? ask the dataset, not the text")
WANT = {"a.m4a", "b.m4a", "c.m4a"}


def with_listing(names, raises=False):
    """Swap the remote listing for a known one."""
    orig = R.dataset_file_names

    def fake(ref):
        if raises:
            raise KaggleError("listing failed")
        return set(names)

    R.dataset_file_names = fake
    try:
        return R._landed("x/y", WANT)
    finally:
        R.dataset_file_names = orig


check("everything present -> landed", with_listing(WANT))
check("extra files present -> still landed", with_listing(WANT | {"d.m4a"}))
check("one missing -> not landed", not with_listing({"a.m4a", "b.m4a"}))
check("nothing there -> not landed", not with_listing(set()))
# An unverifiable upload must be retried, not assumed: treating a listing
# failure as success is how 342 MB silently never arrives.
check("listing failed -> not landed", not with_listing(WANT, raises=True))
# Nothing expected cannot be evidence of anything.
check("no expected files -> not landed", not R._landed("x/y", set()))

print("\n%d ok, %d failed" % (ok, fails))
raise SystemExit(1 if fails else 0)
