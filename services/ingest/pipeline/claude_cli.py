"""Claude Code as a provider, from Python.

The same arrangement `claude_code.rs` makes for the tutor: shell out to the
`claude` CLI that is already installed and already signed in. No key to
store and no rate limit to design around. This is the Python half, for the
stages that run in the local pipeline rather than in the desktop app.

Three details are carried over deliberately, because each was paid for
once already:

**The brief goes in a file.** Windows caps a command line near 32,000
characters. `--system-prompt-file` also *replaces* Claude Code's own system
prompt rather than appending to it, so the brief stands alone instead of
competing with a coding assistant's instructions.

**Every tool is off.** The first list in the Rust version stopped at the
ones that write and left the readers alone, which seemed harmless and was
not: given `Read` and `Glob` and a prompt that had lost its chapter text,
the model went looking through the repo and one turn cost 130,000 input
tokens. A stage's material arrives in its prompt. If the prompt is wrong
the right outcome is a visible failure, not a model quietly compensating by
reading the filesystem.

**Cache traffic is not fresh input.** Reporting the sum made a resumed turn
look fifty times more expensive than it was, so the two are kept apart.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

#: Every tool, off. Readers included -- see the module docstring.
DISALLOWED = (
    "Bash,Write,Edit,NotebookEdit,Read,Glob,Grep,"
    "WebFetch,WebSearch,Task,TodoWrite,BashOutput,KillShell,"
    "SlashCommand,ExitPlanMode,ListMcpResourcesTool,ReadMcpResourceTool"
)


class ClaudeError(RuntimeError):
    """The CLI was missing, refused, or answered with something unusable."""


def find_claude() -> str | None:
    """The `claude` executable, or None if it is not on PATH."""
    return shutil.which("claude")


def status() -> dict:
    """Whether the CLI is here and answering, said plainly either way."""
    exe = find_claude()
    if not exe:
        return {"available": False, "exe": None, "version": None,
                "detail": "the `claude` CLI is not on PATH"}
    try:
        out = subprocess.run([exe, "--version"], capture_output=True, text=True,
                             timeout=30)
        version = out.stdout.strip() or None
    except (OSError, subprocess.SubprocessError) as e:
        return {"available": False, "exe": exe, "version": None,
                "detail": "%s is on PATH but did not answer --version: %s" % (exe, e)}
    return {"available": bool(version), "exe": exe, "version": version,
            "detail": None if version else "no version reported"}


def stand_in(model: str | None) -> str | None:
    """The model that answers when `model` is asked for.

    Itself, unless it is Claude's and the `claude` CLI is not on this machine: then the local
    model answers in its place (with the local brief), unless Setup turned that off. Said on
    stderr each time, so a log shows which steps a smaller model did.
    """
    import local_llm
    if local_llm.is_local(model) or find_claude() or not local_llm.stands_in_for_claude():
        return model
    print("[claude_cli] the `claude` CLI is not here; %s runs on the local model (%s)"
          % (model or "claude", local_llm.DEFAULT_MODEL), file=sys.stderr)
    return "local"


def _stood_in(reply: dict, asked: str | None, used: str | None) -> dict:
    """A reply that records the Claude model it stood in for, when it did."""
    if asked != used and isinstance(reply, dict):
        reply = {**reply, "stood_in_for": asked or "claude"}
    return reply


def _fresh_input(usage: dict) -> int:
    return int(usage.get("input_tokens") or 0)


def _cached_input(usage: dict) -> int:
    """History read back plus history written in: real, but not full price."""
    return int(usage.get("cache_read_input_tokens") or 0) + \
           int(usage.get("cache_creation_input_tokens") or 0)


def complete(message: str, system: str | None = None, model: str | None = None,
             cwd=None, timeout: int = 900, on_text=None, system_local: str | None = None,
             local: dict | None = None) -> dict:
    """One turn. Returns the text and what it cost.

    No `--resume`: every stage here is a single question about a single
    piece of text, so there is no conversation to continue and a fresh
    session keeps one unit's extraction from colouring the next one's.

    Every task has two briefs: `system` for Claude and `system_local` for a model on this
    machine, which is tuned on its own because a small model needs a different prompt to do the
    same job. A caller passes both (`tests/test_prompts.py` checks that every call does); the
    local one falls back to `system` only when a caller left it out.

    `local` carries what only a local model understands, as a workflow sets it: `schema`, a
    JSON schema Ollama holds the reply to, and `options` (temperature, seed...). Claude ignores it.
    """
    # A model named `local` runs on this machine through Ollama. Nothing asks for
    # one unless it is named, so Claude stays what every stage uses by default.
    import local_llm
    asked, model = model, stand_in(model)
    if local_llm.is_local(model):
        try:
            r = local_llm.complete(message, system_local if system_local is not None else system,
                                   model, timeout, on_text=on_text,
                                   schema=(local or {}).get("schema"),
                                   options=(local or {}).get("options"))
        except local_llm.LocalError as e:
            raise ClaudeError(str(e)) from e
        return _stood_in(r, asked, model)

    exe = find_claude()
    if not exe:
        raise ClaudeError("the `claude` CLI is not on PATH")

    brief = None
    if system and system.strip():
        fd, path = tempfile.mkstemp(prefix="ke-brief-", suffix=".md")
        os.close(fd)
        brief = Path(path)
        brief.write_text(system, encoding="utf-8")

    # The message goes on stdin, not in `-p`. Windows caps a command line at
    # about 32k characters, and a sitting replays the unit's material plus
    # the whole transcript on every turn -- so the argv form works until the
    # fourth or fifth reply and then fails with `WinError 206`, which reads
    # like the executable is missing rather than like the prompt is too
    # long. `claude -p` with no prompt argument reads the prompt from stdin.
    cmd = [exe, "-p",
           "--output-format", "json",
           "--disallowed-tools", DISALLOWED,
           # Skills are another route for unasked-for context to arrive.
           "--disable-slash-commands"]
    if brief:
        cmd += ["--system-prompt-file", str(brief)]
    if model and model.strip():
        cmd += ["--model", model]

    try:
        out = subprocess.run(cmd, input=message, capture_output=True, text=True,
                             encoding="utf-8", errors="replace",
                             cwd=str(cwd) if cwd else None, timeout=timeout)
    except subprocess.TimeoutExpired:
        raise ClaudeError("claude did not answer within %ds" % timeout)
    finally:
        if brief:
            brief.unlink(missing_ok=True)

    if not (out.stdout or "").strip():
        err = (out.stderr or "").strip()
        raise ClaudeError(err[:600] or
                          "claude exited with %s and said nothing" % out.returncode)

    try:
        v = json.loads(out.stdout)
    except json.JSONDecodeError as e:
        raise ClaudeError("could not read the reply as JSON (%s): %s"
                          % (e, out.stdout[:300]))

    # The CLI's own verdict: a result can arrive with a non-zero exit and
    # still carry the explanation.
    if v.get("is_error"):
        raise ClaudeError(str(v.get("result") or "claude reported an error with no message"))

    usage = v.get("usage") or {}
    return {
        "text": v.get("result") or "",
        "session_id": v.get("session_id"),
        "input_tokens": _fresh_input(usage),
        "cached_tokens": _cached_input(usage),
        "output_tokens": int(usage.get("output_tokens") or 0),
        "cost_usd": v.get("total_cost_usd"),
        "model": next(iter(v.get("modelUsage") or {}), None),
    }


MEDIA = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif"}


def look(message: str, images: list, system: str | None = None, model: str | None = None,
         cwd=None, timeout: int = 900, system_local: str | None = None) -> dict:
    """One turn that shows the model pictures: a rendered frame to judge, a scene to check.

    The images go in the message itself as content blocks (`--input-format stream-json`), not as
    paths to open: every tool stays off here as in `complete`. Returns what `complete` returns.
    A model named `local` gets the images through Ollama: Qwen3.5 reads them.
    """
    import base64
    import local_llm
    asked, model = model, stand_in(model)
    if local_llm.is_local(model):
        try:
            r = local_llm.complete(message, system_local if system_local is not None else system, model, timeout, images=list(images))
        except local_llm.LocalError as e:
            raise ClaudeError(str(e)) from e
        return _stood_in(r, asked, model)
    exe = find_claude()
    if not exe:
        raise ClaudeError("the `claude` CLI is not on PATH")
    blocks = []
    for im in images:
        path = Path(im)
        kind = MEDIA.get(path.suffix.lower())
        if not kind:
            raise ClaudeError("not an image this can show: %s" % path.name)
        blocks.append({"type": "image", "source": {"type": "base64", "media_type": kind,
                                                   "data": base64.b64encode(path.read_bytes()).decode("ascii")}})
    blocks.append({"type": "text", "text": message})
    line = json.dumps({"type": "user", "message": {"role": "user", "content": blocks}})

    brief = None
    if system and system.strip():
        fd, bpath = tempfile.mkstemp(prefix="ke-brief-", suffix=".md")
        os.close(fd)
        brief = Path(bpath)
        brief.write_text(system, encoding="utf-8")
    cmd = [exe, "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
           "--disallowed-tools", DISALLOWED, "--disable-slash-commands"]
    if brief:
        cmd += ["--system-prompt-file", str(brief)]
    if model and model.strip():
        cmd += ["--model", model]
    try:
        out = subprocess.run(cmd, input=line + "\n", capture_output=True, text=True, encoding="utf-8",
                             errors="replace", cwd=str(cwd) if cwd else None, timeout=timeout)
    except subprocess.TimeoutExpired:
        raise ClaudeError("claude did not answer within %ds" % timeout)
    finally:
        if brief:
            brief.unlink(missing_ok=True)
    # The last event is the result, as `--output-format json` would give it alone.
    result = None
    for raw in (out.stdout or "").splitlines():
        try:
            ev = json.loads(raw)
        except json.JSONDecodeError:
            continue
        if ev.get("type") == "result":
            result = ev
    if result is None:
        raise ClaudeError((out.stderr or "").strip()[:600] or "claude gave no result for the images")
    if result.get("is_error"):
        raise ClaudeError(str(result.get("result") or "claude reported an error with no message"))
    usage = result.get("usage") or {}
    return {
        "text": result.get("result") or "",
        "session_id": result.get("session_id"),
        "input_tokens": _fresh_input(usage),
        "cached_tokens": _cached_input(usage),
        "output_tokens": int(usage.get("output_tokens") or 0),
        "cost_usd": result.get("total_cost_usd"),
        "model": next(iter(result.get("modelUsage") or {}), None),
    }


def main() -> None:
    import argparse
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--status", action="store_true", help="is the CLI here?")
    ap.add_argument("--ask", help="one message, for a smoke test")
    ap.add_argument("--model", default="local")
    args = ap.parse_args()

    if args.status or not args.ask:
        print(json.dumps(status(), indent=1))
        return
    r = complete(args.ask, model=args.model)
    print(r["text"])
    print("\n-- %s | %d fresh + %d cached in, %d out | $%s"
          % (r["model"], r["input_tokens"], r["cached_tokens"],
             r["output_tokens"], r["cost_usd"]))


if __name__ == "__main__":
    main()
