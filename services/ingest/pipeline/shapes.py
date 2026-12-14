"""Finding Mathlib declarations by the shape of their statements, not their words.

A correspondence is often between things with different names and the same shape: `f (a + b) =
f a + f b` is a homomorphism whatever `f` is called. Searching by words cannot see that. Here a
statement, as Lean prints it, is parsed into a tree, its names abstracted away (a bound variable
becomes `var`, any constant `const`; relations and operators such as `=`, `≤`, `↔`, `+`, `∑` are
kept, since they are the shape), and summarised by Weisfeiler-Lehman features: each node's label
refined by its children's, three rounds deep. Two statements that differ only in names have the
same features. Declarations are then searched by those features with BM25, the same scoring the
word index uses, so a feature every statement has counts for little and a rare one for much.

The parser reads what Lean's pretty printer writes, not Lean's whole grammar; what it cannot read
it keeps as a flat run of atoms, so a statement is never lost, only seen less sharply.

    shapes.py --build          index every declaration in mathlib-index.jsonl (a few minutes)
    shapes.py --search "<statement as Lean prints it>"
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import sys
from collections import Counter
from pathlib import Path

CACHE = Path(__file__).resolve().parent.parent / ".cache"
WORDS = CACHE / "mathlib-index.jsonl"
INDEX = CACHE / "mathlib-shapes"  # .json, .rows.bin, .tf.bin, .lens.bin
ROUNDS = 3
K1, B = 1.2, 0.75

# ---------------------------------------------------------------- reading a statement

_TOKEN = re.compile(r"""
    (?P<num>\d+(?:\.\d+)?)
  | (?P<name>[A-Za-z_Ͱ-Ͽἀ-῿℀-⅏𝓐-𝔷][\w'.Ͱ-Ͽἀ-῿₀-ₜ℀-⅏!?𝓐-𝔷]*)
  | (?P<op>:=|=>|<->|->|<=|>=|!=|⁻¹|[↔→≤≥≠=<>+\-*/^•∘∣∈∉⊆⊂⊇⊃∩∪∧∨¬×≃≅≪⊤⊥∑∏∀∃λ↑⇑∫⨆⨅⋃⋂∂ᶜ∞‖|·,:()\[\]{}⦃⦄⟨⟩])
  | (?P<other>\S)
""", re.X)

#: Binary operators: precedence, and whether they group to the right. Relations share one level.
INFIX = {
    "↔": (20, False), "→": (25, True), "∨": (30, True), "∧": (35, True),
    "=": (50, False), "≠": (50, False), "≤": (50, False), "<": (50, False), "≥": (50, False), ">": (50, False),
    "∈": (50, False), "∉": (50, False), "⊆": (50, False), "⊂": (50, False), "∣": (50, False), "≃": (50, False),
    "≅": (50, False), "≪": (50, False), "∪": (65, False), "∩": (70, False), "+": (65, False), "-": (65, False),
    "×": (35, True), "*": (70, False), "/": (70, False), "•": (73, True), "∘": (90, False), "^": (75, True),
}
#: Operators whose two sides can be swapped without changing what is said.
COMMUTES = {"=", "≠", "↔", "+", "*", "∧", "∨", "∩", "∪"}
BINDERS = {"∀", "∃", "λ", "fun", "∑", "∏", "⨆", "⨅", "⋃", "⋂", "∫"}
SORTS = {"Prop", "Type", "Sort"}
OPEN = {"(": ")", "{": "}", "[": "]", "⦃": "⦄", "⟨": "⟩"}

Tree = tuple  # (label, child, child, ...)
_NAME = re.compile(r"^[\w'Ͱ-Ͽ₀-ₜ]+$")


def tokens(text: str) -> list[str]:
    out = []
    for m in _TOKEN.finditer(text):
        t = m.group(0)
        out.append({"->": "→", "<->": "↔", "<=": "≤", ">=": "≥", "!=": "≠"}.get(t, t))
    return out


class _Parser:
    def __init__(self, toks: list[str]):
        self.t = toks
        self.i = 0
        self.bound: list[set[str]] = [set()]

    def peek(self, k: int = 0) -> str | None:
        j = self.i + k
        return self.t[j] if j < len(self.t) else None

    def take(self) -> str:
        tok = self.t[self.i]
        self.i += 1
        return tok

    def is_bound(self, name: str) -> bool:
        return any(name in s for s in self.bound)

    # A group `(x y : T)`, `{x : T}`, `[C α]`, as a binder: names and a type.
    def group(self) -> tuple[str, list[str], Tree | None]:
        close = OPEN[self.take()]
        names: list[str] = []
        j = self.i
        while j < len(self.t) and _NAME.match(self.t[j]):
            j += 1
        if j < len(self.t) and self.t[j] == ":" and j > self.i:
            names = self.t[self.i:j]
            self.i = j + 1
            # Names a group binds are in scope for what follows it, as in `(x : T) → P x`.
            self.bound[-1].update(names)
        ty = self.expr(stop={close})
        if self.peek() == close:
            self.take()
        return close, names, ty

    def binder(self, kind: str) -> Tree:
        scope: set[str] = set()
        types: list[Tree] = []
        sep = "=>" if kind in ("fun", "λ") else ","
        while self.peek() is not None and self.peek() not in (sep, "=>", ","):
            if self.peek() in OPEN:
                close, names, ty = self.group()
                scope.update(names)
                # Instance arguments and type parameters are boilerplate; a term's type is shape.
                if close != "]" and ty is not None and not _is_sort(ty):
                    types.extend([ty] * max(1, len(names)))
            elif self.peek() == ":":
                self.take()
                types.append(self.expr(stop={sep, "=>", ","}))
            elif self.peek() in INFIX and self.peek() in ("∈", "≤", "<", "⊆"):
                rel = self.take()
                types.append(("bound" + rel, self.expr(stop={sep, "=>", ","})))
            else:
                tok = self.take()
                if re.match(r"^[\w'Ͱ-Ͽ]+$", tok):
                    scope.add(tok)
        if self.peek() in (sep, "=>", ","):
            self.take()
        self.bound.append(scope)
        body = self.expr()
        self.bound.pop()
        label = {"λ": "fun", "∃": "∃", "∀": "∀"}.get(kind, kind)
        return (label, *types, body) if types else (label, body)

    def expr(self, prec: int = 0, stop: set[str] | None = None) -> Tree | None:
        stop = stop or set()
        left = self.prefix(stop)
        if left is None:
            return None
        while True:
            op = self.peek()
            if op is None or op in stop or op not in INFIX:
                if op == "⁻¹":
                    self.take()
                    left = ("⁻¹", left)
                    continue
                if op == "ᶜ":
                    self.take()
                    left = ("ᶜ", left)
                    continue
                return left
            p, right = INFIX[op]
            if p < prec:
                return left
            self.take()
            rhs = self.expr(p if right else p + 1, stop)
            if rhs is None:
                return left
            if op == "→" and left[0] == "binder":
                # `(x : T) → B` is a dependent function: the group binds in what follows.
                left = ("∀", *left[1:], rhs)
            else:
                left = (op, left, rhs)

    def prefix(self, stop: set[str]) -> Tree | None:
        tok = self.peek()
        if tok is None or tok in stop or tok in (")", "}", "]", "⦄", "⟩", ",", "=>", ":="):
            return None
        if tok in BINDERS:
            self.take()
            return self.binder(tok)
        if tok == "¬":
            self.take()
            inner = self.expr(40, stop)
            return ("¬", inner) if inner else ("¬",)
        if tok == "-":
            self.take()
            inner = self.expr(75, stop)
            return ("neg", inner) if inner else ("neg",)
        if tok in ("↑", "⇑"):
            self.take()
            return self.prefix(stop)
        return self.application(stop)

    def application(self, stop: set[str]) -> Tree | None:
        parts: list[Tree] = []
        while True:
            tok = self.peek()
            if tok is None or tok in stop or tok in INFIX or tok in (")", "}", "]", "⦄", "⟩", ",", "=>", ":=", "⁻¹", "ᶜ", ":"):
                break
            if tok in BINDERS or tok in ("¬",):
                parts.append(self.prefix(stop))
                break
            parts.append(self.atom())
        parts = [p for p in parts if p is not None]
        if not parts:
            return None
        return parts[0] if len(parts) == 1 else ("app%d" % (len(parts) - 1), *parts)

    def atom(self) -> Tree | None:
        tok = self.take()
        if tok in OPEN:
            self.i -= 1
            close, names, ty = self.group()
            if names:
                return ("binder", ty) if ty is not None and not _is_sort(ty) else ("binder",)
            if close == "⟩":
                return ("tuple", ty) if ty else ("tuple",)
            return ty
        if tok == "|" or tok == "‖":
            inner = self.expr(stop={tok})
            if self.peek() == tok:
                self.take()
            return ("norm", inner) if inner else ("norm",)
        if re.match(r"^\d", tok):
            return ("num:" + tok,) if tok in ("0", "1", "2") else ("num",)
        if tok in SORTS:
            return ("sort",)
        if tok in ("⊤", "⊥", "∞"):
            return (tok,)
        if re.match(r"^[\w'.Ͱ-Ͽ]", tok):
            head = tok.split(".")[0]
            # The name rides along after the label: features read only the label, so a shape is
            # unchanged, and a property profile can find the concept it is about.
            return ("var", tok) if self.is_bound(tok) or self.is_bound(head) else ("const", tok)
        return ("sym:" + tok,)


def _is_sort(t: Tree) -> bool:
    return t[0] == "sort" or (t[0].startswith("app") and t[1] == ("sort",))


def parse(text: str) -> Tree:
    """A statement as Lean prints it, as a tree with names abstracted. What cannot be read is kept
    as a flat run of atoms."""
    toks = tokens(text)
    p = _Parser(toks)
    out: list[Tree] = []
    while p.i < len(toks):
        before = p.i
        try:
            t = p.expr()
        except (IndexError, RecursionError):
            t = None
        if t is not None:
            out.append(t)
        if p.i == before:
            p.i += 1
    return out[0] if len(out) == 1 else ("seq", *out)


# ---------------------------------------------------------------- its features


def _h(s: str) -> str:
    return hashlib.blake2b(s.encode("utf-8"), digest_size=6).hexdigest()


def conclusion(t: Tree) -> Tree:
    """What a statement concludes, under its binders and hypotheses."""
    while t and (t[0] in ("∀", "binder") or (t[0] == "→" and len(t) == 3)):
        t = t[-1]
    return t


def features(t: Tree, rounds: int = ROUNDS) -> list[str]:
    """Weisfeiler-Lehman features: every node's label, then each refined by its children's labels,
    in order (sorted where the operator commutes). Bare leaves are left out: every statement has
    them. The conclusion's own root is marked, since it is what the statement says."""
    nodes: list[tuple[str, list[int]]] = []

    def walk(n: Tree) -> int:
        kids = [walk(c) for c in n[1:] if isinstance(c, tuple)]
        nodes.append((n[0], kids))
        return len(nodes) - 1

    root = walk(t)
    labels = [lab for lab, _ in nodes]
    out: list[str] = []
    for r in range(rounds + 1):
        if r:
            new = []
            for i, (lab, kids) in enumerate(nodes):
                ks = [labels[k] for k in kids]
                if lab in COMMUTES:
                    ks.sort()
                new.append(_h(labels[i] + "(" + ",".join(ks) + ")"))
            labels = new
        for i, (lab, kids) in enumerate(nodes):
            if r == 0 and not kids:
                continue
            out.append("%d:%s" % (r, labels[i] if r else lab))
    c = conclusion(t)
    if c is not t and isinstance(c, tuple):
        out.append("concl:" + _h(repr(_shape(c))))
    out.append("root:" + _h(repr(_shape(t)))[:8])
    return out


def _shape(t: Tree) -> tuple:
    kids = [_shape(c) for c in t[1:] if isinstance(c, tuple)]
    if t[0] in COMMUTES:
        kids.sort(key=repr)
    return (t[0], *kids)


def of(text: str) -> list[str]:
    return features(parse(text))


# ---------------------------------------------------------------- the index
#
# Held as flat arrays, not Python objects: 300,000 declarations make seven million (feature,
# declaration) pairs, which as tuples and dicts took several gigabytes and, beside the word index,
# exhausted the machine. Here each feature points at a run of two arrays, the declarations that
# have it and how often, so loading reads about 40 MB. A feature more than a fifth of all
# declarations have tells nothing and is left out. One that only a single declaration has is kept:
# a query sharing it points straight at that declaration.

MAX_SHARE = 0.2


class ShapeIndex:
    def __init__(self, names: list[str], kinds: list[str], lens: "array", vocab: dict[str, tuple[int, int]],
                 rows: "array", tf: "array"):
        self.names, self.kinds, self.lens = names, kinds, lens
        self.vocab, self.post_rows, self.post_tf = vocab, rows, tf
        n = len(names) or 1
        self.idf = {f: math.log(1 + (n - c + 0.5) / (c + 0.5)) for f, (_, c) in vocab.items()}
        self.avg = (sum(lens) / n) if lens else 1.0

    @classmethod
    def from_rows(cls, rows: list[dict], min_df: int = 1) -> "ShapeIndex":
        """An index of rows `{name, kind, f}`, each `f` a statement's features."""
        from array import array
        df: Counter = Counter()
        for r in rows:
            df.update(set(r["f"]))
        cap = max(1, int(len(rows) * MAX_SHARE)) if len(rows) >= 50 else len(rows)
        keep = {f for f, c in df.items() if min_df <= c <= cap}
        groups: dict[str, tuple] = {}
        lens = array("I")
        for i, r in enumerate(rows):
            c = Counter(r["f"])
            lens.append(sum(c.values()))
            for f, k in c.items():
                if f in keep:
                    g = groups.get(f)
                    if g is None:
                        g = groups[f] = (array("I"), array("B"))
                    g[0].append(i)
                    g[1].append(min(k, 255))
        vocab: dict[str, tuple[int, int]] = {}
        prow, ptf = array("I"), array("B")
        for f, (ri, rt) in groups.items():
            vocab[f] = (len(prow), len(ri))
            prow.extend(ri)
            ptf.extend(rt)
        return cls([r["name"] for r in rows], [r.get("kind") or "" for r in rows], lens, vocab, prow, ptf)

    def save(self, base: Path) -> None:
        base.parent.mkdir(parents=True, exist_ok=True)
        (base.with_suffix(".rows.bin")).write_bytes(self.post_rows.tobytes())
        (base.with_suffix(".tf.bin")).write_bytes(self.post_tf.tobytes())
        (base.with_suffix(".lens.bin")).write_bytes(self.lens.tobytes())
        meta = {"names": self.names, "kinds": self.kinds, "vocab": self.vocab}
        base.with_suffix(".json").write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")

    @classmethod
    def load(cls, base: Path = INDEX) -> "ShapeIndex | None":
        from array import array
        meta_f = base.with_suffix(".json")
        if not meta_f.exists():
            return None
        meta = json.loads(meta_f.read_text(encoding="utf-8"))
        arrays = []
        for suffix, code in ((".rows.bin", "I"), (".tf.bin", "B"), (".lens.bin", "I")):
            a = array(code)
            a.frombytes(base.with_suffix(suffix).read_bytes())
            arrays.append(a)
        vocab = {f: (o, c) for f, (o, c) in meta["vocab"].items()}
        return cls(meta["names"], meta["kinds"], arrays[2], vocab, arrays[0], arrays[1])

    def search(self, feats: list[str], k: int = 10, kinds: tuple[str, ...] = ("theorem", "def", "structure"), skip: set[str] | None = None,
               coverage: bool = False) -> list[dict]:
        """The `k` declarations whose statements share the most telling features with `feats`.
        With `coverage`, each feature counts once, by its rarity, however often a document has it
        and however long the document is: whether a concept has these properties, for which a
        long profile is a fuller description, not a diluted one."""
        q = Counter(feats)
        if coverage:
            score: dict[int, float] = {}
            for f in q:
                at = self.vocab.get(f)
                if not at:
                    continue
                o, c = at
                w = self.idf[f]
                for j in range(o, o + c):
                    i = self.post_rows[j]
                    score[i] = score.get(i, 0.0) + w
            return self._ranked(score, k, kinds, skip)
        score: dict[int, float] = {}
        for f, qn in q.items():
            at = self.vocab.get(f)
            if not at:
                continue
            o, c = at
            w = self.idf[f] * (1 + math.log(qn))
            for j in range(o, o + c):
                i = self.post_rows[j]
                n = self.post_tf[j]
                score[i] = score.get(i, 0.0) + w * n * (K1 + 1) / (n + K1 * (1 - B + B * self.lens[i] / self.avg))
        return self._ranked(score, k, kinds, skip)

    def _ranked(self, score: dict[int, float], k: int, kinds: tuple[str, ...], skip: set[str] | None) -> list[dict]:
        best = sorted(score.items(), key=lambda x: -x[1])
        out = []
        for i, sc in best:
            if self.kinds[i] not in kinds or (skip and self.names[i] in skip):
                continue
            out.append({"name": self.names[i], "kind": self.kinds[i], "score": round(sc, 2)})
            if len(out) == k:
                break
        return out


def build(words: Path = WORDS, out: Path = INDEX) -> int:
    """Every declaration in the word index, as its statement's features. Streamed: the features
    go to a file first, then are read twice (once to count, once to index), so building never
    holds every statement's features at once."""
    from array import array
    feats_f = out.with_suffix(".features.jsonl")
    n = 0
    df: Counter = Counter()
    with words.open(encoding="utf-8") as f, feats_f.open("w", encoding="utf-8") as w:
        for line in f:
            if not line.strip():
                continue
            r = json.loads(line)
            t = r.get("type") or ""
            if not t:
                continue
            try:
                feats = of(t)
            except RecursionError:
                continue
            df.update(set(feats))
            w.write(json.dumps({"name": r["name"], "kind": r.get("kind"), "f": feats}, ensure_ascii=False) + "\n")
            n += 1
    cap = max(1, int(n * MAX_SHARE)) if n >= 50 else n
    keep = {f for f, c in df.items() if c <= cap}
    del df
    names: list[str] = []
    kinds: list[str] = []
    lens = array("I")
    groups: dict[str, tuple] = {}
    with feats_f.open(encoding="utf-8") as f:
        for i, line in enumerate(f):
            r = json.loads(line)
            names.append(r["name"])
            kinds.append(r.get("kind") or "")
            c = Counter(r["f"])
            lens.append(sum(c.values()))
            for feat, k in c.items():
                if feat in keep:
                    g = groups.get(feat)
                    if g is None:
                        g = groups[feat] = (array("I"), array("B"))
                    g[0].append(i)
                    g[1].append(min(k, 255))
    vocab: dict[str, tuple[int, int]] = {}
    prow, ptf = array("I"), array("B")
    for feat, (ri, rt) in groups.items():
        vocab[feat] = (len(prow), len(ri))
        prow.extend(ri)
        ptf.extend(rt)
    ShapeIndex(names, kinds, lens, vocab, prow, ptf).save(out)
    feats_f.unlink()
    return n


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--build", action="store_true")
    ap.add_argument("--search")
    ap.add_argument("-k", type=int, default=10)
    a = ap.parse_args(argv)
    if a.build:
        if not WORDS.exists():
            print("No word index: run mathindex.py --build first.")
            return 1
        print("%d declarations indexed by shape into %s" % (build(), INDEX))
    if a.search:
        ix = ShapeIndex.load()
        if not ix:
            print("No shape index: run shapes.py --build.")
            return 1
        print(json.dumps(ix.search(of(a.search), a.k), indent=1, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
