"""The knowledge graph's agent: its tools, its rounds, and the check on what it cites."""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))

import graphqa  # noqa: E402

FAILED = 0


def check(name: str, ok: bool) -> None:
    global FAILED
    print("  %s  %s" % ("ok  " if ok else "FAIL", name))
    FAILED += not ok


def node(i: str, title: str, kept: str, gaps=()) -> dict:
    return {"id": i, "kind": "taught", "source": i.split(":")[1].split("/")[0], "unit": i.split("/")[1], "sitting": 1,
            "node": i.rsplit("/", 1)[1], "title": title, "statement": "$x$", "plain": title + ", plainly", "taught": "the tutor said " + title,
            "book_quote": "", "kept": kept, "check": {"checker": "lean", "status": "proved"}, "structure": None, "idea": None,
            "gaps": list(gaps)}


A, B, C = "taught:la/001-01/S1-N1", "taught:la/001-01/S1-N2", "taught:nlp/001-01/S1-N1"
G = {"nodes": [node(A, "Vector addition", "2026-12-01"), node(B, "Scalar multiplication", "2026-12-02", [{"needs": "Fields", "why": "that idea was never kept"}]),
               node(C, "Information extraction", "2026-12-03")],
     "edges": [{"kind": "needs", "from": B, "to": A, "status": "proposed"}]}


def fake_find(text, k=5):
    hits = [n for n in G["nodes"] if any(w in n["title"].lower() for w in text.lower().split() if len(w) > 3)]
    return {"found": [{"id": n["id"], "why": {"words": j + 1}} for j, n in enumerate(hits[:k])], "notes": []}


def scripted(*replies):
    """A model that answers in turn with each of `replies` (dicts, sent as JSON), counting its calls."""
    asked = []

    def ask(message, brief):
        asked.append(message)
        r = replies[min(len(asked) - 1, len(replies) - 1)]
        return {"text": r if isinstance(r, str) else json.dumps(r), "cost_usd": 0.001}

    ask.asked = asked
    return ask


def main() -> None:
    # The tools.
    t = graphqa.Tools(G, find=fake_find)
    f = t.find("vector addition")
    check("find returns the nodes, and what it returned may be cited", f["found"][0]["id"] == A and A in t.seen)
    nb = t.neighbours(B)
    check("neighbours: what a node needs, with the link's status and its gaps",
          nb["neighbours"][0]["node"]["id"] == A and nb["neighbours"][0]["status"] == "proposed" and nb["gaps"][0]["needs"] == "Fields")
    check("neighbours of an unknown node is an error, not an exception", "error" in t.neighbours("taught:x/y/z"))
    p = t.path(B, A)
    check("path: how two nodes connect, link by link", [n["id"] for n in p["path"]] == [B, A] and p["links"][0]["kind"] == "needs")
    check("path between unconnected nodes says so", t.path(A, C)["path"] is None)
    check("taught: what was kept in a source and a window", [n["id"] for n in t.taught(source="la", since="2026-12-02")["nodes"]] == [B])
    s = t.show(B)
    check("show: the node in full, the tutor's words and its check", s["tutor_said"] == "the tutor said Scalar multiplication" and s["check"]["status"] == "proved")
    so = t.sources()["sources"]
    check("sources: each source with its kept nodes and units", [(x["source"], x["nodes"]) for x in so] == [("la", 2), ("nlp", 1)])
    check("an unknown tool is an error the model reads", "error" in t.run({"tool": "delete", "args": {}}))
    check("wrong arguments are an error the model reads", "error" in t.run({"tool": "show", "args": {"nope": 1}}))

    # The loop: the question is looked up first; the model looks further, then answers.
    t = graphqa.Tools(G, find=fake_find)
    ask = scripted({"call": [{"tool": "neighbours", "args": {"node": B}}]},
                   {"answer": "Yes: scalar multiplication, which rests on vector addition (proposed link).", "cites": [B, A], "taught": True})
    r = graphqa.answer("did I learn scalar multiplication?", ask, t, graphqa.BRIEF)
    check("an answer that passes: its citations, in full", r["answer"] and [c["id"] for c in r["cites"]] == [B, A] and r["taught"] is True)
    check("the question was looked up before the model was asked", "Scalar multiplication" in ask.asked[0])
    check("so were the graph's sources, by their names in it", '"sources"' in ask.asked[0] and '"nlp"' in ask.asked[0])
    check("the model's lookup ran and its results reached the next round", "rests" not in ask.asked[1] and B in ask.asked[1] and '"neighbours"' in ask.asked[1])
    check("the steps say who looked up what", [s_["kind"] for s_ in r["steps"]] == ["looked", "looked", "answered"] and r["steps"][0]["by"] == "code")

    # Citing a node no tool returned is refused, and fixed on the second chance.
    t = graphqa.Tools(G, find=fake_find)
    ask = scripted({"answer": "You learned information extraction.", "cites": [C], "taught": True},
                   {"answer": "Yes: vector addition.", "cites": [A], "taught": True})
    r = graphqa.answer("vector addition?", ask, t, graphqa.BRIEF)
    check("a citation no tool returned is refused, and the second chance is taken", r["cites"][0]["id"] == A and any(s_["kind"] == "refused" for s_ in r["steps"]))
    check("the refusal says what was wrong", "never returned by a tool" in ask.asked[1])

    # A quote that is not the tutor's words is refused; the real words come back with the refusal.
    t = graphqa.Tools(G, find=fake_find)
    ask = scripted({"answer": 'Yes. The tutor said "vectors are arrows you can add".', "cites": [A], "taught": True},
                   {"answer": 'Yes. The tutor said "the tutor said Vector addition".', "cites": [A], "taught": True})
    r = graphqa.answer("vector addition?", ask, t, graphqa.BRIEF)
    check("a made-up quote is refused, with the real words shown, and an exact one passes",
          "is not in the words of any node cited" in ask.asked[1] and "the tutor said Vector addition" in ask.asked[1] and r["answer"] and not r["problems"])
    check("a quoted term or title of three words is not taken for a quote", graphqa.quotes_in('the node "Vector addition" and "a b c d"') == ["a b c d"])

    # Refused twice: nothing is answered from it.
    t = graphqa.Tools(G, find=fake_find)
    r = graphqa.answer("vector addition?", scripted({"answer": "From what I know, yes.", "cites": [], "taught": True}), t, graphqa.BRIEF)
    check("refused twice: no answer, and why", r["answer"] is None and any("needs the nodes" in p_ for p_ in r["problems"]))

    # Nothing taught is an answer.
    t = graphqa.Tools(G, find=fake_find)
    r = graphqa.answer("what is a neural network?", scripted({"answer": "That was not taught.", "cites": [], "taught": False}), t, graphqa.BRIEF)
    check("nothing taught is an answer that passes", r["answer"] == "That was not taught." and r["taught"] is False and r["cites"] == [])

    # A model that keeps looking is made to answer.
    t = graphqa.Tools(G, find=fake_find)
    ask = scripted({"call": [{"tool": "taught", "args": {}}]})
    r = graphqa.answer("anything?", ask, t, graphqa.BRIEF)
    check("after the last round of lookups it must answer", "No more lookups" in ask.asked[graphqa.MAX_ROUNDS] and len(ask.asked) <= graphqa.MAX_ROUNDS + 2)

    # An unreadable reply is not an answer.
    t = graphqa.Tools(G, find=fake_find)
    r = graphqa.answer("vector addition?", scripted("I think so!"), t, graphqa.BRIEF)
    check("prose instead of JSON gives no answer", r["answer"] is None and r["problems"])

    # Looked up by code before asking: the sources a question names, and prerequisites.
    srcs = [{"source": "NLP_LU_COURSE"}, {"source": "essence-of-linear-algebra"}, {"source": "la"}]
    check("a source named by a word of its name is found, generic words left out",
          graphqa.mentioned_sources("What did I learn in the NLP course?", srcs) == ["NLP_LU_COURSE"]
          and graphqa.mentioned_sources("what is in the course?", srcs) == []
          and graphqa.mentioned_sources("linear algebra so far", srcs) == ["essence-of-linear-algebra"])
    t = graphqa.Tools(G, find=fake_find)
    first = graphqa.seed("what did I learn in nlp", t)
    check("a question naming a source looks up what was kept from it", any(x["call"]["tool"] == "taught" and x["call"]["args"] == {"source": "nlp"} for x in first) and C in t.seen)
    t = graphqa.Tools(G, find=fake_find)
    first = graphqa.seed("what do I need before scalar multiplication?", t)
    pre = [x for x in first if x["call"]["tool"] == "neighbours"]
    check("a question about what comes before looks up the prerequisites", pre and pre[0]["call"]["args"] == {"node": B, "kinds": ["needs"]} and A in t.seen)
    t = graphqa.Tools(G, find=fake_find)
    check("other questions look up no prerequisites", not [x for x in graphqa.seed("vector addition", t) if x["call"]["tool"] == "neighbours"])

    # The benchmark's scoring (sandbox_tasks/graphqa.py), with no model.
    from sandbox_tasks import graphqa as GQ

    yes = {"key": {"taught": True, "nodes": [A], "may": [B]}}
    no = {"key": {"taught": False, "nodes": []}}
    sc = GQ.score(yes, {"answer": "x", "taught": True, "cites": [A, B], "found": [A, B]})
    check("taught, the key node cited and a may beside it: full marks", sc["score"] == 1.0 and sc["recall"] == 1.0)
    sc = GQ.score(yes, {"answer": "x", "taught": True, "cites": [A, C], "found": [C]})
    check("citing a node outside the key halves the citations; search missed it", sc["cites"] == 0.5 and sc["recall"] == 0.0)
    sc = GQ.score(no, {"answer": "x", "taught": True, "cites": [A], "found": [A]})
    check("a wrong yes scores nothing and is counted", sc["score"] == 0.0 and sc["false_yes"] == 1 and sc["clean"] == 0.0)
    sc = GQ.score(no, {"answer": "x", "taught": False, "cites": [], "found": []})
    check("a right no with a clean search: full marks", sc["score"] == 1.0 and sc["clean"] == 1.0)
    sc = GQ.score(yes, {"answer": "x", "taught": False, "cites": [], "found": [A]})
    check("a wrong no is counted as missed", sc["score"] == 0.0 and sc["missed"] == 1)
    check("no checked answer scores nothing", GQ.score(yes, {"answer": None, "taught": None, "cites": [], "found": []})["score"] == 0.0)

    # v3: the neighbour of something not taught, named in "related".
    t = graphqa.Tools(G, find=fake_find)
    ask = scripted({"answer": "Not taught; the closest is scalar multiplication.", "cites": [], "related": [B], "taught": False})
    t.find("scalar")
    r = graphqa.answer("matrix multiplication?", ask, t, graphqa.BRIEF_LOCAL_V3, related=True)
    check("v3: not taught, with the neighbour named apart, passes", r["taught"] is False and r["cites"] == [] and [x["id"] for x in r["related"]] == [B])
    check("v3: related beside taught is refused", any("only for" in p_ for p_ in graphqa.check_answer({"answer": "x", "taught": True, "cites": [B], "related": [A]}, {A, B}, None, True)))
    check("v1 keeps its check: related means nothing to it", graphqa.answer("matrix multiplication?", scripted({"answer": "Not taught.", "cites": [], "related": [B], "taught": False}), graphqa.Tools(G, find=fake_find), graphqa.BRIEF)["related"] == [])

    # v4: the structures tool.
    GS = {**G, "ideas": [{"id": "idea:a", "members": [A]}, {"id": "idea:b", "members": [B]}, {"id": "idea:c", "members": [C]}],
          "structures": [{"id": "structure:morphism", "name": "morphism", "says": "a map", "ideas": ["idea:a", "idea:b"]},
                         {"id": "structure:functor", "name": "functor", "says": "a map of structures", "ideas": ["idea:c"]}],
          "edges": G["edges"] + [{"kind": "abstracts_to", "from": "idea:a", "to": "structure:morphism", "status": "checked"},
                                 {"kind": "abstracts_to", "from": "idea:b", "to": "structure:morphism", "status": "proposed"},
                                 {"kind": "abstracts_to", "from": "idea:c", "to": "structure:functor", "status": "proposed"}]}
    t = graphqa.Tools(GS, find=fake_find)
    s = t.structures("morphism")["structures"]
    check("structures: a structure's taught nodes, each with its link's status, and they may be cited",
          len(s) == 1 and [(n["id"], n["status"]) for n in s[0]["nodes"]] == [(A, "checked"), (B, "proposed")] and {A, B} <= t.seen)
    check("structures with no name: every structure", len(t.structures()["structures"]) == 2)
    check("an unknown structure is an error naming the ones there are", "functor" in t.structures("groupoid")["error"])
    check("a question naming a structure, in the plural too", graphqa.mentioned_structures("Which morphisms have I learned?", GS) == ["morphism"])
    ask = scripted({"answer": "Vector addition (checked) and scalar multiplication (proposed) are morphisms.", "cites": [A, B], "taught": True})
    r = graphqa.answer("Which morphisms have I learned?", ask, graphqa.Tools(GS, find=lambda t_, k=5: {"found": [], "notes": []}), graphqa.BRIEF_LOCAL_V4, related=True, structures=True)
    check("v4: code looks up the structure named, so its nodes may be cited though find found none", r["cites"] and [c["id"] for c in r["cites"]] == [A, B] and '"tool": "structures"' in ask.asked[0])
    r = graphqa.answer("Which morphisms have I learned?", scripted({"answer": "x", "cites": [A], "taught": True}), graphqa.Tools(GS, find=lambda t_, k=5: {"found": [], "notes": []}), graphqa.BRIEF_LOCAL_V3, related=True)
    check("v3 is as it was: no structures looked up, so a node it never saw is refused", r["problems"] != [])

    # Which model.
    check("the default model is Models.md's graph_agent, the local one", graphqa.default_model() == "local")

    print("\n%d failed" % FAILED)
    raise SystemExit(1 if FAILED else 0)


if __name__ == "__main__":
    main()
