"""The knowledge graph of what was taught, step 1: built from what the learner kept, by code alone.

    graph.py build            # knowledge/graph/graph.json from every kept node, then its index
    graph.py show [--source]  # what it holds, a source's part or all of it
    graph.py find "<question>" [--k 5]   # the nodes a question is about, and why each was found

**What it reads.** Every kept record, `knowledge/taught/<source>/<unit>.json`: each node a piece of
mathematics a sitting taught, quoted from the tutor and the book, put into mathematics, given its
form and checked. Nothing there is changed.

**Where a node was taught.** Its quote of the tutor is looked for in the unit's tutor turns (the
sittings on disk, and the ones set aside when the unit was started over), with `common.locate`,
exact after flattening and nothing fuzzier. A sitting taught by its plan of ideas marks each turn
with the idea it teaches, so a node found in such a turn knows its idea. A node not found anywhere
is listed as unplaced, with why; a node taught by segments has no idea.

**Prerequisites.** The plan of ideas says what each idea needs first, by title. Each need is matched
to an idea of the same plan, else of an earlier unit of the same source, by its title; then every
node of the idea needs every node of what it needs. The plan is a model's, so these edges are
*proposed*. A need whose idea has no kept node is kept on the node as a gap: something to learn
before it that was never kept.

**The same input gives the same bytes:** nothing here reads a clock, and everything is sorted.

**Finding (step 2).** `graph.json` is the record; `graph.db` beside it is an index made from it, to
be thrown away and made again. A question is looked for three ways, each giving a ranking:
by **words** (SQLite's FTS5, ranked by BM25, as `mathindex.py` searches Mathlib); by **meaning**
(each node's title, plain English and statement embedded by a model on this machine, Ollama's
the model `Models.md` names under `embedding`, `qwen3-embedding:0.6b` unless changed there, compared by cosine with numpy, since a few thousand vectors scan
in milliseconds); and by **form** (the symbols and LaTeX commands a question shares with a node's
statement, where search by meaning is weakest). The rankings are fused by Reciprocal Rank Fusion and
then **spread** along the graph's edges by Personalized PageRank from what was found (HippoRAG 2's
way), so what is connected to an answer comes with it. Without the embedding model, finding goes on
by words and form and says so. A node's vector is made again only when its text changes.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sqlite3
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Callable

from common import ROOT, STATE, locate

HOME = ROOT / "knowledge" / "taught"
OUT = ROOT / "knowledge" / "graph"
#: The correspondences engine's runs (discover.py), as the app finds them.
DISCOVERIES = Path(os.environ.get("KE_DISCOVERIES") or (ROOT / "discoveries"))
#: A correspondence's status in the graph, from Lean's: proved, stated (the statement checks, its
#: proof is admitted), analogy (claimed as a likeness, nothing to check). Refused ones are left out.
CORRESPONDENCE_STATUS = {"proved": "proved", "stated": "checked", "analogy": "proposed"}

#: The model that embeds nodes and questions, on Ollama on this machine, when Models.md names none.
DEFAULT_EMBED_MODEL = "qwen3-embedding:0.6b"
MODELS_MD = ROOT / "packages" / "tutor" / "config" / "Models.md"


def embed_model() -> str:
    """The embedding model: `KE_EMBED_MODEL` for one run, else Models.md's `embedding.model`."""
    if os.environ.get("KE_EMBED_MODEL"):
        return os.environ["KE_EMBED_MODEL"]
    try:
        from teach import _yaml_block

        return str(((_yaml_block(MODELS_MD) or {}).get("embedding") or {}).get("model") or DEFAULT_EMBED_MODEL)
    except Exception:  # noqa: BLE001 -- a config that cannot be read leaves the default
        return DEFAULT_EMBED_MODEL


def query_text(question: str, model: str) -> str:
    """A question as the model wants it: Qwen3's embedding models want it told what it is for."""
    return (QUERY_PREFIX + question) if model.startswith("qwen3-embedding") else question
OLLAMA = os.environ.get("OLLAMA_HOST", "http://127.0.0.1:11434").rstrip("/")
#: Qwen3's embedding models want a question told what it is for; what is searched is embedded as it is.
QUERY_PREFIX = "Instruct: Given a learner's question, retrieve the ideas they were taught that answer it\nQuery: "
#: Reciprocal Rank Fusion's constant: a rank r adds 1 / (RRF_K + r).
RRF_K = 60
#: Search by meaning keeps a node only when its cosine is at least this, and within this band of the
#: best one's.
MIN_COSINE = float(os.environ.get("KE_GRAPH_MIN_COSINE", "0.4"))
COSINE_BAND = 0.3
#: Words a question is made of that say nothing about what it asks: never searched for.
FILLER = frozenset("""a an the is are was were be been being am do does did done have has had having i me my
mine we our you your it its this that these those what which who whom whose when where why how
of in on at to for from by with about as into onto than then so and or but not no if
can could should would will shall may might must ever any some all learn learned learnt
taught teach know knew tell show give find me please there here""".split())
#: Spreading starts from this many of the best matches, and adds at most this share of a score: it
#: brings in what is connected, it does not outrank what was found.
SEEDS, SPREAD = 10, 0.3

#: An edge's status, from surest to least: a checker proved it, code checked it, its quotes were
#: found, a model proposed it.
STATUSES = ("proved", "checked", "located", "proposed")


def _title(t: str) -> str:
    """A title as it is compared: case, spacing and closing punctuation do not count."""
    return re.sub(r"\s+", " ", (t or "").strip().lower()).rstrip(".:;")


def _sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()[:16]


def _read(p: Path) -> dict | None:
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _sitting_files(slug: str, unit: str) -> list[Path]:
    """A unit's sittings: those on disk, then those set aside by starting the unit over."""
    d = STATE / slug / "sittings"
    own = re.compile(r"%s(-\d+)?\.json$" % re.escape(unit))
    files = sorted(p for p in d.glob("%s*.json" % unit) if own.fullmatch(p.name)) if d.is_dir() else []
    aside = d / "_reset"
    if aside.is_dir():
        for folder in sorted(aside.glob("%s-*" % unit)):
            files += sorted(p for p in folder.glob("*.json") if own.fullmatch(p.name))
    return files


def _turn_of(slug: str, unit: str, quote: str) -> dict | None:
    """The tutor turn that holds `quote`: its sitting file, its index, and its idea when it has one."""
    if not quote.strip():
        return None
    for f in _sitting_files(slug, unit):
        rec = _read(f)
        for i, t in enumerate((rec or {}).get("turns") or []):
            if t.get("role") == "tutor" and locate(t.get("text") or "", quote):
                return {"file": f.relative_to(ROOT).as_posix(), "turn": i, "idea": t.get("idea")}
    return None


def _plans(slug: str) -> dict[str, dict]:
    d = STATE / slug / "plans"
    out = {}
    if d.is_dir():
        for p in sorted(d.glob("*.json")):
            rec = _read(p)
            if rec and rec.get("ideas"):
                out[p.stem] = rec
    return out


def build() -> dict:
    """The graph, from every kept record, as a dict (not written)."""
    nodes: list[dict] = []
    inputs: list[dict] = []
    for f in sorted(HOME.glob("*/*.json")):
        rec = _read(f)
        if not rec or "sittings" not in rec:
            continue  # an input file beside the records, not a record
        slug, unit = f.parent.name, f.stem
        inputs.append({"file": f.relative_to(ROOT).as_posix(), "sha": _sha(f)})
        for seq, kept in sorted((rec.get("sittings") or {}).items(), key=lambda kv: int(kv[0])):
            for n in kept.get("nodes") or []:
                math = n.get("math") or {}
                check = n.get("check") or {}
                form = n.get("categorical") or {}
                found = _turn_of(slug, unit, n.get("taught") or "")
                nodes.append({
                    "id": "taught:%s/%s/%s" % (slug, unit, n["id"]),
                    "kind": "taught",
                    "source": slug,
                    "unit": unit,
                    "unit_title": rec.get("title") or "",
                    "sitting": int(seq),
                    "node": n["id"],
                    "title": n.get("title") or "",
                    "what": n.get("kind") or "mathematics",
                    "statement": math.get("statement") or "",
                    "plain": math.get("plain") or "",
                    "taught": n.get("taught") or "",
                    "book_quote": n.get("book_quote") or "",
                    "kept": kept.get("made"),
                    "check": {"checker": check.get("checker"), "status": check.get("status")} if check else None,
                    "structure": (form.get("structure") or {}).get("kind") if isinstance(form.get("structure"), dict) else form.get("structure"),
                    "shape": form.get("shape"),
                    "framing": form.get("framing"),
                    "also_fits": sorted({a.get("framing") for a in form.get("also_fits") or [] if isinstance(a, dict) and a.get("framing")}),
                    "sureness": _sureness(form, check),
                    "turn": found,
                    "idea": None,
                    "gaps": [],
                })
    by_id = {n["id"]: n for n in nodes}

    # Each node's idea, from the turn that taught it and the unit's plan.
    unplaced: list[dict] = []
    plans: dict[str, dict[str, dict]] = {}
    for n in nodes:
        slug, unit = n["source"], n["unit"]
        if slug not in plans:
            plans[slug] = _plans(slug)
            for u, p in plans[slug].items():
                path = STATE / slug / "plans" / ("%s.json" % u)
                inputs.append({"file": path.relative_to(ROOT).as_posix(), "sha": _sha(path)})
        if not n["turn"]:
            unplaced.append({"node": n["id"], "why": "its quote of the tutor is in no turn of the unit's sittings"})
            continue
        k = n["turn"].get("idea")
        plan = plans[slug].get(unit)
        if not k:
            unplaced.append({"node": n["id"], "why": "taught by segments: its turn names no idea"})
        elif not plan or not (1 <= k <= len(plan["ideas"])):
            unplaced.append({"node": n["id"], "why": "its turn names idea %s, which its unit's plan does not hold" % k})
        else:
            n["idea"] = {"unit": unit, "index": k - 1, "title": plan["ideas"][k - 1].get("title") or ""}

    # Prerequisites: an idea's needs, by title, within its plan or an earlier unit's of the source.
    taught_ideas: dict[tuple[str, str, int], list[str]] = {}
    for n in nodes:
        if n["idea"]:
            taught_ideas.setdefault((n["source"], n["idea"]["unit"], n["idea"]["index"]), []).append(n["id"])
    edges: list[dict] = []
    for (slug, unit, idx), ids in sorted(taught_ideas.items()):
        plan = plans[slug][unit]
        idea = plan["ideas"][idx]
        for need in idea.get("needs") or []:
            target = None
            for u in [unit] + sorted((x for x in plans[slug] if x < unit), reverse=True):
                for j, other in enumerate(plans[slug][u]["ideas"]):
                    if (u, j) != (unit, idx) and _title(other.get("title") or "") == _title(need):
                        target = (u, j, other.get("title") or "")
                        break
                if target:
                    break
            if not target:
                for i in ids:
                    by_id[i]["gaps"].append({"needs": need, "why": "no idea of this source has that title"})
                continue
            to = taught_ideas.get((slug, target[0], target[1]))
            if not to:
                for i in ids:
                    by_id[i]["gaps"].append({"needs": target[2], "unit": target[0], "why": "that idea was never kept"})
                continue
            for a in ids:
                for b in to:
                    edges.append({
                        "kind": "needs", "from": a, "to": b, "status": "proposed",
                        "evidence": {"plan": "%s/%s" % (slug, unit), "idea": idea.get("title") or "", "needs": need,
                                     "made_by": "%s, %s" % (plan.get("workflow") or "plan of ideas", plan.get("model") or "?")},
                    })

    ideas = _ideas(nodes, edges)
    structures = _structures(nodes, ideas, edges)
    import compose
    import identity

    compositions = compose.standing(nodes, identity.forms())
    correspondences, outside, read_runs = _correspondences(nodes)
    inputs += read_runs
    nodes.sort(key=lambda n: n["id"])
    edges.sort(key=lambda e: (e["kind"], e["from"], e["to"]))
    unplaced.sort(key=lambda u: u["node"])
    inputs = sorted({i["file"]: i for i in inputs}.values(), key=lambda i: i["file"])
    return {
        "version": 1,
        "statuses": list(STATUSES),
        "inputs": inputs,
        "nodes": nodes,
        "ideas": ideas,
        "structures": structures,
        "edges": edges,
        "compositions": compositions,
        "correspondences": correspondences,
        "outside": outside,
        "unplaced": unplaced,
    }


#: The structures a form can take, as the diagrams draw them: its framing (taught.FRAMINGS), the
#: shapes it holds, and the kinds of a structure node (taught.STRUCTURES), each said plainly.
STRUCTURE_WORDS = {
    "morphism": "a map: each thing of one kind sent to a thing of another",
    "composite": "maps in order, one after another",
    "commutative": "a square: two ways round that agree",
    "recursive": "built from a base case and a step",
    "functor": "a map between whole structures that keeps their arrows",
    "natural-transformation": "a map between two such maps",
    "monoidal": "a way to combine two things into one, with a unit",
    "markov": "a step that depends only on where you are",
    "universal": "the one best thing with a property: every other factors through it",
    "hott": "a statement about paths and equality, in homotopy type theory",
    "decision": "a rule that chooses by a condition",
    "order": "one thing rises or falls with another",
    "decomposition": "everything of a kind splits into given parts",
    "correspondence": "a map between two domains that keeps a named relation",
}
#: A form's shapes, as the structures they are.
SHAPE_STRUCTURE = {"composites": "composite", "squares": "commutative", "recursions": "recursive"}
SURENESS = {"proved": 0, "checked": 1, "located": 2, "proposed": 3}


def _sureness(form: dict, check: dict) -> str:
    """How sure the form is: proved when it holds and every law is proved or true by definition,
    checked when it holds but a law rests on what the book says, proposed when it does not hold."""
    if not form or not form.get("holds"):
        return "proposed"
    laws = (check or {}).get("laws") or {}
    statuses = list(laws.values()) if isinstance(laws, dict) else [x.get("status") for x in laws if isinstance(x, dict)]
    if statuses and all(s in ("proved", "by definition") for s in statuses):
        return "proved"
    return "checked"


def _structures(nodes: list[dict], ideas: list[dict], edges: list[dict]) -> list[dict]:
    """The structures the ideas are instances of, and an "abstracts_to" link from each idea to each:
    its framing, its shapes and its structure kind as sure as its form (`sureness`); what it also
    fits, by a model's note, proposed. An idea of several nodes takes the surest of them."""
    by_id = {n["id"]: n for n in nodes}
    links: dict[tuple[str, str], dict] = {}
    for idea in ideas:
        for m in idea["members"]:
            n = by_id[m]
            sure = n.get("sureness") or "proposed"
            named = []
            if n.get("framing") in STRUCTURE_WORDS:
                named.append((n["framing"], sure, "its framing"))
            for k, sname in SHAPE_STRUCTURE.items():
                if isinstance(n.get("shape"), dict) and n["shape"].get(k):
                    named.append((sname, sure, "its shape"))
            if n.get("structure") in STRUCTURE_WORDS:
                named.append((n["structure"], sure, "its structure"))
            for f in n.get("also_fits") or []:
                if f in STRUCTURE_WORDS:
                    named.append((f, "proposed", "it also fits, by a model's note"))
            for sname, status, why in named:
                key = (idea["id"], "structure:" + sname)
                old = links.get(key)
                if old is None or SURENESS[status] < SURENESS[old["status"]]:
                    links[key] = {"kind": "abstracts_to", "from": idea["id"], "to": "structure:" + sname, "status": status,
                                  "evidence": {"by": why, "node": m}}
    used = sorted({to for (_, to) in links})
    edges.extend(links[k] for k in sorted(links))
    return [{"id": s, "name": s.split(":", 1)[1], "says": STRUCTURE_WORDS[s.split(":", 1)[1]],
             "ideas": sorted(i for (i, to) in links if to == s)} for s in used]


def _runs() -> list[Path]:
    """The engine's finished runs: <id>.json, or <id>.closed.json in its place when it was closed again."""
    if not DISCOVERIES.is_dir():
        return []
    out: dict[str, Path] = {}
    for p in sorted(DISCOVERIES.glob("*.json")):
        name = p.name
        if name.endswith(".input.json") or ".explain-" in name:
            continue
        base = name[: -len(".closed.json")] if name.endswith(".closed.json") else name[: -len(".json")]
        if name.endswith(".closed.json") or base not in out:
            out[base] = p
    return [out[k] for k in sorted(out)]


def _correspondences(nodes: list[dict]) -> tuple[list[dict], list[dict], list[dict]]:
    """The correspondences the engine's runs found from kept nodes: each from its node, to a kept
    node (found by its title), to a Mathlib declaration or to a structure of its own, with its kind
    and Lean's verdict. Refused ones are left out. Returns them, the outside partners, and the runs read."""
    by_id = {n["id"]: n for n in nodes}
    by_title: dict[str, list[str]] = {}
    for n in nodes:
        by_title.setdefault(n["title"].strip().lower(), []).append(n["id"])
    out, outside, read_runs = [], {}, []
    for p in _runs():
        rec = _read(p)
        if not rec or not isinstance(rec.get("hypotheses"), list):
            continue
        read_runs.append({"file": p.relative_to(ROOT).as_posix() if p.is_relative_to(ROOT) else p.as_posix(), "sha": _sha(p)})
        src = str(rec.get("from") or "")
        start = None
        if src.startswith("node:"):
            parts = src[5:].split("/")
            if len(parts) >= 4:
                start = "taught:%s/%s/%s" % (parts[0], parts[1], parts[-1])
        if start not in by_id:
            continue  # a run from pasted Lean, or a node no longer kept, joins nothing in the graph
        for k, h in enumerate(rec["hypotheses"]):
            status = CORRESPONDENCE_STATUS.get(h.get("status"))
            if not status:
                continue
            other_from = h.get("other_from") or "new"
            partner = None
            if other_from == "kept":
                hits = [i for i in by_title.get(str(h.get("other") or "").strip().lower(), []) if i != start]
                partner = hits[0] if len(hits) == 1 else None
            if partner is None:
                oid = "%s:%s" % ("mathlib" if other_from == "mathlib" else "outside", str(h.get("other") or "").strip() or "unnamed")
                outside[oid] = {"id": oid, "name": str(h.get("other") or "").strip(), "from": other_from}
            out.append({
                "id": "corr:%s#%d" % (p.stem.replace(".closed", ""), k), "run": p.name, "from": start,
                "to": partner or oid, "to_kept": partner is not None, "kind": h.get("kind") or "analogy",
                "title": h.get("title") or "", "mapping": h.get("mapping") or "", "preserves": h.get("preserves") or [],
                "status": status, "lean": h.get("status"),
            })
    out.sort(key=lambda c: c["id"])
    return out, [outside[k] for k in sorted(outside)], read_runs


def correspondences_of(graph: dict, node_id: str) -> list[dict]:
    """A taught node's correspondences, either way round."""
    return [{"kind": c["kind"], "title": c["title"], "with": c["to"] if c["from"] == node_id else c["from"],
             "mapping": c["mapping"], "status": c["status"]}
            for c in graph.get("correspondences") or [] if node_id in (c["from"], c["to"])]


def structures_of(graph: dict, node_id: str) -> list[dict]:
    """A taught node's structures, through its idea, each with how sure the link is."""
    n = next((x for x in graph["nodes"] if x["id"] == node_id), None)
    if not n or not n.get("concept"):
        return []
    said = {s["id"]: s for s in graph.get("structures") or []}
    return [{"structure": e["to"].split(":", 1)[1], "says": said.get(e["to"], {}).get("says", ""), "status": e["status"], "by": e["evidence"].get("by")}
            for e in graph["edges"] if e["kind"] == "abstracts_to" and e["from"] == n["concept"]]


def _ideas(nodes: list[dict], edges: list[dict]) -> list[dict]:
    """Ideas from the identity decisions that stand (identity.py): nodes decided the same share one
    idea; every other node is an idea of its own. Each node learns its idea (`concept`); `edges` gain
    "instance_of" (a node to its idea) and "case_of" (a specific idea to its general one)."""
    import identity

    ids = [n["id"] for n in nodes]
    parent = {i: i for i in ids}

    def root(i: str) -> str:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    standing = {k: d for k, d in identity.standing().items() if k[0] in parent and k[1] in parent}
    for (a, b), d in sorted(standing.items()):
        if d["verdict"] == "same":
            ra, rb = root(a), root(b)
            if ra != rb:
                parent[max(ra, rb)] = min(ra, rb)
    groups: dict[str, list[str]] = {}
    for i in sorted(ids):
        groups.setdefault(root(i), []).append(i)
    by_id = {n["id"]: n for n in nodes}
    ideas = []
    concept: dict[str, str] = {}
    for rep, members in sorted(groups.items()):
        iid = "idea:" + rep.split(":", 1)[1]
        for m in members:
            concept[m] = iid
            by_id[m]["concept"] = iid
        # A joined idea's link is as sure as the decisions that joined it: the learner's are checked,
        # a model's proposed; a node on its own is its own idea, which code knows.
        joined = [d for (a, b), d in standing.items() if d["verdict"] == "same" and a in members and b in members]
        status = "checked" if not joined or all(d["by"] == "learner" for d in joined) else "proposed"
        for m in members:
            edges.append({"kind": "instance_of", "from": m, "to": iid, "status": status,
                          "evidence": {"decided_by": sorted({d["by"] for d in joined})} if joined else {"alone": True}})
        ideas.append({"id": iid, "title": by_id[rep]["title"], "members": members,
                      "sources": sorted({by_id[m]["source"] for m in members})})
    for (a, b), d in sorted(standing.items()):
        if d["verdict"] == "case_of" and d.get("general") in (a, b):
            general, specific = (a, b) if d["general"] == a else (b, a)
            if concept[general] != concept[specific]:
                edges.append({"kind": "case_of", "from": concept[specific], "to": concept[general],
                              "status": "checked" if d["by"] == "learner" else "proposed",
                              "evidence": {"decided_by": d["by"], "reason": d.get("reason", "")}})
    return ideas


def taught_links(graph: dict) -> list[dict]:
    """Every link between two taught nodes: the edges between them (needs), and those an idea makes:
    "same_idea" between its instances, "case_of" between the instances of a specific idea and of its
    general one. Search spreads along these; the agent walks them."""
    by_id = {n["id"] for n in graph["nodes"]}
    ideas = {i["id"]: i for i in graph.get("ideas") or []}
    out = [e for e in graph["edges"] if e["from"] in by_id and e["to"] in by_id]
    inst = {e["from"]: e for e in graph["edges"] if e["kind"] == "instance_of"}
    for i in ideas.values():
        ms = i["members"]
        for x in range(len(ms)):
            for y in range(x + 1, len(ms)):
                st = "proposed" if "proposed" in (inst.get(ms[x], {}).get("status"), inst.get(ms[y], {}).get("status")) else "checked"
                out.append({"kind": "same_idea", "from": ms[x], "to": ms[y], "status": st})
    for e in graph["edges"]:
        if e["kind"] == "case_of" and e["from"] in ideas and e["to"] in ideas:
            for a in ideas[e["from"]]["members"]:
                for b in ideas[e["to"]]["members"]:
                    out.append({"kind": "case_of", "from": a, "to": b, "status": e["status"]})
    # A correspondence between two kept nodes: what joins two sources.
    for c in graph.get("correspondences") or []:
        if c.get("to_kept") and c["from"] in by_id and c["to"] in by_id:
            out.append({"kind": "corresponds", "from": c["from"], "to": c["to"], "status": c["status"], "correspondence": c["kind"]})
    # A composition: each part is part of its composite.
    for c in graph.get("compositions") or []:
        for p in c["parts"]:
            if p in by_id and c["composite"] in by_id:
                out.append({"kind": "part_of", "from": p, "to": c["composite"], "status": c["status"], "composition": c["id"]})
    return out


def write(graph: dict) -> Path:
    OUT.mkdir(parents=True, exist_ok=True)
    p = OUT / "graph.json"
    p.write_text(json.dumps(graph, indent=1, ensure_ascii=False, sort_keys=True) + "\n", encoding="utf-8", newline="")
    return p


def read() -> dict | None:
    return _read(OUT / "graph.json")


def part(graph: dict, source: str | None) -> dict:
    """A source's part of the graph: its nodes and the edges among them. All of it without a source."""
    if not source:
        return graph
    ids = {n["id"] for n in graph["nodes"] if n["source"] == source}
    ideas = [i for i in graph.get("ideas") or [] if set(i["members"]) & ids]
    ids |= {i["id"] for i in ideas}
    structures = [s for s in graph.get("structures") or [] if set(s["ideas"]) & ids]
    ids |= {s["id"] for s in structures}
    comps = [c for c in graph.get("compositions") or [] if c["composite"] in ids]
    corrs = [c for c in graph.get("correspondences") or [] if c["from"] in ids or c["to"] in ids]
    return {**graph, "nodes": [n for n in graph["nodes"] if n["id"] in ids], "ideas": ideas, "structures": structures, "compositions": comps, "correspondences": corrs,
            "edges": [e for e in graph["edges"] if e["from"] in ids and e["to"] in ids],
            "unplaced": [u for u in graph["unplaced"] if u["node"] in ids]}


# ------------------------------------------------------------------ the index and find (step 2)

Embed = Callable[[list[str]], list[list[float]]]


class EmbedUnavailable(RuntimeError):
    pass


def ollama_embed(texts: list[str], model: str | None = None) -> list[list[float]]:
    """Vectors for `texts` from Ollama's embedding model on this machine."""
    model = model or embed_model()
    body = json.dumps({"model": model, "input": texts}).encode("utf-8")
    req = urllib.request.Request(OLLAMA + "/api/embed", data=body, headers={"content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            out = json.loads(r.read().decode("utf-8"))
    except (urllib.error.URLError, OSError, ValueError) as e:
        raise EmbedUnavailable("the embedding model did not answer (%s at %s): %s" % (model, OLLAMA, e)) from e
    vecs = out.get("embeddings")
    if not isinstance(vecs, list) or len(vecs) != len(texts):
        raise EmbedUnavailable("the embedding model gave %s vectors for %d texts" % (len(vecs or []), len(texts)))
    return vecs


def embed_text(n: dict) -> str:
    """What a node is found by meaning by: its title, its plain English and its statement."""
    return "\n".join(x for x in (n.get("title"), n.get("plain"), n.get("statement")) if x)


#: A symbol in a question or a statement: a LaTeX command, or a run of characters that are not
#: letters, digits or spaces (arrows, operators, Greek letters...).
SYMBOL = re.compile(r"\\[A-Za-z]+|[^\w\s$(){}\[\],.;:!?'\"-]+|[\u0370-\u03ff]")


def symbols(text: str) -> set[str]:
    return {m.group(0) for m in SYMBOL.finditer(text or "")}


def index(graph: dict, embed: Embed | None = None, model: str | None = None) -> dict:
    """Make `graph.db` from `graph`: nodes, edges, the word index and the vectors. Vectors already
    made for the same text by the same model are kept; the rest are made. Returns what was done."""
    model = model or embed_model()
    if embed is None and model:
        embed = lambda texts: ollama_embed(texts, model)  # noqa: E731
    OUT.mkdir(parents=True, exist_ok=True)
    db = OUT / "graph.db"
    old: dict[str, tuple[str, bytes, int]] = {}
    if db.exists():
        try:
            # Closed at once: on Windows an open handle keeps the file from being replaced below.
            c0 = sqlite3.connect(db)
            try:
                for i, sha, v, dim in c0.execute("select id, sha, v, dim from vectors where model = ?", (model,)):
                    old[i] = (sha, v, dim)
            finally:
                c0.close()
        except sqlite3.Error:
            old = {}
    tmp = OUT / "graph.db.tmp"
    tmp.unlink(missing_ok=True)
    c = sqlite3.connect(tmp)
    c.executescript("""
        create table nodes (id text primary key, source text, unit text, title text, plain text, statement text,
                            taught text, book_quote text);
        create table edges (kind text, src text, dst text, status text);
        create table vectors (id text primary key, model text, sha text, dim integer, v blob);
        create virtual table words using fts5(id unindexed, title, plain, statement, taught, book_quote,
                                              tokenize = 'unicode61 remove_diacritics 2');
    """)
    for n in graph["nodes"]:
        row = (n["id"], n["source"], n["unit"], n["title"], n["plain"], n["statement"], n["taught"], n["book_quote"])
        c.execute("insert into nodes values (?,?,?,?,?,?,?,?)", row)
        c.execute("insert into words values (?,?,?,?,?,?)", (n["id"], n["title"], n["plain"], n["statement"], n["taught"], n["book_quote"]))
    for e in taught_links(graph):
        c.execute("insert into edges values (?,?,?,?)", (e["kind"], e["from"], e["to"], e["status"]))
    kept, todo = 0, []
    for n in graph["nodes"]:
        text = embed_text(n)
        sha = hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]
        if n["id"] in old and old[n["id"]][0] == sha:
            c.execute("insert into vectors values (?,?,?,?,?)", (n["id"], model, sha, old[n["id"]][2], old[n["id"]][1]))
            kept += 1
        else:
            todo.append((n["id"], sha, text))
    made, why = 0, None
    if todo and embed is not None:
        import numpy as np

        try:
            for at in range(0, len(todo), 32):
                batch = todo[at:at + 32]
                for (i, sha, _), v in zip(batch, embed([t for _, _, t in batch])):
                    a = np.asarray(v, dtype=np.float32)
                    c.execute("insert into vectors values (?,?,?,?,?)", (i, model, sha, int(a.shape[0]), a.tobytes()))
                    made += 1
        except EmbedUnavailable as e:
            why = str(e)
    elif todo:
        why = "no embedding model was asked"
    c.commit()
    c.close()
    os.replace(tmp, db)
    return {"path": str(db), "nodes": len(graph["nodes"]), "vectors_kept": kept, "vectors_made": made,
            "vectors_missing": len(todo) - made, "why": why, "model": model}


def _words_query(q: str) -> str:
    """A question as an FTS5 query: its words, each quoted, any of them."""
    toks = [t for t in re.findall(r"\w+", q.lower()) if len(t) > 1 and t not in FILLER]
    return " OR ".join('"%s"' % t for t in dict.fromkeys(toks))


def find(question: str, k: int = 5, embed: Embed | None = None, model: str | None = None, no_meaning: bool = False) -> dict:
    """The nodes `question` is about, best first, each with why it was found."""
    model = model or embed_model()
    if embed is None and not no_meaning:
        embed = lambda texts: ollama_embed(texts, model)  # noqa: E731
    db = OUT / "graph.db"
    if not db.exists():
        raise FileNotFoundError("no index yet: run `graph.py build`")
    c = sqlite3.connect(db)
    nodes = {r[0]: {"id": r[0], "source": r[1], "unit": r[2], "title": r[3], "statement": r[4]}
             for r in c.execute("select id, source, unit, title, statement from nodes")}
    rankings: dict[str, list[str]] = {}
    notes: list[str] = []

    # Words: BM25 over the node's text.
    wq = _words_query(question)
    if wq:
        rankings["words"] = [r[0] for r in c.execute("select id from words where words match ? order by bm25(words) limit 50", (wq,))]

    # Meaning: cosine between the question's vector and every node's.
    rows = list(c.execute("select id, dim, v from vectors where model = ?", (model,)))
    if rows and embed is not None:
        import numpy as np

        try:
            qv = np.asarray(embed([query_text(question, model)])[0], dtype=np.float32)
            ids = [r[0] for r in rows]
            m = np.stack([np.frombuffer(r[2], dtype=np.float32) for r in rows])
            sims = (m @ qv) / (np.linalg.norm(m, axis=1) * (np.linalg.norm(qv) or 1.0) + 1e-9)
            order = np.argsort(-sims)
            # Only what is close to the best match counts: every node has some cosine, and ranking
            # the unrelated ones would hand them a share of what is found.
            top = float(sims[order[0]])
            keep = [j for j in order[:50] if sims[j] >= max(MIN_COSINE, top - COSINE_BAND)]
            rankings["meaning"] = [ids[j] for j in keep]
            cos = {ids[j]: float(sims[j]) for j in keep}
        except EmbedUnavailable as e:
            notes.append("found without meaning: %s" % e)
            cos = {}
    else:
        cos = {}
        if not rows:
            notes.append("found without meaning: no vectors in the index (run `graph.py build` with the embedding model up)")

    # Form: the symbols the question shares with a statement.
    qs = symbols(question)
    if qs:
        shared = sorted(((len(qs & symbols(n["statement"])), i) for i, n in nodes.items()), key=lambda t: (-t[0], t[1]))
        rankings["form"] = [i for s_, i in shared if s_ > 0]

    # Fuse the rankings, then spread along the edges from what was found.
    fused: dict[str, float] = {}
    for ranking in rankings.values():
        for r, i in enumerate(ranking):
            fused[i] = fused.get(i, 0.0) + 1.0 / (RRF_K + r + 1)
    edges = list(c.execute("select src, dst from edges"))
    c.close()
    top = max(fused.values(), default=0.0)
    score = {i: v / top for i, v in fused.items()} if top else {}
    if fused and edges:
        import networkx as nx

        g = nx.Graph()
        g.add_nodes_from(nodes)
        g.add_edges_from(edges)
        seeds = sorted(fused, key=lambda i: (-fused[i], i))[:SEEDS]
        total = sum(fused[i] for i in seeds)
        pr = nx.pagerank(g, alpha=0.85, personalization={i: (fused[i] / total if i in seeds else 0.0) for i in nodes})
        prmax = max(pr.values()) or 1.0
        for i, v in pr.items():
            # A node reached by spreading, and not found, scores below every node that was.
            if v > 1e-9 and (i in score or g.degree(i)):
                score[i] = score.get(i, 0.0) + SPREAD * v / prmax
    best = sorted((i for i in score if i in nodes), key=lambda i: (-score[i], i))[:k]
    out = []
    for i in best:
        why = {how: ranking.index(i) + 1 for how, ranking in rankings.items() if i in ranking}
        if i not in fused:
            why["spread"] = True
        if i in cos:
            why["cosine"] = round(cos[i], 3)
        out.append({**nodes[i], "score": round(score[i], 5), "why": why})
    return {"question": question, "found": out, "ways": sorted(rankings), "notes": notes}


def summary(graph: dict) -> str:
    joined = [i for i in graph.get("ideas") or [] if len(i["members"]) > 1]
    lines = ["%d taught node(s), %d idea(s) (%d joining two or more), %d edge(s), %d unplaced" % (
        len(graph["nodes"]), len(graph.get("ideas") or []), len(joined), len(graph["edges"]), len(graph["unplaced"]))]
    by_source: dict[str, list[dict]] = {}
    for n in graph["nodes"]:
        by_source.setdefault(n["source"], []).append(n)
    for s, ns in sorted(by_source.items()):
        lines.append("  %s: %d node(s) in %d unit(s)" % (s, len(ns), len({n["unit"] for n in ns})))
        for n in ns:
            idea = " (idea: %s)" % n["idea"]["title"] if n["idea"] else ""
            check = " [%s %s]" % (n["check"]["checker"], n["check"]["status"]) if n.get("check") else ""
            lines.append("    %s %s%s%s" % (n["unit"], n["title"], idea, check))
            for g in n["gaps"]:
                lines.append("      gap: needs %s (%s)" % (g["needs"], g["why"]))
    for i in joined:
        lines.append("  one idea, %s: %s" % (i["title"], ", ".join(i["members"])))
    for s in graph.get("structures") or []:
        lines.append("  structure %s (%s): %d idea(s)" % (s["name"], s["says"], len(s["ideas"])))
    for c in graph.get("compositions") or []:
        lines.append("  composition (%s): %s <- %s" % (c["strength"], c["composite"], " + ".join(c["parts"])))
    for c in graph.get("correspondences") or []:
        lines.append("  correspondence (%s, %s): %s ~ %s: %s" % (c["kind"], c["status"], c["from"], c["to"], c["title"]))
    for e in graph["edges"]:
        if e["kind"] in ("needs", "case_of"):
            lines.append("  %s: %s -> %s (%s)" % (e["kind"], e["from"], e["to"], e["status"]))
    for u in graph["unplaced"]:
        lines.append("  unplaced: %s: %s" % (u["node"], u["why"]))
    return "\n".join(lines)


def main() -> None:
    # Titles hold symbols (an arrow, a Greek letter) the Windows console cannot print otherwise.
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build", help="build knowledge/graph/graph.json from every kept node")
    b.add_argument("--json", action="store_true")
    f = sub.add_parser("find", help="the nodes a question is about")
    f.add_argument("question")
    f.add_argument("--k", type=int, default=5)
    f.add_argument("--json", action="store_true")
    cal = sub.add_parser("calibrate", help="the meaning floor a Sandbox set of questions argues for")
    cal.add_argument("set", help="a graphqa set, as graphqa-core")
    s = sub.add_parser("show", help="what the graph holds")
    s.add_argument("--source", help="one source's part")
    s.add_argument("--json", action="store_true")
    args = ap.parse_args()
    if args.cmd == "build":
        g = build()
        p = write(g)
        ix = index(g)
        print(json.dumps({"path": str(p), "nodes": len(g["nodes"]), "edges": len(g["edges"]), "unplaced": len(g["unplaced"]), "index": ix})
              if args.json else "%s\n%s\nindex: %d vector(s) made, %d kept, %d missing%s" % (
                  p, summary(g), ix["vectors_made"], ix["vectors_kept"], ix["vectors_missing"], " (%s)" % ix["why"] if ix["why"] else ""))
        return
    if args.cmd == "calibrate":
        from sandbox_tasks.graphqa import calibrate

        r = calibrate(args.set)
        print("model %s, floor now %.2f" % (r["model"], r["now"]))
        print("right (key nodes), lowest cosines first:")
        for x in r["right"][:12]:
            print("  %.3f  %s  <- %s" % (x["cosine"], x["node"].split("/", 1)[-1], x["question"]))
        print("wrong, highest cosines first:")
        for x in r["wrong"]:
            print("  %.3f  %s  <- %s" % (x["cosine"], x["node"].split("/", 1)[-1], x["question"]))
        b = r["highest_floor_keeping_every_right"]
        print("the highest floor that keeps every right one: %s" % (
            "%.2f (lets %d of %d wrong through)" % (b["floor"], b["wrong_let_through"], b["wrong"]) if b else "none"))
        return
    if args.cmd == "find":
        r = find(args.question, args.k)
        if args.json:
            print(json.dumps(r, indent=1, ensure_ascii=False))
            return
        for note in r["notes"]:
            print("(%s)" % note)
        for j, n in enumerate(r["found"], 1):
            print("%d. %s  [%s %s]  %s" % (j, n["title"], n["source"], n["unit"], ", ".join("%s %s" % kv for kv in n["why"].items())))
        if not r["found"]:
            print("nothing found")
        return
    g = read()
    if g is None:
        sys.exit("no graph yet: run `graph.py build`")
    g = part(g, args.source)
    print(json.dumps(g, indent=1, ensure_ascii=False) if args.json else summary(g))


if __name__ == "__main__":
    main()
