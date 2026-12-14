"""The grounded approach to a repository's plan, without a model: a study's abstractions become the
units in its order, one too long for a sitting is split into parts, every file is placed or
skipped, the study is kept beside the plan for the app, a reviewed sandbox run can be adopted
without asking a model, and it refuses to adopt a run made from different files."""

import json
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "pipeline"))

import codeplan as P  # noqa: E402
import codestudy  # noqa: E402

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


SOURCES = {
    "main.py": "from engine import run\n\ndef main():\n    run([1, 2])\n",
    "engine.py": "from rules import check\n\ndef run(plan):\n    for s in plan:\n        check(s)\n",
    "rules.py": "def check(step):\n    if step < 0:\n        raise ValueError(step)\n",
    "big.py": "x = 1\n" * 900,
    "huge.py": "y = 2\n" * 900,
    "test_rules.py": "from rules import check\n",
}
ORDER = ["main.py", "engine.py", "rules.py", "big.py", "huge.py", "test_rules.py"]
study = {
    "variant": "grounded", "summary": "It runs a plan.",
    "abstractions": [
        {"name": "The runner", "description": "runs the plan", "files": [0, 1]},
        {"name": "The rules", "description": "checks each step", "files": [2]},
        {"name": "The tables", "description": "large data", "files": [3, 4]},
    ],
    "skipped": [{"file": 5, "why": "a test"}],
    "coverage": {}, "relationships": [{"from": 0, "to": 1, "label": "checks with", "grounded": True, "evidence": ["engine.py uses rules.py"]}],
    "order": [0, 1, 2],
    "chapters": [{"abstraction": 0, "name": "The runner", "markdown": "# Chapter 1", "code_blocks": 0, "verbatim": 0},
                 {"abstraction": 2, "name": "The tables", "markdown": "# Chapter 3", "code_blocks": 0, "verbatim": 0}],
    "problems": [], "cost_usd": 1.2,
}


def repo(d: Path) -> Path:
    root = d / "repo"
    root.mkdir()
    for name, text in SOURCES.items():
        (root / name).write_text(text, encoding="utf-8")
    into = d / "state"
    into.mkdir()
    (into / "codebase.json").write_text(json.dumps({"root": str(root), "title": "demo"}), encoding="utf-8")
    graph = {"made": "2026-11-21", "files": [{"path": n, "lines": SOURCES[n].count("\n"), "symbols": [], "precision": "parsed"} for n in ORDER],
             "file_edges": [{"from": "main.py", "to": "engine.py", "names": ["run"]}]}
    (into / "codegraph.json").write_text(json.dumps(graph), encoding="utf-8")
    (into / "survey.json").write_text(json.dumps({"entry_points": ["main.py"]}), encoding="utf-8")
    return into


print("-- the study as a plan")
graph = {"files": [{"path": n, "lines": SOURCES[n].count("\n")} for n in ORDER]}
doc = P.grounded_doc(study, ORDER, graph, ["main.py"])
check("the units follow the study's order", [u["title"] for u in doc["units"]][:2] == ["The runner", "The rules"])
check("an abstraction longer than a sitting is split into parts", [u["title"] for u in doc["units"]][2:] == ["The tables (1 of 2)", "The tables (2 of 2)"], doc["units"])
check("its skipped file is skipped, with its reason", doc["skip"] == [{"file": "test_rules.py", "why": "a test"}], doc["skip"])
check("it starts at the entry point in the first unit", doc["start"]["file"] == "main.py")
benchy = dict(study, abstractions=[dict(study["abstractions"][0], files=[0, 1, 5])] + study["abstractions"][1:], skipped=[])
check("of two entry points, the program before its benchmark or tests",
      P.grounded_doc(benchy, ORDER, {"files": graph["files"], "file_edges": []}, ["test_rules.py", "main.py"])["start"]["file"] == "main.py")
check("and validates as a plan", P.validate(doc, graph) == [], P.validate(doc, graph))
lost = dict(study, abstractions=study["abstractions"][:2], order=[0, 1])
doc2 = P.grounded_doc(lost, ORDER, graph, [])
check("a file placed nowhere is skipped and said", any(s["file"] == "big.py" and "no abstraction" in s["why"] for s in doc2["skip"]) and not P.validate(doc2, graph))

print("\n-- making it, with the study given")
with tempfile.TemporaryDirectory() as d:
    into = repo(Path(d))
    (into / "sittings").mkdir()
    (into / "sittings" / "001-01.json").write_text("{}", encoding="utf-8")
    real = codestudy.run
    codestudy.run = lambda piece, variant, model, log=None: dict(study, variant=variant)
    try:
        plan = P.make_grounded_plan(into, "sonnet")
    finally:
        codestudy.run = real
    check("the plan says how it was made", plan["approach"] == "grounded" and plan["cost_usd"] == 1.2)
    check("four units, numbered as every plan's are", [u["id"] for u in plan["units"]] == ["001-01", "002-01", "003-01", "004-01"])
    part = json.loads((into / "partition.json").read_text(encoding="utf-8"))
    check("the later stages' files are written", (into / "book.md").exists() and len(part["units"]) == 4)
    kept = json.loads((into / "codestudy.json").read_text(encoding="utf-8"))
    check("the study is kept, with paths, not indices", kept["abstractions"][0]["files"] == ["main.py", "engine.py"], kept["abstractions"][0])
    check("each abstraction knows its units", kept["abstractions"][2]["units"] == ["003-01", "004-01"])
    check("each chapter goes with its abstraction's first unit", [c["unit"] for c in kept["chapters"]] == ["001-01", "003-01"])
    check("the old sittings are moved aside, not deleted", plan["cleared"]["sittings_moved_to"] and (into / plan["cleared"]["sittings_moved_to"] / "001-01.json").exists())

print("\n-- adopting a reviewed sandbox run")
with tempfile.TemporaryDirectory() as d:
    into = repo(Path(d))
    sets = Path(P.__file__).resolve().parents[1] / "sandbox" / "sets"
    name = "zz-test-codeplan-adopt"
    sets.mkdir(parents=True, exist_ok=True)
    try:
        (sets / ("%s.json" % name)).write_text(json.dumps({"task": "codestudy", "items": [{"id": "demo", "files": [{"path": n} for n in ORDER]}]}), encoding="utf-8")
        run = Path(d) / "run.json"
        run.write_text(json.dumps({"id": "r1", "set": name, "items": [{"answer": study}]}), encoding="utf-8")
        called = []
        real = codestudy.run
        codestudy.run = lambda *a, **k: called.append(1)
        try:
            plan = P.make_grounded_plan(into, adopt=str(run))
        finally:
            codestudy.run = real
        check("adopted with no model asked", not called and plan["cost_usd"] == 0 and "adopted" in plan["model"], plan["model"])
        (sets / ("%s.json" % name)).write_text(json.dumps({"task": "codestudy", "items": [{"id": "demo", "files": [{"path": "other.py"}]}]}), encoding="utf-8")
        try:
            P.make_grounded_plan(into, adopt=str(run))
            check("a run made from other files is refused", False)
        except ValueError as e:
            check("a run made from other files is refused", "changed" in str(e))
        run.write_text(json.dumps({"id": "r2", "set": name, "items": [{"answer": dict(study, variant="pocketflow")}]}), encoding="utf-8")
        try:
            P.make_grounded_plan(into, adopt=str(run))
            check("a run with no grounded answer is refused", False)
        except ValueError:
            check("a run with no grounded answer is refused", True)
    finally:
        (sets / ("%s.json" % name)).unlink(missing_ok=True)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
