"""selfgraph: MORPHE's own circuit, with the links no import shows."""
from __future__ import annotations

import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))

import selfgraph  # noqa: E402

FAILED = 0


def check(name: str, ok: bool) -> None:
    global FAILED
    print("  %s  %s" % ("ok  " if ok else "FAIL", name))
    FAILED += not ok


def tiny(root: Path) -> None:
    def put(rel: str, text: str) -> None:
        p = root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8")

    put("apps/web/tsconfig.json", '{"compilerOptions": {"paths": {"@/*": ["./src/*"]}}}')
    put("apps/web/src/lib/sitting.ts", 'import { x } from "@/lib/util";\nexport const go = () => pyJson("sitting.py", [], 1);\n')
    put("apps/web/src/lib/util.ts", "export const x = 1;\n")
    put("apps/web/src/lib/other.ts", 'const s = "not_a_script.py";\n')
    put("services/ingest/pipeline/sitting.py", "import hybrid\n")
    put("services/ingest/pipeline/hybrid.py",
        'import harness\nA = harness.text("tutor", "crux")\nB = harness.text("tutor", name)\nC = harness.text("tutor", "gone")\n')
    put("services/ingest/pipeline/harness.py", "def text(task, name, local=False):\n    return ''\n")
    put("packages/tutor/config/harness/tutor/crux.md", "Find the crux.\n")
    put("packages/tutor/config/harness/tutor/crux.local.md", "Find the crux, small.\n")
    put("packages/tutor/config/harness/tutor/harness.json", "{}")
    put("library/Books/x/book.md", "not code\n")


def main() -> None:
    with tempfile.TemporaryDirectory() as d:
        root = Path(d)
        tiny(root)
        g = selfgraph.build(root)
        edges = {(e["from"], e["to"], e["kind"]) for e in g["edges"]}
        paths = {f["path"]: f for f in g["files"]}

        check("a web file is joined to the pipeline script it runs",
              ("apps/web/src/lib/sitting.ts", "services/ingest/pipeline/sitting.py", "runs") in edges)
        check("a name that is no script is not a link",
              not any(e[0] == "apps/web/src/lib/other.ts" for e in edges))
        check("an aliased import is joined",
              ("apps/web/src/lib/sitting.ts", "apps/web/src/lib/util.ts", "import") in edges)
        check("a Python import is joined",
              ("services/ingest/pipeline/sitting.py", "services/ingest/pipeline/hybrid.py", "import") in edges)
        check("a module reading a prompt is joined to it and its local twin",
              ("services/ingest/pipeline/hybrid.py", "packages/tutor/config/harness/tutor/crux.md", "reads") in edges
              and ("services/ingest/pipeline/hybrid.py", "packages/tutor/config/harness/tutor/crux.local.md", "reads") in edges)
        check("a prompt named by a variable, or missing, is no link",
              sum(1 for e in edges if e[2] == "reads") == 2)
        check("prompt files are nodes of their own kind",
              paths.get("packages/tutor/config/harness/tutor/crux.md", {}).get("kind") == "prompt")
        check("only the app's code and prompts are drawn: no config, no library, no harness index",
              "apps/web/tsconfig.json" not in paths and not any(p.startswith("library/") for p in paths)
              and "packages/tutor/config/harness/tutor/harness.json" not in paths)

    print("\n%d failed" % FAILED)
    raise SystemExit(1 if FAILED else 0)


if __name__ == "__main__":
    main()
