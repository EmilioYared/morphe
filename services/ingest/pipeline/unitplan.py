"""A unit taught by its ideas: a plan made from the whole unit, checked to account for every sentence.

Segments are cut where an explanation stops, so they follow the book's paragraphs: one idea spread
over three paragraphs becomes three beats, and two ideas in one paragraph become one. A plan groups
the unit's sentences by the idea they serve instead, so a tutor teaches each idea once, crux first.

What a segment guaranteed and a plan must not lose is coverage: segments rejoin to the unit's exact
text, so nothing can be skipped. A model's plan could quietly leave an idea out, so it is not
trusted. Every sentence, numbered as Segments numbers them, must sit in exactly one idea or be set
aside as furniture with a reason; code checks it, the model repairs what is wrong, and a sentence
still unplaced after that is attached to the idea beside it rather than dropped. Each turn that
teaches an idea is then checked against that idea's sentences, and taught again with what it missed.

The learner's request, 2026-12-01: crux first and read straight through, and above all not to miss
anything. Tried in the Sandbox (`sandbox_tasks/unit.py`) against teaching by segments.
"""
from __future__ import annotations

import json
import re

import teachable
from common import book_lines, extract_json, read_partition

PLAN = """You plan how one unit of a source will be taught, idea by idea, before any of it is taught. You are given the unit's sentences, numbered [1] to [N].

An idea is one thing the learner must come to understand: a definition with what it is for, a claim with its reason, a method with its steps, a worked example with what it shows. Group sentences by the idea they serve, not by where they sit: sentences far apart that explain one idea belong together, and a paragraph that holds two ideas is split between them. Order the ideas so each comes after what it rests on, keeping the source's order wherever it already does that.

Every sentence goes to exactly one place: the idea it serves, or "furniture" with a reason when it teaches nothing (a slide's title block or course code repeated on every slide, an author or page credit, a navigation line such as "in this lecture we will", a reference list). When unsure, give it to an idea: a sentence wrongly set aside is lost to the learner, one wrongly kept costs a few words. A heading goes with the idea it introduces. An exercise or question in the source goes to the idea it practises. Code, a table or a figure goes to the idea it shows.

Size: an idea is what one turn of a tutor can teach well, about 40 to 400 words of source. Split a larger one into ideas that each stand on their own; merge a fragment into its neighbour.

For each idea give "title" (a few words), "crux" (one plain sentence the learner should be able to say after it, true to its sentences), "sentences" (their numbers; a run may be written "4-9"), and "needs" (titles of earlier ideas in this plan it rests on, possibly none).

Reply with JSON only: {"ideas": [{"title": "...", "crux": "...", "sentences": ["1-3", 7], "needs": []}], "furniture": [{"sentences": [12], "why": "..."}]}"""
# The local model's copy, tuned on its own.
PLAN_LOCAL = PLAN

PLAN_REPAIR = """Your plan, below, does not account for the unit's sentences exactly. Answer again with the whole plan, fixing every problem named: each sentence in exactly one idea or in furniture. Reply with JSON only."""
PLAN_REPAIR_LOCAL = PLAN_REPAIR

TEACH = """## Teach one idea, crux first, read straight through

The unit is taught one idea of its plan a turn; this turn teaches the idea under THIS IDEA. The learner asks nothing and is asked nothing: their messages only mean "next". These rules override the brief's habits of length and order, never the rules you may not break.

- Your first sentence states the idea's crux plainly. A term new to the learner is glossed inside the sentence that first uses it, as a short aside; a term from WHAT THE LEARNER HAS SEEN, EARLIER UNITS OF THIS SOURCE or an idea already taught is used, not explained again.
- Then teach everything the idea's sentences say, in the order that makes it clearest: every definition, claim, reason, step, example, number and caveat in them. Leave nothing in them out, and teach nothing from a later idea early.
- One picture where it carries what words cannot, and one worked instance on real values where the idea has a method or numbers.
- Ask nothing: no question, no exercise, no "try this". Explain everything, so nothing is left for the learner to work out alone.
- No recap of earlier ideas, no praise, no labels or announcements ("In this turn", "Idea 3:"), nothing said twice. Point back at an earlier idea in a phrase where it helps.
- As long as the sentences need and no longer: at most {budget} words, pictures not counted.
- {last}

{pictures}"""
TEACH_LOCAL = TEACH

COVER = """You check one turn a tutor wrote against the source sentences it had to teach. List each point those sentences make (a definition, claim, reason, step, example, number or caveat) that the turn does not teach, and each thing the turn states that the sentences contradict. A point counts as taught when a learner reading the turn would come away with it, in any words. Headings, credits and page furniture are not points. Reply with JSON only: {"missing": ["the point, in a sentence"], "wrong": ["what the turn says, and what the sentences say instead"]}"""
COVER_LOCAL = COVER

COVER_REPAIR = """You wrote the turn below to teach one idea, and a check against its sentences found points it missed or got wrong. Write the turn again under the same rules, keeping what was right, teaching each missed point where it belongs and fixing each error. Reply with the turn alone."""
COVER_REPAIR_LOCAL = COVER_REPAIR

#: Source words a sitting holds before the next idea starts a new one. An idea is never split.
SITTING_WORDS = 2500
#: Words a turn may use: about the length of what it teaches, within these bounds.
MIN_BUDGET, MAX_BUDGET = 250, 600


# v3 (2026-12-01): v2 covered everything but made 215 calls for three units, five times teaching by
# segments: about 23 small ideas a unit, a Sonnet check on each, a whole turn rewritten for one missed
# point, and repairs for "let's" and a few words over. v3 plans larger ideas, writes only an addition
# for what a turn missed, and forbids the filler instead of repairing it.
PLAN_V3 = PLAN.replace(
    "Size: an idea is what one turn of a tutor can teach well, about 40 to 400 words of source. Split a larger one into ideas that each stand on their own; merge a fragment into its neighbour.",
    "Size: an idea is what one turn of a tutor can teach well, about 150 to 700 words of source; a unit of 3,000 words is about eight to twelve ideas. Split a larger one into ideas that each stand on their own; merge anything smaller into its neighbour, even when it is a separate slide or heading.")
PLAN_V3_LOCAL = PLAN_V3

TEACH_V3 = TEACH.replace(
    "- As long as the sentences need and no longer",
    "- Never write \"let's\", \"welcome\", \"great\" or any other filler: start with the crux and stop when the idea is taught.\n"
    "- As long as the sentences need and no longer")
TEACH_V3_LOCAL = TEACH_V3

ADD = """You wrote the turn below to teach one idea, and a check against its sentences found points it missed or got wrong. Write only an addition, to be placed at the end of the turn: teach each missed point and correct each error, in as few words as they need (at most 150), in the turn's voice, with no announcement that it is an addition, no "also" opener and nothing the turn already says. Reply with the addition alone."""
ADD_LOCAL = ADD

# v4 (2026-12-05): v3 covered everything but took 18 minutes a unit, 55 calls one after another (a
# turn and a check for each idea). The whole unit in one call instead, crux first, no plan; one check of
# the whole text against every sentence, and one addition for what it missed.
ONESHOT = """## Teach the whole unit, crux first, read straight through

You teach the whole unit in this one reply. The learner asks nothing and is asked nothing. These rules override the brief's habits of length and order, never the rules you may not break.

- First find the unit's crux: the one idea the rest turns on. Open on it, stated plainly and shown on real values.
- Then teach every other idea of the unit, each hung on the crux: say in a phrase how it follows from or extends the crux. Order them so each comes after what it rests on.
- Teach everything the sentences say: every definition, claim, reason, step, example, number and caveat. Leave nothing out. Headings, credits and page furniture are not taught.
- A term new to the learner is glossed inside the sentence that first uses it, as a short aside; a term from WHAT THE LEARNER HAS SEEN or EARLIER UNITS OF THIS SOURCE is used, not explained again.
- One picture where it carries what words cannot, and one worked instance on real values where an idea has a method or numbers.
- Ask nothing: no question, no exercise, no "try this".
- No greeting, no recap, no praise, no labels or announcements ("In this section", "Idea 3:"), nothing said twice. Never write "let's", "welcome" or "great".
- Split the reply into turns the learner reads one at a time: a turn is one idea or two small ones, and a line holding only `---next---` separates two turns. Never split an idea.
- As long as the unit needs and no longer: at most {budget} words in all, pictures not counted.
- End the last turn with one sentence saying the unit is taught.

{pictures}"""
ONESHOT_LOCAL = ONESHOT


def oneshot_budget(sents: list[dict], share: float = 0.9) -> int:
    """Words the whole unit may use: about as many as the unit has (`share` of them), within bounds."""
    words = sum(int(s.get("words") or len(str(s.get("text") or "").split())) for s in sents)
    return max(600, min(5000, int(words * share)))


def oneshot_message(title: str, sents: list[dict], figures: list[dict], seen: str, earlier: str) -> str:
    """What the tutor is given to teach a whole unit at once: every sentence numbered, its figures, and
    what the learner has seen."""
    out = ["# UNIT: %s" % title, "",
           "Nothing has been measured for this learner. Teach in full, at a default level, and do not say so.", "",
           "## THE UNIT'S SENTENCES", "", numbered(sents), "", "## THE FIGURES", ""]
    if figures:
        out.append("Embed one by copying its line onto a line of its own, before the prose that reads it. Only these:")
        out += ["- `![%s](<%s>)`" % (f["label"], f["path"]) for f in figures]
    else:
        out.append("This unit has none. That is a fact about it, not a failure to load them.")
    out += ["", "## WHAT THE LEARNER HAS SEEN", "", seen or "Nothing recorded.", ""]
    if earlier:
        out += ["## EARLIER UNITS OF THIS SOURCE", "", earlier, ""]
    return "\n".join(out)


def oneshot_turns(text: str) -> list[str]:
    """A one-shot reply cut into its turns at the break lines; empty pieces dropped."""
    return [p.strip() for p in re.split(r"(?m)^\s*-{2,}\s*next\s*-{2,}\s*$", text or "") if p.strip()]


def cover_all_message(sents: list[dict], text: str) -> str:
    """The coverage check over a whole unit: every sentence against everything taught."""
    return "## THE SENTENCES THE TURN HAD TO TEACH\n\n%s\n\n## THE TURN\n\n%s" % (numbered(sents), text)


#: v3's ideas run larger, so a turn may run longer.
MAX_BUDGET_V3 = 750


# ---------------------------------------------------------------------------------- sentences


def unit_sentences(book_md, unit_id: str) -> list[dict]:
    """The unit's sentences, numbered as Segments numbers them, each whole, with its words and kind."""
    unit = next((u for u in read_partition(book_md)["units"] if u["id"] == unit_id), None)
    if unit is None:
        raise KeyError("no unit %s in the partition" % unit_id)
    lines = book_lines(book_md)[unit["start_line"] - 1:unit["end_line"]]
    text = "\n".join(lines)
    out = []
    for s in teachable.sentences(lines, unit["start_line"]):
        raw = text[s["start"]:s["end"]].strip()
        out.append({"n": s["n"], "text": raw, "words": len(raw.split()), "kind": teachable.sentence_kind(raw)})
    return out


def text_sentences(text: str) -> list[dict]:
    """Any text's sentences, numbered as Segments numbers a unit's: for a piece frozen with its own
    copy of the text (the Sandbox's explain sets), which has no partition to read."""
    lines = (text or "").split("\n")
    out = []
    for s in teachable.sentences(lines, 1):
        raw = text[s["start"]:s["end"]].strip()
        out.append({"n": s["n"], "text": raw, "words": len(raw.split()), "kind": teachable.sentence_kind(raw)})
    return out


def numbered(sents: list[dict]) -> str:
    return "\n".join("[%d] %s" % (s["n"], s["text"]) for s in sents)


# ---------------------------------------------------------------------------------- the plan


def refs(value) -> list[int]:
    """Sentence numbers from a list of numbers and "a-b" runs; anything unreadable is skipped."""
    out: list[int] = []
    for v in value if isinstance(value, list) else [value]:
        if isinstance(v, bool):
            continue
        if isinstance(v, int):
            out.append(v)
            continue
        m = re.fullmatch(r"\s*\[?(\d+)\]?\s*(?:[-–]\s*\[?(\d+)\]?)?\s*", str(v))
        if m:
            a, b = int(m.group(1)), int(m.group(2) or m.group(1))
            out += list(range(min(a, b), max(a, b) + 1))
    return out


def read_plan(reply: str) -> dict:
    try:
        doc = extract_json(reply)
    except (ValueError, TypeError):
        return {"ideas": [], "furniture": []}
    ideas = [{"title": str(i.get("title") or "").strip(), "crux": str(i.get("crux") or "").strip(),
              "sentences": refs(i.get("sentences")), "needs": [str(x) for x in (i.get("needs") or [])]}
             for i in (doc.get("ideas") or []) if isinstance(i, dict)]
    furniture = [{"sentences": refs(f.get("sentences")), "why": str(f.get("why") or "").strip()}
                 for f in (doc.get("furniture") or []) if isinstance(f, dict)]
    return {"ideas": ideas, "furniture": furniture}


def check_plan(doc: dict, count: int) -> list[str]:
    """Why a plan does not account for sentences 1..count exactly once each, or nothing."""
    problems = []
    if not doc.get("ideas"):
        return ["the plan has no ideas"]
    seen: dict[int, str] = {}
    places = [("idea %d (%s)" % (k, i["title"] or "untitled"), i["sentences"]) for k, i in enumerate(doc["ideas"], 1)]
    places += [("furniture", f["sentences"]) for f in doc.get("furniture") or []]
    for where, ns in places:
        for n in ns:
            if not 1 <= n <= count:
                problems.append("sentence %d does not exist (the unit has %d)" % (n, count))
            elif n in seen and seen[n] != where:
                problems.append("sentence %d is in both %s and %s" % (n, seen[n], where))
            else:
                seen[n] = where
    missing = [n for n in range(1, count + 1) if n not in seen]
    if missing:
        problems.append("sentences not placed anywhere: %s" % _runs(missing))
    for k, i in enumerate(doc["ideas"], 1):
        if not i["sentences"]:
            problems.append("idea %d (%s) has no sentences" % (k, i["title"] or "untitled"))
        if not i["crux"]:
            problems.append("idea %d (%s) has no crux" % (k, i["title"] or "untitled"))
    for f in doc.get("furniture") or []:
        if f["sentences"] and not f["why"]:
            problems.append("furniture %s has no reason" % _runs(f["sentences"]))
    return problems


def settle(doc: dict, count: int) -> tuple[dict, list[int]]:
    """The plan made exact by code, after the model's repairs: a sentence in two places keeps its
    first, one out of range is dropped, an idea left empty is removed, and a sentence placed nowhere
    is attached to the idea holding its nearest neighbour, never dropped. Returns the plan and the
    sentences attached."""
    taken: set[int] = set()
    ideas = []
    for i in doc["ideas"]:
        ns = [n for n in dict.fromkeys(i["sentences"]) if 1 <= n <= count and n not in taken]
        taken.update(ns)
        if ns:
            ideas.append(dict(i, sentences=ns))
    furniture = []
    for f in doc.get("furniture") or []:
        ns = [n for n in dict.fromkeys(f["sentences"]) if 1 <= n <= count and n not in taken]
        taken.update(ns)
        if ns:
            furniture.append(dict(f, sentences=ns))
    attached = [n for n in range(1, count + 1) if n not in taken]
    if not ideas:
        ideas = [{"title": "The unit", "crux": "", "sentences": [], "needs": []}]
    owner = {n: k for k, i in enumerate(ideas) for n in i["sentences"]}
    for n in attached:
        near = min(owner, key=lambda m: (abs(m - n), m > n)) if owner else None
        k = owner[near] if near is not None else 0
        ideas[k]["sentences"].append(n)
        owner[n] = k
    for i in ideas:
        i["sentences"].sort()
    return {"ideas": ideas, "furniture": furniture}, attached


def sittings(plan: dict, sents: list[dict], budget: int = SITTING_WORDS) -> list[list[int]]:
    """The ideas, by index, grouped into sittings of about `budget` source words, none split."""
    words = {s["n"]: s["words"] for s in sents}
    out: list[list[int]] = []
    held = 0
    for k, i in enumerate(plan["ideas"]):
        w = sum(words.get(n, 0) for n in i["sentences"])
        if not out or (held and held + w > budget):
            out.append([])
            held = 0
        out[-1].append(k)
        held += w
    return out


def _runs(ns: list[int]) -> str:
    ns = sorted(set(ns))
    out, a = [], None
    for k, n in enumerate(ns):
        if a is None:
            a = n
        if k + 1 == len(ns) or ns[k + 1] != n + 1:
            out.append(str(a) if a == n else "%d-%d" % (a, n))
            a = None
    return ", ".join(out)


# ---------------------------------------------------------------------------------- a turn


def budget(idea: dict, sents: list[dict], most: int = MAX_BUDGET) -> int:
    words = sum(s["words"] for s in sents if s["n"] in set(idea["sentences"]))
    return max(MIN_BUDGET, min(most, int(round(words * 0.9, -1))))


def message(title: str, plan: dict, k: int, sents: list[dict], figures: list[dict], seen: str, earlier: str,
            last_turn: str = "") -> str:
    """What the tutor is given to teach idea `k`: the plan with where it stands, the idea's own
    sentences, the figures they hold, what the learner has seen, and the turn before."""
    by = {s["n"]: s for s in sents}
    mine = plan["ideas"][k]
    out = ["# UNIT: %s" % title, "",
           "Nothing has been measured for this learner. Teach in full, at a default level, and do not say so.", "",
           "## THE PLAN", ""]
    for j, i in enumerate(plan["ideas"]):
        mark = "taught" if j < k else ("THIS IDEA" if j == k else "later")
        out.append("%d. %s (%s): %s" % (j + 1, i["title"], mark, i["crux"]))
    out += ["", "## THIS IDEA: %s" % mine["title"], "", "Crux: %s" % mine["crux"], "",
            "Its sentences, in the source's words:", ""]
    out += ["[%d] %s" % (n, by[n]["text"]) for n in mine["sentences"] if n in by]
    text = "\n".join(by[n]["text"] for n in mine["sentences"] if n in by)
    figs = [f for f in figures if f["path"] in text]
    out += ["", "## THE FIGURES", ""]
    if figs:
        out.append("Embed one by copying its line onto a line of its own, before the prose that reads it. Only these:")
        out += ["- `![%s](<%s>)`" % (f["label"], f["path"]) for f in figs]
    else:
        out.append("This idea has none. That is a fact about it, not a failure to load them.")
    out += ["", "## WHAT THE LEARNER HAS SEEN", "", seen or "Nothing recorded.", ""]
    if earlier:
        out += ["## EARLIER UNITS OF THIS SOURCE", "", earlier, ""]
    if last_turn:
        out += ["## YOUR TURN BEFORE THIS ONE", "", "Go on from it; do not repeat it.", "", last_turn.strip(), ""]
    return "\n".join(out)


def rules(idea: dict, sents: list[dict], last: bool, pictures: str, local: bool = False, version: str = "v2") -> str:
    tail = ("This is the plan's last idea: end with one sentence saying the unit is taught." if last
            else "End when this idea is taught; the next idea is the next turn's.")
    if version == "v3":
        base, most = (TEACH_V3_LOCAL if local else TEACH_V3), MAX_BUDGET_V3
    else:
        base, most = (TEACH_LOCAL if local else TEACH), MAX_BUDGET
    return base.replace("{budget}", str(budget(idea, sents, most))).replace("{last}", tail).replace("{pictures}", pictures)


def read_cover(reply: str) -> dict:
    try:
        doc = extract_json(reply)
    except (ValueError, TypeError):
        return {"missing": [], "wrong": [], "unread": True}
    return {"missing": [str(x) for x in doc.get("missing") or [] if str(x).strip()],
            "wrong": [str(x) for x in doc.get("wrong") or [] if str(x).strip()]}


def cover_message(idea: dict, sents: list[dict], text: str) -> str:
    by = {s["n"]: s for s in sents}
    return "## THE SENTENCES THE TURN HAD TO TEACH\n\n%s\n\n## THE TURN\n\n%s" % (
        "\n".join("[%d] %s" % (n, by[n]["text"]) for n in idea["sentences"] if n in by), text)
