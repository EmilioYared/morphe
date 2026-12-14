"""The internal import graph: which files a repository is actually built on.

A repository has no reading order. It has a dependency order, and that is
what this recovers -- the files everything leans on (the shared core), the
files that pull everything together (the orchestrators), and the edges
between them. The survey before this was structural: the tree, the
manifests, the names. It could say a repository had 245 source files and
not which three mattered.

**Derived from `structure.py` in EricJujianZou/rederive (MIT), commit
7f43edc.** Its resolution tables, its noise filters and the observation that
tests have to be excluded -- *they import everything, so they crowd out the
real structure* -- are all from there. It is not vendored byte-for-byte
because three of its assumptions do not hold here, each found by running it
and getting an empty graph:

  * **It lists files with `git ls-files`, so it sees only tracked ones.**
    On this repository that is most of the interesting code: `apps/web` is
    entirely untracked and the graph came back empty. The file list is
    passed in here instead, from the survey's own walk, which reads the
    tree and already knows what to skip.

  * **It resolves a JS specifier against its literal text.** Modern
    TypeScript under NodeNext writes `from "./types.js"` for a file named
    `types.ts`, so every such import resolved to nothing. On
    Understand-Anything -- 223 TypeScript files, fully tracked, a published
    repository -- it found *zero* edges for this reason alone.

  * **It roots a Python import at the repository or at `src/`.** A monorepo
    whose services put their own directory on `sys.path` imports flat:
    `teach.py` says `import conceptmap`, and the file is
    `services/ingest/pipeline/conceptmap.py`. Resolution here tries the
    importing file's own directory first, which is what the interpreter
    does.

The fourth case is ours alone: `@/lib/x` path aliases, read from
`tsconfig.json`.
"""

from __future__ import annotations

import json
import os
import re
from collections import Counter, defaultdict
from pathlib import Path

SOURCE_EXT = {".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".py", ".go", ".rs"}
JS_EXT = (".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs")

# A test file names everything it exercises, so a graph including tests ranks
# the test suite as the system's core. Kept out of the edges entirely.
TEST = re.compile(
    r"(^|/)(tests?|__tests__|spec)/|(^|/)test_[^/]*$|[._](test|spec)\.[a-z]+$|_test\.(go|py)$"
    r"|(^|/)(test|tests|spec)\.[a-z]+$")

JS_IMPORT = re.compile(
    r"""(?:import\s[^'"]*?from\s*|import\s*\(?\s*|require\s*\(\s*"""
    r"""|export\s[^'"]*?from\s*)['"]([^'"]+)['"]""")
PY_FROM = re.compile(r"^\s*from\s+(\.*[\w.]*)\s+import\s+([\w*, ()]+)", re.M)
PY_IMPORT = re.compile(r"^\s*import\s+([\w., ]+)", re.M)
GO_BLOCK = re.compile(r"import\s*\(([^)]*)\)", re.S)
GO_ONE = re.compile(r'import\s+(?:\w+\s+)?"([^"]+)"')
RS_MOD = re.compile(r"^\s*(?:pub\s+)?mod\s+(\w+)\s*;", re.M)
RS_USE = re.compile(r"^\s*(?:pub\s+)?use\s+(crate|super|self)::(\w+)", re.M)

#: How much of a file is read looking for imports. They are at the top; a
#: generated bundle that slipped past the skip list is not worth megabytes.
HEAD_BYTES = 400_000


def _read(root: Path, rel: str) -> str:
    try:
        with open(root / rel, encoding="utf-8", errors="replace") as fh:
            return fh.read(HEAD_BYTES)
    except OSError:
        return ""


def ts_aliases(root: Path, files: set) -> list[tuple[str, str]]:
    """`@/*` -> `src/*` style aliases, from every tsconfig in the tree.

    Without these, an aliased import looks like a third-party package and
    the file it names is never joined to its importer. This repository's web
    app imports `@/lib/...` throughout, so the whole app would come back
    with no internal edges at all.
    """
    out: list[tuple[str, str]] = []
    for rel in sorted(f for f in files if os.path.basename(f) == "tsconfig.json"):
        raw = _read(root, rel)
        # tsconfig permits comments and trailing commas, which json refuses.
        raw = re.sub(r"//[^\n]*", "", raw)
        raw = re.sub(r",(\s*[}\]])", r"\1", raw)
        try:
            paths = (json.loads(raw).get("compilerOptions") or {}).get("paths") or {}
        except (ValueError, AttributeError):
            continue
        here = os.path.dirname(rel)
        for pattern, targets in paths.items():
            if not pattern.endswith("*") or not targets:
                continue
            target = str(targets[0])
            if not target.endswith("*"):
                continue
            base = os.path.normpath(os.path.join(here, target[:-1])).replace(os.sep, "/")
            out.append((pattern[:-1], "" if base == "." else base))
    return out


def resolve_js(src: str, spec: str, files: set, aliases) -> str | None:
    """A JS/TS specifier to a file in this repository, or None if external."""
    if spec.startswith("."):
        base = os.path.normpath(os.path.join(os.path.dirname(src), spec))
    else:
        hit = next((a for a in aliases if spec.startswith(a[0])), None)
        if not hit:
            return None
        base = os.path.normpath(os.path.join(hit[1], spec[len(hit[0]):]))
    base = base.replace(os.sep, "/")

    stem, ext = os.path.splitext(base)
    tries = [base]
    # NodeNext writes the *output* extension: `./types.js` is `types.ts` on
    # disk. Without this every modern TypeScript repository resolves to
    # nothing, which is exactly what happened on Understand-Anything.
    if ext in (".js", ".jsx", ".mjs", ".cjs"):
        tries += [stem + e for e in (".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs")]
    tries += [base + e for e in JS_EXT]
    tries += [base + "/index" + e for e in JS_EXT]
    return next((t for t in tries if t in files), None)


def resolve_py(src: str, module: str, names: str, files: set, roots) -> list[str]:
    """A Python import to the files it could name.

    `roots` are the directories an import may be rooted at. The importing
    file's own directory comes first because that is what the interpreter
    does once a service puts itself on `sys.path`, and it is how every
    module in `services/ingest/pipeline` reaches its neighbours.
    """
    if module.startswith("."):
        dots = len(module) - len(module.lstrip("."))
        pkg = os.path.dirname(src)
        for _ in range(dots - 1):
            pkg = os.path.dirname(pkg)
        rest = module.lstrip(".")
        bases = [os.path.join(pkg, *rest.split(".")) if rest else pkg]
    else:
        tail = os.path.join(*module.split("."))
        bases = [os.path.join(r, tail) if r else tail
                 for r in [os.path.dirname(src), *roots]]

    each = [n.strip(" ()").split(" as ")[0].strip() for n in names.split(",")]
    tries: list[str] = []
    for base in bases:
        tries += [base + ".py", base + "/__init__.py"]
        tries += [os.path.join(base, n) + ".py" for n in each if n not in ("", "*")]

    hits = []
    for t in tries:
        t = os.path.normpath(t).replace(os.sep, "/")
        if t in files and t not in hits:
            hits.append(t)
    # `from pkg import mod` points at the module, not at the package's init.
    specific = [h for h in hits if not h.endswith("__init__.py")]
    return specific or hits


def file_edges(root, files: list[str]) -> tuple[dict, Counter]:
    """Every internal import in a repository, and the outside packages it names.

    `files` are repository-relative paths from the survey's own walk, so
    untracked work counts and the skip list has already been applied.
    """
    root = Path(root)
    fileset = set(files)
    sources = [f for f in files if os.path.splitext(f)[1] in SOURCE_EXT]
    graphed = [f for f in sources if not TEST.search(f)]
    aliases = ts_aliases(root, fileset)

    # Where a non-relative Python import may be rooted, beyond the importing
    # file's own directory: the repository, and the `src/` convention.
    py_roots = ["", "src"]

    go_module = ""
    if "go.mod" in fileset:
        m = re.search(r"^module\s+(\S+)", _read(root, "go.mod"), re.M)
        go_module = m.group(1) if m else ""

    edges: dict[str, set] = defaultdict(set)
    external: Counter = Counter()

    for src in graphed:
        text = _read(root, src)
        ext = os.path.splitext(src)[1]
        if ext in JS_EXT:
            for spec in JS_IMPORT.findall(text):
                target = resolve_js(src, spec, fileset, aliases)
                if target and target != src:
                    edges[src].add(target)
                elif not target and not spec.startswith("."):
                    parts = spec.split("/")
                    external["/".join(parts[:2]) if spec.startswith("@") else parts[0]] += 1
        elif ext == ".py":
            for module, names in PY_FROM.findall(text):
                hits = [h for h in resolve_py(src, module, names, fileset, py_roots)
                        if h != src]
                edges[src].update(hits)
                if not hits and not module.startswith("."):
                    external[module.split(".")[0]] += 1
            for group in PY_IMPORT.findall(text):
                for module in group.split(","):
                    module = module.strip().split(" as ")[0].strip()
                    if not module:
                        continue
                    hits = [h for h in resolve_py(src, module, "", fileset, py_roots)
                            if h != src]
                    edges[src].update(hits)
                    if not hits:
                        external[module.split(".")[0]] += 1
        elif ext == ".go" and go_module:
            specs = GO_ONE.findall(text)
            for block in GO_BLOCK.findall(text):
                specs += re.findall(r'"([^"]+)"', block)
            for spec in specs:
                if spec.startswith(go_module):
                    pkg = spec[len(go_module):].strip("/")
                    for f in graphed:
                        if f.endswith(".go") and os.path.dirname(f) == pkg and f != src:
                            edges[src].add(f)
                elif "." in spec.split("/")[0]:
                    external["/".join(spec.split("/")[:3])] += 1
        elif ext == ".rs":
            here = os.path.dirname(src)
            for name in RS_MOD.findall(text):
                for cand in (f"{here}/{name}.rs", f"{here}/{name}/mod.rs"):
                    if cand in fileset and cand != src:
                        edges[src].add(cand)
            for scope, name in RS_USE.findall(text):
                base = here if scope in ("self", "super") else os.path.dirname(src)
                for cand in (f"{base}/{name}.rs", f"{base}/{name}/mod.rs"):
                    if cand in fileset and cand != src:
                        edges[src].add(cand)

    return edges, external


def build(root, files: list[str], top: int = 15) -> dict:
    """The import graph for a repository, in brief, for the survey."""
    root = Path(root)
    fileset = set(files)
    sources = [f for f in files if os.path.splitext(f)[1] in SOURCE_EXT]
    graphed = [f for f in sources if not TEST.search(f)]
    aliases = ts_aliases(root, fileset)
    edges, external = file_edges(root, files)

    imported: Counter = Counter()
    for targets in edges.values():
        for t in targets:
            imported[t] += 1

    def _lines(rel: str) -> int:
        return _read(root, rel).count("\n") + 1

    return {
        "source_files": len(sources),
        "tests_excluded": len(sources) - len(graphed),
        "edge_count": sum(len(t) for t in edges.values()),
        "aliases": [{"prefix": a, "root": b} for a, b in aliases],
        # What everything leans on. A file imported by many is where a change
        # is felt furthest, which is usually where the design lives.
        "core": [{"path": p, "imported_by": n, "lines": _lines(p)}
                 for p, n in imported.most_common(top)],
        # What pulls the system together. A file importing many is a flow.
        "orchestrators": [
            {"path": p, "imports": len(t), "lines": _lines(p)}
            for p, t in sorted(edges.items(), key=lambda kv: -len(kv[1]))[:10]],
        "edges": {p: sorted(t) for p, t in
                  sorted(edges.items(), key=lambda kv: -len(kv[1]))[:40]},
        "external": [{"name": n, "used_by": c} for n, c in external.most_common(15)],
    }
