"""Grade a Cardfile answer against the card's own sentences, and suggest how well it was known.

    echo '{"front": "...", "back": [...], "answer": "...", "model": "haiku"}' | python pipeline/cardgrade.py

A card's back is what the sources say: each sentence quoted, with where it is from. The model
reads the learner's answer against those sentences only, and suggests one of FSRS's four grades:
`again` (wrong, or nothing that matters), `hard` (right in part, or right with effort), `good`
(right), `easy` (right, complete and exact). It says in a sentence what was right and what was
missing. The learner sees the sentences and the suggestion and may grade otherwise; the grade
they give is the one the schedule uses.
"""
from __future__ import annotations

import json
import sys

import claude_cli
from common import ROOT, extract_json

GRADES = ("again", "hard", "good", "easy")

BRIEF = """You check a learner's answer on a review card against what their books say. You are given the card's question, the sentences the books say on it (each quoted, with its source), and the learner's answer in their own words.

Judge only against those sentences: an answer is right when it says what they say, in any words. Do not reward length, and do not mark down wording that differs but means the same. Ignore spelling.

Suggest one grade:
- again: wrong, empty, or missing what matters.
- hard: partly right, or right but vague about what matters.
- good: right on what matters.
- easy: right, complete and exact.

Reply with JSON only: {"grade": "again|hard|good|easy", "right": "<what the answer got right, one sentence, or empty>", "missing": "<what it missed or got wrong, one sentence, or empty>"}"""

# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
BRIEF_LOCAL = """You check a learner's answer on a review card against what their books say. You are given the card's question, the sentences the books say on it (each quoted, with its source), and the learner's answer in their own words.

Judge only against those sentences: an answer is right when it says what they say, in any words. Do not reward length, and do not mark down wording that differs but means the same. Ignore spelling.

Suggest one grade:
- again: wrong, empty, or missing what matters.
- hard: partly right, or right but vague about what matters.
- good: right on what matters.
- easy: right, complete and exact.

Reply with JSON only: {"grade": "again|hard|good|easy", "right": "<what the answer got right, one sentence, or empty>", "missing": "<what it missed or got wrong, one sentence, or empty>"}"""


def message(front: str, back: list[dict], answer: str) -> str:
    said = "\n".join('- "%s" (%s)' % (b.get("quote") or b.get("text", ""), b.get("where", "")) for b in back)
    return "## The question\n\n%s\n\n## What the books say\n\n%s\n\n## The learner's answer\n\n%s" % (
        front, said or "(nothing quoted)", answer.strip() or "(no answer)")


def grade(front: str, back: list[dict], answer: str, model: str = "local") -> dict:
    """A suggested grade with its reasons. An empty answer is `again` without asking anyone."""
    if not answer.strip():
        return {"grade": "again", "right": "", "missing": "Nothing was answered.", "model": None, "cost_usd": 0}
    r = claude_cli.complete(message(front, back, answer), system=BRIEF, system_local=BRIEF_LOCAL, model=model,
                            cwd=ROOT, timeout=300)
    try:
        doc = extract_json(r["text"])
    except ValueError:
        doc = {}
    g = str(doc.get("grade", "")).lower().strip()
    return {"grade": g if g in GRADES else None, "right": str(doc.get("right", ""))[:400],
            "missing": str(doc.get("missing", ""))[:400], "model": r.get("model") or model,
            "cost_usd": r.get("cost_usd") or 0, **({} if g in GRADES else {"unread": r["text"][:300]})}


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    req = json.loads(sys.stdin.read() or "{}")
    try:
        out = grade(req.get("front", ""), req.get("back") or [], req.get("answer", ""), req.get("model") or "local")
    except claude_cli.ClaudeError as e:
        out = {"grade": None, "error": str(e)[:300]}
    print(json.dumps(out, ensure_ascii=False))


if __name__ == "__main__":
    main()
