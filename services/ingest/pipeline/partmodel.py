"""Where a chapter holds chapters of its own: a model reads the headings, code makes the cut.

    python pipeline/partmodel.py --compare <out_dir> [--model haiku]... [--book <folder>]...

Partition cuts each top-level chapter at its sub-headings, by words. When a book's top level holds
parts rather than chapters (Rijke's three parts over thirty-four chapters, every one of them at
`##`), units cross chapters and are named after whatever heading they start with. Whether
"4 More inductive types" is a chapter and "4.2 The unit type" a section is in how a book numbers
and names things, which differs from book to book, so a model reads it.

It is asked one thing, about one chapter at a time: which sub-headings begin a chapter of their
own. It names positions and nothing else, as a segmenter does. The arithmetic stays in code:
Partition starts a unit at every chapter named and cuts any chapter still over the limit as it
always has. A model asked for the cuts too got the sums wrong (Qwen 3.5 4B: 0 of 4 answers
usable; asked for chapters alone, 4 of 4 and 21 to 22 of 22 chapters found). Code refuses what
is never a chapter ("Exercises", "Definition 8.5.1"), and a chapter whose answer cannot be read is
cut as before, so the worst a model can do is the cut there was without one.

Only body chapters over the limit with sub-headings are asked about: one that fits is one unit
whatever it holds. Claude is asked about several chapters at once; the local model one by one.

`--compare` writes, for each converted book, the cut without a model and with each model, and
measures both against chapters found without a model (sub-headings numbered as whole chapters,
in a book that numbers its sections). Nothing is written beside the books.
"""
from __future__ import annotations

import argparse
import json
import re
import statistics
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import claude_cli
import clean
import local_llm
import partition as P
from common import ROOT, extract_json

BOOKS = ROOT / "library" / "Books"
# Claude calls in flight at once. The local model runs one at a time whatever this says.
PARALLEL = 4

BRIEF = """You read the outline of one chapter of a textbook and say which of its sub-headings start
a chapter-like division, such as a numbered chapter inside a part.

You get the chapter's sub-headings in order, numbered from 0, each with its word count.

A division is a heading numbered as a whole chapter: "4 More inductive types", "Chapter 3 Loss".
Not a division: a section ("4.2 The unit type"), a topic ("Substitution"), "Exercises", "Notes",
"Summary", a definition or theorem ("Definition 8.5.1"). Most chapters contain no divisions.

Reply with one JSON object: {"divisions": [..]} listing sub-heading numbers, or [] if none.

Example outline:
  0 3 The natural numbers (90 words)
  1 3.1 The formal specification (400 words)
  2 The induction principle (300 words)
  3 Exercises (200 words)
  4 4 More inductive types (100 words)
  5 4.1 The idea of general inductive types (189 words)
  6 Definition 4.1.2 (50 words)
Answer: {"divisions": [0, 4]}

Example outline:
  0 2.1 Supervised learning overview (405 words)
  1 2.2 Linear regression example (1033 words)
  2 Notes (292 words)
Answer: {"divisions": []}"""

# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
BRIEF_LOCAL = """You read the outline of one chapter of a textbook and say which of its sub-headings start
a chapter-like division, such as a numbered chapter inside a part.

You get the chapter's sub-headings in order, numbered from 0, each with its word count.

A division is a heading numbered as a whole chapter: "4 More inductive types", "Chapter 3 Loss".
Not a division: a section ("4.2 The unit type"), a topic ("Substitution"), "Exercises", "Notes",
"Summary", a definition or theorem ("Definition 8.5.1"). Most chapters contain no divisions.

Reply with one JSON object: {"divisions": [..]} listing sub-heading numbers, or [] if none.

Example outline:
  0 3 The natural numbers (90 words)
  1 3.1 The formal specification (400 words)
  2 The induction principle (300 words)
  3 Exercises (200 words)
  4 4 More inductive types (100 words)
  5 4.1 The idea of general inductive types (189 words)
  6 Definition 4.1.2 (50 words)
Answer: {"divisions": [0, 4]}

Example outline:
  0 2.1 Supervised learning overview (405 words)
  1 2.2 Linear regression example (1033 words)
  2 Notes (292 words)
Answer: {"divisions": []}"""

# What is never a chapter, whatever a model says: a heading that names a kind of text, and a
# numbered statement. Code, not the prompt, so it holds for every model and every book.
NEVER = re.compile(r"^(definition|theorem|lemma|proposition|corollary|example|remark|proof|"
                   r"exercises?|problems?)\b", re.I)


def body_chapters(lines: list[str]) -> list[dict]:
    """The body chapters, as Partition decides them."""
    chapters = P.read_chapters(lines)
    return [c for n, c in enumerate(chapters, 1)
            if P.chapter_role(c["title"], c["words"], n, len(chapters),
                              (c.get("meta") or {}).get("role")) == "body"]


def runs(c: dict, lines: list[str]) -> list[int]:
    """Words in each run: the opening, then from each sub-heading to the next."""
    edges = [c["start"], *c["subs"], c["end"]]
    return [P.prose_words(lines[edges[k]:edges[k + 1]]) for k in range(len(edges) - 1)]


def outline(c: dict, lines: list[str]) -> str:
    w = runs(c, lines)
    rows = ["CHAPTER %s: %s (%d words)" % (c["index"], c["title"], c["words"]), "  opening: %d words" % w[0]]
    rows += ["  %d %s (%d words)" % (k, c["sub_titles"][i][:90], w[k + 1]) for k, i in enumerate(c["subs"])]
    return "\n".join(rows)


def ask_chapter(text: str, titles: list[str], model: str, version: str | None = None) -> dict:
    """The model's answer about one chapter's outline, with the guard applied.

    `text` is the outline as `outline` writes it and `titles` the sub-headings in order. The
    local model runs Partition's workflow (`workflows/partition.py`); Claude is asked directly.
    Returns `kept` (sub-heading numbers accepted), `named`, `refused`, and `error` when there is
    no usable answer, with the cost, the model and, for the local model, the trace.
    """
    import local_llm
    rec: dict = {"named": [], "kept": [], "refused": [], "cost_usd": 0, "trace": None}
    if local_llm.is_local(model):
        import workflow
        result, trace = workflow.run("partition", {"outline": text, "subs": len(titles)}, model, version)
        rec.update(cost_usd=trace["cost_usd"], model=trace["model"], trace=trace, workflow=trace["workflow"])
        named = result.get("named")
        if named is None:
            rec["error"] = "; ".join(result.get("problems") or [result.get("failed", "no answer")])[:300]
            return rec
        rec["refused"] += [{"at": k, "why": "not a sub-heading"} for k in result.get("out_of_range") or []]
    else:
        try:
            r = claude_cli.complete(text, system=BRIEF, system_local=BRIEF_LOCAL, model=model, cwd=ROOT, timeout=900)
        except Exception as e:  # noqa: BLE001 -- a chapter that cannot be asked is cut as before
            rec["error"] = str(e)[:300]
            return rec
        rec["cost_usd"] = r.get("cost_usd") or 0
        rec["model"] = r.get("model") or model
        try:
            raw = extract_json(r["text"]).get("divisions")
        except (ValueError, AttributeError):
            raw = None
        if not isinstance(raw, list):
            rec["error"] = "the reply had no list of divisions"
            return rec
        named = []
        for k in raw:
            if not isinstance(k, int) or not 0 <= k < len(titles):
                rec["refused"].append({"at": k, "why": "not a sub-heading"})
            else:
                named.append(k)
    for k in sorted(set(named)):
        title = titles[k]
        rec["named"].append(title)
        if NEVER.match(title) or P.GENERIC.match(title):
            rec["refused"].append({"at": k, "title": title, "why": "never a chapter"})
            continue
        rec["kept"].append(k)
    return rec


def ask(c: dict, lines: list[str], model: str) -> dict:
    """One chapter's answer: the chapters it holds (as line indices), and what was refused."""
    titles = [c["sub_titles"][i] for i in c["subs"]]
    rec = ask_chapter(outline(c, lines), titles, model)
    rec["title"] = c["title"]
    rec["kept"] = sorted(c["subs"][k] for k in rec["kept"])
    rec.pop("trace", None)
    return rec


def find(book_md, model: str, threshold: int = P.MAX_WORDS, log=None) -> tuple[dict, dict]:
    """The chapters inside each chapter a model finds, and a record of how it went.

    Returns `{chapter index: [line index, ...]}` for Partition, and the record for
    `partition.json`: which chapters were asked, what each answer named and what was kept.
    """
    book_md = clean.teaching_text(Path(book_md))
    lines = book_md.read_text(encoding="utf-8").replace("\r\n", "\n").split("\n")
    asked = [c for c in body_chapters(lines) if c["words"] > threshold and c["subs"]]
    t0 = time.time()
    workers = 1 if local_llm.is_local(model) else PARALLEL
    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        answers = list(pool.map(lambda c: ask(c, lines, model), asked))
    if log:
        log("asked %s about %d chapter(s) in %.0f s" % (model, len(asked), time.time() - t0))
    found = {c["index"]: a["kept"] for c, a in zip(asked, answers) if a["kept"]}
    record = {
        "model": next((a["model"] for a in answers if a.get("model")), model),
        "asked": len(asked),
        "cost_usd": round(sum(a.get("cost_usd") or 0 for a in answers), 4),
        "seconds": round(time.time() - t0),
        "chapters": {str(c["index"]): {k: v for k, v in a.items() if k not in ("kept", "cost_usd", "model")}
                     | {"divisions": [c["sub_titles"][i] for i in a["kept"]]}
                     for c, a in zip(asked, answers)},
    }
    return found, record


# ---------------------------------------------------------------- comparing the two cuts

def expected(body: list[dict], lines: list[str]) -> set[int]:
    """Chapters found without a model: each body chapter's start and, in a book that numbers its
    sections, each sub-heading numbered as a whole chapter. One with no words between the chapter's
    start and it is the chapter's own label ("## Chapter 2"), or a part opening straight into its
    first chapter: either way it begins where the chapter does."""
    dotted = sum(1 for c in body for t in c["sub_titles"].values() if re.match(r"^\d+\.\d", t))
    out = set()
    for c in body:
        out.add(c["start"])
        if dotted < 10:
            continue
        for i in c["subs"]:
            if P.CHAPTERISH.match(c["sub_titles"][i]) and P.prose_words(lines[c["start"]:i]) > 0:
                out.add(i)
    return out


def measure(result: dict, body: list[dict], lines: list[str]) -> dict:
    div = expected(body, lines)
    units = [u for u in result["units"] if u["role"] == "body"]
    crossing = [u["id"] for u in units if any(u["start_line"] - 1 < d < u["end_line"] for d in div)]
    sizes = sorted(u["words"] for u in units)
    ds = sorted(div) + [len(lines)]
    whole = sum(1 for k in range(len(ds) - 1)
                if any(u["start_line"] - 1 == ds[k] and u["end_line"] >= ds[k + 1] for u in units))
    return {
        "units": len(units),
        "crossing": len(crossing),
        "generic_titles": sum(1 for u in units if P.GENERIC.match(u["title"] or "")),
        "median_words": statistics.median(sizes) if sizes else 0,
        "smallest": sizes[0] if sizes else 0,
        "largest": sizes[-1] if sizes else 0,
        "under_1000": sum(1 for x in sizes if x < 1000),
        "chapters": len(div),
        "chapters_whole": whole,
    }


def compare(out_dir: Path, models: list[str], books: list[str]) -> list[dict]:
    results = []
    for book in books:
        md = clean.teaching_text(BOOKS / book / "book.md")
        lines = md.read_text(encoding="utf-8").replace("\r\n", "\n").split("\n")
        body = body_chapters(lines)
        slug = re.sub(r"[^a-z0-9]+", "-", book.lower()).strip("-")[:40]
        row = {"book": book, "cuts": {"none": measure(P.partition(md, out_dir / f"{slug}.none.json", cuts={}), body, lines)}}
        for m in models:
            found, record = find(md, m, log=print)
            cut = P.partition(md, out_dir / f"{slug}.{m.replace(':', '_')}.json", cuts={}, divisions=found, model_record=record)
            row["cuts"][m] = {**measure(cut, body, lines), "cost_usd": record["cost_usd"], "seconds": record["seconds"],
                              "unreadable": sum(1 for a in record["chapters"].values() if a.get("error"))}
        results.append(row)
        print("\n== %s" % book)
        for name, m in row["cuts"].items():
            print("  %-8s units %3d | crossing %2d | generic titles %2d | median %5d, %4d..%5d | <1000 %2d | chapters whole %d/%d%s"
                  % (name, m["units"], m["crossing"], m["generic_titles"], m["median_words"], m["smallest"], m["largest"],
                     m["under_1000"], m["chapters_whole"], m["chapters"],
                     "" if name == "none" else " | unreadable %d | $%s | %ss" % (m["unreadable"], m["cost_usd"], m["seconds"])))
    (out_dir / "results.json").write_text(json.dumps(results, indent=1, ensure_ascii=False), encoding="utf-8")
    return results


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--compare", required=True, help="a folder to write the compared cuts into")
    ap.add_argument("--model", action="append", help="models to compare (default: haiku)")
    ap.add_argument("--book", action="append", help="book folders (default: every converted book)")
    a = ap.parse_args()
    out = Path(a.compare)
    out.mkdir(parents=True, exist_ok=True)
    compare(out, a.model or ["local"], a.book or sorted(p.parent.name for p in BOOKS.glob("*/book.md")))


if __name__ == "__main__":
    main()
