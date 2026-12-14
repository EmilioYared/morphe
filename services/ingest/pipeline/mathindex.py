"""Retrieval before drafting: the Mathlib declarations a unit's mathematics is likely to need.

TheoremGraph indexed Mathlib by a declaration's name, its signature and a one-line slogan, and
found name and signature drove ranking quality (research/papers/12, p. 9); retrieval raised
correct formalizations from 5/24 to 8/24 with fewer tokens (p. 7). This does that with no model:
`MathlibIndex.lean` writes every Mathlib declaration's name, signature and docstring's first line
once per Mathlib version, and a unit's text is ranked against them by BM25, with a name's parts
counted three times, the docstring twice and the signature once. Names are split the way Mathlib
builds them, so `Real.exp_log_le` matches "exp", "log" and "le".

The index is `services/ingest/.cache/mathlib-index.jsonl`; `python mathindex.py --build` writes it.
"""
from __future__ import annotations

import json
import math
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

import formalgraph

INDEX = Path(__file__).resolve().parent.parent / ".cache" / "mathlib-index.jsonl"
WEIGHT = {"name": 3, "doc": 2, "type": 1}
K1, B = 1.2, 0.75

STOP = set("""a an the of to in on for and or is are be by with as at from that this it its which
we can let then there their these those any each all not no if into such than when where how
what our one two may also only more most some has have was were will would should could do does
show shows given using use used thus hence so but example examples see section chapter figure""".split())


def tokens(text: str) -> list[str]:
    """Lower-case word parts: camelCase, snake_case and dotted names split into their pieces."""
    text = re.sub(r"([a-z])([A-Z])", r"\1 \2", text or "")
    return [w for w in re.findall(r"[a-z][a-z0-9]+", text.lower()) if w not in STOP and len(w) > 1]


# What Lean generates for itself, or keeps for its parser: never what a draft should build on.
_JUNK_NAME = re.compile(r"\.(sizeOf_spec|injEq|inj|noConfusionType|recOn|casesOn|below|brecOn|ctorIdx|ext_iff)$|\.proof_\d|\.match_\d|\._")


def junk(row: dict) -> bool:
    ty = row.get("type") or ""
    return "ParserDescr" in ty or ty.startswith("Lean.") or bool(_JUNK_NAME.search(row.get("name", "")))


class Index:
    """A BM25 index over declarations, built from the JSON lines `MathlibIndex.lean` writes, with
    postings so a search reads only the declarations that share a word with the query."""

    def __init__(self, rows: list[dict]):
        self.rows = [r for r in rows if not junk(r)]
        self.tf: list[Counter] = []
        self.post: dict[str, list[int]] = {}
        self.names: dict[str, list[int]] = {}
        for i, r in enumerate(self.rows):
            c: Counter = Counter()
            for field, w in WEIGHT.items():
                for t in tokens(r.get(field, "")):
                    c[t] += w
            self.tf.append(c)
            for t in c:
                self.post.setdefault(t, []).append(i)
            for t in set(tokens(r.get("name", ""))):
                self.names.setdefault(t, []).append(i)
        n = len(self.rows) or 1
        self.idf = {t: math.log(1 + (n - len(d) + 0.5) / (len(d) + 0.5)) for t, d in self.post.items()}
        self.avg = sum(sum(c.values()) for c in self.tf) / n

    @classmethod
    def load(cls, path: Path = INDEX) -> "Index | None":
        if not path.exists():
            return None
        with path.open(encoding="utf-8") as f:
            return cls([json.loads(line) for line in f if line.strip()])

    def search(self, text: str, k: int = 30, kinds: tuple[str, ...] = ("def", "theorem", "structure")) -> list[dict]:
        """The `k` declarations whose name, docstring and signature best match `text`."""
        q = Counter(tokens(text))
        weights = {t: (1 + math.log(f)) * self.idf[t] for t, f in q.items() if t in self.idf}
        score: dict[int, float] = {}
        for t, w in weights.items():
            for i in self.post[t]:
                c = self.tf[i]
                f = c[t]
                length = sum(c.values()) or 1
                score[i] = score.get(i, 0.0) + w * f * (K1 + 1) / (f + K1 * (1 - B + B * length / self.avg))
        ranked = sorted(((s, i) for i, s in score.items() if self.rows[i].get("kind") in kinds), reverse=True)
        return [{**self.rows[i], "score": round(s, 2)} for s, i in ranked[:k]]

    def search_many(self, queries: list[str], per: int = 4, k: int = 30) -> list[dict]:
        """Each query searched on its own, the best few of each kept, so one broad query cannot
        crowd out the rest."""
        out, seen = [], set()
        for q in queries:
            for r in self.search(q, per):
                if r["name"] not in seen:
                    seen.add(r["name"])
                    out.append(r)
        return out[:k]

    def near(self, name: str, k: int = 5) -> list[str]:
        """Real Mathlib names closest to one Lean did not know: most name parts shared, shortest
        first, so `Real.exp_pos'` suggests `Real.exp_pos`."""
        want = set(tokens(name))
        count: Counter = Counter()
        for t in want:
            for i in self.names.get(t, []):
                count[i] += 1
        best = sorted(count.items(), key=lambda x: (-x[1], len(self.rows[x[0]]["name"])))[:k]
        return [self.rows[i]["name"] for i, n in best if n >= max(1, len(want) - 1)]


def render(found: list[dict]) -> str:
    """Retrieved declarations as lines a drafting model can read."""
    return "\n".join("- %s `%s` : %s%s" % (r["kind"], r["name"], (r.get("type") or "")[:200],
                                          " -- %s" % r["doc"][:120] if r.get("doc") else "") for r in found)


def build() -> int:
    """Run `MathlibIndex.lean` once, writing the index."""
    exe = formalgraph.lake()
    if not exe:
        print("Lean is not installed (see services/formal/README.md)")
        return 1
    INDEX.parent.mkdir(parents=True, exist_ok=True)
    r = subprocess.run([exe, "env", "lean", "--run", "MathlibIndex.lean", str(INDEX)], cwd=formalgraph.FORMAL,
                       env=formalgraph._env(), capture_output=True, text=True, encoding="utf-8", errors="replace")
    print((r.stdout + r.stderr).strip()[-2000:])
    return r.returncode


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    if "--build" in sys.argv:
        sys.exit(build())
    ix = Index.load()
    if ix is None:
        print("no index; run with --build")
        sys.exit(1)
    print(render(ix.search(" ".join(a for a in sys.argv[1:] if not a.startswith("--")))))
