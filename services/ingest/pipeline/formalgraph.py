"""The formal graph: what the Lean library proves, and what each piece rests on.

The Lean project in `services/formal/` holds formalizations of what the sources
teach. This stage builds it, has Lean list every declaration, and writes the
result to `services/formal/graph.json` for the app to draw.

**Every edge is Lean's.** A link from one declaration to another means the second
appears in the first's elaborated statement or proof. Nothing is inferred from
names or prose.

**Every node says how far it is proved.** `checked` means Lean accepted it with no
gap anywhere beneath it. `sorry` means its own proof is admitted. `rests` means it
is proved, but on something that is admitted. Definitions are `defined`, unless
they use an admitted result. Whether anything beneath a node is admitted is
Lean's answer, from the axioms it rests on: an admitted proof is `sorryAx`.

A Lean file says which source it formalizes in its first lines:
`-- source: <slug>` and `-- reads: <where in the source>`.

Local and free: no model is called.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
from datetime import date
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
FORMAL = Path(os.environ.get("KE_FORMAL", REPO / "services" / "formal"))
OUT = FORMAL / "graph.json"
ELAN_DEFAULT = Path("D:/lean/elan")

# Lean writes `F.lean:7:2: error: msg`; Lake writes `error: ././F.lean:7:2: msg`. Since Lean 4.2x
# an error may carry its code, `error(lean.unknownIdentifier): msg`, and is still an error.
_ERROR = re.compile(
    r"^(?:error(?:\([\w.]+\))?:\s*)?(?:\./)*(?P<file>[^\s:][^:]*\.lean):(?P<line>\d+):(?P<col>\d+):\s*(?:error(?:\([\w.]+\))?:\s*)?(?P<msg>.*)$")
STANDARD_AXIOMS = {"propext", "Classical.choice", "Quot.sound"}
_STATUS = re.compile(r"^(✖|⚠|✔|info(?:\([\w.]+\))?:|warning(?:\([\w.]+\))?:|error(?:\([\w.]+\))?:|Some required|Build completed|trace:)")


def lake() -> str | None:
    """The `lake` that elan installed: `KE_ELAN_HOME`, then `ELAN_HOME`, then D:, then PATH."""
    for home in (os.environ.get("KE_ELAN_HOME"), os.environ.get("ELAN_HOME"), str(ELAN_DEFAULT)):
        if not home:
            continue
        for exe in ("lake.exe", "lake"):
            p = Path(home) / "bin" / exe
            if p.exists():
                return str(p)
    return shutil.which("lake")


def _env() -> dict[str, str]:
    env = dict(os.environ)
    env.setdefault("ELAN_HOME", os.environ.get("KE_ELAN_HOME") or str(ELAN_DEFAULT))
    return env


def build_errors(output: str) -> list[dict]:
    """Lean's errors from a build log, one per error, with the lines that follow it."""
    errors: list[dict] = []
    open_ = False
    for line in output.splitlines():
        m = _ERROR.match(line.strip())
        is_error = re.match(r"\s*error(?:\([\w.]+\))?:", line) or re.search(r":\d+:\d+:\s*error(?:\([\w.]+\))?:", line)
        if m and is_error:
            errors.append({
                "file": m["file"].replace("\\", "/"),
                "line": int(m["line"]),
                "message": m["msg"],
            })
            open_ = True
        elif m or _STATUS.match(line.strip()) or not line.strip():
            open_ = False
        elif open_ and len(errors[-1]["message"]) < 600:
            errors[-1]["message"] += "\n" + line.strip()
    return errors


def header(text: str) -> dict:
    """A Lean file's `-- source:` and `-- reads:` lines, and its first `# heading`."""
    out: dict = {"source": None, "reads": None, "title": None, "drafted": None}
    for line in text.splitlines()[:12]:
        m = re.match(r"--\s*(source|reads|drafted):\s*(.+)", line.strip())
        if m:
            out[m[1]] = m[2].strip()
    t = re.search(r"/-!\s*\n#\s+(.+)", text)
    if t:
        out["title"] = t[1].strip()
    return out


def module_file(module: str) -> Path:
    return FORMAL / (module.replace(".", "/") + ".lean")


def label_of(doc: str | None) -> str:
    """A docstring's first line, unless that line is already the quote."""
    lines = [x.strip() for x in (doc or "").splitlines() if x.strip()]
    first = lines[0] if lines else ""
    return "" if first.startswith(">") else first


def quote_of(doc: str | None) -> str | None:
    """The sentence a declaration quotes from its source: its docstring's last `>` line."""
    lines = [x.strip() for x in (doc or "").splitlines() if x.strip()]
    return lines[-1][1:].strip() if lines and lines[-1].startswith(">") else None


def assemble(decls: list[dict], texts: dict[str, str]) -> dict:
    """The graph, from Lean's list of declarations and the text of each module.

    What Lean proves: a structure's fields are folded into the structure, a use of a field
    counts as a use of its structure, and status runs downward, so a node rests on an
    admitted result if anything it uses, at any depth, is admitted.
    """
    fields: dict[str, str] = {d["name"]: d["field_of"] for d in decls if d.get("field_of")}
    # What Lean generates for itself (`mk.injEq`, `sizeOf_spec`, ...) has no place in a file.
    nodes = {d["name"]: d for d in decls if not d.get("field_of") and d.get("line")}

    def owner(n: str) -> str:
        return fields.get(n, n)

    edges: set[tuple[str, str]] = set()
    for d in decls:
        a = owner(d["name"])
        if a not in nodes:
            continue
        for u in d.get("uses", []):
            b = owner(u)
            if b in nodes and b != a:
                edges.add((a, b))

    uses: dict[str, set[str]] = {n: set() for n in nodes}
    for a, b in edges:
        uses[a].add(b)
    # Lean's own answer, when it gave one: a node rests on `sorryAx` at some depth.
    # It owns the gap when nothing it uses rests on it too.
    # Any axiom past Lean's standard three is a gap as much as `sorry` is: it is assumed.
    on_sorry = {n for n, d in nodes.items() if set(d.get("axioms", [])) - STANDARD_AXIOMS}
    own_sorry = {n for n, d in nodes.items() if d.get("sorry")}
    own_sorry |= {n for n in on_sorry if not (uses[n] & on_sorry)}
    for f, parent in fields.items():
        d = next(x for x in decls if x["name"] == f)
        if d.get("sorry") and parent in nodes:
            own_sorry.add(parent)

    rests: set[str] = set()

    def reach(n: str, seen: set[str]) -> bool:
        for b in uses[n]:
            if b in seen:
                continue
            seen.add(b)
            if b in own_sorry or reach(b, seen):
                return True
        return False

    for n in nodes:
        if n not in own_sorry and reach(n, {n}):
            rests.add(n)

    # A module that others build on comes before them, as a file is read.
    mod_uses: dict[str, set[str]] = {m: set() for m in {d["module"] for d in decls}}
    for a, b in edges:
        ma, mb = nodes[a]["module"], nodes[b]["module"]
        if ma != mb:
            mod_uses[ma].add(mb)

    def mdepth(m: str, seen: frozenset = frozenset()) -> int:
        return 1 + max((mdepth(x, seen | {m}) for x in mod_uses[m] if x not in seen), default=-1)

    lines_of = {m: t.splitlines() for m, t in texts.items()}
    out_nodes = []
    for n, d in sorted(nodes.items(), key=lambda kv: (mdepth(kv[1]["module"]), kv[1]["module"], kv[1].get("line") or 0)):
        proof_like = d["kind"] in ("theorem",)
        if n in own_sorry:
            status = "sorry"
        elif n in rests:
            status = "rests"
        else:
            status = "checked" if proof_like else "defined"
        lines = lines_of.get(d["module"], [])
        lo, hi = d.get("line"), d.get("endLine")
        src = "\n".join(lines[lo - 1:hi]) if lo and hi else ""
        mathlib = sorted(set(d.get("mathlib", [])) | {
            m for f, p in fields.items() if p == n
            for x in decls if x["name"] == f for m in x.get("mathlib", [])
        })
        # A drafted module's names carry its whole namespace; inside it they need none.
        own = d["module"] + "."
        # Lean broke its lines for the long names; with them gone, the breaks are rejoined.
        trim = ((lambda t: re.sub(r"\n\s+", " ", t.replace(own, "")))
                if d["module"].startswith("Formal.Auto.") else (lambda t: t))
        out_nodes.append({
            "id": n,
            "short": n.removeprefix(own) if n.startswith(own) and own.startswith("Formal.Auto.") else n.removeprefix("Formal."),
            "module": d["module"],
            "kind": d["kind"],
            "status": status,
            "type": trim(d["type"]),
            "hyps": [trim(h) for h in d.get("hyps", [])],
            "goal": trim(d.get("goal", d["type"])),
            "doc": d.get("doc"),
            "line": lo,
            "source": src,
            "fields": [f.rsplit(".", 1)[-1] for f, p in fields.items() if p == n],
            "mathlib": mathlib[:16],
            "layer": "formal",
            "label": label_of(d.get("doc")) or None,
            "quote": quote_of(d.get("doc")),
        })

    modules = []
    for m in sorted(mod_uses, key=lambda m: (mdepth(m), m)):
        h = header(texts.get(m, ""))
        side = module_file(m).with_suffix(".json")
        extra = {}
        if side.exists():
            # A drafted module's sidecar: what it left informal, and how it was made.
            sd = json.loads(side.read_text(encoding="utf8"))
            extra = {"informal": sd.get("informal", []), "model": sd.get("model"),
                     "unit": sd.get("unit"), "rounds": sd.get("rounds")}
        modules.append({"id": m, "file": f"{m.replace('.', '/')}.lean", **h, **extra})

    count = {s: sum(1 for x in out_nodes if x["status"] == s) for s in ("checked", "defined", "sorry", "rests")}
    return {
        "modules": modules,
        "nodes": out_nodes,
        "edges": sorted([a, b] for a, b in edges),
        "summary": {"nodes": len(out_nodes), "edges": len(edges), **count},
    }


def run(timeout: int = 3600) -> dict:
    exe = lake()
    if not exe:
        return {"error": "Lean is not installed. Install elan to D:\\lean\\elan (see services/formal/README.md)."}
    toolchain = (FORMAL / "lean-toolchain").read_text(encoding="utf8").strip()
    b = subprocess.run([exe, "build"], cwd=FORMAL, env=_env(), capture_output=True, text=True,
                       encoding="utf8", errors="replace", timeout=timeout)
    log = b.stdout + b.stderr
    errors = build_errors(log)
    if b.returncode != 0:
        prev = json.loads(OUT.read_text(encoding="utf8")) if OUT.exists() else {}
        graph = {**prev, "built": str(date.today()), "lean": toolchain, "stale": bool(prev),
                 "errors": errors or [{"file": "", "line": 0, "message": log[-1500:]}]}
        OUT.write_text(json.dumps(graph, indent=1), encoding="utf8")
        return graph
    e = subprocess.run([exe, "env", "lean", "--run", "Export.lean"], cwd=FORMAL, env=_env(),
                       capture_output=True, text=True, encoding="utf8", errors="replace", timeout=timeout)
    if e.returncode != 0:
        return {"error": "The export failed:\n" + (e.stderr or e.stdout)[-1500:]}
    decls = json.loads(e.stdout.strip().splitlines()[-1])["decls"]
    texts = {}
    for m in {d["module"] for d in decls}:
        f = module_file(m)
        if f.exists():
            texts[m] = f.read_text(encoding="utf8")
    graph = {"built": str(date.today()), "lean": toolchain, "stale": False, "errors": [],
             **assemble(decls, texts)}
    OUT.write_text(json.dumps(graph, indent=1), encoding="utf8")
    return graph


def main() -> None:
    import argparse
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--json", action="store_true", help="print the summary as JSON")
    ap.parse_args()
    g = run()
    if "error" in g:
        # Said on stdout with a clean exit: the app shows the sentence, not a traceback.
        print(json.dumps({"error": g["error"]}))
        return
    print(json.dumps({"summary": g.get("summary"), "errors": g.get("errors", []), "stale": g.get("stale")}))


if __name__ == "__main__":
    main()
