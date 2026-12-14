"""Segmentation: where a unit's explanations end.

**The key says where a tutor must pause and where it may.** `must` lists the sentences after
which an explanation clearly ends; `may` lists places a pause would be reasonable but is not
required. Recall counts the musts found; precision counts a cut correct when it falls at a must
or a may. A cut within `TOLERANCE` sentences of one counts, since a pause one sentence early is
the same pause. The keys were written by Claude (Opus) reading each unit, sentence by sentence.
"""
from __future__ import annotations

import hashlib
import statistics

import teachable
from common import ROOT, book_lines, read_partition

TASK, LABEL = "segment", "Segmentation"
METRICS = [{"key": "f1", "label": "F1"}, {"key": "recall", "label": "Recall"}, {"key": "precision", "label": "Precision"}]
FACTS = [{"key": "largest", "label": "Longest", "unit": "words"}]
BOOKS = ROOT / "library" / "Books"

#: Sentences either side of a key's pause that still count as finding it.
TOLERANCE = 2
#: Words past which a segment is too long to be one beat of a lesson. Claude's segments across
#: every book run a median of about 230 words, and nine in ten under 600.
LONG_SEGMENT = 1200


def freeze(ref: str, old: dict | None) -> dict:
    book, unit_id = ref.rsplit("/", 1)
    md = BOOKS / book / "book.md"
    unit = next(u for u in read_partition(md)["units"] if u["id"] == unit_id)
    lines = book_lines(md)[unit["start_line"] - 1:unit["end_line"]]
    text = "\n".join(lines)
    sha = hashlib.sha256(text.encode("utf-8")).hexdigest()
    old = old or {}
    return {"id": "%s/%s" % (book, unit_id), "book": book, "unit": unit_id, "title": unit["title"],
            "chapter": unit["chapter"], "chapter_title": unit["chapter_title"], "words": unit["words"],
            "first_line": unit["start_line"], "text": text, "text_sha256": sha,
            "sentences": len(teachable.sentences(lines, unit["start_line"])),
            "key": old.get("key") if old.get("text_sha256") == sha else None}


def numbered(item: dict) -> list[dict]:
    """The item's sentences as the segmenter numbers them."""
    return teachable.sentences(item["text"].split("\n"), item["first_line"])


def prompt_for(item: dict, sentences: list[dict]) -> str:
    """The question the segmenter asks about this item, as `segment_unit` builds it."""
    unit = {"id": item["unit"], "chapter": item["chapter"], "chapter_title": item["chapter_title"],
            "title": item["title"], "words": item["words"]}
    return teachable.message(BOOKS / item["book"] / "book.md", unit, item["text"], sentences)


def run(item: dict, model: str, version: str | None) -> dict:
    sentences = numbered(item)
    a = teachable.ask_cuts(prompt_for(item, sentences), len(sentences), model, version)
    return {"answer": a["cuts"], "problems": a["problems"], "cost_usd": a.get("cost_usd") or 0,
            "model": a.get("model"), "trace": a.get("trace"),
            # What the page's strip draws: the cuts, over this many sentences.
            "row": {"cuts": a["cuts"], "sentences": len(sentences)}}


def _match(cuts: list[int], targets: list[int], tol: int) -> int:
    """How many targets a cut lands within `tol` of, each cut and each target used once."""
    free = sorted(cuts)
    found = 0
    for t in sorted(targets):
        near = [c for c in free if abs(c - t) <= tol]
        if near:
            free.remove(min(near, key=lambda c: (abs(c - t), c)))
            found += 1
    return found


def score(item: dict, cuts: list[int] | None, sentences: list[dict] | None = None) -> dict:
    """How one answer compares with the item's key, and how long its segments run."""
    if cuts is None:
        return {"usable": False, "f1": 0.0, "recall": 0.0, "precision": 0.0}
    sentences = sentences or numbered(item)
    segs = teachable.assemble(item["text"], sentences, cuts, item["first_line"])
    words = [s["words"] for s in segs]
    out = {"usable": True, "segments": len(segs), "largest": max(words),
           "median_words": statistics.median(words), "long": sum(1 for w in words if w > LONG_SEGMENT)}
    key = item.get("key")
    if not key:
        return out
    must, may = key.get("must") or [], key.get("may") or []
    recall = _match(cuts, must, TOLERANCE) / len(must) if must else 1.0
    # A cut is right when it lands at a pause the key allows: a must or a may.
    right = sum(1 for c in cuts if any(abs(c - p) <= TOLERANCE for p in must + may))
    precision = right / len(cuts) if cuts else (1.0 if not must else 0.0)
    f1 = 2 * recall * precision / (recall + precision) if recall + precision else 0.0
    out.update(recall=round(recall, 3), precision=round(precision, 3), f1=round(f1, 3), key_must=len(must))
    return out


def summarize(rows: list[dict]) -> dict:
    usable = [r["score"] for r in rows if r["score"].get("usable")]
    return {"largest": max((s["largest"] for s in usable), default=None),
            "long": sum(s.get("long", 0) for s in usable), "tolerance": TOLERANCE}


def line(item: dict, answer, sc: dict) -> str:
    return "F1 %.2f, %d segments, largest %d words" % (sc.get("f1", 0), sc.get("segments", 0), sc.get("largest", 0))
