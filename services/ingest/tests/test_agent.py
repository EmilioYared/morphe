"""The agent harness (agent.py)."""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))

import agent  # noqa: E402

FAILED = 0


def check(name: str, ok: bool, got=None) -> None:
    global FAILED
    print("  %s  %s%s" % ("ok  " if ok else "FAIL", name, "" if ok or got is None else "  got: %r" % (got,)))
    FAILED += not ok


def scripted(*replies):
    asked = []

    def ask(name, text):
        asked.append((name, text))
        r = replies[min(len(asked) - 1, len(replies) - 1)]
        return {"text": r if isinstance(r, str) else json.dumps(r)}

    ask.asked = asked
    return ask


def main() -> None:
    seen = []
    tools = [agent.Tool("echo", '{"x": ...} returns x', lambda x=None: seen.append(x) or {"x": x})]
    ok_check = lambda a: [] if a == 42 else ["not 42"]

    r = agent.run("task", tools, scripted({"call": [{"tool": "echo", "args": {"x": 1}}]}, {"answer": 42}), ok_check)
    check("a tool call, then an answer that passes", r["answer"] == 42 and seen == [1] and r["tool_calls"] == 1, r)

    ask = scripted({"call": [{"tool": "nonesuch"}]}, {"answer": 42})
    r = agent.run("task", tools, ask, ok_check)
    check("an unknown tool comes back as an error result, and the loop goes on",
          r["answer"] == 42 and "no such tool" in ask.asked[1][1], ask.asked[1][1][-200:])

    ask = scripted({"call": [{"tool": "echo", "args": {"y": 2}}]}, {"answer": 42})
    r = agent.run("task", tools, ask, ok_check)
    check("a tool given the wrong arguments fails into a result, not an exception", r["answer"] == 42 and '"error"' in ask.asked[1][1])

    ask = scripted({"answer": 7}, {"answer": 42})
    r = agent.run("task", tools, ask, ok_check)
    check("a refused answer gets one more chance with the problems", r["answer"] == 42 and "not 42" in ask.asked[1][1])

    ask = scripted({"answer": 7}, {"answer": 8})
    r = agent.run("task", tools, ask, ok_check)
    check("refused twice: no answer, with the problems", r["answer"] is None and r["problems"] == ["not 42"])

    ask = scripted({"call": [{"tool": "echo", "args": {"x": 1}}]})
    r = agent.run("task", tools, ask, ok_check, rounds=2)
    check("after the last round it is told to answer, and no more tools run",
          "answer now" in ask.asked[2][1] and len(seen) == 3 and r["answer"] is None, (len(seen), r))

    ask = scripted({"call": [{"tool": "echo", "args": {"x": k}} for k in range(5)]}, {"answer": 42})
    seen.clear()
    agent.run("task", tools, ask, ok_check, calls=3)
    check("at most `calls` tools a round", seen == [0, 1, 2], seen)

    print("\n%d failed" % FAILED)
    raise SystemExit(1 if FAILED else 0)


if __name__ == "__main__":
    main()
