"""Property profiles: a concept described by how it behaves, its name taken away.

After Gauthier and Kaliszyk's alignment of concepts across proof-assistant libraries: a concept is
known by the properties it has. Here a property is the shape of a statement the concept appears
in, with the concept itself made a hole called `self` and every other name abstracted. `mul_assoc`
gives `*` the property `self(self(a,b),c) = self(a,self(b,c))`; so does a structure's `mix` once
the system has shown it associative, though nobody said `mix` was multiplication. Two concepts
whose profiles share rare properties are candidate partners: found by what they do, not by what
they are called or what field they come from.

A concept applied by name (`Real.log x`, `G.mix a b`) and an operator (`a * b`, `Aᶜ`) are made the
same shape: `self` with its arguments as children. Each occurrence contributes the
Weisfeiler-Lehman labels of `self` and of the two nodes above it, two rounds deep: how it is used,
not everything around it. Profiles are searched with BM25, so a property every concept has counts
for little.

    profiles.py --build                    profile every concept Mathlib's statements mention
    profiles.py --like "<statement>" --self <name>
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from array import array
from collections import Counter
from pathlib import Path

import shapes

CACHE = shapes.CACHE
INDEX = CACHE / "mathlib-profiles"
#: At most this many statements a concept, so `+` (in tens of thousands) does not swamp the build.
PER_CONCEPT = 600
ROUNDS = 2
UP = 2
BINDING = {"∀", "∃", "fun", "binder", "seq"}

#: Operators that are concepts in their own right: a profile can be of `*` as of `Real.log`.
OPS = {"+", "-", "*", "/", "^", "•", "∘", "∪", "∩", "≤", "<", "⊆", "⊂", "∣", "∈", "ᶜ", "⁻¹", "neg", "norm", "×", "≃", "∑", "∏"}


def _is_self(node: tuple, target: str) -> bool:
    if node[0] in ("const", "var") and len(node) > 1 and isinstance(node[1], str):
        name = node[1]
        return name == target or name.endswith("." + target) or (target.count(".") and name == target.split(".")[-1])
    return node[0] == target and target in OPS


def mark(t: tuple, target: str) -> tuple:
    """The tree with `target` made `self`: an application of it (`app2(target, a, b)`) or an
    operator node of it (`*(a, b)`) becomes `self(a, b)`."""
    head = t[0]
    kids = [c for c in t[1:] if isinstance(c, tuple)]
    if head.startswith("app") and kids and _is_self(kids[0], target):
        return ("self", *[mark(c, target) for c in kids[1:]])
    if _is_self(t, target):
        return ("self", *[mark(c, target) for c in kids])
    return (head, *[mark(c, target) for c in kids])


def occurrence_features(t: tuple) -> list[str]:
    """For each `self` in a marked tree, the labels of it and of the `UP` nodes above it, refined
    `ROUNDS` times by their children: how `self` is used."""
    nodes: list[tuple[str, list[int]]] = []
    parent: list[int] = []

    def walk(n: tuple, up: int) -> int:
        i = len(nodes)
        nodes.append((n[0], []))
        parent.append(up)
        kids = [walk(c, i) for c in n[1:] if isinstance(c, tuple)]
        nodes[i] = (n[0], kids)
        return i

    walk(t, -1)
    selves = [i for i, (lab, _) in enumerate(nodes) if lab == "self"]
    if not selves:
        return []
    keep: set[int] = set()
    for i in selves:
        j, k = i, 0
        # A binder is bookkeeping (what is quantified, over which types), not how `self` is used.
        while j >= 0 and k <= UP and nodes[j][0] not in BINDING:
            keep.add(j)
            j, k = parent[j], k + 1
    labels = [lab for lab, _ in nodes]
    out = []
    for r in range(1, ROUNDS + 1):
        new = []
        for i, (lab, kids) in enumerate(nodes):
            ks = [labels[k] for k in kids]
            if lab in shapes.COMMUTES:
                ks.sort()
            new.append(shapes._h(labels[i] + "(" + ",".join(ks) + ")"))
        labels = new
        out += ["p%d:%s" % (r, labels[i]) for i in keep]
    return out


def concepts_in(t: tuple) -> set[str]:
    """The names and operators a statement mentions: the concepts it says something about."""
    found: set[str] = set()

    def walk(n: tuple) -> None:
        if n[0] == "const" and len(n) > 1 and isinstance(n[1], str):
            found.add(n[1])
        elif n[0] in OPS:
            found.add(n[0])
        for c in n[1:]:
            if isinstance(c, tuple):
                walk(c)

    walk(t)
    return found


def profile(statements: list[str], target: str) -> list[str]:
    """A concept's profile from statements about it."""
    out: list[str] = []
    for s in statements:
        try:
            out += occurrence_features(mark(shapes.parse(s), target))
        except RecursionError:
            continue
    return out


# ---------------------------------------------------------------- Mathlib's profiles


def build(words: Path = shapes.WORDS, out: Path = INDEX, log=print) -> int:
    """Every concept Mathlib's theorem statements mention, profiled from up to `PER_CONCEPT` of
    them. Held as arrays of feature hashes while building, so the build stays in memory."""
    seen: Counter = Counter()
    feats: dict[str, array] = {}
    n = 0
    with words.open(encoding="utf-8") as f:
        for line in f:
            if not line.strip():
                continue
            r = json.loads(line)
            if r.get("kind") != "theorem" or not r.get("type"):
                continue
            try:
                t = shapes.parse(r["type"])
            except RecursionError:
                continue
            for c in concepts_in(t):
                if seen[c] >= PER_CONCEPT:
                    continue
                seen[c] += 1
                fs = occurrence_features(mark(t, c))
                a = feats.get(c)
                if a is None:
                    a = feats[c] = array("Q")
                a.extend(int(x.split(":")[1], 16) * 4 + int(x[1]) for x in fs)
            n += 1
            if n % 50000 == 0:
                log("%d statements read, %d concepts" % (n, len(feats)))
    # Features as numbers until the end. One that most concepts have cannot tell them apart and is
    # dropped; one that only a single concept has is kept, since it is what identifies that concept
    # when a new one shares it.
    names = [c for c in feats if seen[c] >= 2]
    df: Counter = Counter()
    for c in names:
        df.update(set(feats[c]))
    cap = max(2, int(len(names) * shapes.MAX_SHARE))
    keep = {v for v, k in df.items() if k <= cap}
    del df
    rows = []
    for c in names:
        rows.append({"name": c, "kind": "concept", "f": ["p%d:%012x" % (v % 4, v // 4) for v in feats[c] if v in keep]})
        del feats[c]
    feats.clear()
    log("%d concepts profiled from %d statements" % (len(rows), n))
    shapes.ShapeIndex.from_rows(rows, min_df=1).save(out)
    return len(rows)


_ix = None


def index():
    global _ix
    if _ix is None:
        _ix = shapes.ShapeIndex.load(INDEX) or False
    return _ix or None


def like(statements: list[str], target: str, k: int = 8, skip: set[str] | None = None) -> list[dict]:
    """Mathlib's concepts whose profiles best match `target`'s in these statements."""
    ix = index()
    if not ix:
        return []
    feats = profile(statements, target)
    if not feats:
        return []
    return ix.search(feats, k=k, kinds=("concept",), skip=skip, coverage=True)


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--build", action="store_true")
    ap.add_argument("--like", nargs="+", metavar="STATEMENT")
    ap.add_argument("--self", dest="target")
    ap.add_argument("-k", type=int, default=10)
    a = ap.parse_args(argv)
    if a.build:
        print("%d concepts indexed into %s" % (build(log=lambda s: print(s, flush=True)), INDEX))
    if a.like:
        print(json.dumps(like(a.like, a.target, a.k), indent=1, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
