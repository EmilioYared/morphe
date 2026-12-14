"""The knowledge graph laid out for its 3D views (graph3d.py)."""
from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
sys.stdout.reconfigure(encoding="utf-8")

import numpy as np  # noqa: E402

import graph  # noqa: E402
import graph3d  # noqa: E402

FAILED = 0


def check(name: str, ok: bool, got=None) -> None:
    global FAILED
    print("  %s  %s%s" % ("ok  " if ok else "FAIL", name, "" if ok or got is None else "  got: %r" % (got,)))
    FAILED += not ok


def node(i: str, title: str, law: str, status: str = "checked") -> dict:
    return {"id": i, "title": title, "taught": "the tutor said " + title, "book_quote": "the book says " + title,
            "math": {"statement": "$f$", "plain": title + ", plainly", "symbols": [{"symbol": "f", "meaning": "a map"}]},
            "categorical": {"framing": "morphism", "why": "one map", "context": [{"name": "A", "type": "Type"}],
                            "declarations": [{"name": "f", "signature": "f : A → A"}],
                            "laws": [{"name": law, "statement": "f = f", "tex": "$f = f$", "evidence_id": "B1"}]},
            "check": {"checker": "lean", "status": status, "module": "M", "code": "theorem x : True := trivial", "laws": {law: "proved"}}}


def main() -> None:
    with tempfile.TemporaryDirectory() as d:
        root = Path(d)
        graph.HOME = root / "taught"
        graph.OUT = root / "graph"
        (graph.HOME / "la").mkdir(parents=True)
        (graph.HOME / "la" / "001-01.json").write_text(json.dumps({"source": "la", "unit": "001-01", "title": "One", "sittings": {"1": {"nodes": [
            node("S1-N1", "Addition", "add_law"), node("S1-N2", "Scaling", "scale_law"), node("S1-N3", "Combination", "comb_law"),
            node("S1-N4", "Not in the graph", "x")]}}}), encoding="utf-8")
        A, S, C = ("taught:la/001-01/S1-N%d" % k for k in (1, 2, 3))
        g = {"nodes": [{"id": i} for i in (A, S, C)],
             "ideas": [{"id": "idea:a", "members": [A]}, {"id": "idea:s", "members": [S]}],
             "structures": [{"id": "structure:morphism", "name": "morphism"}],
             "edges": [{"kind": "abstracts_to", "from": "idea:a", "to": "structure:morphism", "status": "checked", "evidence": {"by": "its framing"}},
                       {"kind": "abstracts_to", "from": "idea:s", "to": "structure:morphism", "status": "proposed", "evidence": {}}],
             "compositions": [{"composite": C, "parts": [A, S], "how": "scale, then add", "status": "checked"}],
             "correspondences": [{"from": A, "to": "mathlib:X", "to_kept": False, "kind": "isomorphism", "title": "t", "status": "proved"},
                                 {"from": "taught:gone/001-01/S1-N1", "to": A, "to_kept": True, "kind": "duality", "title": "u", "status": "checked"}]}
        vec = {A: np.array([1, 0, 0], np.float32), S: np.array([0.9, 0.1, 0], np.float32), C: np.array([0, 0, 1], np.float32)}
        r = graph3d.build(g, vec)
        by = {p["id"]: p for p in r["pieces"]}
        check("every kept node in the graph is a piece; one the graph does not hold is not", set(by) == {A, S, C}, sorted(by))
        a = by[A]
        check("a piece carries every level: words, mathematics, its HoTT form, its proof",
              a["words"]["taught"].startswith("the tutor") and a["math"]["symbols"][0]["symbol"] == "f"
              and a["form"]["laws"][0]["name"] == "add_law" and a["check"]["laws"] == {"add_law": "proved"} and a["check"]["code"])
        check("and the structures it is an instance of, through its idea, with how sure",
              a["structures"] == [{"name": "morphism", "status": "checked", "by": "its framing"}], a["structures"])
        check("a composite is one storey up, standing over its parts, which stand on the floor",
              by[C]["depth"] == 1 and by[A]["depth"] == 0 and abs(by[C]["cx"] - (by[A]["x"] + by[S]["x"]) / 2) < graph3d.FOOT, (by[C], by[A]["x"], by[S]["x"]))
        dist = lambda p, q: float(np.hypot(p["x"] - q["x"], p["z"] - q["z"]))
        check("pieces about the same thing stand closer than unrelated ones", dist(by[A], by[S]) < dist(by[A], by[C]))
        check("no two pillars stand closer than a pillar's room",
              all(dist(p, q) >= graph3d.FOOT * 0.95 for i, p in enumerate(r["pieces"]) for q in r["pieces"][i + 1:]))
        st = r["structures"]
        check("a structure floats over the pillars it holds", len(st) == 1 and {h["id"] for h in st[0]["holds"]} == {A, S}, st)
        check("a correspondence from a piece no longer kept is left out", [c["to"] for c in r["correspondences"]] == ["mathlib:X"], r["correspondences"])
        many = [{"id": "p%d" % k, "x": float(k * 10 - 50), "z": 0.0, "structures": [{"name": "s%d" % (k % 6), "status": "checked"}]} for k in range(12)]
        ring = graph3d.float_structures(many)
        radii = [round(float(np.hypot(s["x"], s["z"])), 1) for s in ring]
        check("many structures stand on a ring, evenly, not piled in the middle", len(ring) == 6 and len(set(radii)) == 1 and radii[0] >= 60, radii)
        empty = graph3d.build({"nodes": [], "edges": []}, {})
        check("an empty graph draws an empty floor", empty["pieces"] == [] and empty["max_depth"] == 0)
    print("\n%d failed" % FAILED)
    raise SystemExit(1 if FAILED else 0)


if __name__ == "__main__":
    main()
