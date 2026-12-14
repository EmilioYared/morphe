"""Every model call has two prompts: one for Claude and one for the local model.

A small model on this machine needs a different prompt to do the same job, and tuning it must
not move what Claude is asked. So every call to `claude_cli.complete` passes `system_local`
beside `system`, and this test reads every pipeline module and fails on a call that does not.
"""
import ast
import sys
from pathlib import Path

PIPE = Path(__file__).resolve().parent.parent / "pipeline"
sys.path.insert(0, str(PIPE))

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok  ", label)
    else:
        fails += 1
        print("  FAIL", label, extra)


def calls(tree):
    """Calls to `complete` or `<x>.complete`, the way every stage reaches a model."""
    for node in ast.walk(tree):
        if isinstance(node, ast.Call):
            f = node.func
            name = f.attr if isinstance(f, ast.Attribute) else f.id if isinstance(f, ast.Name) else None
            if name == "complete":
                yield node


print("-- every model call passes a local prompt")
seen = 0
for path in sorted(PIPE.glob("*.py")):
    if path.name in ("claude_cli.py", "local_llm.py"):
        # The dispatcher itself, and the local backend it hands the chosen prompt to.
        continue
    tree = ast.parse(path.read_text(encoding="utf-8"))
    for c in calls(tree):
        seen += 1
        has = any(k.arg == "system_local" for k in c.keywords)
        check("%s:%d passes system_local" % (path.name, c.lineno), has)
check("the scan found the pipeline's calls", seen >= 15, seen)

print("\n-- the local prompt is the one a local model gets")
import claude_cli  # noqa: E402
import local_llm  # noqa: E402

got = {}


def fake(message, system, model, timeout, on_text=None, system_local=None, schema=None, options=None, local=None):
    got["system"] = system
    return {"text": "", "cost_usd": 0, "model": model}


real = local_llm.complete
local_llm.complete = fake
try:
    claude_cli.complete("hi", system="for claude", system_local="for local", model="local")
    check("a local model is told the local prompt", got.get("system") == "for local", got)
    claude_cli.complete("hi", system="for claude", model="local:qwen3.5:4b-q4_K_M")
    check("and with none given, the one prompt there is", got.get("system") == "for claude", got)
finally:
    local_llm.complete = real

print("\n-- every prompt has a local twin")
import assistant, autoformal, codeplan, librarian, taught, teachable, partmodel  # noqa: E402,E401
pairs = [(m, n) for m, names in [
    (assistant, ["SEARCH_BRIEF", "ANSWER_BRIEF", "QUOTE_BRIEF"]), (autoformal, ["BRIEF", "QUERY_BRIEF"]),
    (codeplan, ["BRIEF"]), (librarian, ["SYSTEM"]), (teachable, ["BRIEF"]),
    (taught, ["EXTRACT", "RECONSIDER", "MATH", "FORM", "LEAN", "AGDA"]),
] for n in names]
for m, n in pairs:
    check("%s.%s has a local twin" % (m.__name__, n), isinstance(getattr(m, n + "_LOCAL", None), str))
import derive, practice, rederive  # noqa: E402,E401
for m, n in [(derive, "brief"), (practice, "pose_brief"), (rederive, "brief")]:
    check("%s.%s() has a local twin" % (m.__name__, n), callable(getattr(m, n + "_local", None)))

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
