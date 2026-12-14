"""Lessons: a kept node becomes a small source the tutor teaches like any unit (pipeline/lessons.py)."""
import json
import shutil
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))

import lessons as L  # noqa: E402
import teach  # noqa: E402

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok  ", label)
    else:
        fails += 1
        print("  FAIL", label, extra)


NODE = {
    "id": "S0-N1", "title": "Coordinates: vector and pair", "taught": "Every vector has exactly one pair of numbers.",
    "book_quote": "Every pair of numbers gives you one and only one vector.",
    "math": {"statement": "$\\varphi : V \\to \\mathbb{R}^2$ is a bijection.", "plain": "Arrows and pairs match one to one.",
             "symbols": [{"symbol": "$V$", "meaning": "the arrows"}]},
    "categorical": {"framing": "morphism", "why": "one map", "evidence": "Every pair of numbers gives you one and only one vector.",
                    "context": [{"name": "V", "type": "Type", "level": "set", "meaning": "the arrows"}],
                    "declarations": [{"name": "φ", "signature": "φ : V → ℝ × ℝ", "meaning": "coordinates"}],
                    "laws": [{"name": "phi_bijective", "tex": "$\\varphi : V \\simeq \\mathbb{R}^2$", "statement": "isEquiv φ"}],
                    "shape": {"composites": [], "squares": [], "recursions": []}},
    "check": {"checker": "lean", "status": "checked", "laws": {"phi_bijective": "proved"}, "code": "theorem phi_bijective : True := trivial"},
}

tmp = Path(tempfile.mkdtemp())
held = (L.STATE, L.TAUGHT, teach.STATE)
try:
    L.STATE = teach.STATE = tmp / "state"
    L.TAUGHT = tmp / "taught"
    (L.TAUGHT / "src").mkdir(parents=True)
    (L.TAUGHT / "src" / "001-01.json").write_text(json.dumps(
        {"source": "src", "unit": "001-01", "title": "Vectors", "sittings": {"0": {"nodes": [NODE]}}}), encoding="utf-8")

    print("-- a kept node, as a lesson")
    out = L.node_lesson("src", "001-01", "0", "S0-N1")
    d = L.STATE / out["slug"]
    check("it gets its own lesson slug", out["slug"] == "lesson-src-001-01-0-s0-n1" and out["unit"] == "001-01" and out["changed"], out)
    book = d / "book.md"
    check("with its folder: book, partition, segments, registration",
          book.exists() and (d / "partition.json").exists() and (d / "segments" / "001-01.seg.json").exists() and (d / "lesson.json").exists())
    reg = json.loads((d / "lesson.json").read_text(encoding="utf-8"))
    check("registered as a lesson of that node", reg["kind"] == "lesson" and reg["of"] == {"kind": "node", "source": "src", "unit": "001-01", "seq": "0", "node": "S0-N1"}, reg)
    p = teach.prompt(book, "001-01")
    segs = p["plan"]["segments"]
    check("the tutor reads it as one unit of four segments, the node's layers",
          [s["text"].splitlines()[0] for s in segs[1:]] == ["## As mathematics", "## Its form in homotopy type theory", "## Its check"]
          and "## What was taught" in segs[0]["text"], [s["text"][:40] for s in segs])
    text = book.read_text(encoding="utf-8")
    check("every word comes from the record", NODE["taught"] in text and NODE["book_quote"] in text and "isEquiv φ" in text
          and "phi_bijective: proved" in text and "theorem phi_bijective" in text)
    part = json.loads((d / "partition.json").read_text(encoding="utf-8"))
    btext = book.read_bytes().decode("utf-8")
    check("its partition is current as the app judges it: lines as newlines, bytes in UTF-8",
          part["book_lines"] == btext.count("\n") and part["book_bytes"] == len(btext.encode("utf-8")), (part.get("book_lines"), part.get("book_bytes")))
    again = L.node_lesson("src", "001-01", "0", "S0-N1")
    check("building it again with the node unchanged changes nothing", again["changed"] is False)
    try:
        L.node_lesson("src", "001-01", "0", "S0-N9")
        check("a node that does not exist is refused", False)
    except KeyError:
        check("a node that does not exist is refused", True)

    print("-- a correspondence, as a lesson")
    L.DISCOVERIES = tmp / "disc"
    L.DISCOVERIES.mkdir()
    (L.DISCOVERIES / "20261118-abcd.json").write_text(json.dumps({"title": "A monoid of moves", "input": "structure Moves where ...",
        "hypotheses": [{"title": "Moves form a group under composition", "kind": "isomorphism", "other": "the integers under addition",
                        "mapping": "a move to its net steps", "assumptions": ["moves are invertible"], "preserves": ["composition"],
                        "why": "both add up steps", "lean": "def corr : Moves ≃+ ℤ := sorry", "status": "stated",
                        "obligation": {"types": {"corr": "Moves ≃+ ℤ"}, "earned": True}}]}), encoding="utf-8")
    dv = L.discovery_lesson("20261118-abcd", 0)
    dtext = (L.STATE / dv["slug"] / "book.md").read_text(encoding="utf-8")
    dsegs = teach.prompt(L.STATE / dv["slug"] / "book.md", "001-01")["plan"]["segments"]
    check("a correspondence is a lesson of four segments: structure, claim, its Lean, what Lean decided",
          dv["slug"] == "lesson-discovery-20261118-abcd-0" and [x["text"].splitlines()[0] for x in dsegs[1:]] == ["## The claim", "## Its Lean", "## What Lean decided"], [x["text"][:30] for x in dsegs])
    check("what Lean decided is explain.py's own verdict, written by code", "its proof is admitted" in dtext and "corr : Moves ≃+ ℤ" in dtext)
    try:
        L.discovery_lesson("20261118-abcd", 3)
        check("a claim that does not exist is refused", False)
    except KeyError:
        check("a claim that does not exist is refused", True)
finally:
    L.STATE, L.TAUGHT, teach.STATE = held
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
