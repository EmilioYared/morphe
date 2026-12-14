"""The local model's sandbox: run a workflow over frozen pieces of real books, and score it.

    python pipeline/sandbox.py freeze <set> --task segment <book folder>/<unit> ...
    python pipeline/sandbox.py run <set> [--model local] [--workflow v2] [--json]
    python pipeline/sandbox.py list [--json]                 sets, tasks, workflows, runs
    python pipeline/sandbox.py show <run id>

It starts after Convert: what is measured is the model, not the conversion. Each task the local
model does has a module in `sandbox_tasks/` saying how to freeze a piece, run it and score it:
segmentation, partition, tutoring, a taught node's form, and discovering correspondences
(`discover`, on Claude only: blind structures whose partner in another field must be found).

**A set is frozen.** Each piece keeps its own copy of what it was made from (a unit's text, a
chapter's outline, a lesson), taken when the set was made. Re-cutting or re-cleaning a book later
changes nothing here, so a score today and a score next month measure the same thing. A key
already written is kept when a set is frozen again over the same material.

Runs are written to `sandbox/runs/` (git-ignored) with every step's trace. Nothing outside the
sandbox folder is written: no segments, no tutor state, no knowledge base.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import statistics
import sys
import time
from datetime import datetime

import sandbox_tasks
import workflow
from common import ROOT

HOME = ROOT / "services" / "ingest" / "sandbox"
# The frozen sets and the runs, overridable so a candidate change's own copy of the app can be run
# over the same sets into the same runs: `KE_SANDBOX_SETS`, `KE_SANDBOX_RUNS` (the machine's probe).
SETS = Path(os.environ["KE_SANDBOX_SETS"]) if os.environ.get("KE_SANDBOX_SETS") else HOME / "sets"
RUNS = Path(os.environ["KE_SANDBOX_RUNS"]) if os.environ.get("KE_SANDBOX_RUNS") else HOME / "runs"


# ---------------------------------------------------------------------------------- sets

def freeze(name: str, refs: list[str], task: str = "segment") -> dict:
    """Freeze pieces into a set, each `<book folder>/<ref>` as the task reads it."""
    t = sandbox_tasks.get(task)
    path = SETS / ("%s.json" % name)
    old = {}
    if path.exists():
        before = json.loads(path.read_text(encoding="utf-8"))
        if before.get("task", "segment") != task:
            raise SystemExit("%s is a %s set" % (name, before.get("task")))
        old = {i["id"]: i for i in before["items"]}
    items = []
    for ref in refs:
        item = t.freeze(ref, None)
        items.append(t.freeze(ref, old.get(item["id"])) if item["id"] in old else item)
    doc = {"name": name, "task": task, "made": datetime.now().isoformat(timespec="seconds"), "items": items}
    SETS.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(doc, indent=1, ensure_ascii=False), encoding="utf-8", newline="")
    return doc


def load_set(name: str) -> dict:
    return json.loads((SETS / ("%s.json" % name)).read_text(encoding="utf-8"))


# ---------------------------------------------------------------------------------- runs

def summary(task, rows: list[dict]) -> dict:
    """Each measure's mean over the pieces that have it, and the task's own numbers. A run repeated
    (`--repeat`) also has each measure's spread (`<measure>_spread`): the standard deviation of its mean from one
    repetition to the next, what a difference between two runs must beat to be more than noise; and
    the time and cost of one piece, so a better version that is twice as slow shows as a trade."""
    out = {"items": len(rows), "usable": sum(1 for r in rows if r["score"].get("usable"))}
    for m in task.METRICS:
        vals = [r["score"][m["key"]] for r in rows if m["key"] in r["score"]]
        out[m["key"]] = round(statistics.mean(vals), 3) if vals else None
    out.update(seconds=round(sum(r["ms"] for r in rows) / 1000),
               cost_usd=round(sum(r.get("cost_usd") or 0 for r in rows), 4))
    if rows:
        out.update(seconds_a_piece=round(sum(r["ms"] for r in rows) / 1000 / len(rows), 1),
                   cost_a_piece=round(sum(r.get("cost_usd") or 0 for r in rows) / len(rows), 4))
    reps = sorted({r.get("rep", 1) for r in rows})
    if len(reps) > 1:
        out["repeat"] = len(reps)
        for m in task.METRICS:
            means = [statistics.mean(v) for v in ([r["score"][m["key"]] for r in rows if r.get("rep", 1) == k and m["key"] in r["score"]]
                                                  for k in reps) if v]
            if len(means) > 1:
                # Flat, beside the measure (`coverage_spread`), so every value of a summary is a number.
                out["%s_spread" % m["key"]] = round(statistics.stdev(means), 3)
    out.update(task.summarize(rows))
    return out


def compare(run_a: str, run_b: str) -> list[dict]:
    """Two runs measure by measure: each mean, the difference, and whether it is more than the noise.
    The noise is the two runs' spreads added; a run not repeated has none, so its difference is
    reported but never called."""
    a, b = (json.loads((RUNS / ("%s.json" % r)).read_text(encoding="utf-8")) for r in (run_a, run_b))
    task = sandbox_tasks.get(a.get("task", "segment"))
    out = []
    for m in task.METRICS:
        x, y = a["summary"].get(m["key"]), b["summary"].get(m["key"])
        if x is None or y is None:
            continue
        sa, sb = a["summary"].get("%s_spread" % m["key"]), b["summary"].get("%s_spread" % m["key"])
        noise = (sa + sb) if sa is not None and sb is not None else None
        diff = round(y - x, 3)
        verdict = ("not repeated: run both with --repeat to call it" if noise is None
                   else "within the noise" if abs(diff) <= noise else "B is better" if diff > 0 else "A is better")
        out.append({"key": m["key"], "label": m["label"], "a": x, "b": y, "diff": diff, "noise": noise, "verdict": verdict})
    return out


def agreement() -> dict:
    """How often the judge's measures prefer the run you voted for in Taste, a blind A/B of tutoring
    runs: for each measure, the votes where its scores of the two pieces differ, and of those the share
    where the higher one is yours. A measure that agrees with you less than half the time is not
    measuring what you value. An even vote, or a tie on the measure, is left out."""
    votes_dir = RUNS / "votes"
    per: dict[str, list[int]] = {}
    n_votes = 0
    for f in sorted(votes_dir.glob("*.json")) if votes_dir.exists() else []:
        d = json.loads(f.read_text(encoding="utf-8"))
        try:
            ra, rb = (json.loads((RUNS / ("%s.json" % r)).read_text(encoding="utf-8")) for r in (d["a"], d["b"]))
        except (OSError, KeyError, ValueError):
            continue
        task = sandbox_tasks.get(ra.get("task", "tutor"))
        sa = {i["id"]: i.get("score") or {} for i in ra.get("items") or []}
        sb = {i["id"]: i.get("score") or {} for i in rb.get("items") or []}
        for v in d.get("votes") or []:
            if v.get("choice") not in ("a", "b") or v.get("piece") not in sa or v.get("piece") not in sb:
                continue
            n_votes += 1
            for m in task.METRICS:
                x, y = sa[v["piece"]].get(m["key"]), sb[v["piece"]].get(m["key"])
                if not isinstance(x, (int, float)) or not isinstance(y, (int, float)) or x == y:
                    continue
                per.setdefault(m["label"], []).append(int((y > x) == (v["choice"] == "b")))
    return {"votes": n_votes, "measures": {k: {"agree": sum(v), "of": len(v), "share": round(sum(v) / len(v), 2)}
                                           for k, v in per.items()}}


def run(set_name: str, model: str = "local", version: str | None = None, log=print, repeat: int = 1) -> dict:
    """Run a model over a set, through a workflow for the local model, and score every piece; with
    `repeat`, every piece that many times, so the run knows how much its measures move by chance."""
    import local_llm
    s = load_set(set_name)
    name = s.get("task", "segment")
    task = sandbox_tasks.get(name)
    local = local_llm.is_local(model)
    # A run where the model could not be reached measures nothing, and would sit in the history
    # scoring zero, so it is not started.
    if local and not workflow.versions(name):
        raise SystemExit("%s has no local-model workflow yet: run it on Claude" % name)
    if local and (why := local_llm.ready(model=model)):
        raise SystemExit(why)
    # A task may name variants a run on Claude chooses between (`VARIANTS`, the first the default);
    # the local model's versions are its workflows.
    # A task with no variants whose versions are workflows (the tutor's) runs a named one on Claude
    # too; before, the name was dropped on Claude and every run was the default.
    variants = getattr(task, "VARIANTS", None)
    if not local and version and variants and version not in variants:
        raise SystemExit("%s has no variant %s (there are %s)" % (name, version, ", ".join(variants)))
    if not local and version and not variants and version not in workflow.versions(name):
        raise SystemExit("%s has no workflow %s (there are %s)" % (name, version, ", ".join(workflow.versions(name)) or "none"))
    if local:
        chosen = version
        flow = "%s@%s" % (name, version or workflow.active(name))
    elif variants:
        chosen = version or variants[0]
        flow = "%s@%s" % (name, chosen)
    else:
        chosen = version
        flow = "%s@%s" % (name, version) if version else None
    started = datetime.now()
    rows = []
    for rep, k, item in ((r, k, item) for r in range(1, max(1, repeat) + 1) for k, item in enumerate(s["items"], 1)):
        t0 = time.time()
        try:
            a = task.run(item, model, chosen)
        except Exception as e:  # noqa: BLE001 -- a piece that fails is scored as unusable
            a = {"answer": None, "problems": [str(e)[:500]], "cost_usd": 0, "trace": None}
        ms = int((time.time() - t0) * 1000)
        sc = task.score(item, a["answer"])
        # The score may have spent something of its own (a judge), counted with the piece.
        cost = (a.get("cost_usd") or 0) + (sc.get("judge_cost_usd") or 0)
        rows.append({"id": item["id"], "title": item["title"], "answer": a["answer"], "problems": a["problems"],
                     "ms": ms, "cost_usd": cost, "score": sc, "trace": a.get("trace"), **(a.get("row") or {}),
                     **({"rep": rep} if repeat > 1 else {})})
        log("[%s%d/%d] %-60s %s, %.0fs" % ("%d." % rep if repeat > 1 else "", k, len(s["items"]), item["id"][:60],
                                         task.line(item, a["answer"], sc) if sc.get("usable")
                                         else "unusable: %s" % "; ".join(a["problems"])[:120], ms / 1000))
    # A run of a candidate change (its prompts read from KE_HARNESS) names the change it measured.
    candidate = os.environ.get("KE_CANDIDATE") if os.environ.get("KE_HARNESS") else None
    rid = "%s-%s-%s%s" % (started.strftime("%Y%m%d-%H%M%S"), set_name, (flow or model).replace("@", "-").replace(":", "-"),
                          "-%s" % candidate if candidate else "")
    out = {"id": rid, "set": set_name, "task": name, "model": model, "workflow": flow,
           "started": started.isoformat(timespec="seconds"), "summary": summary(task, rows), "items": rows}
    if candidate:
        out["candidate"] = candidate
    if name == "segment":
        out["tolerance"] = task.TOLERANCE
    RUNS.mkdir(parents=True, exist_ok=True)
    (RUNS / ("%s.json" % rid)).write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8", newline="")
    return out


def rescore(run_id: str) -> dict:
    """Score a run's answers again against its set's keys as they are now, asking no model.

    For a key improved after a run. Tutoring's score asks its judge again, which costs, so it is
    refused here; run the set again instead.
    """
    path = RUNS / ("%s.json" % run_id)
    d = json.loads(path.read_text(encoding="utf-8"))
    name = d.get("task", "segment")
    if name == "tutor":
        raise SystemExit("a tutoring score asks its judge again: run the set instead")
    task = sandbox_tasks.get(name)
    items = {i["id"]: i for i in load_set(d["set"])["items"]}
    for row in d["items"]:
        if row["id"] in items:
            answer = row.get("answer", row.get("cuts"))
            row["score"] = task.score(items[row["id"]], answer)
    d["summary"] = summary(task, d["items"])
    d["rescored"] = datetime.now().isoformat(timespec="seconds")
    path.write_text(json.dumps(d, indent=1, ensure_ascii=False), encoding="utf-8", newline="")
    return d


def listing() -> dict:
    """Sets, tasks, workflows and runs, as the sandbox page shows them."""
    sets = []
    for p in sorted(SETS.glob("*.json")):
        d = json.loads(p.read_text(encoding="utf-8"))
        sets.append({"name": d["name"], "task": d.get("task", "segment"), "items": len(d["items"]),
                     "keyed": sum(1 for i in d["items"] if i.get("key")),
                     "titles": [i["id"] for i in d["items"]]})
    tasks = {}
    flows = {}
    for name in sandbox_tasks.TASKS:
        t = sandbox_tasks.get(name)
        tasks[name] = {"label": t.LABEL, "metrics": t.METRICS, "facts": t.FACTS, "variants": list(getattr(t, "VARIANTS", None) or [])}
        flows[name] = {"active": workflow.active(name) if workflow.versions(name) else None,
                       "versions": [{"version": v, "about": w.about, "flow": w.flow}
                                    for v, w in workflow.versions(name).items()]}
    runs = []
    for p in sorted(RUNS.glob("*.json"), reverse=True):
        try:
            d = json.loads(p.read_text(encoding="utf-8"))
        except ValueError:
            continue
        # Only runs: anything else that lands here (a vote between two runs, a probe's samples, which
        # has a summary and items but no score on them) is not a run to show.
        if not isinstance(d, dict) or not isinstance(d.get("summary"), dict) or not isinstance(d.get("items"), list):
            continue
        if any(not isinstance(i, dict) or not isinstance(i.get("score"), dict) for i in d["items"]):
            continue
        runs.append({k: d.get(k) for k in ("id", "set", "task", "model", "workflow", "started", "summary")})
    return {"sets": sets, "tasks": tasks, "workflows": flows, "runs": runs}


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("freeze")
    f.add_argument("set")
    f.add_argument("refs", nargs="+")
    f.add_argument("--task", default="segment", choices=sandbox_tasks.TASKS)
    r = sub.add_parser("run")
    r.add_argument("set")
    r.add_argument("--model", default="local")
    r.add_argument("--workflow", help="a version of the task's workflow for the local model, or a task's named variant on Claude")
    r.add_argument("--json", action="store_true")
    r.add_argument("--repeat", type=int, default=1, help="run every piece this many times, to measure the noise")
    li = sub.add_parser("list")
    li.add_argument("--json", action="store_true")
    sh = sub.add_parser("show")
    sh.add_argument("run")
    rs = sub.add_parser("rescore", help="score a run again against its set's keys, asking no model")
    rs.add_argument("run")
    cp = sub.add_parser("compare", help="two runs measure by measure, a difference called only when it beats the noise")
    cp.add_argument("a")
    cp.add_argument("b")
    sub.add_parser("agreement", help="how often each of the judge's measures prefers the run you voted for in Taste")
    a = ap.parse_args()

    if a.cmd == "freeze":
        d = freeze(a.set, a.refs, a.task)
        print("%s: %d %s pieces, %d keyed" % (a.set, len(d["items"]), a.task, sum(1 for i in d["items"] if i.get("key"))))
    elif a.cmd == "run":
        out = run(a.set, a.model, a.workflow, log=(lambda *_: None) if a.json else print, repeat=a.repeat)
        if a.json:
            print(json.dumps({"id": out["id"], "summary": out["summary"]}))
        else:
            print("\n%s: %s" % (out["id"], json.dumps(out["summary"])))
    elif a.cmd == "list":
        d = listing()
        print(json.dumps(d, ensure_ascii=False) if a.json else json.dumps(d, indent=1, ensure_ascii=False))
    elif a.cmd == "rescore":
        d = rescore(a.run)
        print("%s: %s" % (a.run, json.dumps(d["summary"])))
    elif a.cmd == "compare":
        for x in compare(a.a, a.b):
            print("%-28s A %-7s B %-7s %+.3f  noise %-6s %s" % (x["label"], x["a"], x["b"], x["diff"],
                                                              "-" if x["noise"] is None else x["noise"], x["verdict"]))
    elif a.cmd == "agreement":
        d = agreement()
        print("%d Taste votes" % d["votes"])
        for k, v in sorted(d["measures"].items(), key=lambda kv: -kv[1]["share"]):
            print("  %-22s agrees with you %d of %d (%.0f%%)" % (k, v["agree"], v["of"], 100 * v["share"]))
    elif a.cmd == "show":
        print((RUNS / ("%s.json" % a.run)).read_text(encoding="utf-8"))


if __name__ == "__main__":
    main()
