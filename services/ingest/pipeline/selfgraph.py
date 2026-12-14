"""MORPHE's own circuit: what depends on what in this app, for the machine's Circuit.

`codegraph.build` over the app's code (the web app, the pipeline, intake), with the two links that
cross between languages or into the harness, which no import shows:

- **runs**: a web file naming a pipeline script it starts (`pyJson("sitting.py", ...)`), found as
  a string literal equal to a script's file name;
- **reads**: a pipeline module reading a prompt of the harness, `harness.text("tutor", "crux")`,
  found by Python's parser, to `packages/tutor/config/harness/<task>/<name>.md` and its
  `<name>.local.md` twin when there is one.

Nothing is run, and no model is called. Only files are kept (no functions), each with its kind:
`code` or `prompt`. Prints the graph as JSON: `python selfgraph.py [root]`.
"""
from __future__ import annotations

import ast
import json
import os
import re
import sys
from pathlib import Path

import codegraph
from codebase import walk

CODE = ("apps/web/src/", "services/ingest/pipeline/", "services/ingest/transcribe/")
# Read for its aliases (`@/` is `src/`), never drawn.
CONFIG = ("apps/web/tsconfig.json",)
HARNESS = "packages/tutor/config/harness/"
SCRIPT = re.compile(r"""["'`]([\w.-]+\.py)["'`]""")


def files_of(root: Path) -> tuple[list[str], list[str]]:
    """The app's code (with the config it needs) and the harness's prompt files."""
    every = [f["path"] for f in walk(root)]
    code = [p for p in every if p.startswith(CODE) or p in CONFIG]
    prompts = [p for p in every if p.startswith(HARNESS) and p.endswith(".md")]
    return code, prompts


def runs_edges(root: Path, code: list[str]) -> list[dict]:
    """A web file -> each pipeline script it names."""
    scripts: dict[str, str] = {}
    for p in code:
        if p.endswith(".py") and not p.startswith("apps/"):
            scripts.setdefault(os.path.basename(p), p)
    out = []
    for p in code:
        if not p.startswith("apps/web/src/") or os.path.splitext(p)[1] not in (".ts", ".tsx"):
            continue
        text = (root / p).read_text(encoding="utf-8", errors="replace")
        named = sorted({m.group(1) for m in SCRIPT.finditer(text)} & scripts.keys())
        out += [{"from": p, "to": scripts[n], "kind": "runs", "names": [n]} for n in named]
    return out


def _harness_calls(tree) -> list[tuple[str, str]]:
    """Every `harness.text("<task>", "<name>", ...)` with both names written as strings."""
    out = []
    for node in ast.walk(tree):
        if not (isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)):
            continue
        f = node.func
        if f.attr != "text" or not (isinstance(f.value, ast.Name) and f.value.id == "harness"):
            continue
        args = node.args[:2]
        if len(args) == 2 and all(isinstance(a, ast.Constant) and isinstance(a.value, str) for a in args):
            out.append((args[0].value, args[1].value))
    return out


def reads_edges(root: Path, code: list[str], prompts: list[str]) -> list[dict]:
    """A pipeline module -> each prompt file of the harness it reads."""
    have = set(prompts)
    out = []
    for p in code:
        if not p.endswith(".py") or p.startswith("apps/"):
            continue
        try:
            tree = ast.parse((root / p).read_text(encoding="utf-8", errors="replace"))
        except SyntaxError:
            continue
        seen = set()
        for task, name in _harness_calls(tree):
            for f in ("%s%s/%s.md" % (HARNESS, task, name), "%s%s/%s.local.md" % (HARNESS, task, name)):
                if f in have and f not in seen:
                    seen.add(f)
                    out.append({"from": p, "to": f, "kind": "reads", "names": [name]})
    return out


def build(root) -> dict:
    root = Path(root)
    code, prompts = files_of(root)
    g = codegraph.build(root, code)
    files = [{"path": n["path"], "lines": n["lines"], "precision": n["precision"],
              "symbols": len(n["symbols"]), "kind": "code"} for n in g["files"]]
    for p in prompts:
        text = (root / p).read_text(encoding="utf-8", errors="replace")
        files.append({"path": p, "lines": text.count("\n") + 1, "precision": "files", "symbols": 0,
                      "kind": "prompt"})
    edges = [{**e, "kind": "import"} for e in g["file_edges"]]
    edges += runs_edges(root, code) + reads_edges(root, code, prompts)
    return {"files": files, "edges": edges, "cycles": g["cycles"],
            "summary": {"files": len(files), "prompts": len(prompts), "edges": len(edges),
                        "by_kind": {k: sum(1 for e in edges if e["kind"] == k)
                                    for k in ("import", "runs", "reads")}}}


def main() -> None:
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[3]
    if not root.is_dir():
        print("No such folder: %s" % root, file=sys.stderr)
        raise SystemExit(1)
    print(json.dumps(build(root), ensure_ascii=False))


if __name__ == "__main__":
    main()
