"""The import graph: the cases that returned an empty graph before.

Every case here is one that actually produced *zero edges* when
`structure.py` from rederive was run unchanged, which is how each was
found. They are properties of real repositories rather than of one, and
each is the reason a line exists in `imports.py`:

  * NodeNext TypeScript writes `from "./types.js"` for a file called
    `types.ts`. Understand-Anything is 223 TypeScript files and resolved to
    *nothing* for this reason alone.
  * A path alias (`@/lib/x`) looks like a third-party package unless
    tsconfig is read. This repository's web app imports that way
    throughout, so none of it joined up.
  * A service that puts its own directory on `sys.path` imports flat:
    `import conceptmap`, where the file is
    `services/ingest/pipeline/conceptmap.py`.
  * Tests import everything, so a graph that includes them ranks the test
    suite as the system's core.

The trees here are built in a temp directory rather than committed: the
input is a file list and a root, and a synthetic tree states exactly which
property each case depends on.
"""

import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "pipeline"))

import imports  # noqa: E402

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


def tree(**files) -> tuple:
    """A repository on disk from `path: contents`, and its file list."""
    d = Path(tempfile.mkdtemp())
    for rel, body in files.items():
        p = d / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(body, encoding="utf-8")
    return d, sorted(files)


print("-- TypeScript, where the original found nothing")

# NodeNext: the specifier carries the *output* extension.
root, files = tree(**{
    "src/types.ts": "export type T = 1;\n",
    "src/graph.ts": 'import type { T } from "./types.js";\nexport const g: T = 1;\n',
})
g = imports.build(root, files)
check("a .js specifier resolves to the .ts file on disk",
      g["edges"].get("src/graph.ts") == ["src/types.ts"], g["edges"])

# A path alias, read from tsconfig.
root, files = tree(**{
    "tsconfig.json": '{"compilerOptions":{"paths":{"@/*":["./src/*"]}}}',
    "src/lib/library.ts": "export const findBook = 1;\n",
    "src/app/page.tsx": 'import { findBook } from "@/lib/library";\n',
})
g = imports.build(root, files)
check("an aliased import is internal, not a third-party package",
      g["edges"].get("src/app/page.tsx") == ["src/lib/library.ts"], g["edges"])
check("and the alias is reported so the mapping is inspectable",
      g["aliases"] == [{"prefix": "@/", "root": "src"}], g["aliases"])

# tsconfig is not strict JSON: it permits comments and trailing commas.
root, files = tree(**{
    "tsconfig.json": '{\n // the app root\n "compilerOptions":{"paths":{"@/*":["./src/*"],}},\n}',
    "src/a.ts": "export const a = 1;\n",
    "src/b.ts": 'import { a } from "@/a";\n',
})
g = imports.build(root, files)
check("a tsconfig with comments and trailing commas still parses",
      g["edges"].get("src/b.ts") == ["src/a.ts"], g["aliases"])

print("\n-- Python, where a service is its own root")

root, files = tree(**{
    "services/ingest/pipeline/conceptmap.py": "STATE = 1\n",
    "services/ingest/pipeline/teach.py": "from conceptmap import STATE\n",
    "services/ingest/pipeline/run.py": "import conceptmap\n",
})
g = imports.build(root, files)
check("a flat `from x import y` finds the neighbour, not nothing",
      g["edges"].get("services/ingest/pipeline/teach.py")
      == ["services/ingest/pipeline/conceptmap.py"], g["edges"])
check("and a flat `import x` does too",
      g["edges"].get("services/ingest/pipeline/run.py")
      == ["services/ingest/pipeline/conceptmap.py"], g["edges"])

root, files = tree(**{
    "pkg/__init__.py": "",
    "pkg/inner.py": "VALUE = 1\n",
    "pkg/outer.py": "from .inner import VALUE\n",
})
g = imports.build(root, files)
check("a package-relative import still resolves",
      g["edges"].get("pkg/outer.py") == ["pkg/inner.py"], g["edges"])

print("\n-- what must stay out of the graph")

# Tests name everything they exercise. Counting them makes the test suite
# look like the system's core.
root, files = tree(**{
    "src/core.ts": "export const core = 1;\n",
    "src/app.ts": 'import { core } from "./core.ts";\n',
    "src/__tests__/core.test.ts": 'import { core } from "../core.ts";\n',
})
g = imports.build(root, files)
check("a test is not an edge",
      g["edges"].get("src/__tests__/core.test.ts") is None, g["edges"])
check("so the core is imported once, not twice",
      g["core"][0] == {"path": "src/core.ts", "imported_by": 1, "lines": 2}, g["core"])
check("and the exclusion is counted rather than silent",
      g["tests_excluded"] == 1, g)

# A file importing itself would make every module its own dependency.
root, files = tree(**{"a.py": "import a\n"})
g = imports.build(root, files)
check("a self-import is not an edge", g["edge_count"] == 0, g["edges"])

print("\n-- what the graph is for")

root, files = tree(**{
    "shared.ts": "export const s = 1;\n",
    "one.ts": 'import { s } from "./shared.ts";\n',
    "two.ts": 'import { s } from "./shared.ts";\n',
    "main.ts": 'import "./one.ts";\nimport "./two.ts";\nimport "./shared.ts";\n',
})
g = imports.build(root, files)
check("the most-imported file is named as the shared core",
      g["core"][0]["path"] == "shared.ts" and g["core"][0]["imported_by"] == 3, g["core"])
check("the file importing the most is named as an orchestrator",
      g["orchestrators"][0]["path"] == "main.ts"
      and g["orchestrators"][0]["imports"] == 3, g["orchestrators"])

root, files = tree(**{"a.ts": 'import { x } from "lodash";\nimport { y } from "@scope/pkg";\n'})
g = imports.build(root, files)
check("an unresolved non-relative specifier is an external package",
      {e["name"] for e in g["external"]} == {"lodash", "@scope/pkg"}, g["external"])

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
