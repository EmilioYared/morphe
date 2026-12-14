"""The code graph, on a small repository written here.

Each file below holds one case that a naive reader gets wrong. Nothing in it is
run, and one file would do damage if it were.
"""
import json
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "pipeline"))

import codegraph as G  # noqa: E402

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


tmp = Path(tempfile.mkdtemp())
canary = tmp / "EXECUTED"

FILES = {
    "svc/core.py": 'def base(x):\n    return x\n\n\ndef helper(x):\n    return base(x)\n\n\n'
                   'class Engine:\n    def start(self):\n        return self.step()\n\n'
                   '    def step(self):\n        return helper(1)\n',
    "svc/app.py": 'import core\nfrom core import helper as h, Engine\n\n\n'
                  'def run():\n    e = Engine()\n    return h(core.base(2))\n\n\n'
                  'def shadowed(h):\n    return h(1)\n\n\n'
                  'def calls_method(engine):\n    return engine.start()\n\n\nrun()\n',
    "svc/danger.py": 'import pathlib\npathlib.Path(%r).write_text("ran")\n\n\n'
                     'def harmless():\n    return 1\n' % str(canary),
    "svc/broken.py": 'def oops(:\n',
    "svc/loop_a.py": 'import loop_b\n\n\ndef a():\n    return loop_b.b()\n',
    "svc/loop_b.py": 'import loop_a\n\n\ndef b():\n    return loop_a.a()\n',
    "tests/test_core.py": 'from svc.core import base\n\n\ndef test_it():\n    assert base(1)\n',
    "web/lib.ts": '// function fake() {}\nexport function add(a: number) {\n  return a;\n}\n\n'
                  'export const twice = (a: number) => add(add(a));\n\n'
                  'export class Box {\n  size = 1;\n}\n\nconst text = "add(1)";\n',
    "web/page.tsx": 'import { add as plus, Box } from "./lib";\nimport * as L from "./lib";\n\n'
                    'export default function Page() {\n  return plus(1) + L.twice(2);\n}\n\n'
                    'function Comment() {\n  // twice and plus are only mentioned here\n'
                    '  return "plus";\n}\n',
    "scripts/test.ts": 'import { add } from "../web/lib";\nexport const t = add(1);\n',
    "go/main.go": 'package main\n\nfunc main() {}\n',
    "notes.md": "not code",
}
for rel, text in FILES.items():
    f = tmp / rel
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(text, encoding="utf-8")

g = G.build(tmp, sorted(FILES))
nodes = {n["path"]: n for n in g["files"]}
sym = {(e["from"], e["to"]) for e in g["symbol_edges"]}
files = {(e["from"], e["to"]) for e in g["file_edges"]}


def edge(a, b):
    return (a, b) in sym


print("\n-- nothing is executed")
check("a file with side effects is read, not run", not canary.exists())
check("and its functions are still found",
      [s["name"] for s in nodes["svc/danger.py"]["symbols"]] == ["harmless"])

print("\n-- python, inside a file")
names = {s["name"]: s for s in nodes["svc/core.py"]["symbols"]}
check("functions, classes and methods are found",
      set(names) == {"base", "helper", "Engine", "Engine.start", "Engine.step"}, names)
check("with their lines", (names["helper"]["line"], names["helper"]["end_line"]) == (5, 6), names["helper"])
check("a call inside a file is an edge", edge("svc/core.py::helper", "svc/core.py::base"))
check("self.method is followed",
      edge("svc/core.py::Engine.start", "svc/core.py::Engine.step"))
check("a method's calls are its own",
      edge("svc/core.py::Engine.step", "svc/core.py::helper"))

print("\n-- python, across files")
check("a renamed import is followed", edge("svc/app.py::run", "svc/core.py::helper"))
check("module.name is followed", edge("svc/app.py::run", "svc/core.py::base"))
check("a class is reached by its constructor", edge("svc/app.py::run", "svc/core.py::Engine"))
check("a parameter hides an import of the same name",
      not edge("svc/app.py::shadowed", "svc/core.py::helper"))
check("a method on an unknown object is not guessed",
      not any(a == "svc/app.py::calls_method" for a, _ in sym))
check("top-level code is its own node", edge("svc/app.py::<module>", "svc/app.py::run"))
check("the file edge says which names it carries",
      next(e for e in g["file_edges"] if e["from"] == "svc/app.py")["names"]
      == ["Engine", "base", "helper"], g["file_edges"])

print("\n-- what cannot be read")
check("a syntax error is reported, not fatal", "error" in nodes["svc/broken.py"], nodes["svc/broken.py"])
check("and that file claims only its imports", nodes["svc/broken.py"]["precision"] == "files")
check("go is files only", nodes["go/main.go"]["precision"] == "files")

print("\n-- cycles and tests")
check("files importing each other are named as a cycle",
      ["svc/loop_a.py", "svc/loop_b.py"] in g["cycles"], g["cycles"])
check("a cycle runs both ways at function level",
      edge("svc/loop_a.py::a", "svc/loop_b.py::b") and edge("svc/loop_b.py::b", "svc/loop_a.py::a"))
check("tests are not nodes", "tests/test_core.py" not in nodes)
check("a test suite named plainly test.ts is one too", "scripts/test.ts" not in nodes)
check("and are counted", g["summary"]["tests_excluded"] == 2, g["summary"])
check("prose is not a node", "notes.md" not in nodes)

print("\n-- typescript, by pattern")
lib = {s["name"] for s in nodes["web/lib.ts"]["symbols"]}
check("declarations are found", {"add", "twice", "Box"} <= lib, lib)
check("a declaration in a comment is not", "fake" not in lib, lib)
check("it says it is approximate", nodes["web/lib.ts"]["precision"] == "pattern")
check("a call inside a file is an edge", edge("web/lib.ts::twice", "web/lib.ts::add"))
check("a renamed import is followed", edge("web/page.tsx::Page", "web/lib.ts::add"))
check("a namespace import is followed", edge("web/page.tsx::Page", "web/lib.ts::twice"))
check("a name in a comment or string is no reference",
      not any(a == "web/page.tsx::Comment" for a, _ in sym), [x for x in sym if "Comment" in x[0]])
check("the file edge exists", ("web/page.tsx", "web/lib.ts") in files)
check("an import nothing uses keeps its file edge but no symbol edge",
      not any(b == "web/lib.ts::Box" for _, b in sym))

print("\n-- on disk")
out = tmp / "state"
written = G.write(out, tmp)
saved = json.loads((out / "codegraph.json").read_text(encoding="utf-8"))
check("it is saved beside the source's other artefacts", saved["summary"] == written["summary"])
check("with the day it was made", bool(saved["made"]))
check("no commit is claimed where there is no repository", saved["commit"] is None, saved["commit"])

shutil.rmtree(tmp, ignore_errors=True)
print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
