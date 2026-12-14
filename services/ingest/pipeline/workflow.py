"""What a local-model call runs: a named, versioned workflow, every step of it recorded.

A task asked of the local model (segmenting a unit, say) is not one prompt. It is a few steps:
build the question, ask, read the reply, check it, perhaps ask again, perhaps give up. Written
into each stage, those steps cannot be changed without changing the stage, or measured apart from
it. Here each task has workflows, `segment@v1`, `segment@v2`..., each a function of the task's
inputs that does its steps through a `Trace`, which records what every step did and how long it
took. The sandbox (`sandbox.py`) runs two versions over the same frozen pieces and scores them;
the one in use is named in `workflows/active.json`, and is changed there only when a version
has been measured better.

Claude's calls do not go through here: the workflows are for the model on this machine.

A model step goes through `claude_cli.complete` like every other call, so the local model is
reached one way only; a workflow may hold the reply to a JSON schema and set Ollama's options.
"""
from __future__ import annotations

import contextlib
import contextvars
import importlib
import json
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import claude_cli
from common import ROOT

HERE = Path(__file__).resolve().parent
ACTIVE = HERE / "workflows" / "active.json"
#: How much of a reply a trace keeps. Enough to see what went wrong, not a whole book.
KEEP_REPLY = 6000


@dataclass
class Workflow:
    task: str
    version: str
    about: str
    run: Callable[[dict, str, "Trace"], dict]
    #: Its steps as a chart, for the sandbox to draw: `nodes` (id, kind model/code/end, label,
    #: `at` [column, row], `match`: trace step names that are this node, a trailing ` *` matching
    #: any ending, as `ask window *` matches `ask window 3`) and
    #: `edges` ([from, to, label]). Only drawn; the function is what runs.
    flow: dict | None = None

    @property
    def name(self) -> str:
        return "%s@%s" % (self.task, self.version)


REGISTRY: dict[str, dict[str, Workflow]] = {}


def register(task: str, version: str, about: str, flow: dict | None = None):
    """Declare a workflow: `@register("segment", "v2", "what changed and why", FLOW)`."""
    def wrap(fn):
        REGISTRY.setdefault(task, {})[version] = Workflow(task, version, about, fn, flow)
        return fn
    return wrap


def _load() -> None:
    # The definitions live in `workflows/`, one module a task; importing registers them.
    importlib.import_module("workflows")


def versions(task: str) -> dict[str, Workflow]:
    _load()
    return dict(sorted(REGISTRY.get(task, {}).items(), key=lambda kv: _order(kv[0])))


def _order(version: str) -> tuple:
    digits = "".join(ch for ch in version if ch.isdigit())
    return (int(digits) if digits else 0, version)


def active(task: str, mode: str | None = None) -> str:
    """The version the app runs for a task: as `active.json` names it, else the first.

    A task taught two ways names each: `tutor` is the ordinary sitting's opening, `tutor.crux` the
    crux-first sitting's (`active("tutor", "crux")`). One file says what is in use, so the app, the
    Sandbox's tags and the machine's lineage all read the same thing, and accepting a better version
    is one line changed here.
    """
    try:
        names = json.loads(ACTIVE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        names = {}
    named = names.get("%s.%s" % (task, mode)) if mode else None
    named = named or names.get(task)
    known = versions(task)
    if named in known:
        return named
    if not known:
        raise KeyError("no workflow for %s" % task)
    return next(iter(known))


#: Options laid over every model step while set: how the probe samples a workflow that otherwise
#: asks at temperature 0, without the workflow being edited. A version in use is never edited.
_SAMPLING: contextvars.ContextVar[dict | None] = contextvars.ContextVar("sampling", default=None)


@contextlib.contextmanager
def sampling(**options):
    """Run workflows inside this with Ollama options laid over their own (temperature, seed)."""
    token = _SAMPLING.set(options)
    try:
        yield
    finally:
        _SAMPLING.reset(token)


class Trace:
    """What one run of a workflow did, step by step."""

    def __init__(self, workflow: Workflow, model: str):
        self.workflow = workflow
        self.model = model
        self.steps: list[dict] = []
        self.cost = 0.0
        self.answered_by: str | None = None
        self._t0 = time.time()

    def ask(self, name: str, message: str, system: str, schema: dict | None = None,
            options: dict | None = None, timeout: int = 900, on_text=None) -> dict:
        """A model step. The reply is returned; a failure is recorded and raised."""
        t = time.time()
        step = {"step": name, "kind": "model", "asked_chars": len(message) + len(system)}
        if _SAMPLING.get():
            options = {**(options or {}), **_SAMPLING.get()}
            step["sampled"] = _SAMPLING.get()
        try:
            r = claude_cli.complete(message, system=system, system_local=system, model=self.model,
                                    cwd=ROOT, timeout=timeout, on_text=on_text,
                                    local={"schema": schema, "options": options})
        except Exception as e:  # noqa: BLE001 -- recorded, then the workflow decides
            step.update(ok=False, error=str(e)[:500], ms=int((time.time() - t) * 1000))
            self.steps.append(step)
            raise
        self.cost += r.get("cost_usd") or 0
        self.answered_by = r.get("model") or self.answered_by
        step.update(ok=True, ms=int((time.time() - t) * 1000), reply=(r.get("text") or "")[:KEEP_REPLY],
                    input_tokens=r.get("input_tokens"), output_tokens=r.get("output_tokens"),
                    schema=schema is not None)
        self.steps.append(step)
        return r

    def note(self, name: str, ok: bool = True, **detail) -> None:
        """A code step: what it decided."""
        self.steps.append({"step": name, "kind": "code", "ok": ok, **detail})

    def record(self) -> dict:
        return {"workflow": self.workflow.name, "model": self.answered_by or self.model,
                "ms": int((time.time() - self._t0) * 1000),
                "calls": sum(1 for s in self.steps if s["kind"] == "model"),
                "cost_usd": self.cost, "steps": self.steps}


def run(task: str, inputs: dict, model: str, version: str | None = None) -> tuple[dict, dict]:
    """Run a task's workflow: the active version unless one is named. Returns what it decided
    and the trace of how. A workflow that raises is recorded as having failed, with no result."""
    flows = versions(task)
    v = version or active(task)
    if v not in flows:
        raise KeyError("%s has no workflow %s (has %s)" % (task, v, ", ".join(flows)))
    t = Trace(flows[v], model)
    try:
        out = flows[v].run(inputs, model, t)
    except Exception as e:  # noqa: BLE001
        t.note("failed", ok=False, error=str(e)[:500])
        out = {"failed": str(e)[:500]}
    return out, t.record()
