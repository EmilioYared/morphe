"""Flows: which implementation fills each block, run in order, each output checked (blocks, step 2).

    flow.py list                                    # the flows, and the one in use
    flow.py show [<flow>]                           # a flow's blocks, implementations and settings
    flow.py run [<flow>] --source S --unit U [--only b,c] [--until b] [--force] [--dry] [--json]
    flow.py describe [--source S]                   # JSON: blocks, connectors, every flow, the default (and S's)
    flow.py save < {"from": <flow>, "about": ..., "blocks": {...}}   # a new version, never an edit
    flow.py activate <flow>                         # the learner's press: the app's default flow
    flow.py use <flow> --source S                   # the learner's press: a source's own flow
    flow.py exec <block> <book.md> [--unit U] [--impl I] [--set k=v]...   # one block, as a button runs it

**exec** is how the app's buttons run a block: the source's flow decides the implementation and its
settings, and what the button chose (its menu's model, a story's style) is laid over them. The
script's own output goes straight through, so the page reads what it always read; afterwards what
the block gives is checked, and a connector that does not pass makes it fail (exit 3) with why.
Nothing is taken from the cache: a button means run it. The run is recorded like any other.

A flow is `flows/<name>@<version>.json`: the blocks it is made of, each with an implementation and its
settings (a model, a tutor...). A block it does not name is not part of it: a one-shot flow has no
Segment and no Ideas. Each implementation says what it cannot run without (the one-shot tutor the
partition, the ideas tutor the plan of ideas), and a flow is refused when a block of it needs what
no block of it gives. `flows/active.json` names the app's default; a source may be given its own
(`<state>/<source>/flow.json`), and the source's room shows that flow's stages, opening each when
what its implementation takes is there (2026-12-05). A flow is never edited: a change is a new version.

Running a flow on a unit goes through its blocks in order. A block whose outputs already exist and
pass their checks is kept as it is (`--force` runs it anyway). Otherwise what it takes must exist
and pass, then its script runs exactly as the app's button runs it, and what it gives is checked
before anything downstream reads it. A block that fails stops the run. `--dry` prints the commands
and runs nothing. A run's record goes to `services/ingest/.cache/flows/runs/` (git-ignored).

**The cache (step 3).** A block that ran is remembered under a key: the block, its implementation
and settings, the code (every pipeline module and workflow, and the tutor's config: prompts live
in modules imported late, so any change there makes every key new), and the content of every
connector it took or used. Run again with the same key, its output is copied back instead of
computed (`from cache`). Swap one block and only it, and what reads it, run again. Only blocks
whose connectors are all they write are cached. `--no-cache` runs without it. Kept in
`services/ingest/.cache/blocks/` (git-ignored).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

import blocks
from common import ROOT

HERE = Path(__file__).resolve().parent
FLOWS = HERE / "flows"
RUNS = HERE.parent / ".cache" / "flows" / "runs"
#: KE_BLOCK_CACHE shares one cache between roots (the flow benchmark runs each flow in its own).
CACHE = Path(os.environ.get("KE_BLOCK_CACHE") or HERE.parent / ".cache" / "blocks")
CONFIG = ROOT / "packages" / "tutor" / "config"


def _sha_files(paths) -> str:
    h = hashlib.sha256()
    for p in sorted(paths, key=lambda p: p.as_posix()):
        h.update(p.as_posix().encode("utf-8"))
        h.update(p.read_bytes())
    return h.hexdigest()


_CODE: str | None = None


def code_sha() -> str:
    """The code a block's output depends on: every pipeline module and workflow, and the config."""
    global _CODE
    if _CODE is None:
        files = [p for p in HERE.rglob("*.py") if "__pycache__" not in p.parts]
        files += [p for p in (HERE / "workflows").glob("*.json")]
        files += [p for p in CONFIG.rglob("*") if p.is_file()] if CONFIG.is_dir() else []
        _CODE = _sha_files(files)
    return _CODE


def cache_key(b: blocks.Block, settings: dict, src: blocks.Source, unit: dict) -> str:
    """What a block's output is a function of. The partition counts as the unit's own text. A global
    block (the graph) is a function of everything kept, every correspondence run and every decision."""
    h = hashlib.sha256()
    if b.scope == "global":
        h.update(json.dumps({"block": b.name, "settings": settings, "code": code_sha()}, sort_keys=True).encode("utf-8"))
        ins = list(blocks.TAUGHT.glob("*/*.json")) + [blocks.GRAPH / "identity.json", blocks.GRAPH / "compositions.json"]
        ins += [p for p in blocks.DISCOVERIES.glob("*.json") if not p.name.endswith(".input.json")] if blocks.DISCOVERIES.is_dir() else []
        h.update(_sha_files([p for p in ins if p.is_file()]).encode("utf-8"))
        return h.hexdigest()[:24]
    h.update(json.dumps({"block": b.name, "settings": settings, "code": code_sha(), "source": src.slug, "unit": unit["id"]},
                        sort_keys=True).encode("utf-8"))
    im = blocks.impl(b, settings["impl"]) if settings.get("impl") else None
    for name in (blocks.takes(b, im) + blocks.uses(b, im)) if im else (b.takes + b.uses):
        if name == "partition":
            h.update(blocks.unit_text(src, unit).encode("utf-8"))
            continue
        paths = blocks.CONNECTORS[name].where(src, unit["id"])
        h.update(("%s:%s" % (name, _sha_files(paths) if paths else "-")).encode("utf-8"))
    return h.hexdigest()[:24]


def _cache_put(key: str, paths: list[Path]) -> None:
    d = CACHE / key
    tmp = CACHE / (key + ".part")
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    files = []
    for k, p in enumerate(paths):
        shutil.copy2(p, tmp / str(k))
        files.append(p.relative_to(ROOT).as_posix() if p.is_relative_to(ROOT) else str(p))
    (tmp / "files.json").write_text(json.dumps(files), encoding="utf-8")
    shutil.rmtree(d, ignore_errors=True)
    tmp.rename(d)


def _cache_get(key: str) -> list[Path] | None:
    """Copy a remembered output back where it lives; the paths restored, or None."""
    d = CACHE / key
    if not (d / "files.json").is_file():
        return None
    out = []
    for k, rel in enumerate(json.loads((d / "files.json").read_text(encoding="utf-8"))):
        dst = ROOT / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(d / str(k), dst)
        out.append(dst)
    return out


def active() -> str:
    """The app's default flow: what a source not given one of its own runs."""
    return json.loads((FLOWS / "active.json").read_text(encoding="utf-8"))["flow"]


def _source_file(slug: str) -> Path:
    return blocks.STATE / slug / "flow.json"


def flow_of(slug: str | None) -> str:
    """The flow a source runs: the one it was given (`use`), else the app's default (2026-12-05: one
    source can be taught one-shot while another goes by its segments)."""
    if slug:
        f = _source_file(slug)
        if f.is_file():
            try:
                fid = json.loads(f.read_text(encoding="utf-8")).get("flow")
                if fid and (FLOWS / ("%s.json" % fid)).is_file():
                    return fid
            except ValueError:
                pass
    return active()


def use(flow_id: str, slug: str) -> None:
    """Give a source a flow of its own: the learner's press in the source's room."""
    load(flow_id)
    f = _source_file(slug)
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps({"flow": flow_id}) + "\n", encoding="utf-8")


def names() -> list[str]:
    return sorted(p.stem for p in FLOWS.glob("*@*.json"))


def load(flow_id: str | None = None) -> dict:
    """A flow, checked: each block it names with an implementation the block has, and everything that
    implementation cannot run without given by an earlier block of the flow or by the source's intake.
    A block a flow does not name is not part of it (a one-shot flow has no Segment and no Ideas)."""
    flow_id = flow_id or active()
    p = FLOWS / ("%s.json" % flow_id)
    if not p.is_file():
        raise FileNotFoundError("no flow %s; the flows are %s" % (flow_id, ", ".join(names())))
    doc = json.loads(p.read_text(encoding="utf-8"))
    problems = []
    named = doc.get("blocks") or {}
    if not named:
        problems.append("the flow names no block")
    given = blocks.intake() | {c for b in blocks.BLOCKS if b.name in named for c in b.gives}
    for b in blocks.BLOCKS:
        if b.name not in named:
            continue
        try:
            im = blocks.impl(b, named[b.name].get("impl", ""))
        except KeyError as e:
            problems.append(str(e).strip("'\""))
            continue
        for c in blocks.takes(b, im):
            if c not in given:
                problems.append("%s (%s) needs %s, which no block of the flow gives" % (b.name, im.id, c))
    for extra in set(named) - {b.name for b in blocks.BLOCKS}:
        problems.append("no block %s" % extra)
    if problems:
        raise ValueError("flow %s: %s" % (flow_id, "; ".join(problems)))
    return {"id": flow_id, **doc}


def describe(source: str | None = None) -> dict:
    """Everything the Flows canvas draws: the blocks in order, their connectors and implementations
    (each with what it takes and uses), every flow with its settings, and the app's default. With a
    source, the flow it runs: the source room shows that flow's stages and opens each when what its
    implementation takes is there."""
    flows = []
    for n in names():
        try:
            f = load(n)
            flows.append({"id": n, "about": f.get("about", ""), "blocks": f["blocks"], "ok": True})
        except (ValueError, OSError) as e:
            flows.append({"id": n, "about": "", "blocks": {}, "ok": False, "problem": str(e)})
    return {
        "active": active(),
        **({"source": {"slug": source, "flow": flow_of(source), "own": _source_file(source).is_file()}} if source else {}),
        "intake": sorted(blocks.intake()),
        "connectors": [{"name": c.name, "about": c.about, "scope": c.scope} for c in blocks.CONNECTORS.values()],
        "blocks": [{"name": b.name, "about": b.about, "takes": list(b.takes), "uses": list(b.uses), "gives": list(b.gives),
                    "script": b.script, "scope": b.scope, "cache": b.cache,
                    "impls": [{"id": i.id, "kind": i.kind, "about": i.about, "measured_by": i.measured_by,
                               "takes": list(blocks.takes(b, i)), "uses": list(blocks.uses(b, i)),
                               "runnable": i.argv is not None, "not_runnable": i.not_runnable} for i in b.impls]}
                   for b in order()],
        "flows": flows,
    }


def save(base: str, blocks_: dict, about: str, name: str | None = None) -> str:
    """A new flow version: `<name>@v<n+1>`, its name the base's unless another is given. Checked as
    any flow is before it is written; an existing version is never written over."""
    stem = (name or base.split("@")[0]).strip().lower()
    if not stem or not all(ch.isalnum() or ch in "-_" for ch in stem):
        raise ValueError("a flow's name is letters, digits, - and _")
    n = 1 + max([int(x.split("@v")[1]) for x in names() if x.split("@")[0] == stem and x.split("@v")[1].isdigit()] or [0])
    fid = "%s@v%d" % (stem, n)
    doc = {"about": about.strip() or "made from %s" % base, "from": base, "blocks": blocks_}
    tmp = FLOWS / ("%s.json.part" % fid)
    tmp.write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    final = FLOWS / ("%s.json" % fid)
    tmp.rename(final)
    try:
        load(fid)
    except ValueError:
        final.unlink()
        raise
    return fid


def activate(flow_id: str) -> None:
    load(flow_id)
    (FLOWS / "active.json").write_text(json.dumps({"flow": flow_id}) + "\n", encoding="utf-8")


def execute(block_name: str, book_md: Path | None, unit_id: str | None, impl_id: str | None = None,
            overrides: dict | None = None, flow_id: str | None = None) -> int:
    """Run one block as a button does; the script's exit code, or 3 when its output fails its check.
    The flow is the source's own (`flow_of`) unless one is named; a block it does not contain is
    refused, unless the button names the implementation itself (a story's style)."""
    b = blocks.block(block_name)
    if b.scope == "unit" and (not unit_id or book_md is None):
        print("flow: %s runs on a unit of a source" % b.name, file=sys.stderr)
        return 2
    src = None
    if book_md is not None:
        book_md = Path(book_md).resolve()
        src = next((s for s in blocks.sources().values() if s.book_md.resolve() == book_md), None) or blocks.Source(
            blocks.book_slug(book_md), book_md)
    flow = load(flow_id or flow_of(src.slug if src else None))
    if b.name not in flow["blocks"] and not impl_id:
        print("flow: %s has no %s block" % (flow["id"], b.name), file=sys.stderr)
        return 2
    settings = {**(flow["blocks"].get(b.name) or {}), **(overrides or {})}
    if impl_id:
        settings["impl"] = impl_id
    im = blocks.impl(b, settings["impl"])
    if im.argv is None:
        print("flow: %s's %s cannot be run: %s" % (b.name, im.id, im.not_runnable), file=sys.stderr)
        return 2
    cmd = [_python(), str(HERE / b.script), *im.argv(src, unit_id or "", settings)]
    started = datetime.now()
    t0 = time.time()
    code = subprocess.run(cmd, cwd=HERE).returncode
    record = {"flow": flow["id"], "exec": b.name, "impl": im.id, "settings": {k: v for k, v in settings.items() if k != "impl"},
              "source": src.slug if src else None, "unit": unit_id, "command": cmd[1:], "exit": code, "seconds": round(time.time() - t0, 1),
              "started": started.isoformat(timespec="seconds")}
    if code == 0:
        unit = next((u for u in blocks.units(src) if u["id"] == unit_id), None) if (unit_id and src) else None
        after = blocks.check_unit(src, unit, list(b.gives)) if (unit or b.scope != "unit") else {}
        bad = ["%s %s" % (n, "not written" if not v["exists"] else "fails: " + "; ".join(v["problems"])) for n, v in after.items()
               if not v["exists"] or v["problems"]]
        record["checked"] = bad or "passes"
        if bad:
            print("flow: %s ran, but %s" % (b.name, "; ".join(bad)), file=sys.stderr)
            code = 3
    RUNS.mkdir(parents=True, exist_ok=True)
    (RUNS / ("%s-exec-%s-%s-%s.json" % (started.strftime("%Y-%m-%dT%H%M%S"), b.name, src.slug if src else "all", unit_id or "all"))).write_text(
        json.dumps(record, indent=1, ensure_ascii=False), encoding="utf-8")
    return code


def order() -> list[blocks.Block]:
    """The blocks so that each comes after every block giving what it takes or uses."""
    givers = {c: b.name for b in blocks.BLOCKS for c in b.gives}
    left = list(blocks.BLOCKS)
    out: list[blocks.Block] = []
    while left:
        ready = [b for b in left if all(givers.get(c) in {x.name for x in out} or givers.get(c) in (None, b.name)
                                        for c in b.takes + b.uses)]
        if not ready:
            raise ValueError("the blocks' connectors go round in a circle: %s" % ", ".join(b.name for b in left))
        out.append(ready[0])
        left.remove(ready[0])
    return out


def _state(src: blocks.Source, unit: dict, names_: tuple[str, ...]) -> dict[str, dict]:
    return blocks.check_unit(src, unit, list(names_))


def _python() -> str:
    for p in (ROOT / "services" / "ingest" / ".venv" / "Scripts" / "python.exe", ROOT / "services" / "ingest" / ".venv" / "bin" / "python"):
        if p.is_file():
            return str(p)
    return sys.executable


def run(flow_id: str | None, source: str, unit_id: str, only: set[str] | None = None, until: str | None = None,
        force: bool = False, dry: bool = False, log=print, cache: bool = True) -> dict:
    srcs = blocks.sources()
    if source not in srcs:
        raise KeyError("no source %s" % source)
    src = srcs[source]
    flow = load(flow_id or flow_of(source))
    unit = next((u for u in blocks.units(src) if u["id"] == unit_id), None)
    if unit is None:
        raise KeyError("no body unit %s in %s" % (unit_id, source))
    record = {"flow": flow["id"], "source": source, "unit": unit_id, "started": datetime.now().isoformat(timespec="seconds"),
              "dry": dry, "blocks": []}
    # In a dry run, what a block would have given counts as there for the blocks after it.
    would: set[str] = set()
    for b in order():
        if (only and b.name not in only) or b.name not in flow["blocks"]:
            continue
        settings = flow["blocks"][b.name]
        im = blocks.impl(b, settings["impl"])
        step = {"block": b.name, "impl": im.id, "settings": {k: v for k, v in settings.items() if k != "impl"}}
        record["blocks"].append(step)
        gives = _state(src, unit, b.gives)
        if not force and all(v["exists"] and not v["problems"] for v in gives.values()):
            step["outcome"] = "kept"
            log("%-10s kept: %s already there and passes" % (b.name, ", ".join(b.gives)))
        else:
            takes = _state(src, unit, blocks.takes(b, im))
            missing = ["%s %s" % (n, "missing" if not v["exists"] else "fails: " + "; ".join(v["problems"])) for n, v in takes.items()
                       if (not v["exists"] or v["problems"]) and n not in would]
            if missing:
                step["outcome"] = "blocked"
                step["why"] = missing
                log("%-10s blocked: %s" % (b.name, "; ".join(missing)))
                break
            if im.argv is None:
                step["outcome"] = "not runnable"
                step["why"] = [im.not_runnable]
                log("%-10s not runnable: %s" % (b.name, im.not_runnable))
                if until == b.name:
                    break
                continue
            cmd = [_python(), str(HERE / b.script), *im.argv(src, unit_id, settings)]
            step["command"] = cmd[1:]
            key = cache_key(b, settings, src, unit) if (cache and b.cache) else None
            restored = _cache_get(key) if (key and not dry) else None
            if restored is not None:
                after = _state(src, unit, b.gives)
                if all(v["exists"] and not v["problems"] for v in after.values()):
                    step["outcome"] = "from cache"
                    step["key"] = key
                    log("%-10s from cache (%s): %s" % (b.name, key[:10], ", ".join(b.gives)))
                    if until == b.name:
                        break
                    continue
            if dry:
                step["outcome"] = "would run"
                would.update(b.gives)
                log("%-10s would run: %s" % (b.name, " ".join(cmd[1:])))
            else:
                log("%-10s running %s %s" % (b.name, im.id, " ".join(cmd[2:])))
                t0 = time.time()
                p = subprocess.run(cmd, cwd=HERE, capture_output=True, text=True, encoding="utf-8", errors="replace")
                step["seconds"] = round(time.time() - t0, 1)
                step["exit"] = p.returncode
                step["tail"] = (p.stdout[-1500:], p.stderr[-1500:])
                after = _state(src, unit, b.gives)
                bad = ["%s %s" % (n, "not written" if not v["exists"] else "fails: " + "; ".join(v["problems"])) for n, v in after.items()
                       if not v["exists"] or v["problems"]]
                if p.returncode != 0 or bad:
                    step["outcome"] = "failed"
                    step["why"] = bad or ["exit %d" % p.returncode]
                    log("%-10s failed: %s" % (b.name, "; ".join(step["why"])))
                    break
                step["outcome"] = "ran"
                if key:
                    _cache_put(key, [p for c in b.gives for p in blocks.CONNECTORS[c].where(src, unit_id)]
                               + (b.also(src, unit_id) if b.also else []))
                    step["key"] = key
                log("%-10s ran in %ss; %s pass" % (b.name, step["seconds"], ", ".join(b.gives)))
        if until == b.name:
            break
    record["ended"] = datetime.now().isoformat(timespec="seconds")
    if not dry:
        RUNS.mkdir(parents=True, exist_ok=True)
        (RUNS / ("%s-%s-%s-%s.json" % (record["started"].replace(":", ""), flow["id"], source, unit_id))).write_text(
            json.dumps(record, indent=1, ensure_ascii=False), encoding="utf-8")
    return record


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list")
    de = sub.add_parser("describe")
    de.add_argument("--source", help="also the flow this source runs")
    sub.add_parser("save")
    ac = sub.add_parser("activate")
    ac.add_argument("flow")
    us = sub.add_parser("use", help="give a source a flow of its own")
    us.add_argument("flow")
    us.add_argument("--source", required=True)
    ex = sub.add_parser("exec")
    ex.add_argument("block")
    ex.add_argument("book", nargs="?", help="a source's book.md (none for the graph, built for everything)")
    ex.add_argument("--unit")
    ex.add_argument("--impl")
    ex.add_argument("--set", action="append", default=[], metavar="KEY=VALUE", help="a setting laid over the flow's (model=haiku, whole=1, seq=2)")
    ex.add_argument("--flow")
    sh = sub.add_parser("show")
    sh.add_argument("flow", nargs="?")
    r = sub.add_parser("run")
    r.add_argument("flow", nargs="?")
    r.add_argument("--source", required=True)
    r.add_argument("--unit", required=True)
    r.add_argument("--only", help="blocks to run, comma-separated")
    r.add_argument("--until", help="stop after this block")
    r.add_argument("--force", action="store_true")
    r.add_argument("--dry", action="store_true")
    r.add_argument("--no-cache", action="store_true")
    r.add_argument("--json", action="store_true")
    a = ap.parse_args()
    if a.cmd == "list":
        act = active()
        for n in names():
            print("%s%s" % (n, "  (in use)" if n == act else ""))
        return
    if a.cmd == "describe":
        print(json.dumps(describe(a.source), ensure_ascii=False))
        return
    if a.cmd == "use":
        use(a.flow, a.source)
        print(json.dumps({"source": a.source, "flow": a.flow}))
        return
    if a.cmd == "save":
        req = json.loads(sys.stdin.read())
        print(json.dumps({"saved": save(req["from"], req["blocks"], req.get("about", ""), req.get("name"))}))
        return
    if a.cmd == "exec":
        over = {}
        for kv in a.set:
            k, _, v = kv.partition("=")
            over[k] = int(v) if v.isdigit() else v
        raise SystemExit(execute(a.block, Path(a.book) if a.book else None, a.unit, a.impl, over, a.flow))
    if a.cmd == "activate":
        activate(a.flow)
        print(json.dumps({"active": a.flow}))
        return
    if a.cmd == "show":
        f = load(a.flow)
        print("%s: %s" % (f["id"], f.get("about", "")))
        for b in order():
            if b.name not in f["blocks"]:
                continue
            s = f["blocks"][b.name]
            print("  %-10s %-15s %s" % (b.name, s["impl"], json.dumps({k: v for k, v in s.items() if k != "impl"})))
        return
    rec = run(a.flow, a.source, a.unit, set(a.only.split(",")) if a.only else None, a.until, a.force, a.dry,
              log=(lambda m: None) if a.json else (lambda m: print(m, flush=True)), cache=not a.no_cache)
    if a.json:
        print(json.dumps(rec, ensure_ascii=False))


if __name__ == "__main__":
    main()
