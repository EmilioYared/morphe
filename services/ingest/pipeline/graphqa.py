"""The agent that answers from the knowledge graph: what was taught, where, when, and what it needs.

    graphqa.py --ask "<question>" [--model local|haiku|sonnet|opus] [--json]
    graphqa.py --ask - < question.txt     # the question on stdin, as the app sends it
    graphqa.py --default-model            # the model a question runs on when none is named

**What it may use.** Only what its five tools return over `knowledge/graph/` (`graph.py`):
`sources()`, `find(text)` (by words, meaning and form, spread along the edges),
`neighbours(node, kinds)`, `path(a, b)`, `taught(source, since, until)` and `show(node)`. What the
graph holds (`sources`) and the question itself (`find`) are looked up first, without asking, so a
small model starts from what is there and knows the sources by their names in the graph.

**How it goes.** Each round the model answers in JSON: more lookups (at most three a round), or its
answer with the node ids it rests on. After `MAX_ROUNDS` rounds of lookups it must answer.

**What code checks.** An answer may cite only nodes the tools returned; "taught" needs at least
one; "not taught" cites none. A refused answer gets one more chance with what was wrong; refused
again, nothing is answered from it. Nothing is answered from the model's own knowledge: "it was not
taught" is an answer.

**Which model.** The one named, else `graph_agent.model` in `Models.md`, else the default (`local`).
Every model runs the agent's workflow (`workflows/graphqa.py`), the version named or the one
`active.json` names, so what runs is what the Sandbox measured.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Callable

import graph
from common import ROOT, extract_json, locate

MODELS_MD = ROOT / "packages" / "tutor" / "config" / "Models.md"
MAX_ROUNDS = 4
MAX_CALLS = 3
TOOLS = ("sources", "find", "neighbours", "path", "taught", "show", "structures")

BRIEF = """You answer a learner's questions about what they were taught, using only the knowledge graph
of what they kept from their sittings. You are shown the question and what the graph's tools
returned. Reply with one JSON object and nothing else.

To look further, at most three calls:
{"call": [{"tool": "<name>", "args": {...}}]}

The tools:
- sources {}: every source the graph holds, with its title and how many nodes were kept from it.
  You are shown this first. A question about a course, a book or a paper by name is answered with
  taught {"source": "<its slug>"}.
- find {"text": "..."}: the taught nodes a text is about, best first, with how each was found.
- neighbours {"node": "<id>", "kinds": ["needs"]}: the nodes linked to one, by kind (leave kinds out
  for all): "needs", "same_idea" (the same idea taught elsewhere), "case_of"; each with its status.
- path {"a": "<id>", "b": "<id>"}: how two nodes connect, each link with its status.
- taught {"source": "<slug>", "since": "YYYY-MM-DD", "until": "YYYY-MM-DD"}: what was kept, all
  arguments optional.
- show {"node": "<id>"}: a node in full: its statement, the tutor's words, the book's sentence, where
  and when it was taught, its check, its gaps (what it needs that was never kept).

To answer:
{"answer": "...", "cites": ["<node id>", ...], "taught": true}

Rules:
- Answer only from what the tools returned. Never from what you know yourself.
- Cite by id every node your answer rests on, and only nodes the tools returned.
- When something was taught, say what, where (source, unit) and when. To quote the tutor, copy
  their words exactly from "taught" or "tutor_said" in what the tools returned; code checks every
  quote, and an answer with a quote that is not there is refused.
- When nothing returned answers the question, say plainly that it was not taught, with
  "taught": false and "cites": []. That is a good answer.
- When you rely on a link between nodes, say its status: proved, checked, located or proposed.
- Say that one thing needs another (a prerequisite) only when neighbours or path returned a "needs"
  link between them. When none was returned, say that no prerequisite was recorded. Never work
  one out yourself.
- Short and plain: a few sentences."""

#: The local model's brief. It began as a copy of Claude's; tune it here, never there.
BRIEF_LOCAL = BRIEF

#: graphqa@v2's brief: v1's, and one rule. A node that shares a word with the question, or is a
#: neighbouring idea, made the local model say "taught" for matrix multiplication (it found scalar
#: multiplication); v2 asks for a node about that very thing.
BRIEF_LOCAL_V2 = BRIEF_LOCAL + """
- Say "taught": true only when a node returned is about the very thing asked. A node that shares a
  word with the question, or is a neighbouring idea, does not answer it: scalar multiplication is
  not matrix multiplication, a vector is not a matrix. Then the answer is "taught": false with
  "cites": [], and you may name in words the neighbouring idea that was taught."""

#: graphqa@v3's brief: v2's, and a place for the neighbour. Asked about matrix multiplication, the
#: local model answered "not taught; the closest is scalar multiplication" and cited it, which the
#: check refuses for "taught": false; on its second chance it said "taught". v3 lets it name the
#: neighbour in "related" beside "taught": false.
BRIEF_LOCAL_V3 = BRIEF_LOCAL_V2 + """
- When the thing asked was not taught but a neighbouring idea was, answer "taught": false,
  "cites": [], and put the neighbouring nodes' ids in "related": ["<node id>", ...]. "related" is
  only for an answer of "taught": false."""

#: graphqa@v4's brief: v3's, and the structures tool. Asked "what have I learned that is a
#: morphism?", v3 could only find nodes by words and read each one's structures through show; v4
#: asks the graph which taught nodes are instances of a structure, and code looks it up first when
#: the question names one.
BRIEF_LOCAL_V4 = BRIEF_LOCAL_V3 + """
- structures {"name": "<a structure>"}: the structures the graph knows (leave name out for all),
  each with what it says and the taught nodes that are instances of it, each with its status. A
  question about what was learned that is a morphism, a functor, a composite, a commutative square
  or a universal property is answered from it.
- Say a node is an instance of a structure only when structures or show returned that link, and
  say its status: proved, checked or proposed. A proposed link is a model's note, not a check."""

Ask = Callable[[str, str], dict]


# ------------------------------------------------------------------ the model's default

def default_model() -> str:
    """`graph_agent.model` in Models.md, else Models.md's default, else the local model."""
    try:
        from teach import _yaml_block

        m = _yaml_block(MODELS_MD) or {}
        return str((m.get("graph_agent") or {}).get("model") or m.get("default") or "local")
    except Exception:  # noqa: BLE001 -- a config that cannot be read leaves the local model
        return "local"


# ------------------------------------------------------------------ the tools

def _short(t: str, n: int = 240) -> str:
    t = " ".join((t or "").split())
    return t if len(t) <= n else t[: n - 1] + "…"


def _brief_node(n: dict) -> dict:
    return {"id": n["id"], "title": n["title"], "source": n["source"], "unit": n["unit"], "kept": n.get("kept")}


class Tools:
    """The five tools over the graph as built, recording every node they return."""

    def __init__(self, g: dict, find=graph.find):
        self.g = g
        self.by_id = {n["id"]: n for n in g["nodes"]}
        self.ideas = {i["id"]: i for i in g.get("ideas") or []}
        self._find = find
        self.seen: set[str] = set()

    def _saw(self, ids) -> None:
        self.seen.update(i for i in ids if i in self.by_id)

    def sources(self) -> dict:
        """Every source the graph holds: its slug, its units' titles, how many nodes were kept."""
        out: dict[str, dict] = {}
        for n in self.g["nodes"]:
            s = out.setdefault(n["source"], {"source": n["source"], "nodes": 0, "units": {}})
            s["nodes"] += 1
            s["units"][n["unit"]] = n.get("unit_title") or ""
        return {"sources": [{**s, "units": [{"unit": u, "title": t} for u, t in sorted(s["units"].items())]} for s in sorted(out.values(), key=lambda s: s["source"])]}

    def find(self, text: str = "", k: int = 5) -> dict:
        r = self._find(text, k=k)
        self._saw(n["id"] for n in r["found"])
        return {"found": [{**_brief_node(self.by_id[n["id"]]), "why": n["why"]} for n in r["found"] if n["id"] in self.by_id],
                "notes": r.get("notes") or []}

    def _links(self) -> list[dict]:
        return graph.taught_links(self.g)

    def neighbours(self, node: str = "", kinds: list[str] | None = None) -> dict:
        if node not in self.by_id:
            return {"error": "no node %s" % node}
        out = []
        for e in self._links():
            if kinds and e["kind"] not in kinds:
                continue
            said = {"needs": ("this needs it", "it needs this"), "case_of": ("this is a case of it", "it is a case of this"),
                    "same_idea": ("the same idea, taught there", "the same idea, taught there"),
                    "part_of": ("this is a part of it", "it is a part of this"),
                    "corresponds": ("it corresponds to this", "it corresponds to this")}.get(e["kind"], ("out", "in"))
            if e["from"] == node:
                out.append({"node": _brief_node(self.by_id[e["to"]]), "link": e["kind"], "direction": said[0], "status": e["status"]})
            elif e["to"] == node:
                out.append({"node": _brief_node(self.by_id[e["from"]]), "link": e["kind"], "direction": said[1], "status": e["status"]})
        self._saw(o["node"]["id"] for o in out)
        return {"node": node, "neighbours": out, "gaps": self.by_id[node].get("gaps") or []}

    def path(self, a: str = "", b: str = "") -> dict:
        import networkx as nx

        if a not in self.by_id or b not in self.by_id:
            return {"error": "no node %s" % (a if a not in self.by_id else b)}
        g = nx.Graph()
        g.add_nodes_from(self.by_id)
        for e in self._links():
            g.add_edge(e["from"], e["to"], kind=e["kind"], status=e["status"])
        try:
            ids = nx.shortest_path(g, a, b)
        except nx.NetworkXNoPath:
            return {"a": a, "b": b, "path": None, "says": "they are not connected"}
        self._saw(ids)
        steps = [{"from": x, "to": y, **g.edges[x, y]} for x, y in zip(ids, ids[1:])]
        return {"a": a, "b": b, "path": [_brief_node(self.by_id[i]) for i in ids], "links": steps}

    def taught(self, source: str | None = None, since: str | None = None, until: str | None = None) -> dict:
        ns = [n for n in self.g["nodes"]
              if (not source or n["source"] == source)
              and (not since or (n.get("kept") or "") >= since)
              and (not until or (n.get("kept") or "") <= until)]
        self._saw(n["id"] for n in ns)
        return {"count": len(ns), "nodes": [_brief_node(n) for n in ns[:40]], "more": max(0, len(ns) - 40)}

    def show(self, node: str = "") -> dict:
        n = self.by_id.get(node)
        if not n:
            return {"error": "no node %s" % node}
        self._saw([node])
        return {**_brief_node(n), "sitting": n["sitting"], "statement": _short(n["statement"], 400), "plain": _short(n["plain"], 400),
                "tutor_said": _short(n["taught"], 500), "book_says": _short(n["book_quote"], 400), "check": n.get("check"),
                "structure": n.get("structure"), "idea": n.get("idea"), "gaps": n.get("gaps") or [],
                "structures": graph.structures_of(self.g, node),
                "compositions": [{"composite": c["composite"], "parts": c["parts"], "how": c["how"], "strength": c["strength"]}
                                 for c in self.g.get("compositions") or [] if node == c["composite"] or node in c["parts"]],
                "correspondences": graph.correspondences_of(self.g, node)}

    def structures(self, name: str = "") -> dict:
        """The structures the graph knows, each with the taught nodes that are instances of it."""
        ideas = {i["id"]: i for i in self.g.get("ideas") or []}
        status = {(e["from"], e["to"]): e["status"] for e in self.g["edges"] if e["kind"] == "abstracts_to"}
        want = name.strip().lower()
        out = []
        for s in self.g.get("structures") or []:
            if want and want not in s["name"].lower() and s["name"].lower() not in want:
                continue
            nodes = []
            for i in s["ideas"]:
                for m in (ideas.get(i) or {}).get("members") or []:
                    if m in self.by_id:
                        nodes.append({**_brief_node(self.by_id[m]), "status": status.get((i, s["id"]), "proposed")})
            self._saw(n["id"] for n in nodes)
            out.append({"structure": s["name"], "says": s["says"], "nodes": nodes})
        if want and not out:
            return {"error": "no structure %s; the structures are %s" % (name, ", ".join(s["name"] for s in self.g.get("structures") or []))}
        return {"structures": out}

    def run(self, call: dict) -> dict:
        name = call.get("tool")
        args = call.get("args") if isinstance(call.get("args"), dict) else {}
        if name not in TOOLS:
            return {"tool": name, "error": "no such tool; the tools are %s" % ", ".join(TOOLS)}
        try:
            return {"tool": name, "args": args, "result": getattr(self, name)(**args)}
        except TypeError as e:
            return {"tool": name, "args": args, "error": "wrong arguments: %s" % e}


# ------------------------------------------------------------------ looked up before asking

#: Words a source's name is made of that say what kind of thing it is, not which: never matched.
GENERIC = frozenset("course courses book books paper papers lecture lectures unit units chapter chapters "
                    "notes source sources the and of in on lu".split())
#: A question about what comes before something.
PREREQUISITE = re.compile(r"\b(before|prerequisites?|needs?|need to know|first|depends?|builds? on|rests? on)\b", re.I)


def mentioned_sources(question: str, sources: list[dict]) -> list[str]:
    """The sources a question names: a word of it that is a word of the source's name (its slug), generic words left out. Matching by code, since a
    small model reading the list of sources did not make the call."""
    words = {w for w in re.findall(r"[a-z0-9]+", question.lower()) if len(w) >= 3 and w not in GENERIC}
    out = []
    for s in sources:
        name = {w for w in re.findall(r"[a-z0-9]+", s["source"].lower()) if len(w) >= 3 and w not in GENERIC}
        if words & name:
            out.append(s["source"])
    return out


def mentioned_structures(question: str, g: dict) -> list[str]:
    """The structures a question names, by the structure's name or its plural."""
    q = question.lower()
    return [s["name"] for s in g.get("structures") or []
            if re.search(r"\b%ss?\b" % re.escape(s["name"].lower()), q)]


def seed(question: str, tools: "Tools", structures: bool = False) -> list[dict]:
    """The lookups made before the model is asked: what the graph holds, what the question is about,
    the sources it names, and, for a question about what comes before, the prerequisites of what it
    is about; with `structures` (v4), the structures it names."""
    calls = [{"tool": "sources", "args": {}}, {"tool": "find", "args": {"text": question}}]
    results = [tools.run(c) for c in calls]
    for src in mentioned_sources(question, results[0]["result"]["sources"]):
        calls.append({"tool": "taught", "args": {"source": src}})
        results.append(tools.run(calls[-1]))
    found = results[1].get("result", {}).get("found") or []
    if found and PREREQUISITE.search(question):
        calls.append({"tool": "neighbours", "args": {"node": found[0]["id"], "kinds": ["needs"]}})
        results.append(tools.run(calls[-1]))
    if structures:
        for name in mentioned_structures(question, tools.g):
            calls.append({"tool": "structures", "args": {"name": name}})
            results.append(tools.run(calls[-1]))
    return [{"call": c, "result": r} for c, r in zip(calls, results)]


# ------------------------------------------------------------------ the loop and its check

#: A quotation in an answer: between straight or curly double quotes, or curly single quotes.
QUOTED = re.compile(r'"([^"]+)"|“([^”]+)”|‘([^’]+)’')


def quotes_in(answer: str) -> list[str]:
    """The passages an answer quotes, of four words or more (a quoted title or term is not a quote)."""
    out = []
    for m in QUOTED.finditer(answer or ""):
        q = next(g for g in m.groups() if g).strip().rstrip(".,;:")
        if len(q.split()) >= 4:
            out.append(q)
    return out


def check_answer(doc: dict, seen: set[str], by_id: dict | None = None, related: bool = False) -> list[str]:
    """What is wrong with an answer, by code: its citations against what the tools returned, and
    every passage it quotes against what its cited nodes hold."""
    problems = []
    if not isinstance(doc.get("answer"), str) or not doc["answer"].strip():
        problems.append('"answer" must be the answer, in words')
    cites = doc.get("cites")
    if not isinstance(cites, list) or not all(isinstance(c, str) for c in cites):
        problems.append('"cites" must be a list of node ids')
        cites = []
    unseen = [c for c in cites if c not in seen]
    if unseen:
        problems.append("these were never returned by a tool, so they cannot be cited: %s" % ", ".join(unseen))
    if doc.get("taught") is True and not cites:
        problems.append('"taught": true needs the nodes it rests on in "cites"')
    if doc.get("taught") is False and cites:
        problems.append('"taught": false cites nothing: either something was taught (say so, cite it) or cite nothing')
    if doc.get("taught") not in (True, False):
        problems.append('"taught" must be true or false')
    # v3: the neighbours of something not taught, named apart from what an answer rests on.
    if related and doc.get("related") is not None:
        rel = doc["related"]
        if not isinstance(rel, list) or not all(isinstance(c, str) for c in rel):
            problems.append('"related" must be a list of node ids')
        else:
            if doc.get("taught") is True and rel:
                problems.append('"related" is only for "taught": false; when it was taught, cite what it rests on')
            unseen_rel = [c for c in rel if c not in seen]
            if unseen_rel:
                problems.append("these were never returned by a tool, so they cannot be named related: %s" % ", ".join(unseen_rel))
    # A quote must be found, as every quote in this system is, in the words of a node it cites.
    if by_id is not None and isinstance(doc.get("answer"), str):
        held = [by_id[c] for c in cites if c in by_id]
        for q in quotes_in(doc["answer"]):
            if not any(locate(n.get(f) or "", q) for n in held for f in ("taught", "book_quote", "statement", "plain", "title")):
                said = "; ".join('%s: "%s"' % (n["id"], _short(n.get("taught") or "", 200)) for n in held) or "no node is cited"
                problems.append('the quote "%s" is not in the words of any node cited. Quote them exactly or not at all. '
                                "What the tutor said: %s" % (_short(q, 120), said))
    return problems


def _results(log: list[dict]) -> str:
    return "\n".join("- %s" % json.dumps(r, ensure_ascii=False)[:2500] for r in log)


def answer(question: str, ask: Ask, tools: Tools, brief: str, related: bool = False, structures: bool = False) -> dict:
    """Run the agent: lookups, then an answer that passes the check. `ask(message, brief)` returns
    the model's reply ({"text", "cost_usd"?})."""
    # Looked up before the model is asked (`seed`).
    first = seed(question, tools, structures)
    log = [x["result"] for x in first]
    cost, steps = 0.0, [{"kind": "looked", "calls": [x["call"] for x in first], "by": "code"}]
    doc, problems, raw = None, [], ""
    for rnd in range(MAX_ROUNDS + 1):
        last = rnd == MAX_ROUNDS
        message = "## The question\n\n%s\n\n## What the tools returned\n\n%s\n\n%s" % (
            question, _results(log), "No more lookups: answer now." if last else "Look further, or answer.")
        reply = ask(message, brief)
        cost += reply.get("cost_usd") or 0
        raw = reply.get("text") or ""
        try:
            doc = extract_json(raw)
        except ValueError as e:
            doc, problems = None, ["the reply was not one JSON object: %s" % e]
            steps.append({"kind": "unreadable", "problems": problems})
            continue
        calls = doc.get("call") if isinstance(doc, dict) else None
        if calls and not last:
            calls = calls[:MAX_CALLS] if isinstance(calls, list) else [calls]
            results = [tools.run(c if isinstance(c, dict) else {}) for c in calls]
            log += results
            steps.append({"kind": "looked", "calls": [{"tool": r.get("tool"), "args": r.get("args")} for r in results], "by": "model"})
            continue
        problems = check_answer(doc, tools.seen, tools.by_id, related)
        if not problems:
            break
        # One more chance, with what was wrong.
        steps.append({"kind": "refused", "problems": problems})
        again = "%s\n\n## Your answer was refused\n\n%s\n\nAnswer again, as one JSON object." % (message, "\n".join("- %s" % p for p in problems))
        reply = ask(again, brief)
        cost += reply.get("cost_usd") or 0
        try:
            doc = extract_json(reply.get("text") or "")
            problems = check_answer(doc, tools.seen, tools.by_id, related)
        except ValueError as e:
            doc, problems = None, ["the reply was not one JSON object: %s" % e]
        break
    if doc is None or problems:
        return {"question": question, "answer": None, "taught": None, "cites": [], "problems": problems or ["no answer was given"],
                "steps": steps, "cost_usd": round(cost, 5)}
    cites = [{**_brief_node(tools.by_id[c]), "sitting": tools.by_id[c]["sitting"], "tutor_said": _short(tools.by_id[c]["taught"], 300)}
             for c in dict.fromkeys(doc["cites"])]
    steps.append({"kind": "answered"})
    rel = [{**_brief_node(tools.by_id[c]), "sitting": tools.by_id[c]["sitting"]}
           for c in dict.fromkeys(doc.get("related") or []) if related and c in tools.by_id]
    return {"question": question, "answer": doc["answer"].strip(), "taught": doc["taught"], "cites": cites, "related": rel,
            "problems": [], "steps": steps, "cost_usd": round(cost, 5)}


def ask_graph(question: str, model: str | None = None, workflow_version: str | None = None, g: dict | None = None) -> dict:
    """The agent's answer to `question` from the graph as built (or `g`, a frozen one whose index
    is in `graph.OUT`), on `model` (or Models.md's)."""
    model = model or default_model()
    g = g if g is not None else graph.read()
    if g is None:
        raise FileNotFoundError("no graph yet: run `graph.py build`")
    tools = Tools(g)
    # Every model runs the agent's workflow: the version named, else the one in use (active.json), so
    # the agent the app runs is the one the Sandbox measured, on Claude as on the local model.
    import workflow

    result, trace = workflow.run("graphqa", {"question": question, "tools": tools}, model, workflow_version)
    return {**result, "model": trace["model"], "workflow": trace["workflow"], "cost_usd": trace["cost_usd"]}


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--ask", help="the question; - reads it from stdin (the app sends a learner's words so)")
    ap.add_argument("--default-model", action="store_true", help="print the model a question runs on when none is named")
    ap.add_argument("--model", help="the model that answers, instead of Models.md's graph_agent.model")
    ap.add_argument("--workflow", help="the local model's workflow version, instead of the one in use")
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()
    if args.default_model:
        print(json.dumps({"model": default_model()}) if args.json else default_model())
        return
    if not args.ask:
        ap.error("--ask is needed")
    question = sys.stdin.read().strip() if args.ask == "-" else args.ask
    r = ask_graph(question, args.model, args.workflow)
    if args.json:
        print(json.dumps(r, indent=1, ensure_ascii=False))
        return
    if r["answer"] is None:
        print("no answer could be checked: %s" % "; ".join(r["problems"]))
        return
    print(r["answer"])
    for c in r["cites"]:
        print("  - %s  [%s %s, sitting %s, kept %s]" % (c["title"], c["source"], c["unit"], c["sitting"], c["kept"]))
    print("(%s, $%.4f)" % (r["model"] + (" " + r["workflow"] if r.get("workflow") else ""), r["cost_usd"] or 0))


if __name__ == "__main__":
    main()
