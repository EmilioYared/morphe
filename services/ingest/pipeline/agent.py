"""An agent: a model with tools, and a harness that checks what it answers (blocks, step 5).

An agent implementation fills a block like any other: it takes the block's connectors and gives
them. What makes it an agent is that between reading and answering it may call tools, each a
function with a declared use, and that its answer passes the block's own check before it counts.

The loop: the model is shown the task and whatever its tools have returned so far, and replies with
one JSON object, either `{"call": [{"tool": ..., "args": {...}}]}` (at most `calls` a round) or
`{"answer": ...}`. A tool's error goes back to it as a result, never raises. An answer is checked;
a refused answer gets one more chance with the problems listed. After `rounds` rounds of calls it
must answer. Every step goes through the caller's `ask`, so a workflow's trace records it.

The graph's agent (graphqa.py) has this shape too, written before this; its versions in use are
never edited, so it keeps its own loop.
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Callable

from common import extract_json


@dataclass(frozen=True)
class Tool:
    name: str
    #: One line the model reads: what it does and its arguments.
    about: str
    fn: Callable[..., dict]


def _results(log: list[dict], limit: int = 6000) -> str:
    if not log:
        return "(nothing yet)"
    parts = [json.dumps(r, ensure_ascii=False) for r in log]
    text = "\n".join(parts)
    return text if len(text) <= limit else "...(earlier results cut)\n" + text[-limit:]


def run(message: str, tools: list[Tool], ask: Callable[[str, str], dict], check: Callable[[object], list[str]],
        rounds: int = 4, calls: int = 3) -> dict:
    """Run the loop. `ask(name, text)` returns the model's reply ({"text"}). Returns the checked
    `answer`, or None with `problems`, and the `steps` taken."""
    by_name = {t.name: t for t in tools}
    log: list[dict] = []
    steps: list[dict] = []
    problems: list[str] = []
    for rnd in range(rounds + 1):
        last = rnd == rounds
        asked = "%s\n\n## What your tools returned\n\n%s\n\n%s" % (
            message, _results(log), "No more tool calls: answer now." if last else "Call tools, or answer.")
        reply = ask("round %d" % (rnd + 1), asked)
        try:
            doc = extract_json(reply.get("text") or "")
        except ValueError as e:
            steps.append({"round": rnd + 1, "unreadable": str(e)[:200]})
            problems = ["the reply was not one JSON object: %s" % e]
            continue
        wanted = doc.get("call") if isinstance(doc, dict) else None
        if wanted and not last:
            wanted = wanted if isinstance(wanted, list) else [wanted]
            made = []
            for c in wanted[:calls]:
                c = c if isinstance(c, dict) else {}
                t = by_name.get(c.get("tool"))
                args = c.get("args") if isinstance(c.get("args"), dict) else {}
                if t is None:
                    out = {"tool": c.get("tool"), "error": "no such tool; the tools are %s" % ", ".join(by_name)}
                else:
                    try:
                        out = {"tool": t.name, "args": args, "result": t.fn(**args)}
                    except Exception as e:  # noqa: BLE001 -- a tool's failure is the model's to read
                        out = {"tool": t.name, "args": args, "error": str(e)[:300]}
                log.append(out)
                made.append({"tool": out["tool"], "args": args, "ok": "error" not in out})
            steps.append({"round": rnd + 1, "calls": made})
            continue
        if not isinstance(doc, dict) or "answer" not in doc:
            problems = ['reply {"answer": ...} or {"call": [...]}']
            steps.append({"round": rnd + 1, "problems": problems})
            continue
        problems = check(doc["answer"])
        steps.append({"round": rnd + 1, "answered": True, "problems": problems})
        if not problems:
            return {"answer": doc["answer"], "problems": [], "steps": steps, "tool_calls": len(log)}
        again = "%s\n\n## What your tools returned\n\n%s\n\n## Your answer was refused\n\n%s\n\nAnswer again, as one JSON object." % (
            message, _results(log), "\n".join("- %s" % p for p in problems))
        reply = ask("answer again", again)
        try:
            doc = extract_json(reply.get("text") or "")
            problems = check(doc.get("answer")) if isinstance(doc, dict) and "answer" in doc else ['reply {"answer": ...}']
        except ValueError as e:
            problems = ["the reply was not one JSON object: %s" % e]
        steps.append({"answered_again": True, "problems": problems})
        if not problems:
            return {"answer": doc["answer"], "problems": [], "steps": steps, "tool_calls": len(log)}
        break
    return {"answer": None, "problems": problems or ["no answer was given"], "steps": steps, "tool_calls": len(log)}
