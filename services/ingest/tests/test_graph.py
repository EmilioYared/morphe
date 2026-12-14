"""The knowledge graph, step 1: taught nodes from kept records, their ideas, the prerequisites."""
from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))

import graph  # noqa: E402

FAILED = 0


def check(name: str, ok: bool) -> None:
    global FAILED
    print("  %s  %s" % ("ok  " if ok else "FAIL", name))
    FAILED += not ok


def put(p: Path, doc) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(doc), encoding="utf-8")


def node(i: str, title: str, taught: str) -> dict:
    return {"id": i, "title": title, "kind": "mathematics", "taught": taught, "book_quote": "",
            "math": {"statement": "$x$", "plain": "%s, plainly" % title}, "check": {"checker": "lean", "status": "proved"},
            "categorical": {"structure": {"kind": "order", "law": "x <= y"}, "shape": "order"}}


def main() -> None:
    with tempfile.TemporaryDirectory() as d:
        root = Path(d)
        graph.ROOT, graph.HOME, graph.STATE, graph.OUT = root, root / "knowledge" / "taught", root / "state", root / "knowledge" / "graph"
        st = graph.STATE / "bk"
        # Unit 001-01: three ideas; B needs A, C needs "Never kept" (an idea of unit 001-01 no node holds).
        put(st / "plans" / "001-01.json", {"workflow": "unit@v3", "model": "sonnet", "ideas": [
            {"title": "Idea A", "needs": []},
            {"title": "Idea B", "needs": ["idea a"]},
            {"title": "Idea C", "needs": ["Never kept"]},
            {"title": "Never kept", "needs": []},
        ]})
        # Unit 002-01: one idea, needing an idea of the earlier unit.
        put(st / "plans" / "002-01.json", {"ideas": [{"title": "Idea D", "needs": ["Idea B"]}]})
        # Its sittings: unit 001-01's current one, and an earlier one set aside by starting over.
        put(st / "sittings" / "001-01.json", {"turns": [
            {"role": "tutor", "idea": 1, "text": "A is the first idea, plainly put."},
            {"role": "learner", "text": "Next."},
            {"role": "tutor", "idea": 2, "text": "B rests on A, and here is why."},
        ]})
        put(st / "sittings" / "_reset" / "001-01-20261201-100000" / "001-01.json", {"turns": [
            {"role": "tutor", "idea": 3, "text": "C was taught in a sitting since set aside."},
        ]})
        put(st / "sittings" / "002-01.json", {"turns": [{"role": "tutor", "idea": 1, "text": "D follows from B."}]})
        put(st / "sittings" / "003-01.json", {"turns": [{"role": "tutor", "text": "E, taught by segments."}]})
        put(graph.HOME / "bk" / "001-01.json", {"title": "One", "sittings": {"1": {"made": "2026-12-01", "nodes": [
            node("S1-N1", "Node A", "A is the first idea"),
            node("S1-N2", "Node B", "B rests on A"),
            node("S1-N3", "Node C", "C was taught in a sitting since set aside"),
            node("S1-N4", "Invented", "words the tutor never said"),
        ]}}})
        put(graph.HOME / "bk" / "002-01.json", {"title": "Two", "sittings": {"1": {"nodes": [node("S1-N1", "Node D", "D follows from B")]}}})
        put(graph.HOME / "bk" / "003-01.json", {"title": "Three", "sittings": {"1": {"nodes": [node("S1-N1", "Node E", "E, taught by segments")]}}})
        put(graph.HOME / "bk" / "20261130-input.json", {"not": "a record"})

        g = graph.build()
        ids = {n["id"]: n for n in g["nodes"]}
        check("every kept node is a taught node, and an input beside the records is not", len(g["nodes"]) == 6)
        a, b, c, dd = (ids["taught:bk/%s" % k] for k in ("001-01/S1-N1", "001-01/S1-N2", "001-01/S1-N3", "002-01/S1-N1"))
        check("a node knows the idea its turn taught", a["idea"] == {"unit": "001-01", "index": 0, "title": "Idea A"})
        check("a node taught in a sitting set aside is still placed", c["idea"] and c["idea"]["title"] == "Idea C")
        check("its provenance: source, unit, sitting, check", (a["source"], a["unit"], a["sitting"], a["check"]["status"]) == ("bk", "001-01", 1, "proved"))
        edges = {(e["from"], e["to"]) for e in g["edges"]}
        check("B needs A (titles compared without case)", (b["id"], a["id"]) in edges)
        check("D needs B, an idea of an earlier unit", (dd["id"], b["id"]) in edges)
        check("prerequisites are proposed: the plan is a model's", all(e["status"] == "proposed" for e in g["edges"] if e["kind"] == "needs"))
        check("every node is its own idea while nothing joins them", len(g["ideas"]) == 6 and all(len(i["members"]) == 1 for i in g["ideas"]))
        check("a need never kept is a gap on the node", c["gaps"] == [{"needs": "Never kept", "unit": "001-01", "why": "that idea was never kept"}])
        why = {u["node"]: u["why"] for u in g["unplaced"]}
        check("a quote found in no turn leaves its node unplaced", "no turn" in why.get("taught:bk/001-01/S1-N4", ""))
        check("a node taught by segments has no idea, and says so", "segments" in why.get("taught:bk/003-01/S1-N1", ""))
        p = graph.write(g)
        first = p.read_bytes()
        graph.write(graph.build())
        check("the same input gives the same bytes", p.read_bytes() == first)
        check("a source's part holds its nodes and the edges among them", len(graph.part(g, "bk")["edges"]) == len(g["edges"]) and graph.part(g, "other")["nodes"] == [])
        check("the summary names the gap", "gap: needs Never kept" in graph.summary(g))

        # Step 2: the index and find, with a stand-in for the embedding model: a word's meaning is a
        # fixed vector, so "joining" means what "composition" does.
        MEANS = {"composition": 0, "joining": 0, "compose": 0, "order": 1, "ranking": 1, "first": 2, "rests": 3}
        calls = []

        def fake(texts):
            calls.append(len(texts))
            out = []
            for t in texts:
                v = [0.0] * 5
                # A question is embedded after its instruction; the stand-in reads only the question.
                for w in t.split("Query:")[-1].lower().split():
                    # A word that means something weighs more than the filler around it, as in a real model.
                    v[MEANS.get(w.strip(".,"), 4)] += 4.0 if w.strip(".,") in MEANS else 0.5
                out.append(v)
            return out

        nodes2 = [dict(n) for n in g["nodes"]]
        for n in nodes2:
            if n["title"] == "Node A":
                n["plain"], n["statement"] = "composition of two maps", r"$g \circ f$"
            if n["title"] == "Node D":
                n["plain"] = "an order on the ideas"
        g2 = {**g, "nodes": nodes2}
        info = graph.index(g2, embed=fake, model="fake")
        check("the index holds every node, each embedded once", info["nodes"] == 6 and info["vectors_made"] == 6 and info["vectors_kept"] == 0)
        again = graph.index(g2, embed=fake, model="fake")
        check("an unchanged node keeps its vector: nothing is embedded again", again["vectors_made"] == 0 and again["vectors_kept"] == 6)
        r = graph.find("composition", k=3, embed=fake, model="fake")
        check("found by words", r["found"][0]["title"] == "Node A" and "words" in r["found"][0]["why"])
        r = graph.find("joining", k=3, embed=fake, model="fake")
        check("found by meaning, with no word in common", r["found"][0]["title"] == "Node A" and "meaning" in r["found"][0]["why"] and "words" not in r["found"][0]["why"])
        r = graph.find(r"what is \circ", k=3, embed=None, model="fake")
        check("found by form: a LaTeX command shared with the statement", r["found"] and r["found"][0]["title"] == "Node A" and "form" in r["found"][0]["why"])
        check("without the embedding model it says it found without meaning", any("without meaning" in x for x in graph.find("ranking", embed=lambda t: (_ for _ in ()).throw(graph.EmbedUnavailable("down")), model="fake")["notes"]))
        r = graph.find("Node B", k=6, embed=None, model="fake")
        ids2 = [n["id"] for n in r["found"]]
        check("spread: what the found node needs comes with it", "taught:bk/001-01/S1-N1" in ids2 and any(n.get("why", {}).get("spread") or "words" in n["why"] for n in r["found"]))
        check("a question of filler words finds nothing by words", not graph.find("what is it that I have learned?", embed=None, model="fake")["found"])
        other = graph.index(g2, embed=fake, model="fake-2")
        check("another embedding model makes every vector again", other["vectors_made"] == 6 and other["vectors_kept"] == 0)
        import os
        os.environ["KE_EMBED_MODEL"] = "one-run-model"
        check("KE_EMBED_MODEL chooses the model for one run", graph.embed_model() == "one-run-model")
        del os.environ["KE_EMBED_MODEL"]
        broken = graph.index(g2, embed=lambda t: (_ for _ in ()).throw(graph.EmbedUnavailable("down")), model="other")
        check("an index made with the model down says so, and holds no vectors for it", broken["vectors_missing"] == 6 and "down" in (broken["why"] or ""))
        check("the symbols of a statement include Greek letters and LaTeX commands", graph.symbols(r"$\alpha \circ β ≤ x$") >= {r"\alpha", r"\circ", "β", "≤"})

    test_identity()
    print("\n%d failed" % FAILED)
    raise SystemExit(1 if FAILED else 0)



def test_identity() -> None:
    """Step 2: ideas, from candidates (form, meaning), a check, and the learner's say."""
    import identity

    scale = {"framing": "morphism", "shape": {}, "laws": [{"statement": "x"}],
             "declarations": [{"name": "Vec", "kind": "type", "signature": "Vec : Type"},
                              {"name": "scale", "kind": "function", "signature": "scale : ℝ × Vec → Vec"}]}
    stretch = {"framing": "morphism", "shape": {}, "laws": [{"statement": "y"}],
               "declarations": [{"name": "Arrow", "kind": "type", "signature": "Arrow : Type"},
                                {"name": "stretch", "kind": "function", "signature": "stretch : ℝ × Arrow → Arrow"}]}
    other = {"framing": "commutative", "shape": {}, "laws": [{"statement": "z"}],
             "declarations": [{"name": "add", "kind": "function", "signature": "add : V × V → V"}]}
    check("one form under other names has one signature", identity.signature(scale) == identity.signature(stretch))
    check("another form has another", identity.signature(scale) != identity.signature(other))
    check("a node with no form has none", identity.signature({}) is None)
    ctx_v = {"framing": "morphism", "shape": {}, "laws": [], "context": [{"name": "V", "type": "Type"}, {"name": "ℝ", "type": "Type"}],
             "declarations": [{"name": "coords", "kind": "function", "signature": "coords : V → ℝ × ℝ"}]}
    ctx_w = {"framing": "morphism", "shape": {}, "laws": [], "context": [{"name": "Arrows", "type": "Type"}],
             "declarations": [{"name": "toPair", "kind": "function", "signature": "toPair : Arrows → ℝ × ℝ"}]}
    check("a type named in the context is renamed too; the numbers keep their name",
          identity.signature(ctx_v) == identity.signature(ctx_w) and "ℝ × ℝ" in identity.signature(ctx_v))

    with tempfile.TemporaryDirectory() as d:
        root = Path(d)
        graph.ROOT, graph.HOME, graph.STATE, graph.OUT = root, root / "knowledge" / "taught", root / "state", root / "knowledge" / "graph"

        def kept(i, title, form):
            n = node(i, title, "said " + title)
            n["categorical"] = form
            return n

        put(graph.HOME / "la" / "001-01.json", {"title": "One", "sittings": {"1": {"nodes": [kept("S1-N1", "Scalar multiplication", scale), kept("S1-N2", "Addition", other)]}}})
        put(graph.HOME / "phys" / "002-01.json", {"title": "Two", "sittings": {"1": {"nodes": [kept("S1-N1", "Stretching an arrow", stretch)]}}})
        g = graph.build()
        S, A, P = "taught:la/001-01/S1-N1", "taught:la/001-01/S1-N2", "taught:phys/002-01/S1-N1"
        import numpy as np
        vecs = {S: np.array([1.0, 0, 0]), P: np.array([0.95, 0.1, 0]), A: np.array([0, 1.0, 0])}
        cs = identity.candidates(g, vectors=vecs)
        check("candidates: the pair with one signature and close vectors, and only it",
              [(c["a"], c["b"]) for c in cs] == [(S, P)] and "signature" in cs[0]["why"] and cs[0]["why"]["cosine"] >= 0.8)

        def model(reply):
            return lambda message, brief: {"text": json.dumps(reply), "cost_usd": 0}

        by = {n["id"]: n for n in g["nodes"]}
        r = identity.judge(by[S], by[P], model({"verdict": "same", "general": None, "reason": "both scale a vector by a number"}))
        check("the check's verdict, with its reason", r["verdict"] == "same" and "scale" in r["reason"])
        r = identity.judge(by[S], by[P], model({"verdict": "case_of", "reason": "no general named"}))
        check("a case_of naming no general one is refused, twice: no decision", r["verdict"] is None and r["problems"])

        doc = identity.read()
        doc["decisions"].append({"a": S, "b": P, "verdict": "same", "general": None, "reason": "r", "by": "model:local identity@v1", "evidence": {}, "made": "2026-12-03"})
        identity.write(doc)
        g = graph.build()
        joined = [i for i in g["ideas"] if len(i["members"]) == 2]
        check("decided the same by a model: one idea across two sources, its links proposed",
              len(joined) == 1 and joined[0]["sources"] == ["la", "phys"]
              and all(e["status"] == "proposed" for e in g["edges"] if e["kind"] == "instance_of" and e["from"] in (S, P)))
        check("each node knows its idea", by_concept(g, S) == by_concept(g, P))
        links = graph.taught_links(g)
        check("the same idea is a link between its instances, for search and the agent", any(l["kind"] == "same_idea" and {l["from"], l["to"]} == {S, P} for l in links))

        identity.set_decision(S, P, "different")
        g = graph.build()
        check("the learner's decision overrides the model's: two ideas again", by_concept(g, S) != by_concept(g, P))
        identity.set_decision(S, P, "case_of", general=S)
        g = graph.build()
        ce = [e for e in g["edges"] if e["kind"] == "case_of"]
        check("a case_of is an edge from the specific idea to the general one, never a merge",
              len(ce) == 1 and ce[0]["from"] == by_concept(g, P) and ce[0]["to"] == by_concept(g, S) and ce[0]["status"] == "checked")
        graph.write(g)
        check("graph.json's ideas survive a write and a read", graph.read()["ideas"] == g["ideas"])

    test_structures()
    test_compositions()
    test_correspondences()
    test_review()



def test_structures() -> None:
    """Step 3: the structures each idea is an instance of, as sure as its form."""
    with tempfile.TemporaryDirectory() as d:
        root = Path(d)
        graph.ROOT, graph.HOME, graph.STATE, graph.OUT = root, root / "knowledge" / "taught", root / "state", root / "knowledge" / "graph"

        def kept(i, title, form, laws):
            n = node(i, title, "said " + title)
            n["categorical"] = form
            n["check"] = {"checker": "lean", "status": "checked", "laws": laws}
            return n

        comp = {"framing": "composite", "holds": True, "shape": {"composites": [{"chain": ["f", "g"]}]}, "also_fits": [{"framing": "morphism"}]}
        order = {"framing": "morphism", "holds": True, "structure": {"kind": "order", "law": "x <= y"}, "shape": {}}
        loose = {"framing": "recursive", "holds": False, "shape": {}}
        put(graph.HOME / "s" / "001-01.json", {"title": "One", "sittings": {"1": {"nodes": [
            kept("S1-N1", "Adding", comp, {"sumDef": "proved", "tail": "by definition"}),
            kept("S1-N2", "Ranking", order, {"rises": "the book says"}),
            kept("S1-N3", "Unchecked", loose, {}),
        ]}}})
        g = graph.build()
        st = {s["name"]: s for s in g["structures"]}
        check("the structures in use, each said plainly", set(st) == {"composite", "morphism", "order", "recursive"} and "one after another" in st["composite"]["says"])
        links = {(e["from"].split("/")[-1], e["to"]): e for e in g["edges"] if e["kind"] == "abstracts_to"}
        check("a form that holds with every law proved or by definition: proved", links[("S1-N1", "structure:composite")]["status"] == "proved")
        check("what it also fits, by a model's note: proposed", links[("S1-N1", "structure:morphism")]["status"] == "proposed")
        check("a law that rests on the book: checked, and its structure kind is a structure", links[("S1-N2", "structure:order")]["status"] == "checked"
              and links[("S1-N2", "structure:morphism")]["status"] == "checked")
        check("a form that does not hold: proposed", links[("S1-N3", "structure:recursive")]["status"] == "proposed")
        s = graph.structures_of(g, "taught:s/001-01/S1-N2")
        check("a node's structures, through its idea", {x["structure"] for x in s} == {"morphism", "order"})
        check("a source's part keeps its structures", {x["name"] for x in graph.part(g, "s")["structures"]} == set(st))


def test_compositions() -> None:
    """Step 4: compositions, built from the forms by code, proposed by a model, the learner's say."""
    import compose

    with tempfile.TemporaryDirectory() as d:
        root = Path(d)
        graph.ROOT, graph.HOME, graph.STATE, graph.OUT = root, root / "knowledge" / "taught", root / "state", root / "knowledge" / "graph"

        def kept(i, title, form):
            n = node(i, title, "said " + title)
            n["categorical"] = form
            return n

        add = {"framing": "morphism", "declarations": [{"name": "add", "kind": "function", "signature": "add : V × V → V"}], "laws": []}
        scale = {"framing": "morphism", "declarations": [{"name": "scale", "kind": "function", "signature": "scale : ℝ × V → V"}], "laws": []}
        combo = {"framing": "composite", "declarations": [{"name": "lin", "kind": "function", "signature": "lin : ℝ × V × V → V"}],
                 "laws": [{"statement": "lin (a, u, v) = add (scale (a, u), v)"}]}
        lone = {"framing": "morphism", "declarations": [{"name": "norm", "kind": "function", "signature": "norm : V → ℝ"}], "laws": [{"statement": "norm v ≥ 0"}]}
        put(graph.HOME / "la" / "001-01.json", {"title": "One", "sittings": {"1": {"nodes": [
            kept("S1-N1", "Addition", add), kept("S1-N2", "Scaling", scale), kept("S1-N3", "Linear combination", combo), kept("S1-N4", "Length", lone)]}}})
        put(graph.HOME / "other" / "001-01.json", {"title": "Other", "sittings": {"1": {"nodes": [kept("S1-N1", "Its own add", add)]}}})
        g = graph.build()
        A, S, C, L = ("taught:la/001-01/S1-N%d" % k for k in (1, 2, 3, 4))
        cs = g["compositions"]
        check("built from, by the forms: the composite's law uses a map of each part, within its source",
              len(cs) == 1 and cs[0]["composite"] == C and cs[0]["parts"] == [A, S] and cs[0]["strength"] == "built from" and cs[0]["status"] == "checked")
        check("a node of another source sharing a name is no part", all("other" not in p for p in cs[0]["parts"]))
        links = [l for l in graph.taught_links(g) if l["kind"] == "part_of"]
        check("each part is part of its composite, for search and the agent", {(l["from"], l["to"]) for l in links} == {(A, C), (S, C)})

        known = {A, S, C, L}
        ok = {"compositions": [{"composite": L, "parts": [A, S], "how": "the length of a combination"}]}
        check("a proposal that names known pieces, two parts or more, and how, passes", compose.check_proposals(ok, known) == [])
        bad = {"compositions": [{"composite": C, "parts": [C, A], "how": ""}]}
        p = compose.check_proposals(bad, known)
        check("a composite among its own parts, and no how, are refused", any("own part" in x for x in p) and any("how" in x for x in p))
        r = compose.judge([n for n in g["nodes"] if n["source"] == "la"], {}, lambda m, b: {"text": json.dumps(ok), "cost_usd": 0})
        check("the model's proposals, checked", r["compositions"] == ok["compositions"])

        doc = compose.read()
        doc["proposals"].append({"composite": L, "parts": [A, S], "how": "the length of a combination", "by": "model:haiku compose@v1", "made": "2026-12-03"})
        doc["proposals"].append({"composite": C, "parts": [A, S], "how": "also seen by the model", "by": "model:haiku compose@v1", "made": "2026-12-03"})
        compose.write(doc)
        g = graph.build()
        by = {c["composite"]: c for c in g["compositions"]}
        check("a model's proposal stands as proposed", by[L]["strength"] == "proposed" and by[L]["status"] == "proposed")
        check("a proposal code also shows is built from, once", sum(1 for c in g["compositions"] if c["composite"] == C) == 1 and by[C]["strength"] == "built from")
        compose.set_decision(L, [A, S], "reject")
        g = graph.build()
        check("the learner rejects a proposal: it is gone", L not in {c["composite"] for c in g["compositions"]})
        compose.set_decision(L, [A, S], "keep")
        g = graph.build()
        check("the learner keeps it: it stands, marked as kept", next(c for c in g["compositions"] if c["composite"] == L)["kept_by_learner"] is True)


def test_correspondences() -> None:
    """Step 5: the engine's correspondences, from kept nodes to kept nodes or to Mathlib."""
    with tempfile.TemporaryDirectory() as d:
        root = Path(d)
        graph.ROOT, graph.HOME, graph.STATE, graph.OUT = root, root / "knowledge" / "taught", root / "state", root / "knowledge" / "graph"
        graph.DISCOVERIES = root / "discoveries"
        put(graph.HOME / "la" / "001-01.json", {"title": "One", "sittings": {"0": {"nodes": [node("S0-N1", "Coordinates", "said c")]}}})
        put(graph.HOME / "phys" / "002-01.json", {"title": "Two", "sittings": {"1": {"nodes": [node("S1-N1", "Positions as triples", "said p")]}}})
        hyps = [
            {"kind": "isomorphism", "title": "coordinates are positions", "other": "positions as triples", "other_from": "kept", "mapping": "φ", "status": "proved"},
            {"kind": "equivalence", "title": "the plane is ℝ²", "other": "EuclideanSpace ℝ (Fin 2)", "other_from": "mathlib", "status": "stated"},
            {"kind": "analogy", "title": "like a map of a city", "other": "street grid", "other_from": "new", "status": "analogy"},
            {"kind": "duality", "title": "refused by Lean", "other": "dual", "other_from": "new", "status": "refused"},
        ]
        put(graph.DISCOVERIES / "20261203-1-ab.json", {"from": "node:la/001-01/0/S0-N1", "hypotheses": hyps[:2]})
        put(graph.DISCOVERIES / "20261203-1-ab.closed.json", {"from": "node:la/001-01/0/S0-N1", "hypotheses": hyps})
        put(graph.DISCOVERIES / "20261203-1-ab.input.json", {"from": "node:la/001-01/0/S0-N1"})
        put(graph.DISCOVERIES / "20261203-2-cd.json", {"from": "pasted", "hypotheses": hyps})
        g = graph.build()
        cs = g["correspondences"]
        C, P = "taught:la/001-01/S0-N1", "taught:phys/002-01/S1-N1"
        check("a closed run is read in place of its first; a pasted run joins nothing; refused ones are left out", len(cs) == 3)
        by = {c["kind"]: c for c in cs}
        check("a kept partner is found by its title: two sources joined, proved by Lean",
              by["isomorphism"]["to"] == P and by["isomorphism"]["to_kept"] and by["isomorphism"]["status"] == "proved")
        check("stated (its proof admitted) is checked; an analogy is proposed", by["equivalence"]["status"] == "checked" and by["analogy"]["status"] == "proposed")
        check("a Mathlib partner is an outside node", by["equivalence"]["to"] == "mathlib:EuclideanSpace ℝ (Fin 2)" and any(o["from"] == "mathlib" for o in g["outside"]))
        links = [l for l in graph.taught_links(g) if l["kind"] == "corresponds"]
        check("a correspondence between kept nodes is a link, for search and the agent", [(l["from"], l["to"], l["correspondence"]) for l in links] == [(C, P, "isomorphism")])
        check("a node's correspondences, either way round", [x["with"] for x in graph.correspondences_of(g, P)] == [C])


def test_review() -> None:
    """What waits for the learner: a model's identity decisions and compositions, until they are theirs."""
    import compose
    import graphreview
    import identity

    with tempfile.TemporaryDirectory() as d:
        root = Path(d)
        graph.ROOT, graph.HOME, graph.STATE, graph.OUT = root, root / "knowledge" / "taught", root / "state", root / "knowledge" / "graph"
        graph.DISCOVERIES = root / "discoveries"
        put(graph.HOME / "la" / "001-01.json", {"title": "One", "sittings": {"1": {"nodes": [
            node("S1-N1", "Addition", "said a"), node("S1-N2", "Scaling", "said s"), node("S1-N3", "Combination", "said c")]}}})
        put(graph.HOME / "lin" / "002-01.json", {"title": "Two", "sittings": {"1": {"nodes": [node("S1-N1", "Vector sum", "said v")]}}})
        A, S, C = ("taught:la/001-01/S1-N%d" % k for k in (1, 2, 3))
        V = "taught:lin/002-01/S1-N1"
        x, y = identity._pair(A, V)
        identity.write({"decisions": [{"a": x, "b": y, "verdict": "same", "general": None, "reason": "both add arrows",
                                       "by": "model:haiku identity@v1", "evidence": {}, "made": "2026-12-03"}]})
        compose.write({"proposals": [{"composite": C, "parts": [A, S], "how": "scale then add", "by": "model:haiku compose@v1", "made": "2026-12-03"}],
                       "decisions": []})
        g = graph.build()
        p = graphreview.pending(g, with_candidates=False)
        check("a model's identity decision waits, with both nodes' titles",
              len(p["identities"]) == 1 and {p["identities"][0]["a"]["title"], p["identities"][0]["b"]["title"]} == {"Addition", "Vector sum"})
        check("a model's composition waits, its parts named", len(p["compositions"]) == 1 and [x["title"] for x in p["compositions"][0]["parts"]] == ["Addition", "Scaling"])
        identity.set_decision(A, V, "same")
        compose.set_decision(C, [A, S], "keep")
        g = graph.build()
        p = graphreview.pending(g, with_candidates=False)
        check("once the learner decides, nothing waits", p["count"] == 0)
        joined = [i for i in g["ideas"] if len(i["members"]) == 2]
        check("the learner's same joins the idea, checked", len(joined) == 1)

def by_concept(g: dict, i: str) -> str:
    return next(n["concept"] for n in g["nodes"] if n["id"] == i)

if __name__ == "__main__":
    main()
