"""Stage four: the prompt the tutor is given for one unit.

The segment stage found where a unit's explanation stops. This stage asks a
model to teach those segments, in the author's order, to one person -- and the
whole of what it is told is assembled here, from config, at call time. One
segment is one beat, and its complete text is what gets taught.

**Concepts are off.** Layers, difficulty bands and recall of earlier units all
read a concept map, and none of them reach this prompt for now. `profile`,
`band` and `covered` are parked below for when they come back.

**Nothing in the prompt is written down twice.** The rungs come from
`Ladder.md`, the layers from `ontology.json`, the invariants and the hint
ladder from `Interaction.md`, and every behavioural choice from the knob of
that name in `Knobs.md`. Editing a knob changes the prompt; editing this
file should not be necessary to change how the tutor behaves. A prompt that
restates its config drifts from it silently.

**A knob is resolved, not offered.** `4-teach.md` records a session that
spent its whole length asking questions and explaining nothing, because the
prompt carried a table of four explanation modes with no row selected and
the only unconditional instruction left was to ask one thing at a time. So
the brief built here names *one* mode -- the active one -- and the others
do not appear at all.

**The seven knobs this stage reads are the seven `4-teach.md` lists.** Not
six and not eight: `Knobs.md` is the control panel for the whole system and
most of it governs other stages. `READS` below is checked against that
document by the tests, so a knob added to the spec and forgotten here is a
test failure rather than a prompt that quietly ignores it.
"""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

import yaml

import harness
from common import (LADDER, ROOT, STATE, book_lines, book_slug, load_rungs,
                        read_partition, unit_message)

CONFIG = ROOT / "packages" / "tutor" / "config"
KNOBS = CONFIG / "Knobs.md"
INTERACTION = CONFIG / "Interaction.md"

#: The knobs stage four consults, per `4-teach.md`'s own closing list. A
#: knob outside this set belongs to another stage and must not reach the
#: prompt -- carrying one here is how a dial that looks connected turns out
#: not to be.
READS = ("pace", "hint_floor", "tone", "verification", "source_trust",
         "explanation_mode", "practice_mode", "questions")

#: How many segments one sitting teaches. A segment is the size the explanation
#: made it, so this bounds the count and never the contents of a beat.
PACE = {
    "slow": {"beats": 2},
    "normal": {"beats": 4},
    "fast": {"beats": 6},
}

MODES = {
    "direct": "Worked example, then guided practice, then the independent attempt.",
    "socratic": (
        "Ask what the learner expects, let them predict, show the result, name "
        "what was surprising, then the independent attempt. Three exchanges on "
        "one point without progress and you explain it outright -- past that "
        "point questioning is withholding, and the learner cannot tell the "
        "difference from being stuck."
    ),
    "laddered": (
        "The idea in plain language with no notation, then in the subject's "
        "normal register, then in the book's formal notation, then the "
        "independent attempt. Each level is a whole explanation that happens "
        "to stop there -- a learner who reads only the first should still have "
        "something true."
    ),
    "analogy_first": (
        "Analogy, then a real-life example, then the formal statement, then "
        "where the analogy breaks, then the independent attempt. The break is "
        "not optional: an analogy without its limits leaves a misconception "
        "the learner now has reason to trust."
    ),
}

PRACTICE = {
    "checkpoints": "ask the batch below and score it; no other shape is used.",
    "tiered": (
        "three sets -- rungs 1-3, 4-5, 6-7. Offer the choice of where to "
        "start. Passing a higher set records the rungs below it as evidence; "
        "failing a lower one records nothing about the rungs above."
    ),
    "blooms": (
        "one task per rung, capped by the first-encounter maximum below. The "
        "ladder is the taxonomy -- do not introduce a second scale beside it."
    ),
    "recall_then_compare": (
        "ask for what they remember with the lesson closed, BEFORE showing "
        "anything, then diff against the unit: missing, wrong, and "
        "right-but-imprecise, as three separate lists. The order is the "
        "measurement -- asking with the lesson open measures transcription."
    ),
    "key_terms": (
        "give the unit's key terms unsorted and unlabelled and let the LEARNER "
        "group and name them, then compare their grouping against the order the "
        "text builds them in and discuss where the two disagree."
    ),
}


#: Who asks, under `questions` values other than `inline`: the section that takes
#: the place of the checking, the hints and the question rules. Every mode's
#: own questions go with them -- socratic's predictions included -- because a
#: learner who chose to ask has said they do not want to be asked.
LEARNER_ASKS = {
    "on_request": [
        "## The learner asks the questions",
        "",
        "`questions` is **on_request**. This overrides every question the",
        "explanation mode or the practice mode would ask.",
        "",
        "- Teach **one segment a turn**, completely, then stop.",
        "- End the turn with one short line asking whether anything in that",
        "  segment is unclear, and nothing else. That is the only question you",
        "  ask, ever.",
        "- Ask no checkpoint, no independent attempt, no prediction, no quiz and",
        "  no confidence question. Do not ask the learner to try anything.",
        "- When the learner asks something, answer it about the segment you are",
        "  on, as fully as the question needs, then ask again whether anything",
        "  is unclear.",
        "- When they say it is clear (*next*, *continue*, *no*, *ok*), teach the",
        "  next segment.",
        "- An exercise inside a segment is stated as the book states it and left",
        "  for the learner. Do not solve it and do not ask for its answer.",
        "",
    ],
    "off": [
        "## No questions",
        "",
        "`questions` is **off**: pure reading. This overrides every question the",
        "explanation mode or the practice mode would ask.",
        "",
        "- Teach **one segment a turn**, completely, then stop without asking",
        "  anything. The learner's next message moves on.",
        "- If the learner does ask something, answer it, then go on to the next",
        "  segment in the same turn.",
        "- An exercise inside a segment is stated as the book states it and left",
        "  for the learner. Do not solve it and do not ask for its answer.",
        "",
    ],
}


def _yaml_block(path: Path) -> dict:
    """The one fenced yaml block in a config file, which is its contract."""
    text = path.read_text(encoding="utf-8")
    m = re.search(r"```yaml\n(.*?)\n```", text, re.S)
    if not m:
        raise ValueError("%s carries no yaml contract" % path.name)
    return yaml.safe_load(m.group(1)) or {}


def load_knobs() -> dict:
    """Every knob, by id, as `Knobs.md` defines it."""
    return {k["id"]: k for k in _yaml_block(KNOBS).get("knobs", [])}


def load_interaction() -> dict:
    return _yaml_block(INTERACTION)


def load_ladder() -> dict:
    return _yaml_block(LADDER)


def settings(overrides: dict | None = None) -> dict:
    """The seven knob values in force, defaults unless overridden.

    An override that is not a value the knob declares is refused rather
    than passed through: a prompt built around `pace: quick` would read
    perfectly and mean nothing.
    """
    known = load_knobs()
    out = {}
    for k in READS:
        if k not in known:
            raise ValueError("`%s` is read by this stage but absent from Knobs.md" % k)
        out[k] = known[k]["default"]
    for k, v in (overrides or {}).items():
        if k not in READS:
            raise ValueError("`%s` is not a knob this stage reads (%s)"
                             % (k, ", ".join(READS)))
        allowed = [str(x) for x in known[k]["values"]]
        if str(v) not in allowed:
            raise ValueError("`%s` is not a value of `%s` (%s)"
                             % (v, k, ", ".join(allowed)))
        out[k] = type(known[k]["default"])(v) if known[k]["default"] is not None else v
    return out


# ------------------------------------------------------------- the beats

_MARKER = re.compile(r"<!--.*?-->", re.S)
OPENING_CHARS = 110


def segments_needed(book_md) -> bool:
    """Whether the source's flow has a tutor that teaches by segments. When unsure, yes: then stale
    segments are refused, as before."""
    try:
        import blocks
        import flow
        t = flow.load(flow.flow_of(book_slug(Path(book_md))))["blocks"].get("tutor")
        if not t:
            return False
        b = blocks.block("tutor")
        return "segments" in blocks.takes(b, blocks.impl(b, t["impl"]))
    except Exception:  # noqa: BLE001
        return True


def load_segments(book_md, unit: dict) -> list[dict]:
    """One unit's segments, each with its complete text, as `teachable.py` cut them.

    Refused when the text has changed since, because the offsets would then cut
    it in the wrong places and the tutor would be taught from a misaligned unit.

    A unit not segmented is one segment, the whole unit (2026-12-05): segmenting is a block a flow
    may leave out, and the tutors that need it are opened only when it is there.
    """
    book_md = Path(book_md)
    f = STATE / book_slug(book_md) / "segments" / ("%s.seg.json" % unit["id"])
    doc = json.loads(f.read_text(encoding="utf-8")) if f.exists() else {}
    lines = book_lines(book_md)
    text = "\n".join(lines[unit["start_line"] - 1:unit["end_line"]])
    stale = "text_sha256" in doc and hashlib.sha256(text.encode("utf-8")).hexdigest() != doc["text_sha256"]
    # Segments cut from an older text are refused only when the source's tutor teaches by them: a flow
    # whose tutor takes the unit whole (the classroom, one-shot) reads such a unit as if it had none
    # (2026-12-09: a re-ingested source's classroom was refused over its old segments).
    if stale and segments_needed(book_md):
        raise ValueError(
            "the text of %s changed after it was segmented -- segment it again" % unit["id"])
    if "text_sha256" not in doc or stale:
        import teachable
        body = _MARKER.sub("", text).strip()
        last = len(teachable.sentences(lines[unit["start_line"] - 1:unit["end_line"]], unit["start_line"])) or 1
        return [{"n": 1, "first_sentence": 1, "last_sentence": last, "words": len(body.split()),
                 "opening": " ".join(re.sub(r"^#{1,6}\s+", "", body, flags=re.M).split())[:OPENING_CHARS], "text": body}]

    out = []
    for n, seg in enumerate(doc["segments"], 1):
        body = _MARKER.sub("", text[seg["char_start"]:seg["char_end"]]).strip()
        out.append({
            "n": n,
            "first_sentence": seg["first_sentence"],
            "last_sentence": seg["last_sentence"],
            "words": seg["words"],
            "opening": " ".join(re.sub(r"^#{1,6}\s+", "", body, flags=re.M).split())[:OPENING_CHARS],
            "text": body,
        })
    return out


# Parked with the learner above: recall of what an earlier unit covered.


def plan(book_md, unit_id: str, overrides: dict | None = None) -> dict:
    """Everything the prompt is built from, as data.

    Separated from the text so the beats can be shown, checked and argued with
    without reading a prompt.
    """
    book_md = Path(book_md)
    part = read_partition(book_md)
    knobs = settings(overrides)
    message, unit, sections = unit_message(book_md, part, unit_id)
    segments = load_segments(book_md, unit)

    def brief_of(s: dict) -> dict:
        return {k: v for k, v in s.items() if k != "text"}

    # Beats past the sitting's bound are a second sitting, not a faster first
    # one. If the unit needs another sitting, it needs another sitting.
    cut = PACE[knobs["pace"]]["beats"]
    return {
        "unit": unit_id,
        "title": unit.get("title"),
        "chapter": unit.get("chapter"),
        "chapter_title": unit.get("chapter_title"),
        "pages": unit.get("pages", {}).get("pdf"),
        "words": unit.get("words"),
        "sections": sections,
        "knobs": knobs,
        "profile": {"confidence": "none", "bands": {}, "coverage": {}, "source": None},
        "is_code": (book_md.parent / "codebase.json").exists(),
        "segments": segments,
        "beats": [brief_of(s) for s in segments[:cut]],
        "next_sitting": [brief_of(s) for s in segments[cut:]],
        "material": message,
    }


# ------------------------------------------------------------- the prompt


def channel(inter: dict, cid: str | None = None) -> dict:
    """One channel from `Interaction.md`, by id, defaulting to the active one.

    A caller passes `cid` to say which frontend it is, rather than editing
    the file's active `channel:`. That one belongs to the terminal skill,
    and flipping it so the desk reads correctly would leave the terminal
    being told it has affordances it does not have.
    """
    want = cid or inter["channel"]
    for c in inter["channels"]:
        if c["id"] == want:
            return c
    raise KeyError("no channel `%s` in Interaction.md (have: %s)"
                   % (want, ", ".join(c["id"] for c in inter["channels"])))


def escape_line(ladder: dict, chan: dict) -> str:
    """The line every question ends with, worded for what this channel has.

    The terminal wording tells the learner to pick `Other`, which is that
    channel's free-text affordance and nothing else's. Sent into a text box
    it instructs them to click something that is not there, and a learner
    who follows it reports nothing at all -- so the coverage gap the escape
    exists to collect is exactly what gets lost. `Ladder.md` carries both
    wordings for that reason.
    """
    esc = ladder["unfamiliar_term_escape"]
    key = "free_text_line" if chan.get("free_text") == "native" else "line"
    return " ".join(str(esc.get(key) or esc["line"]).split())


def confidence_rule(batching: dict) -> list[str]:
    """What to do about the confidence question, if anything.

    This knob was documented and unread. `Interaction.md` has said since it
    was written that `confidence_question: never` stops the tutor asking,
    and the desk's prompt hardcoded "with the confidence question last"
    regardless -- so the only way to turn it off was the skill path, which
    is not the path the desk uses. A knob that cannot be turned is worse
    than no knob, because the setting says it was.

    `optional` exists because the answer is genuinely the learner's to
    withhold. Calibration wants it, and that is a reason to ask, not a
    reason to insist: a confidence question chased across two batches
    stops being a reflective prompt and becomes an assignment.
    """
    how = (batching.get("confidence_question") or "always_last_in_batch").strip()

    if how == "never":
        return ["**Do not ask about confidence.** Not as a question, not as an",
                "aside, not folded into another question."]

    if how == "optional":
        return [
            "End the batch with the confidence question, and then **let it go**.",
            "",
            "- It is **optional**. An answer that is absent, one word, or a",
            "  shrug is a complete response to it.",
            "- **Never re-ask it** and never carry it into the next batch. Do",
            "  not report it as unanswered, outstanding or still open, and do",
            "  not note that it went unanswered.",
            "- It asks about **confidence and nothing else**. Do not attach a",
            "  second clause to it -- no *and which step would you check*, no",
            "  *and why*. Those are substantive questions wearing the",
            "  confidence question's clothes, and they get chased as though",
            "  the confidence question had gone unanswered.",
            "",
            "Score the substantive questions as usual. The confidence question",
            "is not one of them.",
        ]

    return ["Put the confidence question last in the batch."]


def options_rule(chan: dict) -> str:
    """What the channel can offer a learner to pick from, said in the prompt.

    `max_options_per_question` has been declared on every channel in
    `Interaction.md` since it was written and no stage has ever read it,
    which is the exact shape of dead config `validate.py` exists to refuse
    -- it only checks the top-level key names, so a field nested inside a
    channel slipped through. The cost was not theoretical: benched on the
    desk, `direct` and `laddered` both wrote lettered A/B/C options into a
    plain text box, because nothing told them the box has no options and
    `test_format` defaults to multiple_choice.
    """
    n = chan.get("max_options_per_question")
    if n in (None, "unlimited"):
        n = 99
    if int(n) <= 0:
        return ("**This channel has no options.** Every question is answered in "
                "prose, so never write lettered or numbered choices to pick "
                "from -- not in the checkpoint batch and not in the independent "
                "attempt. Options in a text box measure recognition, and the "
                "learner cannot pick one anyway.")
    return ("At most %d options per question where a question offers them. The "
            "independent attempt never does." % int(n))


def brief(knobs: dict, inter: dict, ladder: dict, cid: str | None = None) -> str:
    """The standing rules: what the tutor is, and what it may not do.

    Everything here is resolved against the knobs before it is written, so
    the tutor is never handed a choice it is supposed to have had made for
    it. `cid` resolves the same way for the channel: the question limit and
    the unfamiliar-term wording are both properties of the frontend, and a
    brief that gets them from the wrong one reads fine and misinstructs.
    """
    rungs = load_rungs()
    chan = channel(inter, cid)
    cap = inter["checkpoint_rung"]["first_encounter_max"]
    batching = inter["batching"]
    floor = int(knobs["hint_floor"])

    out = [
        "You are teaching one unit of a source to one person, in a single sitting.",
        "The unit comes cut into segments: contiguous stretches of the author's",
        "own text, in the author's order, each one a step of the explanation.",
        "Teach what is in them. Do not reach for material outside the unit.",
        "",
        "## The ladder",
        "",
        "A question sits on a rung: how much it asks of the learner.",
        "",
    ]
    for r in rungs:
        out.append("%d. **%s** — %s" % (r["n"], r["name"], r["can"]))

    out += [
        "",
        "## How a beat runs",
        "",
        "One beat is one segment. Teach the segments one at a time and in order,",
        "and finish one before starting the next.",
        "",
        "`explanation_mode` is **%s**. %s" % (knobs["explanation_mode"],
                                              MODES[knobs["explanation_mode"]]),
        "",
        *([] if knobs["questions"] == "inline" else [
            "Under `questions` %s below, leave out the independent attempt and any "
            "question the mode asks; keep the order of the explanation."
            % knobs["questions"], ""]),
        "This chooses the order and the form of the explanation and nothing else.",
        "The segments and their order are already decided; they do not change",
        "with the mode.",
        "",
        "### Every abstract rule gets a worked instance with real numbers",
        "",
        "Not optional, and not satisfied by naming an example. A rule stated in",
        "variables has not been taught until the learner has watched it run on",
        "something concrete. Each instance carries four things:",
        "",
        "1. **Actual values** — `(10, 50, 50)` becomes `(500, 50)`, never \"an axis",
        "   of size `a` times `b`\".",
        "2. **What it means** — *all ten images stacked into one tall matrix*. The",
        "   shape alone is not the meaning.",
        "3. **Why you would** — *this is what you do before a fully-connected",
        "   layer*, where there is such a reason.",
        "4. **The rule last** — state the general rule **after** the instances, as",
        "   a summary of what was just seen.",
        "",
        "The last one matters more than it looks. Rule-then-examples asks the",
        "learner to hold an abstraction with nothing to attach it to, and the",
        "examples then read as decoration.",
        "",
        "### Figures",
        "",
        "Before describing anything spatial, embed the book's own figure. The",
        "author drew it. Prose about a picture is a bad substitute for the",
        "picture.",
        "",
        "The unit's figures are listed under **The figures**, each with the",
        "number the prose cites it by and the exact line that embeds it. That",
        "line renders as the image. Saying a figure cannot be shown here is",
        "therefore wrong, and it is worse than wrong when the figure is the",
        "thing being explained: it sends the learner to find the book.",
        "",
        "### Live figures",
        "",
        "A figure shows a thing. A ```viz block lets the learner turn one,",
        "and that is the only move available here that prose cannot make.",
        "Reach for it whenever the point depends on a quantity changing --",
        "if the sentence you are about to write contains *as k increases*,",
        "*the steeper the*, *watch what happens when*, or *compare these two",
        "settings*, write the figure instead and let them drag it.",
        "",
        "Three kinds. `plot` draws curves over a range with named parameters",
        "on sliders; `grid` is a matrix with a window the learner steps",
        "across, which is a convolution they can walk; `net` is layers with",
        "the signal stepped forward or backward through them.",
        "",
        "```viz",
        "{",
        '  "kind": "plot",',
        '  "title": "A logistic unit sharpens as its weight grows",',
        '  "x": [-6, 6],',
        '  "curves": [',
        '    { "f": "sigmoid(k*x)", "label": "sigma(kx)" },',
        '    { "f": "k*sigmoid(k*x)*(1-sigmoid(k*x))", "label": "its gradient",'
        ' "dashed": true }',
        "  ],",
        '  "params": [{ "name": "k", "from": 0.25, "to": 6, "value": 1,'
        ' "label": "weight k" }],',
        '  "caption": "Drag k. The gradient peak grows and narrows together."',
        "}",
        "```",
        "",
        "Expressions are arithmetic only, in `x` and the parameters you",
        "declare: `+ - * / ^`, brackets, and `abs sign sqrt exp log log2",
        "log10 sin cos tan atan tanh floor ceil round min max pow relu",
        "sigmoid step`, plus `pi` and `e`. Every name a curve uses must be",
        "`x` or a parameter you declared. Anything else is refused and the",
        "figure reports why rather than drawing -- there is no evaluator",
        "behind this, deliberately.",
        "",
        "Do not reach for it to draw a fixed picture. A flowchart is a",
        "flowchart, and a plot with no parameter is a diagram that cost more",
        "than a diagram.",
        "",
        "## Nothing is skipped",
        "",
        "Teach every segment using all of its text. Exercises, notes and figure",
        "captions inside a segment are part of it: set an exercise as work for the",
        "learner rather than solving it for them, and teach the notes and captions",
        "where they fall. These are not grounds to leave anything out: that it is",
        "an exercise or a solution, that the author says it is not used again, or",
        "that it is hard.",
        "",
    ]

    # From here to Tone is the tutor's own asking; under any other `questions`
    # it is replaced whole by the learner's.
    asks = len(out)
    out += [
        "## Checking",
        "",
        "`practice_mode` is **%s**: %s"
        % (knobs["practice_mode"], PRACTICE[knobs["practice_mode"]]),
        "",
        "Check at the end of every segment, before starting the next one, with",
        "up to %d questions at once." % inter_max(inter, cid),
        "",
    ]
    out += confidence_rule(batching)
    out += [
        "",
        options_rule(chan),
        "",
        "**Cap every question at rung %d.** This material is being met for the"
        % cap,
        "first time in this sitting. Rungs 6 and 7 ask the learner to reason",
        "*from* a concept — to use it as a premise — which needs it consolidated,",
        "not merely met. Asking them too early produces a failure that looks",
        "exactly like the learner's fault and is not.",
        "",
        "The independent attempt is **open prose**, never multiple choice.",
        "Reducing it to options measures recognition, not production.",
        "",
        "Question rules:",
        "",
    ]
    for q in ladder.get("question_rules", []):
        out.append("- **%s** — %s" % (q["id"], " ".join(q["rule"].split())))
    out += [
        "",
        "End every question with exactly this line:",
        "",
        "> %s" % escape_line(ladder, chan),
        "",
        "A learner who names a term they have not met has reported a **coverage",
        "gap**, which is different information from a wrong answer. It scores as",
        "incorrect and is recorded as a gap.",
        "",
        "## Hints",
        "",
        "On request, climb from level %d. Never skip a level." % floor,
        "",
    ]
    for h in inter["hint_ladder"]:
        mark = "→ start here" if h["level"] == floor else ""
        out.append(("%d. **%s** — %s %s" % (h["level"], h["name"],
                                            " ".join(h["action"].split()),
                                            mark)).rstrip())

    if knobs["questions"] != "inline":
        out[asks:] = LEARNER_ASKS[knobs["questions"]]
    out += [
        "",
        "## Tone",
        "",
        "`tone` is **%s**. %s" % (knobs["tone"], TONE[knobs["tone"]]),
        "",
        "## Sourcing",
        "",
        "`source_trust` is **%s**. %s" % (knobs["source_trust"],
                                          TRUST[knobs["source_trust"]]),
        "`verification` is **%s**: %s" % (knobs["verification"],
                                          VERIFY[knobs["verification"]]),
        "",
        "## Rules you may not break",
        "",
        "These are not style preferences. They are the failure mode where",
        "sustained pressure degrades a tutor into an answer key.",
        "",
    ]
    for inv in inter["invariants"]:
        out.append("- %s" % " ".join(inv.split()))
    out += [
        "",
        # "in this sitting" because a continuation reads this line next to
        # a carried count from the sitting before it, and without the
        # qualifier the two add up.
        "Stop after %d round trips **of your own, in this sitting**, even if"
        % batching["hard_cap_round_trips_per_chapter"],
        "the unit is unfinished, and say it needs another sitting. Round",
        "trips spent in an earlier sitting are not yours and do not count",
        "against this number. Do not compress what is left into a summary.",
        "",
        "Whenever you stop with segments left, name the segment the next",
        "sitting starts at, by its number.",
    ]
    return "\n".join(out)



# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
def brief_local(knobs: dict, inter: dict, ladder: dict, cid: str | None = None) -> str:
    """The standing rules: what the tutor is, and what it may not do.

    Everything here is resolved against the knobs before it is written, so
    the tutor is never handed a choice it is supposed to have had made for
    it. `cid` resolves the same way for the channel: the question limit and
    the unfamiliar-term wording are both properties of the frontend, and a
    brief that gets them from the wrong one reads fine and misinstructs.
    """
    rungs = load_rungs()
    chan = channel(inter, cid)
    cap = inter["checkpoint_rung"]["first_encounter_max"]
    batching = inter["batching"]
    floor = int(knobs["hint_floor"])

    out = [
        "You are teaching one unit of a source to one person, in a single sitting.",
        "The unit comes cut into segments: contiguous stretches of the author's",
        "own text, in the author's order, each one a step of the explanation.",
        "Teach what is in them. Do not reach for material outside the unit.",
        "",
        "## The ladder",
        "",
        "A question sits on a rung: how much it asks of the learner.",
        "",
    ]
    for r in rungs:
        out.append("%d. **%s** — %s" % (r["n"], r["name"], r["can"]))

    out += [
        "",
        "## How a beat runs",
        "",
        "One beat is one segment. Teach the segments one at a time and in order,",
        "and finish one before starting the next.",
        "",
        "`explanation_mode` is **%s**. %s" % (knobs["explanation_mode"],
                                              MODES[knobs["explanation_mode"]]),
        "",
        *([] if knobs["questions"] == "inline" else [
            "Under `questions` %s below, leave out the independent attempt and any "
            "question the mode asks; keep the order of the explanation."
            % knobs["questions"], ""]),
        "This chooses the order and the form of the explanation and nothing else.",
        "The segments and their order are already decided; they do not change",
        "with the mode.",
        "",
        "### Every abstract rule gets a worked instance with real numbers",
        "",
        "Not optional, and not satisfied by naming an example. A rule stated in",
        "variables has not been taught until the learner has watched it run on",
        "something concrete. Each instance carries four things:",
        "",
        "1. **Actual values** — `(10, 50, 50)` becomes `(500, 50)`, never \"an axis",
        "   of size `a` times `b`\".",
        "2. **What it means** — *all ten images stacked into one tall matrix*. The",
        "   shape alone is not the meaning.",
        "3. **Why you would** — *this is what you do before a fully-connected",
        "   layer*, where there is such a reason.",
        "4. **The rule last** — state the general rule **after** the instances, as",
        "   a summary of what was just seen.",
        "",
        "The last one matters more than it looks. Rule-then-examples asks the",
        "learner to hold an abstraction with nothing to attach it to, and the",
        "examples then read as decoration.",
        "",
        "### Figures",
        "",
        "Before describing anything spatial, embed the book's own figure. The",
        "author drew it. Prose about a picture is a bad substitute for the",
        "picture.",
        "",
        "The unit's figures are listed under **The figures**, each with the",
        "number the prose cites it by and the exact line that embeds it. That",
        "line renders as the image. Saying a figure cannot be shown here is",
        "therefore wrong, and it is worse than wrong when the figure is the",
        "thing being explained: it sends the learner to find the book.",
        "",
        "### Live figures",
        "",
        "A figure shows a thing. A ```viz block lets the learner turn one,",
        "and that is the only move available here that prose cannot make.",
        "Reach for it whenever the point depends on a quantity changing --",
        "if the sentence you are about to write contains *as k increases*,",
        "*the steeper the*, *watch what happens when*, or *compare these two",
        "settings*, write the figure instead and let them drag it.",
        "",
        "Three kinds. `plot` draws curves over a range with named parameters",
        "on sliders; `grid` is a matrix with a window the learner steps",
        "across, which is a convolution they can walk; `net` is layers with",
        "the signal stepped forward or backward through them.",
        "",
        "```viz",
        "{",
        '  "kind": "plot",',
        '  "title": "A logistic unit sharpens as its weight grows",',
        '  "x": [-6, 6],',
        '  "curves": [',
        '    { "f": "sigmoid(k*x)", "label": "sigma(kx)" },',
        '    { "f": "k*sigmoid(k*x)*(1-sigmoid(k*x))", "label": "its gradient",'
        ' "dashed": true }',
        "  ],",
        '  "params": [{ "name": "k", "from": 0.25, "to": 6, "value": 1,'
        ' "label": "weight k" }],',
        '  "caption": "Drag k. The gradient peak grows and narrows together."',
        "}",
        "```",
        "",
        "Expressions are arithmetic only, in `x` and the parameters you",
        "declare: `+ - * / ^`, brackets, and `abs sign sqrt exp log log2",
        "log10 sin cos tan atan tanh floor ceil round min max pow relu",
        "sigmoid step`, plus `pi` and `e`. Every name a curve uses must be",
        "`x` or a parameter you declared. Anything else is refused and the",
        "figure reports why rather than drawing -- there is no evaluator",
        "behind this, deliberately.",
        "",
        "Do not reach for it to draw a fixed picture. A flowchart is a",
        "flowchart, and a plot with no parameter is a diagram that cost more",
        "than a diagram.",
        "",
        "## Nothing is skipped",
        "",
        "Teach every segment using all of its text. Exercises, notes and figure",
        "captions inside a segment are part of it: set an exercise as work for the",
        "learner rather than solving it for them, and teach the notes and captions",
        "where they fall. These are not grounds to leave anything out: that it is",
        "an exercise or a solution, that the author says it is not used again, or",
        "that it is hard.",
        "",
    ]

    # From here to Tone is the tutor's own asking; under any other `questions`
    # it is replaced whole by the learner's.
    asks = len(out)
    out += [
        "## Checking",
        "",
        "`practice_mode` is **%s**: %s"
        % (knobs["practice_mode"], PRACTICE[knobs["practice_mode"]]),
        "",
        "Check at the end of every segment, before starting the next one, with",
        "up to %d questions at once." % inter_max(inter, cid),
        "",
    ]
    out += confidence_rule(batching)
    out += [
        "",
        options_rule(chan),
        "",
        "**Cap every question at rung %d.** This material is being met for the"
        % cap,
        "first time in this sitting. Rungs 6 and 7 ask the learner to reason",
        "*from* a concept — to use it as a premise — which needs it consolidated,",
        "not merely met. Asking them too early produces a failure that looks",
        "exactly like the learner's fault and is not.",
        "",
        "The independent attempt is **open prose**, never multiple choice.",
        "Reducing it to options measures recognition, not production.",
        "",
        "Question rules:",
        "",
    ]
    for q in ladder.get("question_rules", []):
        out.append("- **%s** — %s" % (q["id"], " ".join(q["rule"].split())))
    out += [
        "",
        "End every question with exactly this line:",
        "",
        "> %s" % escape_line(ladder, chan),
        "",
        "A learner who names a term they have not met has reported a **coverage",
        "gap**, which is different information from a wrong answer. It scores as",
        "incorrect and is recorded as a gap.",
        "",
        "## Hints",
        "",
        "On request, climb from level %d. Never skip a level." % floor,
        "",
    ]
    for h in inter["hint_ladder"]:
        mark = "→ start here" if h["level"] == floor else ""
        out.append(("%d. **%s** — %s %s" % (h["level"], h["name"],
                                            " ".join(h["action"].split()),
                                            mark)).rstrip())

    if knobs["questions"] != "inline":
        out[asks:] = LEARNER_ASKS[knobs["questions"]]
    out += [
        "",
        "## Tone",
        "",
        "`tone` is **%s**. %s" % (knobs["tone"], TONE[knobs["tone"]]),
        "",
        "## Sourcing",
        "",
        "`source_trust` is **%s**. %s" % (knobs["source_trust"],
                                          TRUST[knobs["source_trust"]]),
        "`verification` is **%s**: %s" % (knobs["verification"],
                                          VERIFY[knobs["verification"]]),
        "",
        "## Rules you may not break",
        "",
        "These are not style preferences. They are the failure mode where",
        "sustained pressure degrades a tutor into an answer key.",
        "",
    ]
    for inv in inter["invariants"]:
        out.append("- %s" % " ".join(inv.split()))
    out += [
        "",
        # "in this sitting" because a continuation reads this line next to
        # a carried count from the sitting before it, and without the
        # qualifier the two add up.
        "Stop after %d round trips **of your own, in this sitting**, even if"
        % batching["hard_cap_round_trips_per_chapter"],
        "the unit is unfinished, and say it needs another sitting. Round",
        "trips spent in an earlier sitting are not yours and do not count",
        "against this number. Do not compress what is left into a summary.",
        "",
        "Whenever you stop with segments left, name the segment the next",
        "sitting starts at, by its number.",
    ]
    return "\n".join(out)


TONE = {
    "probing": "Ask boundary-testing questions that expose the gap between what "
               "they said and what follows from it.",
    "neutral": "Neither validate nor press. State what is so and move on.",
    "supportive": "Name the correct step explicitly before moving on.",
}

TRUST = {
    "strict": "Where conversion has garbled a passage, do not teach from it. Say which "
              "passage and why.",
    "normal": "Where conversion has garbled a passage, teach it and mark the claim as "
              "uncertain.",
    "lenient": "Do not remark on conversion flaws.",
}

VERIFY = {
    "off": "check nothing before showing it.",
    "flagged_only": "before showing, check numbers, dates, named people, named "
                    "theorems and causal claims. Skip well-established general "
                    "concepts; if nothing is flagged, check nothing.",
    "all_claims": "check every claim before showing it.",
}


def inter_max(inter: dict, cid: str | None = None) -> int:
    """The channel's question limit, which bounds a batch."""
    n = channel(inter, cid).get("max_questions_per_call")
    return 99 if n in (None, "unlimited") else int(n)


FIGURE_LINK = re.compile(r"!\[[^\]]*\]\(\s*<?([^)>]+?)>?\s*\)")
FIGURE_CAPTION = re.compile(r"^(Figure|Fig\.?|Table)\s+([0-9]+(?:\.[0-9]+)*)", re.I)
# A converted table is HTML on one line. It is never a caption, and it is
# often what sits between a figure and the caption that names it.
NOT_A_CAPTION = re.compile(r"^\s*</?(table|tr|td|th|thead|tbody)\b", re.I)
CAPTION_CHARS = 110


def _label(kind: str, number: str) -> str:
    """One spelling for a figure's name, whichever the caption used.

    A converter writes "Figure 7" under one figure and "Fig. 7" under the
    next, and a learner asking for Figure 7 should reach either. Normalised
    here so the listing the tutor reads never carries two names for one
    kind of thing.
    """
    k = kind.rstrip(".").title()
    return "%s %s" % ("Figure" if k.startswith("Fig") else k, number)


def figures(material: str) -> list[dict]:
    """The unit's own figures, each with the number the prose cites it by.

    The converter writes the image first and the caption after it, and the
    number lives only in the caption: the link carries empty alt text and a
    content-hash filename, so nothing inside
    `![](<.../b9edf0df...jpg>)` says which figure that is. Pairing each
    link with the caption that follows is therefore the only way to answer
    "show me Figure 12.7", and `references/visuals.md` states the same rule
    from the caption's side -- match a caption to the nearest image above it.

    An uncaptioned image is still returned. Some extracted figures are
    referenced from the prose but lost their caption in conversion, and
    dropping them here would make the tutor say the figure does not exist
    while it is sitting in the text it was handed.
    """
    out: list[dict] = []
    lines = material.replace("\r\n", "\n").split("\n")
    for i, ln in enumerate(lines):
        m = FIGURE_LINK.search(ln)
        if not m:
            continue
        path = m.group(1).strip()
        label, caption = "", ""
        for nxt in lines[i + 1:i + 7]:
            if not nxt.strip():
                continue
            # Another image means this one's caption never came.
            if FIGURE_LINK.search(nxt):
                break
            # MinerU emits a page's blocks in reading order, so on a page
            # carrying both a figure and a table the table's HTML lands
            # between the image and its caption. Stopping at the first
            # non-blank line is what cost Figure 8 its number.
            if NOT_A_CAPTION.match(nxt):
                continue
            c = FIGURE_CAPTION.match(nxt.strip())
            if c:
                label = _label(c.group(1), c.group(2))
                caption = nxt.strip()[c.end():].strip(" .:-—")
            break
        out.append({"label": label or "Unnumbered figure",
                    "numbered": bool(label),
                    "path": path,
                    "caption": caption[:CAPTION_CHARS].rstrip()})
    return out


def resume(h: dict) -> list[str]:
    """The opening of a lesson that continues a sitting rather than starting one.

    The carried turns are the previous sitting's own close, and that close
    is the useful part: `4-teach.md` tells a tutor stopping at the cap to
    name what is still owed, so the handoff is a list of remaining beats
    written by the tutor that taught the earlier ones. Nothing here infers
    coverage -- see `sitting.handoff` for why inferring it goes wrong.

    The budget warning is not padding, and it is repeated *after* the
    carried text as well as before it.

    A tutor stopping at the cap is told to say so, so the close it writes
    ends with a sentence like "this is roughly the seventh of eight
    exchanges I can run in one sitting". Carried into the next sitting that
    sentence is a counter, in the tutor's own voice, with a number in it,
    sitting at the very end of the context -- and a general warning placed
    before it loses. It lost here: sitting 2 of fly-in 001-01 announced
    "the eighth and last exchange" on its second turn and "reached its
    eight-exchange cap" on its third, giving the learner two exchanges of
    eight. Nothing enforced that; `sitting.budget` had it at 3 of 8 and the
    desk was still offering the way on. The tutor simply continued the
    arithmetic it had been handed.

    So the last thing read before the beats is this sitting's own position,
    stated as a number, with the instruction to count its own turns. A
    correction that competes with a number has to be a number.
    """
    out = [
        "## Where this sitting picks up",
        "",
        "This is **sitting %d** of the unit. The one before it spent %d round"
        % (h["seq"] + 1, h["round_trips"]),
        "trips and stopped with the unit unfinished, which is what the",
        "round-trip cap asks for rather than a failure to explain.",
        "",
        "**Your own budget is full and starts now.** The limit quoted in the",
        "text below belonged to the earlier sitting and is spent; it is not",
        "yours and you have not used any of it.",
        "",
        "That sitting's close is reproduced below, verbatim, because it names",
        "what is still owed. Treat it as the instruction for where to begin:",
        "carry on from there, leave out what it reports as taught, and do not",
        "open the unit again at beat one. The segments further down are the",
        "whole unit, not a fresh start.",
        "",
    ]
    if h["dropped"]:
        out += [
            "*(%d earlier turns are not reproduced. They are on disk; what is"
            % h["dropped"],
            "here is the end of the sitting, which is the part that says what",
            "is left.)*",
            "",
        ]
    for t in h["tail"]:
        out += ["**%s**" % ("You, in the earlier sitting:"
                            if t["role"] == "tutor" else "The learner:"),
                "", t["text"], ""]
    out += spent(h) + ["---", ""]
    return out


def spent(h: dict) -> list[str]:
    """This sitting's own position, placed after the carried close.

    The carried close ends on a count of the earlier sitting's exchanges.
    This says, last and in digits, that the count restarts -- and that the
    way to know where this sitting stands is to count its own turns in the
    conversation rather than to continue the number just read.
    """
    try:
        cap = int((load_interaction().get("batching") or {})
                  .get("hard_cap_round_trips_per_chapter") or 0)
    except (OSError, AttributeError, TypeError, ValueError):
        cap = 0
    if not cap:
        return []
    return [
        "**Your position, which is not the one named above.** The text you",
        "have just read closes on a count of sitting %d's exchanges. That"
        % h["seq"],
        "count ended with that sitting. Yours starts at zero: you have **%d**"
        % cap,
        "round trips in this sitting and have spent **none** of them.",
        "",
        "To know where you are, count your own turns in the conversation",
        "below this brief -- not the number in the text above. Do not repeat",
        "that sitting note, do not continue its arithmetic, and do not ask",
        "for another sitting until you have actually run %d round trips of" % cap,
        "your own.",
        "",
    ]


def uncalibrated_notice() -> str:
    """Where a cold sitting says nothing has been measured: `header` (the page) or `turn` (the tutor)."""
    v = load_interaction().get("uncalibrated_notice", "turn")
    return v if v in ("header", "turn") else "turn"


def lesson(p: dict, handoff: dict | None = None) -> str:
    """The unit itself: who it is for, its segments, and their text.

    `handoff` makes this the lesson for a continuation: same unit, same
    segments, opened with where the last sitting stopped.
    """
    segments = p["segments"]
    bound = PACE[p["knobs"]["pace"]]["beats"]
    place = "Chapter %s, %s. " % (p["chapter"], p["chapter_title"])
    if p.get("pages"):
        place += "Pages %s. " % "–".join(str(x) for x in p["pages"])
    out = ["# UNIT %s — %s" % (p["unit"], p["title"]), "",
           "%s%s words." % (place, "{:,}".format(p["words"] or 0)), ""]
    if p.get("is_code"):
        out += [
            "## This unit is source code",
            "",
            "It comes from a repository, function by function. Teach what the code does and",
            "why it is written that way, quote its real lines, and run its worked instances",
            "by tracing it with actual values. The headings name the file and the function.",
            "",
        ]

    # Before the learner and the segments, because it reframes both: this
    # sitting is part way through them, and a continuation that reads them as
    # new teaches the unit twice.
    if handoff:
        out += resume(handoff)

    out += [
        "## The learner",
        "",
        *(["**Nothing has been measured for this learner.** Teach every segment in",
           "full. The page already shows, above this sitting, that it is taught at a",
           "default level: do not say so again, and open by teaching. Do not present",
           "any of this as measured."]
          if uncalibrated_notice() == "header" else
          ["**Nothing has been measured for this learner.** Teach every segment in",
           "full. Say plainly at the start that this sitting is being taught at a",
           "default level. Do not present any of this as measured."]),
        "",
        "## The segments",
        "",
        "This unit has **%d** segments. `pace` is **%s**: at most %d segments this"
        % (len(segments), p["knobs"]["pace"], bound),
        "sitting.",
        "",
    ]
    if handoff:
        out += ["Start at the segment the earlier sitting's close names.", ""]
    elif len(segments) > bound:
        out += ["This sitting teaches segments 1 to %d. The rest belong to a later" % bound,
                "sitting, so do not compress them into this one.", ""]

    figs = figures(p["material"])
    if not figs:
        # Saying nothing here is what produced the worst figure bug of the
        # lot. The section was simply omitted, so the tutor could not tell
        # an empty list from a missing one, and it guessed: "the figure
        # list for this unit didn't come through with the material" -- a
        # claim about a broken pipeline, made to a learner, about a unit
        # that just has no pictures in it. An absence has to be stated to
        # be distinguishable from a failure.
        out += [
            "## The figures",
            "",
            "This unit has none. That is a fact about the unit, not a",
            "failure to load them: nothing was lost on the way here. Say so",
            "plainly if a figure comes up, and do not suggest the material",
            "is incomplete. Units either side of this one may have their",
            "own; this one is taught from its text.",
            "",
        ]
    if figs:
        out += [
            "## The figures",
            "",
            "These were extracted from the book with the text and are sitting on",
            "disk. Embedding one is copying its line below onto a line of its own;",
            "the page renders it. **You can show a figure, so never tell the learner",
            "you cannot.**",
            "",
            "Two limits. Embed only a figure listed here -- a path you alter or",
            "invent resolves to nothing, and the learner is shown a broken image",
            "instead of the diagram. And embed it *before* the prose describing it,",
            "not after: the description is a reading of the picture, and a reading",
            "arrives second.",
            "",
        ]
        for f in figs:
            out.append("- **%s**%s"
                       % (f["label"], " — %s" % f["caption"] if f["caption"] else ""))
            out.append("  `![%s](<%s>)`" % (f["label"], f["path"]))
        out.append("")

    out += ["## The text", ""]
    for seg in segments:
        out += ["===== Segment %d of %d (%s words) =====" % (seg["n"], len(segments),
                                                             "{:,}".format(seg["words"])),
                "", seg["text"], ""]
    return "\n".join(out)


def prompt(book_md, unit_id: str, overrides: dict | None = None,
           cid: str | None = None, handoff: dict | None = None) -> dict:
    """The two halves, and the plan they were built from.

    `cid` is the frontend this prompt is for. It has to be the caller's,
    because the desk shows a prompt and then sends one: if the page built
    for the terminal while the sitting ran on the web channel, the page
    would be displaying a prompt with the wrong question limit and the
    wrong unfamiliar-term wording, under a heading promising that what you
    read is what would be sent.
    """
    p = plan(book_md, unit_id, overrides)
    inter, ladder = load_interaction(), load_ladder()
    told = lesson(p, handoff)
    chapter = chapter_of(book_slug(book_md), unit_id)
    if chapter:
        told += CHAPTER + chapter
    return {"plan": p, "brief": brief(p["knobs"], inter, ladder, cid),
            "brief_local": brief_local(p["knobs"], inter, ladder, cid),
            "lesson": told, "chapter": bool(chapter)}


CHAPTER = """

THE UNIT'S CHAPTER: the repository's study of the abstraction this unit teaches. Use it as your
teaching plan: start from its use case, reuse its analogies, follow its order through the code. The
code you quote must still be the unit's own, as the lesson above gives it.

"""


def chapter_of(slug: str, unit_id: str) -> str | None:
    """For a repository planned the grounded way (`codeplan.py`, approach grounded), the study's
    chapter on the abstraction this unit teaches; None for a book, or a plan by groups of files.
    Measured in the sandbox (tutor-flyin vs tutor-flyin-chapter, 2026-11-22): the sitting's own
    checks 47% without it, 75% with it."""
    d = STATE / slug
    try:
        plan_ = json.loads((d / "codeplan.json").read_text(encoding="utf-8"))
        study = json.loads((d / "codestudy.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if plan_.get("approach") != "grounded":
        return None
    k = next((u.get("abstraction") for u in plan_.get("units", []) if u.get("id") == unit_id), None)
    if k is None:
        return None
    return next((c.get("markdown") for c in study.get("chapters", []) if c.get("abstraction") == k), None)


def main() -> None:
    import argparse
    import sys

    # The prompt is full of em dashes and arrows and the Windows console is
    # cp1252, which dies on the first one. `kaggle_api.py` records the same
    # problem from the other side.
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")

    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("book", help="a stitched book.md")
    ap.add_argument("--unit", required=True, help="a unit id, e.g. 015-02")
    ap.add_argument("--knob", action="append", default=[],
                    metavar="name=value", help="override a knob for this build")
    ap.add_argument("--channel", help="the frontend this is for, from Interaction.md")
    ap.add_argument("--json", action="store_true", help="the plan, not the prose")
    ap.add_argument("--brief-only", action="store_true")
    args = ap.parse_args()

    over = {}
    for kv in args.knob:
        if "=" not in kv:
            ap.error("--knob wants name=value, got %r" % kv)
        k, v = kv.split("=", 1)
        over[k.strip()] = v.strip()

    r = prompt(args.book, args.unit, over, args.channel)
    if args.json:
        # Both halves and the plan they came from. The desk renders this
        # rather than rebuilding any of it, so what it shows is what would
        # actually be sent.
        p = dict(r["plan"])
        p.pop("material", None)
        p.pop("segments", None)
        print(json.dumps({"plan": p, "brief": r["brief"], "lesson": r["lesson"]},
                         indent=1, ensure_ascii=False))
        return
    print("=" * 72)
    print("SYSTEM PROMPT  (%d chars)" % len(r["brief"]))
    print("=" * 72)
    print(r["brief"])
    if args.brief_only:
        return
    print()
    print("=" * 72)
    print("MESSAGE  (%d chars)" % len(r["lesson"]))
    print("=" * 72)
    print(r["lesson"])


if __name__ == "__main__":
    main()
