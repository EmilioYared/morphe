"""A turn's pictures as a reader would take them in, for a judge that reads text.

A tutor's turn holds its pictures as ```viz blocks of JSON. A judge given the raw JSON read a
diagram's labels as code, and a point a picture taught was marked only partly taught (2026-12-05:
four of seven such marks on a maths unit). Here each picture is said in words: a diagram's boxes and
arrows, a table's rows, a formula's steps and what each step is. What a kind not listed here holds
is given as its words and numbers, so nothing a picture says is lost.
"""
from __future__ import annotations

import json
import re

FENCE = re.compile(r"```viz\s*\n(.*?)```", re.S)


def _words(x) -> list[str]:
    """Every string and number in a value, in order."""
    if isinstance(x, str):
        return [x]
    if isinstance(x, (int, float)) and not isinstance(x, bool):
        return [str(x)]
    if isinstance(x, dict):
        return [w for k, v in x.items() if k not in ("kind", "id", "direction", "show") for w in _words(v)]
    if isinstance(x, list):
        return [w for v in x for w in _words(v)]
    return []


def said(spec: dict) -> str:
    """One picture in words."""
    kind = str(spec.get("kind") or "picture")
    if kind == "statement":
        return "Statement held large: %s" % spec.get("text", "")
    if kind == "equation":
        steps = ["%s (%s)" % (s.get("tex", ""), s.get("note", "")) if s.get("note") else str(s.get("tex", ""))
                 for s in spec.get("steps") or [] if isinstance(s, dict)]
        return "A formula built step by step: " + "; then ".join(steps)
    if kind == "numbers":
        cols = [str(c) for c in spec.get("columns") or []]
        rows = ["; ".join("%s %s" % (c, v) if c else str(v) for c, v in zip(cols + [""] * 9, r)) for r in spec.get("rows") or [] if isinstance(r, list)]
        return "A table (%s): %s" % (", ".join(cols), " | ".join(rows))
    if kind == "diagram":
        label = {str(n.get("id")): str(n.get("label", n.get("id"))) for n in spec.get("nodes") or [] if isinstance(n, dict)}
        edges = ["%s -> %s%s" % (label.get(str(e.get("from")), e.get("from")), label.get(str(e.get("to")), e.get("to")),
                                 " (%s)" % e["label"] if e.get("label") else "")
                 for e in spec.get("edges") or [] if isinstance(e, dict)]
        return "A diagram. Boxes: %s.%s" % ("; ".join(label.values()), (" Arrows: %s." % "; ".join(edges)) if edges else "")
    if kind == "plane":
        vecs = ["%s = (%s, %s)" % (v.get("label", "v"), v.get("x"), v.get("y")) for v in spec.get("vectors") or [] if isinstance(v, dict)]
        return "The plane under the matrix %s%s" % (json.dumps(spec.get("matrix")), (", with vectors " + ", ".join(vecs)) if vecs else "")
    return "A %s picture: %s" % (kind, " ".join(_words(spec)))


def readable(text: str) -> str:
    """The turn with each ```viz block replaced by the picture said in words, marked as a picture."""
    def one(m: re.Match) -> str:
        try:
            spec = json.loads(m.group(1))
        except ValueError:
            return "[Picture that could not be read]"
        return "[Picture] %s" % said(spec) if isinstance(spec, dict) else "[Picture]"
    return FENCE.sub(one, text or "")
