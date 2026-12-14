"""Composition: ideas that together make another (the knowledge graph, step 4).

    compose.py built                    # the compositions code can show from the forms (no model)
    compose.py propose [--model haiku] [--source <slug>]   # a model's proposals, a source at a time
    compose.py set <composite> <part> <part>... keep|reject  # the learner's say
    compose.py show

A composition is one record with three or more ends: the composite, its parts in order, and how
they combine. "A part of C" and "B part of C" as two loose links would lose that A and B combine.

**Its strength.** *Built from* when code can show it from the forms: within one source, where a
lesson's names are shared, the composite's declarations or laws use a map one part declares and a
map another part declares. *Proposed* when only a model names it (`compose@v1`, a source's ideas
read together). *Proved*, a Lean theorem that the composite is the combination, comes later: the
kept nodes are each checked alone, so none imports another, and the Lean that would state it is
not drafted yet.

**The learner's say.** A proposal may be kept (it stands, marked as the learner's) or rejected (it
is dropped, and stays dropped when a model proposes it again).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from datetime import date
from pathlib import Path

import graph
from common import extract_json

BRIEF = """You are shown the pieces of mathematics a learner kept from one source, each with its id,
title, statement and the maps it declares. Name the compositions among them: one piece (the
composite) that is made by combining two or more of the others (its parts), in an order, in a way
you can say in one sentence. Reply with one JSON object and nothing else:
{"compositions": [{"composite": "<id>", "parts": ["<id>", "<id>"], "how": "..."}]}

- Use only the ids shown. A composite is never one of its own parts.
- "how": how the parts combine into the composite (one applied after the other, paired, one
  feeding the other's argument...), in one sentence.
- Two pieces that are merely related, or taught side by side, are not a composition.
- None is a good answer: {"compositions": []}."""

#: The local model's brief. It began as a copy of Claude's; tune it here, never there.
BRIEF_LOCAL = BRIEF


def path() -> Path:
    return graph.OUT / "compositions.json"


def read() -> dict:
    p = path()
    if p.exists():
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except ValueError:
            pass
    return {"proposals": [], "decisions": []}


def write(doc: dict) -> None:
    graph.OUT.mkdir(parents=True, exist_ok=True)
    path().write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="")


def key(composite: str, parts: list[str]) -> str:
    return composite + " <- " + " + ".join(parts)


def comp_id(composite: str, parts: list[str]) -> str:
    return "comp:" + hashlib.sha256(key(composite, parts).encode("utf-8")).hexdigest()[:12]


# ------------------------------------------------------------------ built from, by the forms

def _maps(form: dict) -> set[str]:
    """The maps a form declares (functions, families, elements: anything not a type)."""
    return {d.get("name") for d in form.get("declarations") or [] if isinstance(d, dict) and d.get("name") and d.get("kind") != "type"}


def _uses(form: dict) -> str:
    """Everything a form says, where its use of a name shows."""
    bits = [d.get("signature") or "" for d in form.get("declarations") or [] if isinstance(d, dict)]
    bits += [(l.get("statement") or "") for l in form.get("laws") or [] if isinstance(l, dict)]
    return "\n".join(bits)


def _mentions(text: str, name: str) -> bool:
    return re.search(r"(?<![\w])%s(?![\w])" % re.escape(name), text) is not None


def built(nodes: list[dict], forms: dict[str, dict]) -> list[dict]:
    """Compositions code can show: within one source, a node whose form uses maps declared by two or
    more other nodes, each part a node whose map it uses, in the order the parts were kept."""
    out = []
    by_source: dict[str, list[dict]] = {}
    for n in nodes:
        by_source.setdefault(n["source"], []).append(n)
    for src, ns in by_source.items():
        for c in ns:
            text = _uses(forms.get(c["id"]) or {})
            own = _maps(forms.get(c["id"]) or {})
            parts = []
            for p in ns:
                if p["id"] == c["id"]:
                    continue
                theirs = _maps(forms.get(p["id"]) or {}) - own
                used = sorted(m for m in theirs if _mentions(text, m))
                if used:
                    parts.append((p["id"], used))
            if len(parts) >= 2:
                ids = [p for p, _ in sorted(parts)]
                out.append({"composite": c["id"], "parts": ids, "how": "its form uses %s" % "; ".join(
                    "%s of %s" % (", ".join(u), p.rsplit("/", 1)[-1]) for p, u in sorted(parts)), "by": "code"})
    return out


# ------------------------------------------------------------------ proposed, by a model

def message(nodes: list[dict], forms: dict[str, dict]) -> str:
    lines = []
    for n in nodes:
        f = forms.get(n["id"]) or {}
        maps = ["%s" % (d.get("signature") or d.get("name")) for d in f.get("declarations") or [] if isinstance(d, dict)]
        lines.append("## %s\ntitle: %s\nstatement: %s\nit declares: %s" % (n["id"], n["title"], n["statement"], "; ".join(maps) or "nothing"))
    return "\n\n".join(lines)


def check_proposals(doc: dict, known: set[str]) -> list[str]:
    problems = []
    comps = doc.get("compositions")
    if not isinstance(comps, list):
        return ['"compositions" must be a list (empty when there are none)']
    for i, c in enumerate(comps):
        if not isinstance(c, dict):
            problems.append("composition %d is not an object" % i)
            continue
        parts = c.get("parts") if isinstance(c.get("parts"), list) else []
        if c.get("composite") not in known:
            problems.append("composition %d: no piece %s" % (i, c.get("composite")))
        if len(set(parts)) < 2:
            problems.append("composition %d: two parts or more, each once" % i)
        if any(p not in known for p in parts):
            problems.append("composition %d: unknown parts %s" % (i, ", ".join(p for p in parts if p not in known)))
        if c.get("composite") in parts:
            problems.append("composition %d: a composite is never its own part" % i)
        if not isinstance(c.get("how"), str) or not c["how"].strip():
            problems.append("composition %d: say how the parts combine" % i)
    return problems


def judge(nodes: list[dict], forms: dict[str, dict], ask) -> dict:
    """A source's compositions as a model proposes them; one more chance with what was wrong."""
    known = {n["id"] for n in nodes}
    msg = message(nodes, forms)
    cost = 0.0
    problems: list[str] = []
    for _ in range(2):
        r = ask(msg, BRIEF_LOCAL)
        cost += r.get("cost_usd") or 0
        try:
            doc = extract_json(r.get("text") or "")
            problems = check_proposals(doc, known)
        except ValueError as e:
            doc, problems = None, ["the reply was not one JSON object: %s" % e]
        if not problems:
            return {"compositions": doc["compositions"], "cost_usd": cost}
        msg = "%s\n\n## Your answer was refused\n\n%s\n\nAnswer again." % (message(nodes, forms), "\n".join("- %s" % p for p in problems))
    return {"compositions": None, "problems": problems, "cost_usd": cost}


def propose(model: str | None = None, source: str | None = None, version: str | None = None, log=print) -> dict:
    """Ask the model for each source's compositions (a source with three kept nodes or more), and
    record its proposals."""
    import identity
    import workflow
    from sitting import teach_model

    model = model or teach_model()
    g = graph.read()
    if g is None:
        raise FileNotFoundError("no graph yet: run `graph.py build`")
    forms = identity.forms()
    doc = read()
    by_source: dict[str, list[dict]] = {}
    for n in g["nodes"]:
        by_source.setdefault(n["source"], []).append(n)
    cost, asked = 0.0, 0
    for src, ns in sorted(by_source.items()):
        if (source and src != source) or len(ns) < 3:
            continue
        result, trace = workflow.run("compose", {"nodes": ns, "forms": forms}, model, version)
        cost += trace["cost_usd"] or 0
        asked += 1
        if result.get("compositions") is None:
            log("%s: no proposal could be checked (%s)" % (src, "; ".join(result.get("problems") or [])))
            continue
        for c in result["compositions"]:
            doc["proposals"].append({"composite": c["composite"], "parts": c["parts"], "how": c["how"].strip(),
                                     "by": "model:%s %s" % (trace["model"], trace["workflow"]), "made": date.today().isoformat()})
        log("%s: %d proposal(s)" % (src, len(result["compositions"])))
    write(doc)
    return {"asked": asked, "cost_usd": round(cost, 5)}


def set_decision(composite: str, parts: list[str], verdict: str) -> dict:
    if verdict not in ("keep", "reject"):
        raise ValueError("keep or reject")
    doc = read()
    k = key(composite, parts)
    doc["decisions"] = [d for d in doc["decisions"] if d["key"] != k]
    doc["decisions"].append({"key": k, "verdict": verdict, "by": "learner", "made": date.today().isoformat()})
    write(doc)
    return doc


# ------------------------------------------------------------------ what stands, for the graph

def standing(nodes: list[dict], forms: dict[str, dict]) -> list[dict]:
    """Every composition that stands, once: code's, as built from; a model's, as proposed, unless
    the learner rejected it; the learner's keep marks a proposal kept. A proposal code also shows is
    built from."""
    ids = {n["id"] for n in nodes}
    doc = read()
    said = {d["key"]: d["verdict"] for d in doc["decisions"]}
    out: dict[str, dict] = {}
    for c in built(nodes, forms):
        k = key(c["composite"], c["parts"])
        if said.get(k) == "reject":
            continue
        out[k] = {**c, "strength": "built from", "status": "checked"}
    for p in doc["proposals"]:
        if p["composite"] not in ids or any(x not in ids for x in p["parts"]):
            continue
        k = key(p["composite"], p["parts"])
        if said.get(k) == "reject" or k in out:
            continue
        out[k] = {"composite": p["composite"], "parts": p["parts"], "how": p["how"], "by": p["by"], "strength": "proposed",
                  "status": "proposed", "kept_by_learner": said.get(k) == "keep"}
    return [{"id": comp_id(c["composite"], c["parts"]), **c} for _, c in sorted(out.items())]


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("built")
    p = sub.add_parser("propose")
    p.add_argument("--model")
    p.add_argument("--source")
    p.add_argument("--workflow")
    s = sub.add_parser("set")
    s.add_argument("composite")
    s.add_argument("parts", nargs="+")
    s.add_argument("verdict", choices=("keep", "reject"))
    sub.add_parser("show")
    args = ap.parse_args()
    import identity

    g = graph.read() or {"nodes": []}
    if args.cmd == "built":
        cs = built(g["nodes"], identity.forms())
        for c in cs:
            print("%s <- %s: %s" % (c["composite"], " + ".join(c["parts"]), c["how"]))
        print("%d composition(s) the forms show" % len(cs))
    elif args.cmd == "propose":
        print(json.dumps(propose(args.model, args.source, args.workflow)))
    elif args.cmd == "set":
        set_decision(args.composite, args.parts, args.verdict)
        print("%s: %s" % (key(args.composite, args.parts), args.verdict))
    else:
        for c in standing(g["nodes"], identity.forms()):
            print("%s (%s%s) %s <- %s: %s" % (c["id"], c["strength"], ", kept" if c.get("kept_by_learner") else "",
                                               c["composite"], " + ".join(c["parts"]), c["how"]))


if __name__ == "__main__":
    main()
