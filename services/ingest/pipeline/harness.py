"""A task's harness, as files: each prompt the task gives a model is a file of its own.

After Harness² (arXiv 2610.14224): a harness around a frozen model is a set of components, each a
file, so a change to one is a diff with a history of its own and the notebook can show each
component's version and the change that made it. The files are in
`packages/tutor/config/harness/<task>/`, one prompt each, with `harness.json` saying what each is
and which of the paper's components it plays (subagent, skill, tool guidance, guardrail...).

A prompt's text is the file's, line endings made `\\n` (a checkout on Windows may write `\\r\\n`) and
the one newline a file ends with taken off, so the text a model is given does not depend on how the
file was saved. The local model's twin is `<name>.local.md` when there is one, else the same text.

`KE_HARNESS`, when set, is another folder of harnesses read instead: a candidate change's own copy,
so the Sandbox can measure a prompt before anyone accepts it. Nothing else changes with it.
"""
from __future__ import annotations

import json
import os
from functools import lru_cache
from pathlib import Path

from common import ROOT

HARNESS = Path(os.environ["KE_HARNESS"]) if os.environ.get("KE_HARNESS") else ROOT / "packages" / "tutor" / "config" / "harness"


def path(task: str, name: str, local: bool = False) -> Path:
    base = HARNESS / task
    if local and (base / ("%s.local.md" % name)).exists():
        return base / ("%s.local.md" % name)
    return base / ("%s.md" % name)


@lru_cache(maxsize=None)
def text(task: str, name: str, local: bool = False) -> str:
    """The prompt `name` of `task`, exactly as a model is given it."""
    raw = path(task, name, local).read_bytes().decode("utf-8").replace("\r\n", "\n")
    return raw[:-1] if raw.endswith("\n") else raw


def index(task: str) -> dict:
    """What each of the task's files is: its constant, its component in the paper's terms, one line."""
    return json.loads((HARNESS / task / "harness.json").read_text(encoding="utf-8"))
