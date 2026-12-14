"""What the sandbox can measure, one module a task.

Each module names its task and says how to measure it:

  TASK, LABEL       the workflow task it measures, and what the page calls it
  METRICS           [{key, label}]: measures from 0 to 1, drawn as bars; the first is the headline
  FACTS             [{key, label}]: other numbers the run list shows
  freeze(ref, old)  a piece, frozen from `<book folder>/<ref>`; `old` is the piece as frozen
                    before, whose key is kept when what it was keyed against has not changed
  run(item, model, version)  -> {answer, problems, cost_usd, model, trace}
  score(item, answer)        -> {usable, <metrics>, ...}
  summarize(rows)            -> extra summary numbers
  line(item, answer, score)  -> one line for the log
  VARIANTS          optional: named variants a run on Claude may choose with `--workflow` (the
                    local model's versions are workflows in `workflows/`); the first is the default
"""
from importlib import import_module

TASKS = ("segment", "partition", "tutor", "unit", "frontier", "form", "discover", "codestudy", "explain", "graphqa")


def get(task: str):
    if task not in TASKS:
        raise KeyError("the sandbox has no task %s" % task)
    return import_module("sandbox_tasks.%s" % task)
