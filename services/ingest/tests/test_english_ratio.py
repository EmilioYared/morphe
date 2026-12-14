"""The check that was missing when a playlist came back half in Telugu.

YouTube auto-dubs videos and offers each dub as its own audio track. An
unconstrained "bestaudio" picked dubs for eleven of twenty lectures, and the
transcripts of those dubs were *correct* -- right word count, 100% window
coverage, no empty windows, plausible speaking rate. Every volume-based check
passed. Only the language was wrong.

The strings below are real: taken from the broken run's output and from the
clean videos beside it.
"""

import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from transcribe import notebook  # noqa: E402

NS = {}
exec("".join(notebook.build()["cells"][3]["source"]), NS)
exec(NS["WORKER_SRC"].split("state = load_state()")[0]
     .replace("import torch", "")
     .replace("from nemo.collections.speechlm2.models import SALM", ""),
     {"re": re, "__name__": "w"}) if False else None

# Import the function straight from the embedded worker source rather than
# re-implementing it, so the test cannot drift from what the kernel runs.
_src = NS["WORKER_SRC"]
_start = _src.index("_STOPWORDS = set(")
_end = _src.index("def load_state()")
_mod = {"re": re}
exec(_src[_start:_end], _mod)
english_ratio = _mod["english_ratio"]

CLEAN = ("combine the solutions together. Right? And there is a name for this. "
         "It's called composability. So composability is something that really "
         "helps us in programming. What else helps us in")

DUBBED = ("Karyinyatavana yang nengal kai vibhagam nirvishikigam ori "
          "vibhagatinde composability udayam identity udayam eto om pradana "
          "peta savisheshadega vishadi")

LOOP = "operational semantics " * 8


def test_clean_english_scores_well_above_the_threshold():
    assert english_ratio(CLEAN) > 0.20


def test_a_dub_scores_far_below_the_threshold():
    assert english_ratio(DUBBED) < 0.10


def test_the_threshold_separates_the_two_real_samples():
    assert english_ratio(DUBBED) < 0.15 <= english_ratio(CLEAN)


def test_a_repetition_loop_is_also_caught():
    # Degenerate output has no function words either.
    assert english_ratio(LOOP) < 0.15


def test_empty_text_is_zero_not_a_crash():
    assert english_ratio("") == 0.0
    assert english_ratio(None) == 0.0


def test_embedded_technical_terms_do_not_rescue_a_dub():
    # "composability" and "identity" survive in the dub; they are not function
    # words, so they must not lift the score over the line.
    assert english_ratio(DUBBED + " functor monad category") < 0.15
