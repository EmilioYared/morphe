"""Guards on the transcription notebook.

The notebook embeds `segment.py` and the worker as raw-string literals so there
is one copy of each, testable here rather than on a GPU. That trick is quiet
when it breaks: a `'''` anywhere in segment.py would close the literal early and
the kernel would fail minutes into a run, having already spent quota.
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from pipeline.kaggle_api import _apply_config  # noqa: E402
from transcribe import notebook  # noqa: E402

NB = notebook.build()


def cell_sources():
    return [("".join(c["source"]), i) for i, c in enumerate(NB["cells"])]


def embedded():
    ns = {}
    for src, _ in cell_sources():
        if src.startswith("SEGMENT_SRC"):
            exec(src, ns)
    return ns


def test_every_cell_is_valid_python():
    for src, i in cell_sources():
        compile(src, "<cell%d>" % i, "exec")


def test_notebook_is_valid_json_and_has_a_config_cell():
    json.dumps(NB)
    heads = [s.splitlines()[0] for s, _ in cell_sources()]
    assert sum(h.startswith("# --- config") for h in heads) == 1


def test_embedded_segment_is_byte_identical_to_the_tested_file():
    disk = (Path(notebook.__file__).with_name("segment.py")).read_text(encoding="utf-8")
    assert embedded()["SEGMENT_SRC"] == disk


def test_embedded_sources_are_valid_python():
    ns = embedded()
    compile(ns["SEGMENT_SRC"], "segment.py", "exec")
    compile(ns["WORKER_SRC"], "worker.py", "exec")


def test_no_triple_single_quote_in_embedded_sources():
    # The literal that carries them is r'''...''' -- this is the thing that
    # would end it early.
    ns = embedded()
    for name in ("SEGMENT_SRC", "WORKER_SRC"):
        assert "'''" not in ns[name], name
        assert not ns[name].endswith("\\"), name


def test_config_injection_reaches_the_kernel():
    cfg = {"URL": "https://youtu.be/abc", "MODEL": "m", "WINDOW": 20.0,
           "MAX_WINDOW": 30.0, "BATCH": 2, "LIMIT": 3}
    for src, _ in cell_sources():
        if not src.startswith("# --- config"):
            continue
        ns = {}
        exec("".join(_apply_config(l, cfg) for l in src.splitlines(keepends=True)), ns)
        for k, v in cfg.items():
            assert ns[k] == v, k
        # Not in the config dict, so it must survive untouched.
        assert ns["MIN_WINDOW"] == 8.0


def test_working_dir_is_not_used_as_a_cache():
    # /kaggle/working IS the kernel's output; audio and clips staged there would
    # be uploaded, and a 10-hour playlist would blow the output limit.
    worker = embedded()["WORKER_SRC"]
    assert '/tmp/audio' in worker
    for line in worker.splitlines():
        if "/kaggle/working" in line:
            assert "OUT" in line, line
