"""Check first, then teach what is new: a unit taught from the edge of what the learner knows.

    python pipeline/frontier.py <book.md> --unit 002-01 show
    python pipeline/frontier.py <book.md> --unit 002-01 check [--again] [--model haiku]
    python pipeline/frontier.py <book.md> --unit 002-01 answer   < {"answers": {"1": "...", ...}}
    python pipeline/frontier.py <book.md> --unit 002-01 reply    < {"said": "..."}

`check` writes one question a segment (`workflows/frontier.py`), kept until asked `--again`; a new
check keeps every earlier one, with its answers and lesson, under `earlier`.
`answer` marks the learner's answers: a segment answered right is known and is not taught; the
first one missed is taught in one short turn ending with something for the learner to do (a unit
known in full, a harder question on the whole of it). Each
`reply` answers what the learner said and teaches the next missed segment, until none is left.
The learner's answers arrive on stdin, never on the command line; a refusal is one line on stderr.

A turn on the local model streams into `frontier/<unit>.draft.txt` as it is written, for the page to
read, and the file is gone when the turn ends. The record is `state/<book>/frontier/<unit>.json`, written after every step, so a lesson can be
left and picked up. It is the learner's own: nothing else reads it yet. The model is the one
`Models.md` puts on teaching unless one is named.
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from pathlib import Path

import local_llm
import sitting
import teach
import workflow
from common import STATE


def record_path(book_md: Path, unit: str) -> Path:
    return STATE / teach.book_slug(book_md) / "frontier" / ("%s.json" % unit)


def load(book_md: Path, unit: str) -> dict:
    f = record_path(book_md, unit)
    rec = json.loads(f.read_text(encoding="utf-8")) if f.exists() else {}
    # A unit known in full opens on a harder question, which is owed an answer: a record written
    # before that was waited for was closed at once, and is opened again.
    turns = rec.get("turns") or []
    if rec.get("done") and len(turns) == 1 and turns[0].get("who") == "tutor" and not turns[0].get("segment"):
        rec["done"] = False
    return rec


def save(book_md: Path, unit: str, rec: dict) -> dict:
    f = record_path(book_md, unit)
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps(rec, indent=1, ensure_ascii=False), encoding="utf-8", newline="")
    return rec


def _unit(book_md: Path, unit: str) -> tuple[str, list[dict]]:
    p = teach.plan(book_md, unit)
    return p["title"], [{"n": s["n"], "words": s["words"], "text": s["text"]} for s in p["segments"]]


def draft_path(book_md: Path, unit: str) -> Path:
    """Where a turn being written is kept while it streams (the local model only), as a sitting
    keeps its own; gone when the turn ends."""
    return STATE / teach.book_slug(book_md) / "frontier" / ("%s.draft.txt" % unit)


def _run(inputs: dict, model: str, draft: Path | None = None) -> tuple[dict, dict]:
    """One step of the workflow. With `draft`, a model that streams writes its turn there as it grows."""
    if draft is not None and local_llm.is_local(model):
        inputs = {**inputs, "on_text": sitting._drafting(draft)}
    try:
        out, trace = workflow.run("frontier", inputs, model)
    finally:
        if draft is not None:
            draft.unlink(missing_ok=True)
            draft.with_suffix(".tmp").unlink(missing_ok=True)
    if "failed" in out:
        raise RuntimeError(out["failed"])
    return out, trace


def check(book_md: Path, unit: str, model: str, again: bool = False) -> dict:
    rec = load(book_md, unit)
    if rec.get("questions") and not again:
        return rec
    title, segs = _unit(book_md, unit)
    out, trace = _run({"title": title, "segments": segs}, model)
    # A new check never loses the one before: every earlier check, its answers and its lesson are
    # kept, oldest first, under `earlier`.
    earlier = list(rec.pop("earlier", None) or [])
    if rec.get("questions"):
        earlier.append(rec)
    return save(book_md, unit, {"unit": unit, "title": title, "model": trace["model"], "earlier": earlier,
                                "made": datetime.now().isoformat(timespec="seconds"),
                                "segments": [{"n": s["n"], "words": s["words"]} for s in segs],
                                "questions": out["questions"], "unasked": out["unasked"],
                                "cost_usd": trace["cost_usd"]})


def answer(book_md: Path, unit: str, model: str, answers: dict) -> dict:
    rec = load(book_md, unit)
    if not rec.get("questions"):
        raise SystemExit("take the check first: there are no questions for %s" % unit)
    title, segs = _unit(book_md, unit)
    out, trace = _run({"title": title, "segments": segs, "questions": rec["questions"], "answers": answers}, model,
                      draft_path(book_md, unit))
    missed = [s["n"] for s in segs if s["n"] not in out["known"]]
    rec.update(answers={str(k): v for k, v in answers.items()}, marks=out["marks"], known=out["known"],
               missed=missed, frontier=out["frontier"], answered=datetime.now().isoformat(timespec="seconds"),
               turns=[{"who": "tutor", "segment": out["frontier"], "text": out["text"]}],
               done=False, cost_usd=(rec.get("cost_usd") or 0) + trace["cost_usd"])
    return save(book_md, unit, rec)


def reply(book_md: Path, unit: str, model: str, said: str) -> dict:
    rec = load(book_md, unit)
    turns = rec.get("turns") or []
    if not turns or rec.get("done"):
        raise SystemExit("nothing to reply to in %s" % unit)
    title, segs = _unit(book_md, unit)
    by_n = {s["n"]: s for s in segs}
    last = turns[-1]
    taught = [t["segment"] for t in turns if t["who"] == "tutor" and t.get("segment")]
    nxt = next((n for n in rec.get("missed") or [] if n not in taught), None)
    # The harder question asked of a unit known in full is about the whole unit.
    whole = {"n": 0, "words": sum(s["words"] for s in segs), "text": "\n\n".join(s["text"] for s in segs)}
    out, trace = _run({"title": title, "taught": by_n.get(last.get("segment")) or whole, "turn": last["text"], "said": said,
                       "next": by_n.get(nxt) if nxt else None}, model, draft_path(book_md, unit))
    turns += [{"who": "you", "text": said}, {"who": "tutor", "segment": nxt, "text": out["text"]}]
    rec.update(turns=turns, done=nxt is None, cost_usd=(rec.get("cost_usd") or 0) + trace["cost_usd"])
    return save(book_md, unit, rec)


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("book", help="a stitched book.md")
    ap.add_argument("--unit", required=True)
    ap.add_argument("--model", help="override Models.md for this step")
    ap.add_argument("--again", action="store_true", help="write the check again")
    ap.add_argument("step", choices=("show", "check", "answer", "reply"))
    a = ap.parse_args()
    book_md = Path(a.book)
    if a.step == "show":
        print(json.dumps(load(book_md, a.unit), ensure_ascii=False))
        return
    model = a.model or sitting.teach_model()
    if local_llm.is_local(model) and (why := local_llm.ready(model=model)):
        sys.exit(why)
    try:
        if a.step == "check":
            rec = check(book_md, a.unit, model, a.again)
        else:
            given = json.loads(sys.stdin.read() or "{}")
            rec = answer(book_md, a.unit, model, given.get("answers") or {}) if a.step == "answer" \
                else reply(book_md, a.unit, model, str(given.get("said") or ""))
    except (RuntimeError, FileNotFoundError, ValueError) as e:
        sys.exit(str(e)[:500])
    print(json.dumps(rec, ensure_ascii=False))


if __name__ == "__main__":
    main()
