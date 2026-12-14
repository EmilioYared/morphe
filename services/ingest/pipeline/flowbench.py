"""The flow benchmark (blocks, step 4): two flows over the same frozen units, measured at every
connector, and where their outputs part.

    flowbench.py freeze <set> <source> <unit>...        # a set: those units, their source frozen
    flowbench.py run <set> <flowA> <flowB> [--blocks segment,tutor] [--no-judge]
    flowbench.py show <run>
    flowbench.py list                                  # JSON: the sets, and every run's summary

**Frozen.** A set copies the source's own material (its text, partition, registration,
transcripts, captions) into `sandbox/flowsets/<set>/`, never what stages derived from it, so a flow
starts from the same place every time and the learner's state is never touched.

**Isolated.** Each flow runs in a root of its own under `.cache/flowbench/<run>/<flow>/`: a copy
of the pipeline and the tutor's config, the figure check, and the frozen source. `flow.py run`
goes through the chosen blocks there exactly as it would here. Outputs a block has already made
with the same code and inputs come from the shared block cache.

**Measured.** At every connector each flow gave: segments (how many, where they cut), ideas (how
many), and the tutor's opening, scored by the Sandbox's tutor task: the sitting's own checks, the
figures, and a judge (Claude Sonnet unless `KE_SANDBOX_JUDGE` names another; about ten cents an
opening). Cost and time per block. The report says, unit by unit, the first block whose output
differs between the flows, and what each measure downstream did. Runs go to
`sandbox/runs/flows/<run>.json` (git-ignored).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
from datetime import datetime
from pathlib import Path

import blocks
from common import ROOT

HERE = Path(__file__).resolve().parent
INGEST = HERE.parent
SETS = INGEST / "sandbox" / "flowsets"
RUNS = INGEST / "sandbox" / "runs" / "flows"
WORK = INGEST / ".cache" / "flowbench"
#: What stages derive from a source: never frozen, so every flow makes its own.
DERIVED = {"segments", "plans", "story", "sittings", "frontier", "chats", "asks", "maps", "embeddings", "_reset",
           "bench", "rederivings", "codegraph.json", "practice.json", "decisions.json", "survey.json", "vectors.json"}


# ------------------------------------------------------------------ freezing

def freeze(name: str, source: str, unit_ids: list[str]) -> dict:
    srcs = blocks.sources()
    if source not in srcs:
        raise KeyError("no source %s" % source)
    src = srcs[source]
    body = {u["id"]: u for u in blocks.units(src)}
    missing = [u for u in unit_ids if u not in body]
    if missing:
        raise KeyError("no body unit %s in %s" % (", ".join(missing), source))
    home = src.book_md.parent
    rel = home.relative_to(ROOT).as_posix()
    dst = SETS / name / "source"
    shutil.rmtree(SETS / name, ignore_errors=True)
    for p in home.iterdir():
        if p.name in DERIVED or p.name.endswith((".draft.txt", ".lock")):
            continue
        if p.is_dir():
            shutil.copytree(p, dst / p.name)
        else:
            dst.mkdir(parents=True, exist_ok=True)
            shutil.copy2(p, dst / p.name)
    doc = {"name": name, "made": datetime.now().isoformat(timespec="seconds"), "source": source, "home": rel,
           "book_md": src.book_md.name,
           "units": [{"id": u, "title": body[u].get("title", ""),
                      "text_sha256": hashlib.sha256(blocks.unit_text(src, body[u]).encode("utf-8")).hexdigest()} for u in unit_ids]}
    (SETS / name / "set.json").write_text(json.dumps(doc, indent=1, ensure_ascii=False), encoding="utf-8")
    return doc


def read_set(name: str) -> dict:
    p = SETS / name / "set.json"
    if not p.is_file():
        raise FileNotFoundError("no flow set %s" % name)
    return json.loads(p.read_text(encoding="utf-8"))


# ------------------------------------------------------------------ an isolated root

def make_root(root: Path, fs: dict) -> Path:
    """A root of its own for one flow: the pipeline, the config, the figure check, the frozen source."""
    if root.exists():
        shutil.rmtree(root)
    ign = shutil.ignore_patterns("__pycache__", "*.pyc")
    shutil.copytree(HERE, root / "services" / "ingest" / "pipeline", ignore=ign)
    shutil.copytree(ROOT / "packages" / "tutor" / "config", root / "packages" / "tutor" / "config", ignore=ign)
    if (ROOT / "knowledge" / "seen").is_dir():
        shutil.copytree(ROOT / "knowledge" / "seen", root / "knowledge" / "seen")
    web = ROOT / "apps" / "web"
    if (web / "scripts" / "vizcheck.ts").is_file():
        (root / "apps" / "web" / "scripts").mkdir(parents=True)
        shutil.copy2(web / "scripts" / "vizcheck.ts", root / "apps" / "web" / "scripts" / "vizcheck.ts")
        shutil.copytree(web / "src" / "lib" / "viz", root / "apps" / "web" / "src" / "lib" / "viz")
    shutil.copytree(SETS / fs["name"] / "source", root / fs["home"])
    return root


def _python() -> str:
    for p in (INGEST / ".venv" / "Scripts" / "python.exe", INGEST / ".venv" / "bin" / "python"):
        if p.is_file():
            return str(p)
    return sys.executable


# ------------------------------------------------------------------ measuring, inside a root

def measure(source: str, unit_id: str, judge: bool) -> dict:
    """What a flow gave for one unit, read in the root this module runs in."""
    srcs = blocks.sources()
    src = srcs[source]
    unit = next(u for u in blocks.units(src) if u["id"] == unit_id)
    out: dict = {}
    seg = blocks.CONNECTORS["segments"].where(src, unit_id)
    if seg:
        d = json.loads(seg[0].read_text(encoding="utf-8"))
        out["segments"] = {"n": len(d.get("segments") or []), "cuts": [b["after_sentence"] for b in d.get("boundaries") or []],
                           "sentences": d.get("sentences"), "model": d.get("model"), "cost_usd": d.get("cost_usd") or 0,
                           "problems": blocks.check_segments(seg, src, unit)}
    ideas = blocks.CONNECTORS["ideas"].where(src, unit_id)
    if ideas:
        d = json.loads(ideas[0].read_text(encoding="utf-8"))
        out["ideas"] = {"n": len(d.get("ideas") or []), "titles": [i.get("title") for i in d.get("ideas") or []],
                        "cost_usd": d.get("cost_usd") or 0}
    sit = blocks.CONNECTORS["sitting"].where(src, unit_id)
    if sit:
        d = json.loads(sit[0].read_text(encoding="utf-8"))
        first = next((t for t in d.get("turns") or [] if t.get("role") == "tutor"), None)
        text = (first or {}).get("text")
        out["tutor"] = {"model": (first or {}).get("model"), "cost_usd": (first or {}).get("cost_usd") or 0,
                        "words": len((text or "").split()), "text_sha256": hashlib.sha256((text or "").encode("utf-8")).hexdigest()}
        if judge and text:
            import teach
            from sandbox_tasks import tutor as T
            r = teach.prompt(src.book_md, unit_id)
            item = {"id": "%s/%s" % (source, unit_id), "book": source, "unit": unit_id, "plan": r["plan"], "lesson": r["lesson"], "key": None}
            sc = T.score(item, text)
            out["tutor"]["score"] = {k: sc.get(k) for k in ("overall", "judge", "checks", "tools", "direct", "figures", "words")}
            out["tutor"]["verdicts"] = sc.get("verdicts")
            out["tutor"]["judge_cost_usd"] = sc.get("judge_cost_usd") or 0
            out["tutor"]["judge_error"] = sc.get("judge_error")
    return out


# ------------------------------------------------------------------ running and comparing

def _same(a: dict | None, b: dict | None, block: str) -> bool | None:
    if a is None or b is None:
        return None
    if block == "segment":
        return a.get("cuts") == b.get("cuts")
    if block == "ideas":
        return a.get("titles") == b.get("titles")
    if block == "tutor":
        return a.get("text_sha256") == b.get("text_sha256")
    return None


OUTPUT = {"segment": "segments", "ideas": "ideas", "tutor": "tutor"}


def run(set_name: str, flows: list[str], only: list[str], judge: bool, log=print) -> dict:
    fs = read_set(set_name)
    rid = "%s-%s" % (datetime.now().strftime("%Y%m%d-%H%M%S"), set_name)
    rec = {"id": rid, "set": set_name, "source": fs["source"], "flows": flows, "blocks": only, "judge": judge,
           "started": datetime.now().isoformat(timespec="seconds"), "units": []}
    env = {**os.environ, "KE_BLOCK_CACHE": str(INGEST / ".cache" / "blocks"), "PYTHONIOENCODING": "utf-8"}
    roots = {f: make_root(WORK / rid / f.replace("@", "_"), fs) for f in flows}
    for u in fs["units"]:
        row = {"unit": u["id"], "title": u["title"], "flows": {}}
        for f in flows:
            pipe = roots[f] / "services" / "ingest" / "pipeline"
            log("%s  %s: running %s" % (u["id"], f, ",".join(only)))
            p = subprocess.run([_python(), str(pipe / "flow.py"), "run", f, "--source", fs["source"], "--unit", u["id"],
                                "--only", ",".join(only), "--json"], cwd=pipe, capture_output=True, text=True,
                               encoding="utf-8", errors="replace", env=env)
            try:
                flow_rec = json.loads(p.stdout.strip().splitlines()[-1])
            except (ValueError, IndexError):
                flow_rec = {"error": (p.stderr or p.stdout)[-800:]}
            m = subprocess.run([_python(), str(pipe / "flowbench.py"), "measure", fs["source"], u["id"]] + ([] if judge else ["--no-judge"]),
                               cwd=pipe, capture_output=True, text=True, encoding="utf-8", errors="replace", env=env)
            try:
                got = json.loads(m.stdout.strip().splitlines()[-1])
            except (ValueError, IndexError):
                got = {"error": (m.stderr or m.stdout)[-800:]}
            row["flows"][f] = {"blocks": [{k: b.get(k) for k in ("block", "impl", "outcome", "seconds", "why")} for b in flow_rec.get("blocks") or []],
                               "error": flow_rec.get("error"), "measured": got}
            sc = (got.get("tutor") or {}).get("score") or {}
            log("%s  %s: %s" % (u["id"], f, ", ".join("%s %s" % (b["block"], b["outcome"]) for b in row["flows"][f]["blocks"])
                                 + ("  opening %.2f" % sc["overall"] if sc.get("overall") is not None else "")))
        a, b = (row["flows"][flows[0]]["measured"], row["flows"][flows[1]]["measured"]) if len(flows) == 2 else ({}, {})
        row["first_difference"] = None
        if len(flows) == 2:
            for blk in only:
                key = OUTPUT.get(blk)
                same = _same(a.get(key), b.get(key), blk) if key else None
                if same is False:
                    row["first_difference"] = blk
                    break
        rec["units"].append(row)
    rec["ended"] = datetime.now().isoformat(timespec="seconds")
    rec["summary"] = summarize(rec)
    RUNS.mkdir(parents=True, exist_ok=True)
    (RUNS / ("%s.json" % rid)).write_text(json.dumps(rec, indent=1, ensure_ascii=False), encoding="utf-8")
    return rec


def summarize(rec: dict) -> dict:
    out = {}
    for f in rec["flows"]:
        ms = [u["flows"][f]["measured"] for u in rec["units"]]
        scores = [((m.get("tutor") or {}).get("score") or {}).get("overall") for m in ms]
        scores = [s for s in scores if s is not None]
        cost = sum((m.get("segments") or {}).get("cost_usd", 0) + (m.get("ideas") or {}).get("cost_usd", 0)
                   + (m.get("tutor") or {}).get("cost_usd", 0) + (m.get("tutor") or {}).get("judge_cost_usd", 0) for m in ms)
        out[f] = {"opening": round(sum(scores) / len(scores), 3) if scores else None, "scored": len(scores),
                  "segments": [(m.get("segments") or {}).get("n") for m in ms], "cost_usd": round(cost, 4)}
    return out


def show(rec: dict) -> None:
    print("run %s: set %s, flows %s, blocks %s" % (rec["id"], rec["set"], " vs ".join(rec["flows"]), ",".join(rec["blocks"])))
    for u in rec["units"]:
        print("\n  %s  %s   first difference: %s" % (u["unit"], u["title"][:50], u.get("first_difference") or "none"))
        for f, v in u["flows"].items():
            m = v["measured"]
            seg = m.get("segments") or {}
            tut = m.get("tutor") or {}
            sc = tut.get("score") or {}
            print("    %-18s segments %s cuts %s | opening %s (judge %s, checks %s, tools %s) %s words | $%.4f%s" % (
                f, seg.get("n", "-"), seg.get("cuts", "-"), sc.get("overall", "-"), sc.get("judge", "-"), sc.get("checks", "-"),
                sc.get("tools", "-"), tut.get("words", "-"),
                seg.get("cost_usd", 0) + tut.get("cost_usd", 0) + tut.get("judge_cost_usd", 0),
                ("  ERROR " + (v.get("error") or m.get("error") or "")[:160]) if (v.get("error") or m.get("error")) else ""))
    print("\n  summary:")
    for f, s in rec["summary"].items():
        print("    %-18s opening %s over %d, segments %s, $%.4f" % (f, s["opening"], s["scored"], s["segments"], s["cost_usd"]))


def listing() -> dict:
    sets = []
    for p in sorted(SETS.glob("*/set.json")):
        d = json.loads(p.read_text(encoding="utf-8"))
        sets.append({"name": d["name"], "source": d["source"], "units": [u["id"] for u in d["units"]], "made": d["made"]})
    runs = []
    for p in sorted(RUNS.glob("*.json"), reverse=True):
        d = json.loads(p.read_text(encoding="utf-8"))
        runs.append({"id": d["id"], "set": d["set"], "flows": d["flows"], "blocks": d["blocks"], "started": d["started"],
                     "summary": d.get("summary") or {},
                     "units": [{"unit": u["unit"], "first_difference": u.get("first_difference"),
                                "openings": {f: (((v.get("measured") or {}).get("tutor") or {}).get("score") or {}).get("overall")
                                             for f, v in u["flows"].items()}} for u in d["units"]]})
    return {"sets": sets, "runs": runs}


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    fr = sub.add_parser("freeze")
    fr.add_argument("set")
    fr.add_argument("source")
    fr.add_argument("units", nargs="+")
    r = sub.add_parser("run")
    r.add_argument("set")
    r.add_argument("flows", nargs="+")
    r.add_argument("--blocks", default="segment,tutor")
    r.add_argument("--no-judge", action="store_true")
    sh = sub.add_parser("show")
    sh.add_argument("run")
    sub.add_parser("list")
    me = sub.add_parser("measure")
    me.add_argument("source")
    me.add_argument("unit")
    me.add_argument("--no-judge", action="store_true")
    a = ap.parse_args()
    if a.cmd == "freeze":
        d = freeze(a.set, a.source, a.units)
        print("frozen %s: %s, units %s" % (a.set, d["source"], ", ".join(u["id"] for u in d["units"])))
    elif a.cmd == "run":
        show(run(a.set, a.flows, a.blocks.split(","), not a.no_judge, log=lambda m: print(m, flush=True)))
    elif a.cmd == "list":
        print(json.dumps(listing(), ensure_ascii=False))
    elif a.cmd == "show":
        show(json.loads((RUNS / ("%s.json" % a.run)).read_text(encoding="utf-8")))
    else:
        print(json.dumps(measure(a.source, a.unit, not a.no_judge), ensure_ascii=False))


if __name__ == "__main__":
    main()
