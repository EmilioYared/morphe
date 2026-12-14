"""Partition: which of a long chapter's headings begin a chapter of their own.

A piece is one body chapter's outline, as Partition shows it to a model: its sub-headings,
numbered, with their words. **The key lists the sub-headings that begin a chapter.** A book
whose top level holds its parts (Rijke's) has them; most books have none, and then the key is
empty and naming any is the failure, since every one named would cut a unit where the author did
not. Scored exactly, after Partition's guard: recall is the chapters found, precision the named
headings that are chapters. A piece with nothing to find and nothing named scores 1.

A heading with no words before it in the chapter (a "## Chapter 5" label on the chapter's first
line, or a part opening straight into its first chapter) begins where the chapter does: a unit
started there is the chapter itself, and Partition folds the empty piece away. Naming it or not
changes no cut, so it counts for nothing either way (`at_start`).
"""
from __future__ import annotations

import hashlib

import clean
import partmodel
from common import ROOT

TASK, LABEL = "partition", "Partition"
METRICS = [{"key": "f1", "label": "F1"}, {"key": "recall", "label": "Recall"}, {"key": "precision", "label": "Precision"}]
FACTS = [{"key": "invented", "label": "Invented", "unit": "headings"}]
BOOKS = ROOT / "library" / "Books"


def freeze(ref: str, old: dict | None) -> dict:
    book, index = ref.rsplit("/", 1)
    md = clean.teaching_text(BOOKS / book / "book.md")
    lines = md.read_text(encoding="utf-8").replace("\r\n", "\n").split("\n")
    c = next(c for c in partmodel.body_chapters(lines) if str(c["index"]) == index)
    titles = [c["sub_titles"][i] for i in c["subs"]]
    outline = partmodel.outline(c, lines)
    runs = partmodel.runs(c, lines)
    at_start = []
    for k in range(len(titles)):
        if sum(runs[:k + 1]) > 0:
            break
        at_start.append(k)
    sha = hashlib.sha256(outline.encode("utf-8")).hexdigest()
    old = old or {}
    return {"id": "%s/%s" % (book, index), "book": book, "chapter": c["index"], "title": c["title"],
            "words": c["words"], "outline": outline, "titles": titles, "outline_sha256": sha, "at_start": at_start,
            "key": old.get("key") if old.get("outline_sha256") == sha else None}


def run(item: dict, model: str, version: str | None) -> dict:
    rec = partmodel.ask_chapter(item["outline"], item["titles"], model, version)
    answer = None if rec.get("error") else rec["kept"]
    return {"answer": answer, "problems": [rec["error"]] if rec.get("error") else [],
            "cost_usd": rec.get("cost_usd") or 0, "model": rec.get("model"), "trace": rec.get("trace"),
            "row": {"named": rec["named"], "refused": rec["refused"], "headings": len(item["titles"])}}


def score(item: dict, kept: list[int] | None) -> dict:
    if kept is None:
        return {"usable": False, "f1": 0.0, "recall": 0.0, "precision": 0.0}
    out = {"usable": True, "named": len(kept)}
    key = item.get("key")
    if key is None:
        return out
    neutral = set(item.get("at_start") or [])
    want = set(key.get("divisions") or []) - neutral
    got = set(kept) - neutral
    hit = len(want & got)
    recall = hit / len(want) if want else 1.0
    precision = hit / len(got) if got else 1.0
    f1 = 2 * recall * precision / (recall + precision) if recall + precision else 0.0
    out.update(recall=round(recall, 3), precision=round(precision, 3), f1=round(f1, 3),
               invented=len(got - want), missed=len(want - got), key_divisions=len(want))
    return out


def summarize(rows: list[dict]) -> dict:
    return {"invented": sum(r["score"].get("invented", 0) for r in rows),
            "missed": sum(r["score"].get("missed", 0) for r in rows)}


def line(item: dict, kept, sc: dict) -> str:
    return "F1 %.2f, named %d, invented %d, missed %d" % (
        sc.get("f1", 0), sc.get("named", 0), sc.get("invented", 0), sc.get("missed", 0))
