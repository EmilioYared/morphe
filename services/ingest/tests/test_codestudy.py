"""Codebase study, without a model: file indices are checked, every file is counted placed or
skipped, a relationship is grounded only when the graph links the two abstractions' files, code is
found in the repository as written or labelled simplified, the order holds every abstraction once,
and the sandbox task scores what code can measure and reads the app's own plan as the baseline."""

import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "pipeline"))

import codestudy as C  # noqa: E402
from sandbox_tasks import codestudy as T  # noqa: E402

ok = 0
fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok  ", label)
    else:
        fails += 1
        print("  FAIL", label, extra)


files = [
    {"path": "main.py", "text": "from engine import run\n\ndef main():\n    run(load())\n"},
    {"path": "engine.py", "text": "from rules import check\n\ndef run(plan):\n    for step in plan:\n        check(step)\n"},
    {"path": "rules.py", "text": "def check(step):\n    if step < 0:\n        raise ValueError(step)\n"},
    {"path": "test_rules.py", "text": "from rules import check\n"},
]
graph = {"file_edges": [{"from": "main.py", "to": "engine.py", "names": ["run"]}, {"from": "engine.py", "to": "rules.py", "names": ["check"]}]}

print("-- abstractions and files")
problems: list = []
abstractions, skipped = C.abstractions_of({"abstractions": [
    {"name": "The runner", "description": "d", "files": ["0 # main.py", 1]},
    {"name": "The rules", "description": "d", "files": [2, 9]},
], "skipped": [{"file": 3, "why": "a test"}]}, files, problems)
check("indices are read, even as '0 # path'", abstractions[0]["files"] == [0, 1])
check("an index past the repository is dropped and said", abstractions[1]["files"] == [2] and any("9" in p for p in problems), problems)
cov = C.coverage(abstractions, skipped, len(files))
check("every file placed or skipped", cov == {"placed": 3, "skipped": 1, "missing": 0, "twice": 0, "share": 1.0}, cov)
check("a file left out is counted", C.coverage(abstractions, [], len(files))["missing"] == 1)

print("\n-- relationships against the graph")
links = C.graph_links(abstractions, files, graph)
check("the graph links the runner to the rules", (0, 1) in links and "engine.py uses rules.py" in links[(0, 1)][0], links)
rels = C.relationships_of({"relationships": [{"from": 0, "to": 1, "label": "checks with"}, {"from": 1, "to": 0, "label": "configures"},
                                             {"from": 0, "to": 7, "label": "x"}]}, abstractions, links, problems)
check("grounded either way the graph runs", rels[0]["grounded"] and rels[1]["grounded"], rels)
check("an abstraction that does not exist is refused", len(rels) == 2)
lonely = C.relationships_of({"relationships": [{"from": 0, "to": 1, "label": "x"}]}, abstractions, {}, [])
check("no link in the graph: asserted", lonely[0]["grounded"] is False and lonely[0]["evidence"] == [])

print("\n-- the order")
p2: list = []
check("duplicates and strangers dropped, the missing added at the end", C.order_of({"order": [1, 1, 5]}, 3, p2) == [1, 0, 2] and p2, p2)

print("\n-- code as written")
md = "Text\n\n`engine.py`\n```python\ndef run(plan):\n    for step in plan:\n```\n\n```python\ndef run(p): pass\n```\n\n```diagram\n{}\n```\n"
check("the repository's code is found, an invented line is not, a diagram is not code", C.verbatim(md, files) == (1, 2))
marked = C.mark_simplified(md, files)
check("only the block not found is labelled simplified", marked.count("Simplified") == 1 and marked.index("Simplified") > marked.index("def run(p)"))

print("\n-- a run of each variant, with the model's replies given")
replies = {
    "abstr": {"abstractions": [{"name": "The runner", "description": "runs", "files": [0, 1]}, {"name": "The rules", "description": "checks", "files": [2]}],
              "skipped": [{"file": 3, "why": "a test"}]},
    "rel": {"summary": "It runs a plan.", "relationships": [{"from": 0, "to": 1, "label": "checks with"}]},
    "order": {"order": [0, 1]},
}
seen = []


def fake(msg, **kw):
    seen.append(dict(kw, msg=msg))
    system = kw.get("system") or ""
    if "core most important abstractions" in system:
        return {"text": json.dumps(replies["abstr"]), "cost_usd": 0.1}
    if "key interactions" in system:
        return {"text": json.dumps(replies["rel"]), "cost_usd": 0.1}
    if "best order" in system:
        return {"text": json.dumps(replies["order"]), "cost_usd": 0.01}
    return {"text": "# Chapter\n\nIntro.\n\n`rules.py`\n```python\ndef check(step):\n    if step < 0:\n```\n", "cost_usd": 0.2}


real = C.claude_cli.complete
C.claude_cli.complete = fake
try:
    g = C.run({"title": "demo", "files": files, "graph": graph}, "grounded", log=lambda s: None)
    pf = C.run({"title": "demo", "files": files, "graph": graph}, "pocketflow", log=lambda s: None)
finally:
    C.claude_cli.complete = real
check("every call passes both briefs", all(k.get("system") and k.get("system_local") for k in seen))
asked = [k["msg"] for k in seen if "key interactions" in (k.get("system") or "")]
check("grounded shows the model the graph; pocketflow does not",
      "THE GRAPH:\n0 -> 1: engine.py uses rules.py" in asked[0] and "THE GRAPH" not in asked[1], asked)
check("a whole answer: summary, abstractions, order, a chapter each", g["summary"] == "It runs a plan." and len(g["chapters"]) == 2 and g["order"] == [0, 1])
check("its relationship is grounded by the graph", g["relationships"][0]["grounded"])
check("its code was found as written", all(c["verbatim"] == c["code_blocks"] == 1 for c in g["chapters"]), g["chapters"])
check("the cost is added up", abs(g["cost_usd"] - 0.61) < 1e-9, g["cost_usd"])
check("pocketflow gets its own chapter brief", pf["variant"] == "pocketflow" and len(pf["chapters"]) == 2)

print("\n-- the sandbox task")
item = {"id": "demo", "title": "demo", "files": files, "graph": graph,
        "plan": {"units": [{"id": "001-01", "title": "Start", "why": "w", "files": ["main.py", "engine.py"]}], "skip": [{"file": "test_rules.py", "why": "test"}]}}
ours = T.from_plan(item)
check("the app's plan read as abstractions, with its skipped files", ours["abstractions"][0]["files"] == [0, 1] and ours["coverage"]["missing"] == 1, ours["coverage"])
sc = T.score(item, g)
check("scored by code: files, links, code", sc["coverage"] == 1.0 and sc["grounded"] == 1.0 and sc["verbatim"] == 1.0 and sc["chapters"] == 2, sc)
check("the baseline has no chapters to score", T.score(item, ours)["verbatim"] == 0.0 and T.score(item, ours)["chapters"] == 0)
check("an empty answer is unusable", T.score(item, None)["usable"] is False)
check("run with ours asks no model", T.run(item, "sonnet", "ours")["cost_usd"] == 0)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
