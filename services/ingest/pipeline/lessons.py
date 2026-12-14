"""Lessons: something the system made, taught like a unit of a source (the learner's request, 2026-11-30).

    python pipeline/lessons.py node <source> <unit> <seq> <node id>     a kept node (Diagrams), as a lesson
    python pipeline/lessons.py discovery <run id> <claim n>              a correspondence (Discover), as a lesson

A kept node (`taught.py`) is read in Diagrams in four layers; nothing taught it. A lesson makes it a
small source of its own, so the sitting, crux first, no questions, and keeping all work on it unchanged:
`packages/tutor/state/<lesson slug>/` with a `book.md` holding one unit, the node's four layers as its
four segments (what was taught, as mathematics, its form in homotopy type theory, its check),
`partition.json`, the unit's segments, and `lesson.json`, which registers it so the app can open it
(it is not listed among the sources). Every word of it comes from the node's record; nothing is
written by a model. A correspondence is read from its run's record as `explain.py` reads it, and what
Lean decided is that module's own sentences, written by code. Building it again with the node unchanged changes nothing; a changed node is
written again, and sittings already taught stay as they were.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
from pathlib import Path

from common import ROOT, STATE, book_lines

TAUGHT = ROOT / "knowledge" / "taught"
DISCOVERIES = Path(os.environ["KE_DISCOVERIES"]) if os.environ.get("KE_DISCOVERIES") else ROOT / "discoveries"
UNIT = "001-01"


def lesson_slug(source: str, unit: str, seq: str, node_id: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", "lesson-%s-%s-%s-%s" % (source, unit, seq, node_id.lower())).strip("-")


def find_node(source: str, unit: str, seq: str, node_id: str) -> tuple[dict, dict]:
    """A kept node and its unit's record, or KeyError."""
    f = TAUGHT / source / ("%s.json" % unit)
    if not f.exists():
        raise KeyError("no record of what %s %s taught" % (source, unit))
    record = json.loads(f.read_text(encoding="utf-8"))
    entry = (record.get("sittings") or {}).get(str(seq))
    if not entry:
        raise KeyError("%s %s has no entry %s" % (source, unit, seq))
    node = next((n for n in entry.get("nodes") or [] if n.get("id") == node_id), None)
    if node is None:
        raise KeyError("%s %s entry %s has no node %s" % (source, unit, seq, node_id))
    return node, record


def node_layers(node: dict, record: dict) -> list[tuple[str, str]]:
    """The node's four layers, each a heading and its text, from the record alone."""
    title = node.get("title") or node.get("id")
    where = "%s, unit %s%s" % (record.get("source"), record.get("unit"), (": " + record["title"]) if record.get("title") else "")
    taught = ["From %s." % where, "", "The tutor taught it in these words:", "", "> %s" % node.get("taught", "").replace("\n", "\n> ")]
    if node.get("book_quote"):
        taught += ["", "explaining this sentence of the source:", "", "> %s" % node["book_quote"].replace("\n", "\n> ")]
    m = node.get("math") or {}
    math = [m.get("statement") or "(not stated)"]
    if m.get("plain"):
        math += ["", "In plain words: %s" % m["plain"]]
    symbols = m.get("symbols") or []
    if symbols:
        math += ["", "The symbols:"]
        for s in symbols:
            if isinstance(s, dict):
                math.append("- %s: %s" % (s.get("symbol") or s.get("name") or "?", s.get("meaning") or s.get("reads") or ""))
            else:
                math.append("- %s" % s)
    c = node.get("categorical") or {}
    form = []
    if c.get("framing"):
        form += ["It is framed as a %s%s." % (c["framing"], (": " + c["why"]) if c.get("why") else "")]
        if c.get("evidence"):
            form += ["", "The source's sentence that shows it: \"%s\"" % c["evidence"]]
    if c.get("context"):
        form += ["", "The context:"] + ["- %s : %s (a %s): %s" % (x.get("name"), x.get("type"), x.get("level", "type"), x.get("meaning", ""))
                                       for x in c["context"]]
    if c.get("declarations"):
        form += ["", "What is declared:"] + ["- %s: %s" % (d.get("signature") or d.get("name"), d.get("meaning", "")) for d in c["declarations"]]
    if c.get("laws"):
        form += ["", "The laws, each written as a type:"]
        for law in c["laws"]:
            form.append("- %s: %s, that is, %s" % (law.get("name"), law.get("tex") or "", law.get("statement") or ""))
    shape = c.get("shape") or {}
    for kind, label in (("composites", "composite"), ("squares", "square"), ("recursions", "recursion")):
        for x in shape.get(kind) or []:
            form.append("- a %s: %s" % (label, json.dumps(x, ensure_ascii=False)))
    if not form:
        form = ["(no form was given)"]
    k = node.get("check") or {}
    checker = {"lean": "Lean 4 with Mathlib", "agda": "Cubical Agda"}.get(k.get("checker"), k.get("checker") or "no checker")
    check = ["Checked in %s: %s." % (checker, k.get("status") or "not checked")]
    laws = k.get("laws") or {}
    if laws:
        check += ["", "Each law:"] + ["- %s: %s" % (name, status) for name, status in laws.items()]
    if k.get("code"):
        lang = "lean" if k.get("checker") == "lean" else "agda"
        check += ["", "```%s" % lang, k["code"].rstrip(), "```"]
    return [("What was taught", "\n".join(taught)), ("As mathematics", "\n".join(math)),
            ("Its form in homotopy type theory", "\n".join(form)), ("Its check", "\n".join(check))]


def write_lesson(slug: str, title: str, layers: list[tuple[str, str]], of: dict) -> dict:
    """A lesson's folder: book.md, partition.json, its unit's segments and lesson.json. Unchanged
    content is left alone; changed content is written again."""
    d = STATE / slug
    head = '---\nbook: "%s"\ntitle: "%s"\nkind: "lesson"\n---\n' % (slug, title.replace('"', "'"))
    body = "# %s\n\n" % title + "\n\n".join("## %s\n\n%s" % (h, t.strip()) for h, t in layers) + "\n"
    book = head + "\n" + body
    book_md = d / "book.md"
    # The app calls a partition current when its counts match the book (lib/partition.ts): lines as
    # newlines, bytes in UTF-8. A lesson whose book and partition both stand is left alone.
    counts = {"book_lines": book.count("\n"), "book_bytes": len(book.encode("utf-8"))}
    try:
        part_now = json.loads((d / "partition.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        part_now = {}
    if book_md.exists() and book_md.read_text(encoding="utf-8") == book and all(part_now.get(k) == v for k, v in counts.items()):
        return {"slug": slug, "unit": UNIT, "changed": False}
    d.mkdir(parents=True, exist_ok=True)
    book_md.write_text(book, encoding="utf-8", newline="\n")
    lines = book_lines(book_md)
    start = next(i for i, l in enumerate(lines, 1) if l.startswith("# "))
    end = len(lines)
    while end > start and not lines[end - 1].strip():
        end -= 1
    text = "\n".join(lines[start - 1:end])
    words = len(text.split())
    # One segment a layer: each from its heading to the next.
    starts = [m.start() for m in re.finditer(r"^## ", text, re.M)]
    bounds = [0] + starts[1:] + [len(text)]
    segs, sentence = [], 1
    for i in range(len(starts)):
        a, b = bounds[i], bounds[i + 1]
        piece = text[a:b]
        n_sent = max(1, len(re.findall(r"[.!?](\s|$)", piece)))
        segs.append({"first_sentence": sentence, "last_sentence": sentence + n_sent - 1, "char_start": a, "char_end": b,
                     "start_line": start + text[:a].count("\n"), "end_line": start + text[:b].rstrip("\n").count("\n"),
                     "words": len(piece.split())})
        sentence += n_sent
    unit = {"id": UNIT, "chapter": 1, "chapter_title": title, "role": "body", "title": title, "part": 1, "parts": 1,
            "start_line": start, "end_line": end, "words": words, "cut": "chapter", "headings": [title],
            "pages": {"pdf": None, "printed": None}, "flags": []}
    partition = {"book": "book.md", **counts, "units": [unit],
                 "chapters": [{"index": 1, "title": title, "role": "body", "start_line": start, "end_line": end, "words": words,
                               "pages": {"pdf": None, "printed": None}, "units": [UNIT], "sections": []}],
                 "summary": {"chapters": 1, "units": 1, "body_units": 1, "body_words": words}}
    (d / "partition.json").write_text(json.dumps(partition, indent=1, ensure_ascii=False), encoding="utf-8", newline="")
    (d / "segments").mkdir(exist_ok=True)
    seg = {"unit": UNIT, "chapter": 1, "title": title, "start_line": start, "end_line": end,
           "text_sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(), "words": words, "sentences": sentence - 1,
           "model": "layers", "made": None, "cost_usd": 0, "boundaries": [], "segments": segs}
    (d / "segments" / ("%s.seg.json" % UNIT)).write_text(json.dumps(seg, indent=1, ensure_ascii=False), encoding="utf-8", newline="")
    (d / "lesson.json").write_text(json.dumps({"title": title, "kind": "lesson", "of": of, "bytes": len(book.encode("utf-8"))},
                                              indent=1, ensure_ascii=False), encoding="utf-8", newline="")
    return {"slug": slug, "unit": UNIT, "changed": True}


def node_lesson(source: str, unit: str, seq: str, node_id: str) -> dict:
    """A kept node as a lesson of four segments, its layers."""
    node, record = find_node(source, unit, seq, node_id)
    title = node.get("title") or node_id
    return write_lesson(lesson_slug(source, unit, seq, node_id), title, node_layers(node, record),
                        {"kind": "node", "source": source, "unit": unit, "seq": str(seq), "node": node_id})


def discovery_layers(run: dict, h: dict) -> list[tuple[str, str]]:
    """A correspondence's four layers, from its run's record (as explain.py reads it)."""
    import explain
    structure = ["%s" % run.get("title", ""), "", "```lean", (run.get("input") or "").strip(), "```"]
    if run.get("question"):
        structure += ["", "The question asked of it: %s" % run["question"]]
    claim = ["%s: %s." % (explain.KIND_WORDS.get(h.get("kind", ""), "A correspondence").capitalize(), h.get("title", "")),
             "", "The other structure: %s" % h.get("other", ""), "", "The map: %s" % h.get("mapping", "")]
    if h.get("assumptions"):
        claim += ["", "It assumes:"] + ["- %s" % a for a in h["assumptions"]]
    if h.get("preserves"):
        claim += ["", "It preserves:"] + ["- %s" % x for x in h["preserves"]]
    if h.get("why"):
        claim += ["", "Why it holds: %s" % h["why"]]
    lean = ["```lean", (h.get("lean") or "").strip(), "```"]
    types = ((h.get("obligation") or {}).get("types") or {})
    if types:
        lean += ["", "The types Lean gave it:"] + ["- %s : %s" % (k, v) for k, v in types.items()]
    for c in h.get("claims") or []:
        lean += ["", "A further claim, %s: %s (%s)" % (c.get("name", ""), c.get("type", ""), c.get("status", "not checked"))]
    for t in h.get("transported") or []:
        if t.get("status") == "proved":
            lean += ["", "Carried across, %s: %s" % (t.get("name", ""), t.get("statement", ""))]
    decided = explain.verdict(h)
    return [("The structure", "\n".join(structure)), ("The claim", "\n".join(claim)),
            ("Its Lean", "\n".join(lean)), ("What Lean decided", "\n".join(decided))]


def discovery_lesson(run_id: str, n: int) -> dict:
    """A correspondence a discovery run found, as a lesson of four segments."""
    f = DISCOVERIES / ("%s.json" % run_id)
    if not re.fullmatch(r"[\w-]+", run_id) or not f.exists():
        raise KeyError("no discovery run %s" % run_id)
    run = json.loads(f.read_text(encoding="utf-8"))
    hs = run.get("hypotheses") or []
    if not 0 <= n < len(hs):
        raise KeyError("run %s has no claim %d (it has %d)" % (run_id, n, len(hs)))
    h = hs[n]
    title = h.get("title") or "%s, claim %d" % (run.get("title", run_id), n)
    return write_lesson(re.sub(r"[^a-z0-9]+", "-", "lesson-discovery-%s-%d" % (run_id.lower(), n)).strip("-"), title,
                        discovery_layers(run, h), {"kind": "discovery", "run": run_id, "claim": n})


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="what", required=True)
    n = sub.add_parser("node", help="a kept node, as a lesson")
    n.add_argument("source")
    n.add_argument("unit")
    n.add_argument("seq")
    n.add_argument("node")
    dv = sub.add_parser("discovery", help="a correspondence a discovery run found, as a lesson")
    dv.add_argument("run")
    dv.add_argument("claim", type=int)
    a = ap.parse_args()
    try:
        out = node_lesson(a.source, a.unit, a.seq, a.node) if a.what == "node" else discovery_lesson(a.run, a.claim)
    except KeyError as e:
        print(json.dumps({"error": str(e).strip("'\"")}))
        sys.exit(1)
    print(json.dumps(out))


if __name__ == "__main__":
    main()
