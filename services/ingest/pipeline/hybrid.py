"""One medium, crux first: what tutor@v3 and v4 ask and check (drafts/hybrid/PLAN.md).

A sitting stops being "text" or "a film": each step is a few sentences and the one picture that
carries them. Before the turn is written, a model finds the unit's crux, the one idea it rests on
(Reigeluth's epitome: a simplified whole, not a summary), the book's sentences it rests on, and the
order to build up in, every segment placed. Code checks that: each quote is found in the lesson, each
segment lands in one layer. The turn is then written from the crux, and code checks the turn: its
pictures draw, it holds no filler, it stays within its words. A turn that fails is asked for again
with the reasons, at most twice.

Two arms: v3, crux then try (the crux shown, then the learner says it back or applies it); v4, try
then crux (the crux posed as a problem the learner attempts first: productive failure).

What the learner already has comes from what they watched (`knowledge/seen/<source>/`), so the crux
can hang on it.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import harness
from common import ROOT, extract_json, locate

SEEN = ROOT / "knowledge" / "seen"

CRUX = harness.text("tutor", "crux")
# The local model's copy, tuned on its own.
CRUX_LOCAL = CRUX

PICTURES = harness.text("tutor", "pictures")

RULES = harness.text("tutor", "opening")

#: v5, after round 1: v3 won every piece, but the learner liked v1 saying what a transformation is
#: before linear transformations. The term the crux rests on, said plainly first, then the crux.
OPEN_TERM = harness.text("tutor", "open-term")

#: v6, after round 2: v5 won 3 to 2. Where it lost, it put the crux behind definitions of terms the
#: learner already held (gradient, in Adam) or behind a "Crux:" label. The crux is the first sentence
#: again; a new term is glossed inside it; a term from an earlier unit is not explained; no labels.
OPEN_GLOSS = harness.text("tutor", "open-gloss")
RULES_GLOSS = RULES.replace("{opening}", OPEN_GLOSS).replace("{pictures}", PICTURES)
RULES_TERM = RULES.replace("{opening}", OPEN_TERM).replace("{pictures}", PICTURES)
RULES_TERM_LOCAL = RULES_TERM
RULES_GLOSS_LOCAL = RULES_GLOSS

#: The turns after a crux-first opening, in a real sitting: the learner answered, so answer them,
#: then the next layer, said the same way the opening was.
LATER = harness.text("tutor", "later").replace("{pictures}", PICTURES)
# The local model's copy, tuned on its own.
LATER_LOCAL = LATER

#: Read straight through (the `questions` knob at `off`): the learner asks nothing and is asked
#: nothing; each of their messages only means "next". The opening's say-back goes, and the turns after
#: it teach a layer each with no question. Without it the rules above are used as they are.
SAY_BACK = harness.text("tutor", "say-back")
NO_SAY_BACK = harness.text("tutor", "no-say-back")


def without_questions(rules: str) -> str:
    """An opening's rules with the learner's say-back taken out, for a sitting read straight through."""
    return rules.replace(SAY_BACK, NO_SAY_BACK)


LATER_READ = harness.text("tutor", "later-read").replace("{pictures}", PICTURES)
# The local model's copy, tuned on its own.
LATER_READ_LOCAL = LATER_READ

REPAIR = harness.text("tutor", "repair")
REPAIR_LOCAL = REPAIR

#: Phrases that are filler whatever the learner knows: they plan, greet, recap, praise or announce.
FILLER = [
    r"\blet'?s\b", r"\bgreat question\b", r"\bin summary\b", r"\bto summari[sz]e\b", r"\bin this sitting,? we\b",
    r"\bwe will (cover|look at|explore|learn)\b", r"\bwelcome\b", r"\bbefore we (dive|begin|start)\b",
    r"\bhere'?s the (key|thing|big idea)\b", r"\bthe key (insight|takeaway)\b", r"\bit'?s worth noting\b",
    r"\binterestingly\b", r"\bas we (saw|discussed|mentioned)\b", r"\bsimply put\b", r"\bto recap\b",
    r"\bdive (in|into)\b", r"\bin a nutshell\b",
]
FILLER_RE = re.compile("|".join(FILLER), re.I)
VIZ = re.compile(r"```viz\s*\n(.*?)```", re.S)
WORD_BUDGET = 300
MAX_PICTURES = 3


def lesson_segments(lesson: str) -> int:
    """How many segments the lesson holds, from its own headers."""
    m = re.findall(r"=+ Segment \d+ of (\d+)", lesson)
    return int(m[0]) if m else 0


def check_crux(doc: dict, lesson: str, segments: int) -> list[str]:
    """Why a crux cannot be used, or nothing: a quote not in the lesson, a segment not placed."""
    problems = []
    crux = doc.get("crux")
    if not isinstance(crux, str) or len(crux.split()) < 4:
        problems.append("the crux must be one plain sentence")
    quotes = doc.get("rests_on") or []
    if not isinstance(quotes, list) or not quotes:
        problems.append("rests_on needs one to three sentences from the segments")
    for q in quotes if isinstance(quotes, list) else []:
        if not isinstance(q, str) or locate(lesson, q) is None:
            problems.append("this sentence is not in the lesson, copy it exactly: %s" % str(q)[:160])
    ladder = doc.get("ladder") or []
    placed: list[int] = []
    for layer in ladder if isinstance(ladder, list) else []:
        placed += [n for n in (layer.get("segments") or []) if isinstance(n, int)]
    if segments:
        missing = sorted(set(range(1, segments + 1)) - set(placed))
        twice = sorted({n for n in placed if placed.count(n) > 1})
        if missing:
            problems.append("segments not in any layer: %s" % ", ".join(map(str, missing)))
        if twice:
            problems.append("segments in more than one layer: %s" % ", ".join(map(str, twice)))
    return problems


def prose(text: str) -> str:
    """The turn without its pictures."""
    return VIZ.sub(" ", text)


def sentences(text: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+", re.sub(r"\s+", " ", text)) if len(s.split()) >= 5]


def filler(text: str) -> list[str]:
    """Filler in a turn: phrases that are garbage whatever the learner knows, and a sentence said twice."""
    words = prose(text)
    found = sorted({m.group(0).lower() for m in FILLER_RE.finditer(words)})
    out = ["filler: %s" % f for f in found]
    seen: list[set[str]] = []
    for s in sentences(words):
        bag = {w for w in re.findall(r"[a-z]{4,}", s.lower())}
        if len(bag) >= 5 and any(len(bag & b) / len(bag | b) >= 0.7 for b in seen):
            out.append("said twice: %s" % s[:120])
        seen.append(bag)
    return out


#: Labels and announcements before the crux (v6 and later): the turn's first words are the crux.
LABELS = re.compile(r"^\s*(#+ |\*\*crux\b|crux:|two terms first|this turn covers|first, (a|two|some) terms?)", re.I)


def check_turn(text: str, drawable, labels: bool = False) -> list[str]:
    """Why a turn must be written again, or nothing. `drawable(specs)` is the app's own figure check;
    `labels` also refuses a turn that opens with a label or an announcement instead of the crux."""
    problems = []
    if labels and LABELS.match(prose(text)):
        problems.append("the turn opens with a label or an announcement; its first words must be the crux: %s"
                        % prose(text).strip()[:80])
    problems += [p for p in ["crux label: %s" % m.group(0) for m in re.finditer(r"\*\*crux:?\*\*|\bcrux:", prose(text), re.I)] if labels]
    specs = VIZ.findall(text)
    if len(specs) > MAX_PICTURES:
        problems.append("%d pictures; at most %d" % (len(specs), MAX_PICTURES))
    for spec, verdict in zip(specs, drawable(specs) if specs else []):
        if not verdict.get("ok"):
            problems.append("a picture will not draw: %s" % verdict.get("reason", "?"))
    n = len(prose(text).split())
    if n > WORD_BUDGET * 1.25:
        problems.append("%d words; at most about %d" % (n, WORD_BUDGET))
    problems += filler(text)
    return problems


def source_slug(book: str) -> str:
    """The knowledge folder's name for a piece's source."""
    if book.startswith("state:"):
        book = book[len("state:"):]
    return re.sub(r"[^a-z0-9]+", "-", book.lower()).strip("-")


def seen_brief(book: str, limit: int = 1200) -> str:
    """What the learner has watched of this source, unit by unit, with each telling's recap."""
    folder = SEEN / source_slug(book)
    lines = []
    for f in sorted(folder.glob("*.json")) if folder.is_dir() else []:
        try:
            d = json.loads(f.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        recap = " ".join(d.get("recap") or [])
        lines.append("- %s %s: %s" % (d.get("unit", f.stem), d.get("unit_title", ""), recap))
    text = "\n".join(lines)
    return text[:limit] if text else "Nothing yet: teach as to someone new to the source."


def earlier_units(item_id: str, limit: int = 40) -> str:
    """The titles of the units before this one in its source, so a term they taught is used, not explained."""
    from common import STATE
    book, _, unit = item_id.rpartition("/")
    if book.startswith("state:"):
        book_md = STATE / book[len("state:"):] / "book.md"
    else:
        book_md = ROOT / "library" / "Books" / book / "book.md"
    return earlier_units_of(book_md, unit, limit)


def earlier_units_of(book_md, unit: str, limit: int = 40) -> str:
    """As `earlier_units`, for a source by its book.md, as a sitting knows it."""
    from common import read_partition
    try:
        units = read_partition(book_md)["units"]
    except (OSError, KeyError, ValueError):
        return ""
    before = [u for u in units if u["id"] < unit and u.get("kind", "body") == "body"]
    return "\n".join("- %s %s" % (u["id"], u.get("title", "")) for u in before[-limit:])


def crux_block(doc: dict, seen: str, earlier: str = "") -> str:
    """THE CRUX and WHAT THE LEARNER HAS SEEN, as the turn is given them."""
    ladder = "\n".join("%d. %s (segments %s)" % (i + 1, l.get("layer", ""), ", ".join(map(str, l.get("segments") or [])))
                       for i, l in enumerate(doc.get("ladder") or []))
    return "\n".join([
        "## THE CRUX (found before this turn)", "",
        doc.get("crux", ""), "",
        "It rests on: " + " | ".join(doc.get("rests_on") or []),
        "It needs: " + ("; ".join(doc.get("needs") or []) or "nothing the unit does not give"),
        "The picture: " + str(doc.get("picture", "")), "",
        "The layers, crux first:", ladder, "",
        "## WHAT THE LEARNER HAS SEEN", "", seen,
        *(["", "## EARLIER UNITS OF THIS SOURCE", "", earlier] if earlier else []),
    ])


def read_crux(reply: str) -> dict:
    try:
        d = extract_json(reply)
    except (ValueError, TypeError):
        return {}
    return d if isinstance(d, dict) else {}
