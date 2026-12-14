"""What depends on what in a repository, read from the code itself.

Two levels, because they answer different questions. Files say how the system
is put together. Functions and classes say what a change would actually reach,
inside a file and across files.

**Nothing in the repository is executed.** Python is read with its own parser,
which builds a tree and runs nothing. Everything else is read as text.

**It says how far each file can be trusted.** `parsed` comes from a real parser.
`pattern` comes from regular expressions over top-level declarations, and can
miss or invent a link. `files` means only imports were read, with no functions.
A method called on an object (`engine.run()`) cannot be followed without running
type inference, so it is not drawn. A missing edge means "not found", not "none".

Local and free: no model is called. Tests are left out of the edges, for the
reason `imports.py` gives.
"""
from __future__ import annotations

import ast
import json
import os
import re
import sys
from datetime import date
from pathlib import Path

import imports
from codebase import _git, walk

MODULE = "<module>"
PY_ROOTS = ["", "src"]
JS_EXT = {".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx"}


# ------------------------------------------------------------------ python


def _dotted(node) -> str | None:
    """`a.b.c` as a string, or None if it is rooted in anything but a name."""
    parts = []
    while isinstance(node, ast.Attribute):
        parts.append(node.attr)
        node = node.value
    if not isinstance(node, ast.Name):
        return None
    parts.append(node.id)
    return ".".join(reversed(parts))


def _py_imports(tree, src: str, files: set) -> dict:
    """What each local name refers to: `name -> (file, symbol or None)`."""
    out: dict = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for a in node.names:
                hits = imports.resolve_py(src, a.name, "", files, PY_ROOTS)
                if hits:
                    out[a.asname or a.name] = (hits[0], None)
        elif isinstance(node, ast.ImportFrom):
            module = "." * node.level + (node.module or "")
            for a in node.names:
                if a.name == "*":
                    continue
                hits = imports.resolve_py(src, module, a.name, files, PY_ROOTS)
                if not hits:
                    continue
                # `from pkg import mod` names a file; `from mod import f`, a symbol.
                is_module = Path(hits[0]).stem == a.name
                out[a.asname or a.name] = (hits[0], None if is_module else a.name)
    return out


def _bound_names(node) -> set:
    """Names a function binds for itself, which hide anything of the same name."""
    bound: set = set()
    args = getattr(node, "args", None)
    if isinstance(args, ast.arguments):
        for a in [*args.posonlyargs, *args.args, *args.kwonlyargs, args.vararg, args.kwarg]:
            if a is not None:
                bound.add(a.arg)
    for n in ast.walk(node):
        if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store):
            bound.add(n.id)
        elif isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)) and n is not node:
            bound.add(n.name)
    return bound


def _py_refs(nodes: list, bound: set, own: set, table: dict, owner: str | None) -> set:
    """Everything these nodes refer to: `(None, name)` here, `(file, name)` elsewhere."""
    refs: set = set()
    for root in nodes:
        for n in ast.walk(root):
            if isinstance(n, ast.Attribute):
                full = _dotted(n)
                if not full:
                    continue
                base, _, attr = full.rpartition(".")
                if base in ("self", "cls") and owner and "%s.%s" % (owner, attr) in own:
                    refs.add((None, "%s.%s" % (owner, attr)))
                elif base in table:
                    file, name = table[base]
                    if name is None:
                        refs.add((file, attr))
                    else:
                        refs.add((file, "%s.%s" % (name, attr)))
            elif isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load):
                if n.id in bound:
                    continue
                if n.id in own:
                    refs.add((None, n.id))
                elif n.id in table:
                    refs.add(table[n.id])
    return refs


def read_python(src: str, text: str, files: set) -> dict:
    """One Python file's functions and classes, and what each refers to."""
    try:
        tree = ast.parse(text)
    except (SyntaxError, ValueError) as e:
        return {"precision": "files", "symbols": [], "refs": {}, "error": str(e)[:200]}

    defs = (ast.FunctionDef, ast.AsyncFunctionDef)
    symbols: list[dict] = []
    bodies: list[tuple] = []
    loose: list = []
    for node in tree.body:
        if isinstance(node, defs):
            symbols.append({"name": node.name, "kind": "function"})
            bodies.append((node.name, node, None))
        elif isinstance(node, ast.ClassDef):
            symbols.append({"name": node.name, "kind": "class"})
            rest = [*node.bases, *node.decorator_list]
            for sub in node.body:
                if isinstance(sub, defs):
                    q = "%s.%s" % (node.name, sub.name)
                    symbols.append({"name": q, "kind": "method"})
                    bodies.append((q, sub, node.name))
                else:
                    rest.append(sub)
            bodies.append((node.name, rest, node.name))
        else:
            loose.append(node)
    lines = {s: n for s, n, _ in bodies}
    for s in symbols:
        node = lines[s["name"]]
        if isinstance(node, list):
            node = next(c for c in ast.walk(tree) if isinstance(c, ast.ClassDef)
                        and c.name == s["name"])
        # From its first decorator, which is part of it.
        marks = getattr(node, "decorator_list", None) or [node]
        s["line"], s["end_line"] = min(node.lineno, marks[0].lineno), node.end_lineno

    own = {s["name"] for s in symbols}
    table = _py_imports(tree, src, files)
    refs: dict = {}
    for name, node, owner in bodies:
        nodes = node if isinstance(node, list) else [node]
        bound = set() if isinstance(node, list) else _bound_names(node)
        refs[name] = _py_refs(nodes, bound, own, table, owner)
        refs[name].discard((None, name))
    top = _py_refs(loose, set(), own, table, None)
    if top:
        refs[MODULE] = top
    return {"precision": "parsed", "symbols": symbols, "refs": refs}


# --------------------------------------------------------------- javascript

_MASK = re.compile(r"""/\*.*?\*/|//[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`""", re.S)
_DECL = re.compile(
    r"^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:(?:async\s+)?function\*?\s+([A-Za-z_$][\w$]*)"
    r"|class\s+([A-Za-z_$][\w$]*)"
    r"|(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=)", re.M)
_JS_IMPORT = re.compile(r"""import\s+(?:type\s+)?([^'";]+?)\s+from\s*['"]([^'"]+)['"]""", re.S)
_JS_REQUIRE = re.compile(r"""(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*require\(\s*['"]([^'"]+)['"]\s*\)""")
# After masking, so a specifier is blank: `import { a } from        ;`.
_JS_IMPORT_LINE = re.compile(r"^(?:import|export)\b[^;\n{]*(?:\{[^}]*\})?[^;\n]*\bfrom\b[^\n]*$|^import\s[^\n]*$", re.M)
_WORD = re.compile(r"[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?")


def _blank(m) -> str:
    """A comment or string as spaces, keeping line numbers right."""
    return re.sub(r"[^\n]", " ", m.group(0))


def _js_imports(text: str, src: str, files: set, aliases) -> dict:
    out: dict = {}
    for clause, spec in _JS_IMPORT.findall(text):
        target = imports.resolve_js(src, spec, files, aliases)
        if not target:
            continue
        star = re.search(r"\*\s+as\s+([\w$]+)", clause)
        if star:
            out[star.group(1)] = (target, None)
        named = re.search(r"\{(.*?)\}", clause, re.S)
        if named:
            for part in named.group(1).split(","):
                bits = part.replace("type ", " ").split(" as ")
                name = bits[0].strip()
                if name:
                    out[bits[-1].strip()] = (target, name)
        head = re.sub(r"\{.*?\}", "", clause, flags=re.S).split(",")[0].strip()
        if head and not head.startswith("*"):
            out[head] = (target, None)
    for name, spec in _JS_REQUIRE.findall(text):
        target = imports.resolve_js(src, spec, files, aliases)
        if target:
            out[name] = (target, None)
    return out


def read_js(src: str, text: str, files: set, aliases) -> dict:
    """One JS or TS file's top-level declarations, found by pattern.

    A declaration runs to the next one at the start of a line. That is wrong for
    the odd nested case and right for nearly all code a formatter has touched.
    """
    # Import lines are what the table is read from, not uses of it.
    masked = _JS_IMPORT_LINE.sub(_blank, _MASK.sub(_blank, text))
    table = _js_imports(text, src, files, aliases)
    decls = []
    for m in _DECL.finditer(masked):
        name = m.group(1) or m.group(2) or m.group(3)
        # `const x = require("y")` declares an import, not a function.
        if name not in table and name not in {d["name"] for d in decls}:
            decls.append({"name": name, "kind": "class" if m.group(2) else "function",
                          "start": m.start()})
    own = {d["name"] for d in decls}

    def scan(chunk: str, me: str | None) -> set:
        refs: set = set()
        for word in _WORD.findall(chunk):
            head, _, tail = word.partition(".")
            if head == me:
                continue
            if head in own:
                refs.add((None, head))
            elif head in table:
                file, name = table[head]
                refs.add((file, name or tail or "default"))
        return refs

    refs: dict = {}
    symbols = []
    body_start = decls[0]["start"] if decls else len(masked)
    for i, d in enumerate(decls):
        end = decls[i + 1]["start"] if i + 1 < len(decls) else len(masked)
        chunk = masked[d["start"]:end]
        symbols.append({"name": d["name"], "kind": d["kind"],
                        "line": masked.count("\n", 0, d["start"]) + 1,
                        "end_line": masked[:end].rstrip().count("\n") + 1})
        refs[d["name"]] = scan(chunk, d["name"])
    top = scan(masked[:body_start], None)
    if top:
        refs[MODULE] = top
    return {"precision": "pattern", "symbols": symbols, "refs": refs}


# -------------------------------------------------------------------- graph


def cycles(edges: dict) -> list[list[str]]:
    """Groups of files that depend on each other, by Tarjan's method, without recursion."""
    index: dict = {}
    low: dict = {}
    on: set = set()
    stack: list = []
    found: list = []
    counter = 0
    for start in sorted(edges):
        if start in index:
            continue
        work = [(start, iter(sorted(edges.get(start, ()))))]
        index[start] = low[start] = counter
        counter += 1
        stack.append(start)
        on.add(start)
        while work:
            node, rest = work[-1]
            advanced = False
            for nxt in rest:
                if nxt not in index:
                    index[nxt] = low[nxt] = counter
                    counter += 1
                    stack.append(nxt)
                    on.add(nxt)
                    work.append((nxt, iter(sorted(edges.get(nxt, ())))))
                    advanced = True
                    break
                if nxt in on:
                    low[node] = min(low[node], index[nxt])
            if advanced:
                continue
            work.pop()
            if work:
                low[work[-1][0]] = min(low[work[-1][0]], low[node])
            if low[node] == index[node]:
                group = []
                while True:
                    top = stack.pop()
                    on.discard(top)
                    group.append(top)
                    if top == node:
                        break
                if len(group) > 1:
                    found.append(sorted(group))
    return sorted(found, key=len, reverse=True)


def build(root, files: list[str]) -> dict:
    """The graph for a repository, as data."""
    root = Path(root)
    fileset = set(files)
    source = [f for f in files if os.path.splitext(f)[1] in imports.SOURCE_EXT]
    graphed = [f for f in source if not imports.TEST.search(f)]
    aliases = imports.ts_aliases(root, fileset)
    file_edges, external = imports.file_edges(root, files)

    nodes = []
    symbols: dict = {}
    raw_refs: dict = {}
    for path in graphed:
        text = imports._read(root, path)
        ext = os.path.splitext(path)[1]
        if ext == ".py":
            got = read_python(path, text, fileset)
        elif ext in JS_EXT:
            got = read_js(path, text, fileset, aliases)
        else:
            got = {"precision": "files", "symbols": [], "refs": {}}
        symbols[path] = {s["name"] for s in got["symbols"]}
        raw_refs[path] = got["refs"]
        node = {"path": path, "lines": text.count("\n") + 1, "precision": got["precision"],
                "symbols": got["symbols"]}
        if got.get("error"):
            node["error"] = got["error"]
        nodes.append(node)

    def target(file: str, name: str | None) -> str | None:
        """A referenced name as a symbol, or the class holding it, if it is one."""
        if not name:
            return None
        for candidate in (name, name.split(".")[0]):
            if candidate in symbols.get(file, ()):
                return candidate
        return None

    symbol_edges = set()
    used_names: dict = {}
    for path, refs in raw_refs.items():
        for me, targets in refs.items():
            for file, name in targets:
                other = file or path
                if other not in symbols:
                    continue  # An import of a test file, which is not in the graph.
                sym = target(other, name)
                if file and file != path:
                    file_edges.setdefault(path, set()).add(file)
                    if sym:
                        used_names.setdefault((path, file), set()).add(sym)
                if sym and not (other == path and sym == me):
                    symbol_edges.add(("%s::%s" % (path, me), "%s::%s" % (other, sym)))

    kept = set(graphed)
    edges = {p: {t for t in ts if t in kept and t != p} for p, ts in file_edges.items() if p in kept}
    file_list = [{"from": p, "to": t, "names": sorted(used_names.get((p, t), ()))}
                 for p in sorted(edges) for t in sorted(edges[p])]
    touching = {e["from"] for e in file_list} | {e["to"] for e in file_list}
    return {
        "files": nodes,
        "file_edges": file_list,
        "symbol_edges": [{"from": a, "to": b} for a, b in sorted(symbol_edges)],
        "cycles": cycles(edges),
        "external": [{"name": n, "used_by": c} for n, c in external.most_common(15)],
        "summary": {
            "files": len(nodes),
            "tests_excluded": len(source) - len(graphed),
            "file_edges": len(file_list),
            "symbols": sum(len(n["symbols"]) for n in nodes),
            "symbol_edges": len(symbol_edges),
            "unconnected": len(nodes) - len(touching & kept),
            "by_precision": {p: sum(1 for n in nodes if n["precision"] == p)
                             for p in ("parsed", "pattern", "files")},
        },
    }


def write(into, root) -> dict:
    """Build the graph for this repository and save it beside its other artefacts."""
    root = Path(root)
    graph = build(root, [f["path"] for f in walk(root)])
    graph["made"] = date.today().isoformat()
    graph["commit"] = _git(root, "rev-parse", "--short", "HEAD") or None
    out = Path(into) / "codegraph.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(graph, ensure_ascii=False), encoding="utf-8", newline="")
    return graph


def main() -> None:
    import argparse
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("source", help="a codebase's state folder, holding codebase.json")
    args = ap.parse_args()
    into = Path(args.source)
    try:
        reg = json.loads((into / "codebase.json").read_text(encoding="utf-8"))
        root = Path(reg.get("root") or "")
        if not root.is_dir():
            raise FileNotFoundError(
                "The repository is no longer at %s. Add it again from its new location."
                % reg.get("root"))
        graph = write(into, root)
    except (OSError, ValueError) as e:
        # One line, because the desk shows the last line of stderr.
        print(" ".join(str(e).split()), file=sys.stderr)
        raise SystemExit(1)
    print(json.dumps(graph["summary"]))


if __name__ == "__main__":
    main()
