"""The knowledge graph for its two 3D views in Diagrams: Abstraction and Composition.

    python graph3d.py --json

Every kept node is a piece with each of its levels in full: the tutor's words beside the book's
sentence, the mathematics, its form in homotopy type theory (context, declarations, laws), its proof
(Lean or Agda, its code, each law's verdict), and the structures it is an instance of.

Both views share a floor: a piece stands where its meaning puts it (two principal components of its
meaning vector, from the graph's index), pushed apart from its neighbours, so pieces about the same
thing stand together whatever source taught them; the floor grows with the square root of the
pieces. Abstraction stacks a piece's levels into a pillar and floats the structures above, on a
ring when there are many (over many pillars every centre is the floor's middle); a correspondence
joins two pillars at proof height. Composition raises each composite above its parts by its depth.

Reads knowledge/graph/graph.json, graph.db and knowledge/taught/; writes nothing.
"""
from __future__ import annotations

import argparse
import json
import sqlite3
import sys
from pathlib import Path

import numpy as np

import graph

FOOT = 16.0  # the room a pillar needs


def relax(pts: np.ndarray, space: float, rounds: int = 40) -> np.ndarray:
    """Push apart points closer than `space`: rounds of pairwise repulsion, neighbours found through a
    grid of cells so it stays near-linear in the number of points."""
    pts = np.asarray(pts, dtype=np.float64).copy()
    if len(pts) < 2:
        return pts
    for _ in range(rounds):
        moved = False
        cells: dict[tuple[int, int], list[int]] = {}
        for i, (x, z) in enumerate(pts):
            cells.setdefault((int(x // space), int(z // space)), []).append(i)
        push = np.zeros_like(pts)
        for (cx, cz), members in cells.items():
            near = [j for dx in (-1, 0, 1) for dz in (-1, 0, 1) for j in cells.get((cx + dx, cz + dz), [])]
            for i in members:
                for j in near:
                    if j <= i:
                        continue
                    d = pts[j] - pts[i]
                    dist = float(np.hypot(d[0], d[1]))
                    if dist < space:
                        if dist < 1e-6:
                            d, dist = np.array([np.cos(i + j), np.sin(i + j)]), 1.0
                        f = (space - dist) / 2 * d / dist
                        push[i] -= f
                        push[j] += f
                        moved = True
        pts += push
        if not moved:
            break
    return pts


def meaning2d(ids: list[str], vectors: dict[str, np.ndarray]) -> dict[str, np.ndarray]:
    """Each node's place by meaning: two principal components, each scaled to [-0.5, 0.5]; a node
    with no vector stands along the front edge, in order."""
    have = [i for i in ids if i in vectors]
    out: dict[str, np.ndarray] = {}
    if len(have) >= 3:
        m = np.stack([vectors[i] for i in have]).astype(np.float64)
        m = m - m.mean(axis=0)
        _, _, vt = np.linalg.svd(m, full_matrices=False)
        proj = m @ vt[:2].T
        lo, hi = proj.min(axis=0), proj.max(axis=0)
        proj = (proj - lo) / np.where(hi - lo > 0, hi - lo, 1) - 0.5
        out = {i: p for i, p in zip(have, proj)}
    elif len(have) == 2:
        out = {have[0]: np.array([-0.5, 0.0]), have[1]: np.array([0.5, 0.0])}
    elif len(have) == 1:
        out = {have[0]: np.array([0.0, 0.0])}
    rest = [i for i in ids if i not in out]
    for k, i in enumerate(rest):
        out[i] = np.array([(k + 0.5) / max(1, len(rest)) - 0.5, 0.5])
    return out


def depths(ids: list[str], parts_of: dict[str, list[str]]) -> dict[str, int]:
    """How deep each node's composition goes: 0 made of nothing, else one more than its deepest part."""
    memo: dict[str, int] = {}

    def d(i: str, seen: frozenset = frozenset()) -> int:
        if i in memo:
            return memo[i]
        ps = [p for p in parts_of.get(i, []) if p not in seen]
        memo[i] = 0 if not ps else 1 + max(d(p, seen | {i}) for p in ps)
        return memo[i]

    return {i: d(i) for i in ids}


def pieces_of(g: dict) -> list[dict]:
    """Every kept node with each of its levels, read from its record."""
    structures = {s["id"]: s for s in g.get("structures") or []}
    ideas = {i["id"]: i for i in g.get("ideas") or []}
    struct_of: dict[str, list[dict]] = {}
    for e in g["edges"]:
        if e["kind"] == "abstracts_to" and e["from"] in ideas:
            for m in ideas[e["from"]]["members"]:
                struct_of.setdefault(m, []).append({"name": structures.get(e["to"], {}).get("name", e["to"].split(":", 1)[-1]),
                                                    "status": e["status"], "by": (e.get("evidence") or {}).get("by", "")})
    kept = {n["id"] for n in g["nodes"]}
    out = []
    for f in sorted(graph.HOME.glob("*/*.json")):
        try:
            rec = json.loads(f.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        for seq, s in sorted((rec.get("sittings") or {}).items()):
            for n in s.get("nodes") or []:
                nid = "taught:%s/%s/%s" % (rec.get("source"), rec.get("unit"), n.get("id"))
                if nid not in kept:
                    continue
                form, chk, math = n.get("categorical") or {}, n.get("check") or {}, n.get("math") or {}
                out.append({
                    "id": nid, "source": rec.get("source"), "unit": rec.get("unit"), "unit_title": rec.get("title"), "seq": seq,
                    "title": n.get("title", ""),
                    "words": {"taught": n.get("taught", ""), "book": n.get("book_quote", "")},
                    "math": {"statement": math.get("statement", ""), "plain": math.get("plain", ""), "symbols": math.get("symbols") or []},
                    "form": {"framing": form.get("framing"), "why": form.get("why", ""), "context": form.get("context") or [],
                             "declarations": form.get("declarations") or [],
                             "laws": [{"name": l.get("name"), "statement": l.get("statement"), "tex": l.get("tex"),
                                       "evidence": l.get("evidence_id")} for l in form.get("laws") or []]},
                    "check": {"checker": chk.get("checker"), "status": chk.get("status"), "module": chk.get("module"),
                              "code": chk.get("code", ""), "laws": chk.get("laws") or {}},
                    "structures": struct_of.get(nid, []),
                })
    return out


def place(pieces: list[dict], vectors: dict[str, np.ndarray], compositions: list[dict]) -> dict:
    """Each piece's place on the floor (x, z), its composition depth, and where it stands in the
    Composition view (cx, cz: over its parts)."""
    ids = [p["id"] for p in pieces]
    if not ids:
        return {"side": 160.0, "max_depth": 0}
    where = meaning2d(ids, vectors)
    side = max(160.0, FOOT * 2.4 * len(ids) ** 0.5)
    parts_of: dict[str, list[str]] = {}
    for c in compositions:
        parts_of.setdefault(c["composite"], []).extend(p for p in c["parts"] if p in where)
    dep = depths(ids, parts_of)
    pts = relax(np.array([where[i] * side for i in ids]), FOOT)
    by = {p["id"]: p for p in pieces}
    for p, (x, z) in zip(pieces, pts):
        p["x"], p["z"], p["depth"] = round(float(x), 2), round(float(z), 2), dep[p["id"]]
    for d in sorted({dep[i] for i in ids if dep[i] > 0}):
        row = [i for i in ids if dep[i] == d]
        centre = [np.mean([[by[q].get("cx", by[q]["x"]), by[q].get("cz", by[q]["z"])] for q in parts_of[i]], axis=0) for i in row]
        for i, (x, z) in zip(row, relax(np.array(centre), FOOT)):
            by[i]["cx"], by[i]["cz"] = round(float(x), 2), round(float(z), 2)
    for p in pieces:
        p.setdefault("cx", p["x"])
        p.setdefault("cz", p["z"])
    return {"side": round(side, 2), "max_depth": max(dep.values())}


def float_structures(pieces: list[dict]) -> list[dict]:
    """Each structure over the pillars it holds; on a ring, each toward its pillars, when there are many."""
    holds: dict[str, list[dict]] = {}
    for p in pieces:
        for s in p.get("structures") or []:
            holds.setdefault(s["name"], []).append({"id": p["id"], "status": s["status"]})
    names = sorted(holds)
    if not names:
        return []
    by = {p["id"]: p for p in pieces}
    centre = np.array([np.mean([[by[h["id"]]["x"], by[h["id"]]["z"]] for h in holds[n]], axis=0) for n in names])
    if len(names) <= 3:
        pts = relax(centre, FOOT * 4)
    else:
        radius = max(60.0, 0.68 * max(abs(p["x"]) for p in pieces))
        order = sorted(range(len(names)), key=lambda k: np.arctan2(centre[k][1], centre[k][0]))
        pts = np.zeros_like(centre)
        for slot, k in enumerate(order):
            ang = 2 * np.pi * slot / len(names)
            pts[k] = [radius * np.cos(ang), radius * np.sin(ang)]
    return [{"name": n, "x": round(float(x), 2), "z": round(float(z), 2), "holds": holds[n]} for n, (x, z) in zip(names, pts)]


def vectors_of() -> dict[str, np.ndarray]:
    db = graph.OUT / "graph.db"
    if not db.exists():
        return {}
    c = sqlite3.connect(db)
    try:
        return {i: np.frombuffer(v, dtype=np.float32) for i, v in c.execute("select id, v from vectors")}
    finally:
        c.close()


def build(g: dict | None = None, vectors: dict[str, np.ndarray] | None = None) -> dict:
    g = g if g is not None else graph.read()
    if g is None:
        return {"pieces": [], "structures": [], "correspondences": [], "compositions": [], "side": 160.0, "max_depth": 0, "built": False}
    pieces = pieces_of(g)
    ids = {p["id"] for p in pieces}
    corrs = [{"from": c["from"], "to": c["to"], "to_kept": c["to_kept"], "kind": c["kind"], "title": c["title"],
              "mapping": c.get("mapping", ""), "preserves": c.get("preserves") or [], "status": c["status"]}
             for c in g.get("correspondences") or [] if c["from"] in ids]
    comps = [{"composite": c["composite"], "parts": [p for p in c["parts"] if p in ids], "how": c["how"], "status": c["status"]}
             for c in g.get("compositions") or [] if c["composite"] in ids]
    meta = place(pieces, vectors if vectors is not None else vectors_of(), comps)
    return {"pieces": pieces, "structures": float_structures(pieces), "correspondences": corrs,
            "compositions": [c for c in comps if len(c["parts"]) >= 2], "built": True, **meta}


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    d = build()
    if a.json:
        print(json.dumps(d, ensure_ascii=False))
    else:
        print("%d pieces, %d structures, %d correspondences, %d compositions; floor %.0f across, depth up to %d" % (
            len(d["pieces"]), len(d["structures"]), len(d["correspondences"]), len(d["compositions"]), d["side"], d["max_depth"]))


if __name__ == "__main__":
    main()
