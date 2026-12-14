"""Ideas: one concept that several taught nodes are instances of (the knowledge graph, step 2).

    identity.py candidates                 # the pairs worth asking about, and why (no model)
    identity.py decide [--model local]     # ask the check about every pair not yet decided
    identity.py set <a> <b> same|different|case_of   # the learner's decision, which overrides
    identity.py show                       # every decision

**Candidates, cheapest first.** By **form**: a node's signature is its framing, its shape's counts,
its declarations' kinds and type signatures with their own names replaced by placeholders, and how
many laws it states; two nodes with the same signature are a candidate pair. By **meaning**: two
nodes whose vectors (made by `graph.py build`, the embedding model `Models.md` names) are at
`IDENTITY_COSINE` or more. A candidate is a question, not a decision.

**The check.** A model reads both nodes (their statements, their plain English, the tutor's words)
and answers `same` (one concept), `case_of` (one is a case of the other: an abstraction edge, never
a merge) or `different`, with its reason. It is a workflow, `identity@v1`, run on any model;
`Models.md`'s default unless one is named.

**The decisions** are `knowledge/graph/identity.json`, each with its evidence and who decided: code,
a model, or the learner. A learner's decision overrides any other about the same pair, and is how a
model's is undone. `graph.py build` reads them: nodes decided `same` share one idea.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import date
from pathlib import Path

import graph
from common import extract_json

#: Two nodes whose vectors are at least this close are worth asking about.
IDENTITY_COSINE = 0.8
VERDICTS = ("same", "case_of", "different")
#: Names that mean the same in every node: never replaced in a signature.
STANDARD = frozenset({"ℝ", "ℕ", "ℤ", "ℚ", "ℂ", "Bool", "Prop", "Type"})

BRIEF = """You decide whether two pieces of mathematics a learner was taught are one concept.

You are shown two nodes, A and B, each with its title, its statement, its plain English and the
tutor's words. Reply with one JSON object and nothing else:
{"verdict": "same" | "case_of" | "different", "general": "A" | "B" | null, "reason": "..."}

- "same": A and B state one concept, taught twice (perhaps in other words, symbols or sources).
- "case_of": one is a particular case of the other (scaling by 2 is a case of scalar
  multiplication). Say which is the general one in "general".
- "different": anything else, including two concepts that share words or sit side by side.
- "reason": one or two sentences, naming what decides it.

When in doubt, "different": a wrong "same" joins two things the learner did not learn as one."""

#: The local model's brief. It began as a copy of Claude's; tune it here, never there.
BRIEF_LOCAL = BRIEF


def path() -> Path:
    return graph.OUT / "identity.json"


def read() -> dict:
    p = path()
    if p.exists():
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except ValueError:
            pass
    return {"decisions": []}


def write(doc: dict) -> None:
    graph.OUT.mkdir(parents=True, exist_ok=True)
    doc["decisions"].sort(key=lambda d: (d["a"], d["b"], d.get("by", "")))
    path().write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="")


def _pair(a: str, b: str) -> tuple[str, str]:
    return (a, b) if a < b else (b, a)


# ------------------------------------------------------------------ the signature

def signature(node_form: dict | None) -> str | None:
    """A form's skeleton: names replaced by placeholders, so two forms of one concept under other
    names match. None for a node with no form."""
    f = node_form or {}
    decls = [d for d in f.get("declarations") or [] if isinstance(d, dict)]
    if not decls and not f.get("laws"):
        return None
    names = [d.get("name") or "" for d in decls] + [c.get("name") or "" for c in f.get("context") or [] if isinstance(c, dict)]
    rename: dict[str, str] = {}
    counts: dict[str, int] = {}

    def placeholder(kind: str) -> str:
        # Each kind numbered on its own, so a type is T1 whatever came before it.
        counts[kind] = counts.get(kind, 0) + 1
        return "%s%d" % (kind, counts[kind])

    for d in decls:
        n = d.get("name") or ""
        if n and n not in rename:
            rename[n] = placeholder("T" if d.get("kind") == "type" else "f")
    # A name the context gives (a type V, a number n) is the node's own as well; the standard sets
    # of numbers mean the same in every node and keep their names.
    for c in f.get("context") or []:
        n = (c.get("name") or "") if isinstance(c, dict) else ""
        if n and n not in rename and n not in STANDARD:
            rename[n] = placeholder("T" if str(c.get("type") or "").startswith(("Type", "Set", "Prop")) else "x")

    def skel(sig: str) -> str:
        sig = sig.split(":", 1)[1] if ":" in sig else sig
        for n in sorted((x for x in names if x), key=len, reverse=True):
            if n in rename:
                sig = re.sub(r"(?<![\w])%s(?![\w])" % re.escape(n), rename[n], sig)
        return " ".join(sig.split())

    sh = f.get("shape") or {}
    parts = [
        "framing=%s" % (f.get("framing") or "?"),
        "shape=%d,%d,%d" % (len(sh.get("composites") or []), len(sh.get("squares") or []), len(sh.get("recursions") or [])),
        "decls=" + ";".join(sorted("%s:%s" % (d.get("kind") or "?", skel(d.get("signature") or "")) for d in decls)),
        "laws=%d" % len(f.get("laws") or []),
    ]
    return "|".join(parts)


def forms() -> dict[str, dict]:
    """Every kept node's form, by its id in the graph."""
    out = {}
    for f in sorted(graph.HOME.glob("*/*.json")):
        rec = graph._read(f)
        if not rec or "sittings" not in rec:
            continue
        for seq, kept in (rec.get("sittings") or {}).items():
            for n in kept.get("nodes") or []:
                out["taught:%s/%s/%s" % (f.parent.name, f.stem, n["id"])] = n.get("categorical") or {}
    return out


# ------------------------------------------------------------------ candidates

def candidates(g: dict | None = None, vectors: dict | None = None) -> list[dict]:
    """The pairs of taught nodes worth asking about, each with why: an equal signature, a close cosine."""
    import numpy as np

    g = g or graph.read() or {"nodes": []}
    taught = [n for n in g["nodes"] if n.get("kind") == "taught"]
    sigs = forms()
    if vectors is None:
        vectors = _vectors()
    out: dict[tuple[str, str], dict] = {}
    for i, a in enumerate(taught):
        for b in taught[i + 1:]:
            why = {}
            sa, sb = signature(sigs.get(a["id"])), signature(sigs.get(b["id"]))
            if sa and sa == sb:
                why["signature"] = sa
            va, vb = vectors.get(a["id"]), vectors.get(b["id"])
            if va is not None and vb is not None:
                cos = float(np.dot(va, vb) / (np.linalg.norm(va) * np.linalg.norm(vb) + 1e-9))
                if cos >= IDENTITY_COSINE:
                    why["cosine"] = round(cos, 3)
            if why:
                out[_pair(a["id"], b["id"])] = {"a": _pair(a["id"], b["id"])[0], "b": _pair(a["id"], b["id"])[1], "why": why}
    return sorted(out.values(), key=lambda c: (c["a"], c["b"]))


def _vectors() -> dict:
    """The taught nodes' vectors from the graph's index, for the embedding model in use."""
    import sqlite3

    import numpy as np

    db = graph.OUT / "graph.db"
    if not db.exists():
        return {}
    c = sqlite3.connect(db)
    try:
        return {i: np.frombuffer(v, dtype=np.float32) for i, v in c.execute("select id, v from vectors where model = ?", (graph.embed_model(),))}
    finally:
        c.close()


# ------------------------------------------------------------------ the check

def _shown(n: dict) -> str:
    return "title: %s\nsource: %s %s\nstatement: %s\nplain English: %s\nthe tutor said: %s" % (
        n["title"], n["source"], n["unit"], n["statement"], n["plain"], n["taught"])


def message(a: dict, b: dict) -> str:
    return "## A\n\n%s\n\n## B\n\n%s" % (_shown(a), _shown(b))


def check_verdict(doc: dict) -> list[str]:
    problems = []
    if doc.get("verdict") not in VERDICTS:
        problems.append('"verdict" must be one of %s' % ", ".join(VERDICTS))
    if doc.get("verdict") == "case_of" and doc.get("general") not in ("A", "B"):
        problems.append('"case_of" needs "general": "A" or "B"')
    if not isinstance(doc.get("reason"), str) or not doc["reason"].strip():
        problems.append('"reason" must say what decides it')
    return problems


def judge(a: dict, b: dict, ask) -> dict:
    """One pair decided by a model: `ask(message, brief)` returns its reply. One more chance with
    what was wrong; refused again, no decision."""
    msg = message(a, b)
    cost = 0.0
    for attempt in range(2):
        r = ask(msg, BRIEF_LOCAL)
        cost += r.get("cost_usd") or 0
        try:
            doc = extract_json(r.get("text") or "")
            problems = check_verdict(doc)
        except ValueError as e:
            doc, problems = None, ["the reply was not one JSON object: %s" % e]
        if not problems:
            return {"verdict": doc["verdict"], "general": doc.get("general"), "reason": doc["reason"].strip(), "cost_usd": cost}
        msg = "%s\n\n## Your answer was refused\n\n%s\n\nAnswer again." % (message(a, b), "\n".join("- %s" % p for p in problems))
    return {"verdict": None, "problems": problems, "cost_usd": cost}


def decide(model: str | None = None, version: str | None = None, log=print) -> dict:
    """Ask the check about every candidate pair with no decision yet, and record the answers."""
    import workflow
    from sitting import teach_model

    model = model or teach_model()
    g = graph.read()
    if g is None:
        raise FileNotFoundError("no graph yet: run `graph.py build`")
    by_id = {n["id"]: n for n in g["nodes"]}
    doc = read()
    done = {_pair(d["a"], d["b"]) for d in doc["decisions"] if d.get("by") != "code"}
    asked, cost = 0, 0.0
    for c in candidates(g):
        if (c["a"], c["b"]) in done:
            continue
        result, trace = workflow.run("identity", {"a": by_id[c["a"]], "b": by_id[c["b"]]}, model, version)
        cost += trace["cost_usd"] or 0
        asked += 1
        if not result.get("verdict"):
            log("%s ~ %s: no decision (%s)" % (c["a"], c["b"], "; ".join(result.get("problems") or [])))
            continue
        general = None
        if result["verdict"] == "case_of":
            general = c["a"] if result.get("general") == "A" else c["b"]
        doc["decisions"].append({"a": c["a"], "b": c["b"], "verdict": result["verdict"], "general": general,
                                 "reason": result["reason"], "by": "model:%s %s" % (trace["model"], trace["workflow"]),
                                 "evidence": c["why"], "made": date.today().isoformat()})
        log("%s ~ %s: %s" % (c["a"], c["b"], result["verdict"]))
    write(doc)
    return {"asked": asked, "cost_usd": round(cost, 5)}


def set_decision(a: str, b: str, verdict: str, general: str | None = None) -> dict:
    """The learner's decision about a pair: it overrides any other about the same pair."""
    if verdict not in VERDICTS:
        raise ValueError("a verdict is one of %s" % ", ".join(VERDICTS))
    if verdict == "case_of" and general not in (a, b):
        raise ValueError("case_of needs the general one, a or b")
    x, y = _pair(a, b)
    doc = read()
    doc["decisions"] = [d for d in doc["decisions"] if not (_pair(d["a"], d["b"]) == (x, y) and d.get("by") == "learner")]
    doc["decisions"].append({"a": x, "b": y, "verdict": verdict, "general": general, "reason": "the learner's decision",
                             "by": "learner", "evidence": {}, "made": date.today().isoformat()})
    write(doc)
    return doc


def standing(doc: dict | None = None) -> dict[tuple[str, str], dict]:
    """The decision that stands for each pair: the learner's, else the latest model's."""
    doc = doc or read()
    out: dict[tuple[str, str], dict] = {}
    for d in doc["decisions"]:
        k = _pair(d["a"], d["b"])
        if k in out and out[k].get("by") == "learner" and d.get("by") != "learner":
            continue
        out[k] = d
    return out


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("candidates")
    d = sub.add_parser("decide")
    d.add_argument("--model")
    d.add_argument("--workflow")
    s = sub.add_parser("set")
    s.add_argument("a")
    s.add_argument("b")
    s.add_argument("verdict", choices=VERDICTS)
    s.add_argument("--general", help="for case_of: the general one, a or b's id")
    sub.add_parser("show")
    args = ap.parse_args()
    if args.cmd == "candidates":
        cs = candidates()
        for c in cs:
            print("%s ~ %s  %s" % (c["a"], c["b"], json.dumps(c["why"], ensure_ascii=False)))
        print("%d candidate pair(s)" % len(cs))
    elif args.cmd == "decide":
        print(json.dumps(decide(args.model, args.workflow)))
    elif args.cmd == "set":
        set_decision(args.a, args.b, args.verdict, args.general)
        print("decided: %s %s %s" % (args.a, args.verdict, args.b))
    else:
        for k, v in sorted(standing().items()):
            print("%s ~ %s: %s (%s) %s" % (k[0], k[1], v["verdict"], v["by"], v.get("reason", "")[:100]))


if __name__ == "__main__":
    main()
