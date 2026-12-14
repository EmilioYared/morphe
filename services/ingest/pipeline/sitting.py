"""Stage four, running: one sitting, turn by turn, kept on disk.

`teach.py` builds the prompt. This sends it, keeps the transcript, and
measures what came back.

**The file is the conversation.** There is no `--resume` and no session to
lose: every turn replays the unit's material and the transcript so far, so
the saved record is the whole truth about what the tutor was told. That
costs input tokens and buys two things worth more -- a sitting that
survives a restart of anything, and a bench that can run the same opening
turn under eight knob settings and know it is comparing only the knobs.

**The audit is mechanical, and says what it cannot check.** Whether every
question carries the unfamiliar-term line, whether the independent attempt was reduced to
multiple choice, whether any real number appeared: all decidable by reading
the turn against the plan. The invariant that matters most -- never state
the answer to a question that is still open -- is not decidable that way,
and `4-teach.md` gives that job to the scaffold-auditor. A regex proxy for
it would pass turns that leak and fail turns that do not, which is worse
than an honest gap, so `unchecked` names it instead.

**A sitting is not a measurement.** Nothing here writes a band into the
book-state file. Reading a transcript tells you whether the tutor is any
good; it does not tell you what the learner knows, and `3-locate.md` is
explicit that the second one needs a graded checkpoint rather than a
cheerful sitting.
"""
from __future__ import annotations

import json
import os
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

import claude_cli
import local_llm
from common import STATE, book_slug
from teach import (CONFIG, _yaml_block, channel, escape_line,
                   load_interaction, load_ladder, prompt)

MODELS = CONFIG / "Models.md"

#: The frontend a sitting runs through. `Interaction.md` is the register of
#: channels and their limits; a sitting says which one it is using rather
#: than flipping the file's active `channel:`, because that one is the
#: terminal skill's and changing it under the terminal would be a lie.
CHANNEL = "web-desk"

#: Phrases that mean a beat is being dropped. Whole phrases only: the bare
#: words `defer` and `skip` matched "Nothing is deferred", which is the
#: tutor obeying the cold-start instruction, and a check that fires on
#: compliance trains you to ignore it. Naming a second sitting is also
#: required when the plan has one, so these stay a measurement to read and
#: not a failure -- whether a hit is a defect depends on `next_sitting`.
DEFER_PHRASES = (
    "beyond the scope", "outside the scope", "out of scope", "we ll skip",
    "we will skip", "i ll skip", "skipping", "won t cover", "will not cover",
    "not covering", "leave that for", "save that for", "we ll come back",
)

#: A line that begins with a letter label. Not an option by itself -- see
#: `options()`, which decides. The independent attempt is open prose
#: (`Interaction.invariants`) and reducing it to options measures
#: recognition instead of production, so this is a contract check and not a
#: style note.
OPTION_LINE = re.compile(r"^\s*(?:[-*]\s+)?(?:\(\s*[A-Da-d]\s*\)|[A-Da-d][).])\s+(\S.*)$")

#: Past this a labelled line is prose, not a choice. Measured against real
#: output both ways: the options that got through were `A) f(x)`,
#: `B) x x f(x)`, `A. (2, 0.3)` -- none over a dozen characters.
OPTION_MAX = 60


def options(lines: list[str]) -> list[str]:
    """The lines that really do offer a choice to pick from.

    A letter label alone is not enough. Asked two open questions, the tutor
    labelled them `A.` and `B.` -- which is good practice and exactly what
    a batch of two should look like -- and matching on the label flagged
    the best turn of the sitting for violating an invariant it had kept.
    A check that fires on the right answer teaches you to ignore it.

    So a line counts only if it is short and is not itself a question.
    Distractors are noun phrases; a labelled question is a question.
    """
    out = []
    for ln in lines:
        m = OPTION_LINE.match(ln)
        if not m:
            continue
        body = m.group(1).strip()
        if len(body) > OPTION_MAX or body.endswith("?"):
            continue
        out.append(ln.strip())
    return out

#: Any numeric literal. The worked-instance rule in `brief()` asks for
#: actual values, and a turn that teaches a rule in variables alone has not
#: met it. Counting is crude and sufficient: the failure is zero.
NUMBER = re.compile(r"(?<![\w.])-?\d+(?:[.,]\d+)?")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _norm(s: str) -> str:
    """Lowercase, punctuation flattened: for comparing config text to prose.

    The escape line is authored with a hyphen and arrives from a model with
    an em dash about half the time. Comparing the raw strings makes the
    check report a violation that is really a typographic difference.
    """
    return " ".join(re.sub(r"[^0-9a-z]+", " ", s.lower()).split())


# ------------------------------------------------------------- the config


def load_models() -> dict:
    return _yaml_block(MODELS)


def teach_model() -> str:
    """The model `Models.md` puts on teaching: `tutor.model`, else its default."""
    m = load_models()
    return str((m.get("tutor") or {}).get("model") or m.get("default") or "local")



# ------------------------------------------------------------ the on-disk record


def sitting_path(slug: str, unit: str, n: int = 1) -> Path:
    """Where sitting `n` of a unit lives.

    The first keeps the bare name. Three sittings were already on disk when
    this file learned about sequences, and renaming them to `-1` would have
    made the record of what the tutor did depend on when continuing landed.
    """
    stem = unit if n <= 1 else "%s-%d" % (unit, n)
    return STATE / slug / "sittings" / ("%s.json" % stem)


#: `004-02-2.json` is the second sitting of `004-02`. Anchored at both ends
#: so that a unit whose id merely starts with another's cannot be counted
#: as a continuation of it.
SEQ = re.compile(r"^-(\d+)$")


def sequence(slug: str, unit: str) -> list[int]:
    """The sittings on disk for this unit, in order. `[]` if there are none."""
    d = STATE / slug / "sittings"
    if not d.is_dir():
        return []
    out = []
    for f in d.glob("%s*.json" % unit):
        rest = f.stem[len(unit):]
        if not rest:
            out.append(1)
        elif SEQ.match(rest):
            out.append(int(rest[1:]))
    return sorted(out)


def read(book_md, unit: str, n: int | None = None) -> dict | None:
    """Sitting `n` of the unit, or the latest. Never raises on a missing one.

    The latest by default, because that is the one being taught: `say`
    appends to it and the desk opens on it. An earlier one stays readable
    by number, which is the whole point of keeping it.
    """
    slug = book_slug(Path(book_md))
    if n is None:
        seq = sequence(slug, unit)
        if not seq:
            return None
        n = seq[-1]
    f = sitting_path(slug, unit, n)
    if not f.exists():
        return None
    rec = json.loads(f.read_text(encoding="utf-8"))
    # Written before sequences existed means written first.
    rec.setdefault("seq", n)
    return rec


def budget(rec: dict) -> dict:
    """Round trips used against the cap, derived rather than stored.

    `hard_cap_round_trips_per_chapter` is config, and config moves: a
    sitting that was full under a cap of eight is not full under ten. So
    this is recomputed on the way out like the audits are, because a
    number written into the record would be a claim about a config file as
    it stood on the day the turn was sent.

    `full` is what puts the continue button on the desk. It is not an
    enforcement -- the cap is a line in the brief and `say` still works
    past it, which is deliberate: whether a sitting is finished is the
    tutor's judgement, and the page's job is to offer the way on.
    """
    trips = sum(1 for t in (rec.get("turns") or []) if t.get("role") == "tutor")
    try:
        batching = load_interaction().get("batching") or {}
        cap = int(batching.get("hard_cap_round_trips_per_chapter") or 0)
    except (OSError, AttributeError, TypeError, ValueError):
        cap = 0
    return {"trips": trips, "cap": cap, "full": bool(cap and trips >= cap)}


def audits(book_md, rec: dict) -> dict:
    """The record with every tutor turn's audit recomputed, not read back.

    An audit is derived from the turn and the plan, so storing it is a
    convenience and not a source of truth. Recomputing on the way out means
    a check that gets sharper applies to sittings already on disk -- the
    first turn written here was scored against a coverage check that
    expected one turn to cover thirteen concepts, and nobody wants to
    re-run a sitting to correct a verdict about it.

    If the plan cannot be rebuilt -- the segments were deleted, the book moved --
    the stored audits are left alone rather than blanked.
    """
    cid = rec.get("channel") or CHANNEL
    try:
        p = prompt(Path(book_md), rec["unit"], rec.get("knobs"), cid)["plan"]
    except (OSError, KeyError, ValueError, FileNotFoundError):
        return dict(rec, **budget(rec))
    inter, ladder = load_interaction(), load_ladder()
    # Segments no sitting so far was planned to reach: each sitting is planned to teach as many as
    # the first did. While some are left the desk offers the next sitting, whether or not the cap
    # was reached -- a sitting with no questions ends by teaching its share, not by running out.
    per = len(p.get("beats") or []) or 1
    left = max(0, len(p.get("segments") or []) - per * int(rec.get("seq") or 1))
    out = dict(rec, **budget(rec), left=left, turns=[])
    # A continuation's opening turn owes the beat the last sitting stopped
    # at, not beat one, and which that is is not decidable here. Same
    # reasoning as the `due` that `start` withholds.
    first = not rec.get("handoff")
    for t in rec.get("turns") or []:
        if t.get("role") != "tutor":
            out["turns"].append(t)
            continue
        due = due_labels(p) if first else None
        out["turns"].append(dict(t, audit=audit(t["text"], p, inter, ladder,
                                                cid, due)))
        first = False
    return out


def write(rec: dict) -> Path:
    f = sitting_path(rec["book"], rec["unit"], rec.get("seq", 1))
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps(rec, indent=1, ensure_ascii=False), encoding="utf-8")
    return f


def end(book_md, unit: str, n: int | None = None, reopen: bool = False) -> dict:
    """Mark a sitting ended, or open it again.

    Whether a unit is finished is the tutor's judgement and the learner's to accept, so this is the
    learner's press, recorded: an ended sitting takes no more replies (`say` refuses), and a turn
    made ahead for it is dropped. Reopening takes the mark away; the transcript is never touched.
    """
    book_md = Path(book_md)
    rec = read(book_md, unit, n)
    if rec is None:
        raise FileNotFoundError("%s has no sitting to end" % unit)
    if reopen:
        rec.pop("ended", None)
    else:
        rec["ended"] = rec.get("ended") or _now()
        ahead_path(book_slug(book_md), unit).unlink(missing_ok=True)
    write(rec)
    return rec


def reset(book_md, unit: str, n: int | None = None) -> dict:
    """Throw one sitting away, and say what was thrown.

    The latest unless told otherwise, so this stays the inverse of
    continuing: the button says *this* sitting and removes the one you are
    looking at, rather than every sitting the unit has ever had. Call it
    twice to get back to one.

    Only the transcript. The segments are not touched, so resetting to try
    another `explanation_mode` costs one model call and not a re-segmentation.
    """
    slug = book_slug(Path(book_md))
    seq = sequence(slug, unit)
    if n is None:
        n = seq[-1] if seq else 1
    f = sitting_path(slug, unit, n)
    if not f.exists():
        return {"removed": False, "path": str(f), "turns": 0,
                "seq": n, "remaining": len(seq)}
    rec = json.loads(f.read_text(encoding="utf-8"))
    f.unlink()
    ahead_path(slug, unit).unlink(missing_ok=True)
    return {"removed": True, "path": str(f),
            "turns": len(rec.get("turns") or []),
            "seq": n,
            "remaining": len(sequence(slug, unit)),
            "knobs": rec.get("knobs") or {}}


def reset_unit(book_md, unit: str) -> dict:
    """Start a unit over: every one of its sittings set aside, so the next sitting is its first.

    Set aside, not deleted: they move to `sittings/_reset/<unit>-<when>/`, which `sequence` never
    reads, and can be moved back by hand. The unit's plan of ideas and its segments stay, so the
    fresh start teaches by the plan when it is crux first with questions off.
    """
    slug = book_slug(Path(book_md))
    seq = sequence(slug, unit)
    if not seq:
        return {"moved": 0, "to": None, "turns": 0}
    to = STATE / slug / "sittings" / "_reset" / ("%s-%s" % (unit, datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")))
    to.mkdir(parents=True, exist_ok=True)
    turns = 0
    for n in seq:
        f = sitting_path(slug, unit, n)
        if f.exists():
            turns += len(json.loads(f.read_text(encoding="utf-8")).get("turns") or [])
            f.rename(to / f.name)
    draft = draft_path(slug, unit)
    if draft.exists():
        draft.unlink()
    ahead_path(slug, unit).unlink(missing_ok=True)
    return {"moved": len(seq), "to": str(to), "turns": turns}


#: How much of the previous sitting a continuation carries. Whole turns
#: from the end until this is spent: enough for the close and the exchange
#: before it, which on the sitting this was built for is 2,358 characters
#: against the 13,379 a full replay would have cost.
HANDOFF_CHARS = 3000


def handoff(rec: dict) -> dict:
    """What the next sitting needs from this one.

    Not the transcript. Replaying the whole thing is what the round-trip
    cap exists to stop, and the useful part is at the end anyway: the
    closing turn names what is still owed, because `4-teach.md` tells it
    to. So this walks whole turns back from the close until the budget is
    spent, carries those verbatim, and says how many it left behind.

    Deliberately *not* derived from the audits. `seen` matches concept
    labels literally against the prose, and on the sitting this was built
    for that scored beat three 2 of 2 -- a beat the tutor's own closing
    turn says was never reached, because two of its labels happen to be
    ordinary English that came up while teaching something else. A handoff
    that confidently skips a beat is worse than no handoff at all.
    """
    turns = [t for t in (rec.get("turns") or []) if (t.get("text") or "").strip()]
    tail: list[dict] = []
    budget = HANDOFF_CHARS
    for t in reversed(turns):
        text = t["text"].strip()
        # Always carry the close, however long it is. A handoff of nothing
        # is a second sitting that opens the unit again from beat one.
        if tail and len(text) > budget:
            break
        tail.insert(0, {"role": t["role"], "text": text})
        budget -= len(text)
    return {
        "seq": rec.get("seq", 1),
        "round_trips": sum(1 for t in turns if t["role"] == "tutor"),
        "dropped": len(turns) - len(tail),
        "chars": sum(len(t["text"]) for t in tail),
        "tail": tail,
    }


# ------------------------------------------------------------------ the turn


def replay(lesson: str, turns: list[dict], latest: str, questions: str = "inline") -> str:
    """The whole sitting as one message: material, transcript, new reply.

    Every turn re-sends the unit because there is no session to resume.
    The closing instruction is not decoration -- a stateless replay without
    it re-teaches beat one, politely, every single turn.
    """
    out = [lesson]
    said = [t for t in turns if (t.get("text") or "").strip()]
    if said:
        out += ["", "---", "", "## The sitting so far", "",
                "This is what has already been said. Do not repeat it and do not",
                "start the sitting again.", ""]
        for t in said:
            who = "You, teaching:" if t["role"] == "tutor" else "The learner:"
            out += ["**%s**" % who, "", t["text"].strip(), ""]
    out += ["---", "", "## The learner's reply", "", latest.strip(), ""]
    if questions == "inline":
        out += ["Continue the sitting from here. Respond to what they actually said:",
                "score it if it answers an open question, climb the hint ladder if",
                "they asked for help, and carry on to the next beat when the batch",
                "is resolved."]
    else:
        # The learner asks: a question is answered on the segment it is about,
        # anything else moves on. There is no batch to resolve.
        out += ["Continue the sitting from here. Respond to what they actually said:",
                "if they asked about the segment, answer it and stay on that",
                "segment; if they are ready to go on, teach the next segment."]
    return "\n".join(out)


def due_labels(p: dict) -> list[str]:
    """What an opening turn is answerable for: the first beat, and one only.

    Every `explanation_mode` ends a beat with the independent attempt, and that
    attempt is a round trip -- so a turn physically cannot reach beat two
    without the learner first.
    """
    return ["Segment %d" % p["beats"][0]["n"]] if p["beats"] else []


def audit(text: str, p: dict, inter: dict, ladder: dict,
          cid: str | None = None, due: list[str] | None = None) -> dict:
    """What can be checked about one turn by reading it against the plan.

    Measurements and contract checks are kept apart because they answer
    different questions: the numbers are for comparing settings, and the
    checks are pass or fail against config that is not a matter of taste. A
    check that does not apply to this turn is `None`, never `False` -- a
    reply three turns in is not failing to cover beat one.

    There is deliberately no overall score. A single number for teaching
    quality would be invented, and the transcript is right there to read.
    """
    chan = channel(inter, cid)
    lines = text.split("\n")
    flat = _norm(text)

    # Question marks, not lines ending in one: the real question here was
    # `what embedding does token 4 get? Show the column you select.` and
    # counting line endings scored that turn as asking nothing.
    qs = text.count("?")
    esc = escape_line(ladder, chan)
    escapes = flat.count(_norm(esc)) if esc else 0
    opts = options(lines)
    numbers = NUMBER.findall(text)

    due = due if due is not None else []

    hits = sorted({ph for ph in DEFER_PHRASES if ph in flat})
    # Two different things, and the difference is the point. `figures`
    # counts every mention; `embeds` counts the ones actually shown. A
    # turn that talks about Figure 12.7 six times and embeds it zero
    # times is the behaviour this measurement exists to catch.
    figures = len(re.findall(r"!\[|\bfigure\s+\d", text, re.I))
    embeds = len(re.findall(r"!\[[^\]]*\]\(", text))
    cold = p["profile"]["confidence"] == "none" or not p["profile"]["bands"]

    first = text.find("?")
    return {
        "chars": len(text),
        "words": len(text.split()),
        "questions": qs,
        "escapes": escapes,
        "options": len(opts),
        "option_lines": opts[:6],
        "numbers": len(numbers),
        "figures": figures,
        "embeds": embeds,
        # A segment has no name to look for in the prose, so there is no
        # coverage to measure. See `unchecked`.
        "seen": [],
        "due": due,
        "due_missed": [],
        "coverage": None,
        "defer_phrases": hits,
        # Where the first question falls, as a fraction of the way through.
        # `socratic` should open near 0 and `direct` land late; it is the
        # one number that shows an explanation_mode actually took effect.
        "asks_first_at": round(first / len(text), 3) if first >= 0 and text else None,
        "checks": {
            # The spec puts the line on every question; models write it once
            # per batch, so the floor is what is checked and `escapes` is
            # reported above for reading.
            # Under `questions` other than inline the one question is the
            # tutor's "anything unclear?", which carries no escape line.
            "escape_line": (escapes >= 1) if qs and p.get("knobs", {}).get("questions", "inline") == "inline" else None,
            "open_prose": not opts,
            # Only of a turn that teaches. The worked-instance rule is about
            # abstract rules, and a turn that scores an answer and moves on
            # states none -- demanding a number from "that is right, now
            # consider the next step" fails the tutor for being brief.
            "worked_numbers": bool(numbers) if due else None,
            "taught_what_was_due": None,
            # A cold profile must be declared, not quietly assumed: a tutor
            # that opens as though it knows the learner has invented a
            # measurement, which is the failure `3-locate.md` leads with.
            # Opening turn only -- said once is the instruction, and a check
            # that wants it in every turn is asking for a tic.
            # When the page says it (`uncalibrated_notice: header`), the turn need not.
            "said_uncalibrated": (("default level" in flat)
                                  or ("nothing has been measured" in flat)
                                  or ("has not been measured" in flat))
                                 if (cold and due and inter.get("uncalibrated_notice", "turn") != "header") else None,
        },
        "unchecked": [
            "whether the answer to an open question was stated -- needs the "
            "scaffold-auditor, per 4-teach.md",
            "whether each question sits at or under the rung cap -- a question "
            "does not carry its rung in the text",
            "whether the turn taught the segment it owed -- a segment has no name "
            "to look for in the prose",
        ],
        "channel": chan["id"],
    }


def draft_path(slug: str, unit: str) -> Path:
    """Where a turn being written is kept while it streams. Not a sitting: `.txt`,
    so `sequence` never counts it, and deleted when the turn ends."""
    return STATE / slug / "sittings" / ("%s.draft.txt" % unit)


def _drafting(draft: Path):
    """A function that keeps `draft` holding the text so far."""
    draft.parent.mkdir(parents=True, exist_ok=True)
    tmp = draft.with_suffix(".tmp")

    def write(text: str) -> None:
        try:
            # Written as is: text mode on Windows would turn each line break into two characters.
            tmp.write_text(text, encoding="utf-8", newline="")
            os.replace(tmp, draft)
        except OSError:
            # The page may be reading it at that moment. The next write catches up.
            pass
    return write


def _turn(message: str, system: str, model: str,
          timeout: int, draft: Path | None = None, system_local: str | None = None,
          teach: str | None = None, extras: dict | None = None) -> dict:
    """One model call, with what it cost, appended to nothing.

    With `draft`, a model that can stream writes its reply there as it goes, so
    the page can show it being written. The file is gone when the turn ends,
    whether it finished or failed. Claude's replies arrive whole, so only the
    local model streams.
    """
    t0 = time.time()
    local = local_llm.is_local(model)
    streams = draft is not None and local
    flow = None
    crux = None
    try:
        if teach:
            # A crux-first opening (`hybrid.py`): the named tutor workflow on either model, Claude's
            # brief or the local twin, its crux returned to be kept with the sitting.
            import workflow
            result, trace = workflow.run("tutor", {
                "message": message, "system": (system_local if (local and system_local is not None) else system),
                "twin": "local" if local else "claude", "timeout": timeout,
                "on_text": _drafting(draft) if streams else None, **(extras or {})}, model, teach)
            if "failed" in result:
                raise claude_cli.ClaudeError(result["failed"])
            reply = result.get("reply") or {}
            steps = [s for s in trace["steps"] if s.get("kind") == "model"]
            r = {"text": result["text"], "model": reply.get("model") or trace.get("model"),
                 "input_tokens": sum(s.get("input_tokens") or 0 for s in steps), "cached_tokens": 0,
                 "output_tokens": sum(s.get("output_tokens") or 0 for s in steps), "cost_usd": reply.get("cost_usd") or 0}
            flow, crux = trace["workflow"], result.get("crux")
        elif local:
            # The local model runs the tutor's workflow (`workflows/tutor.py`), still streaming.
            import workflow
            result, trace = workflow.run("tutor", {
                "message": message, "system": system_local if system_local is not None else system,
                "timeout": timeout, "on_text": _drafting(draft) if streams else None}, model)
            if "failed" in result:
                raise claude_cli.ClaudeError(result["failed"])
            r = {"text": result["text"], **{k: (result.get("reply") or {}).get(k) for k in
                                             ("model", "input_tokens", "cached_tokens", "output_tokens", "cost_usd")}}
            r = {**r, "cached_tokens": r.get("cached_tokens") or 0, "cost_usd": r.get("cost_usd") or 0,
                 "input_tokens": r.get("input_tokens") or 0, "output_tokens": r.get("output_tokens") or 0}
            flow = trace["workflow"]
        else:
            r = claude_cli.complete(message, system=system, system_local=system_local, model=model,
                                    timeout=timeout)
    finally:
        if streams:
            draft.unlink(missing_ok=True)
            draft.with_suffix(".tmp").unlink(missing_ok=True)
    return {
        "workflow": flow,
        **({"crux": crux} if crux else {}),
        "role": "tutor",
        "at": _now(),
        "ms": int((time.time() - t0) * 1000),
        "text": r["text"],
        "model": r["model"] or model,
        "input_tokens": r["input_tokens"],
        "cached_tokens": r["cached_tokens"],
        "output_tokens": r["output_tokens"],
        "cost_usd": r["cost_usd"],
    }


def start(book_md, unit: str, overrides: dict | None = None,
          model: str | None = None, cid: str | None = None,
          timeout: int = 900, again: bool = False, teach: str | None = None, way: str | None = None) -> dict:
    """Open the sitting: build the prompt, send it, save the first turn.

    Refuses to overwrite a sitting in progress. Changing a knob mid-sitting
    would make the transcript a record of two different configurations, and
    the whole point of keeping it is to be able to say what produced what.

    `again` opens the *next* sitting of a unit instead, beside the one
    already there rather than over it. A unit that hit the round-trip cap
    is told to say it needs a second sitting, and before this there was
    nowhere to put one: the path was keyed by unit alone, so the only way
    on from the cap was to delete the transcript that earned it.

    A continuation inherits the knobs and the model of the sitting it
    follows unless the caller overrides them. Half a unit taught `socratic`
    and half `direct` is not one lesson, and the inheritance is what makes
    the pair of files read as a single sitting in two parts.
    """
    book_md = Path(book_md)
    slug = book_slug(book_md)
    seq = sequence(slug, unit)
    hand = None
    if again:
        if not seq:
            raise FileNotFoundError(
                "%s has no sitting to continue -- start one first" % unit)
        prev = read(book_md, unit, seq[-1])
        hand = handoff(prev)
        overrides = overrides or (prev.get("knobs") or None)
        model = model or prev.get("model")
        crux = prev.get("crux")
        teach = teach or prev.get("teach")
        n = seq[-1] + 1
        if prev.get("whole"):
            raise ValueError("%s was taught whole in one sitting" % unit)
        by_ideas = bool(prev.get("ideas"))
        last_turn = next((t["text"] for t in reversed(prev.get("turns") or []) if t.get("role") == "tutor"), "")
    else:
        if seq:
            raise FileExistsError(
                "%s already has %d sitting(s) -- continue the last one, or "
                "reset to start again" % (unit, len(seq)))
        n = 1
        crux = None
        by_ideas = False
        last_turn = ""

    # The tutor the source's flow chose (`blocks.py`, the tutor block, 2026-12-05): `whole` and `ideas`
    # are read straight through, whatever knobs a page sent (a page's default `questions: inline` once
    # won, and a one-shot sitting showed a reply box); `crux` keeps the questions the flow set, off by
    # default. `whole` and `ideas` need no segments.
    if way and not again:
        overrides = dict(overrides or {})
        if way in ("whole", "ideas", "classroom"):
            overrides["questions"] = "off"
        else:
            overrides.setdefault("questions", "off")
        teach = teach or "crux"
    # "crux" asks for the crux-first version in use (`workflows/active.json`, `tutor.crux`); the
    # sitting records the version itself, so a sitting keeps the version it was taught by.
    if teach == "crux":
        import workflow
        teach = workflow.active("tutor", "crux")

    cid = cid or CHANNEL
    # Built for this channel, not rebuilt after: the question limit and the
    # unfamiliar-term wording both come off it, and the desk shows the same
    # call with the same channel.
    r = prompt(book_md, unit, overrides, cid, hand)
    inter, ladder = load_interaction(), load_ladder()
    system = r["brief"]
    model = model or teach_model()
    # Crux first with no questions: taught by a plan of ideas, the one planned ahead (`planideas.py`)
    # when there is one, else planned now, when the first sitting starts.
    by_ideas = by_ideas or bool(teach and not again and r["plan"]["knobs"].get("questions") == "off")
    if way and not again:
        by_ideas = way in ("whole", "ideas", "classroom")
    group = None
    whole = None
    import workflow
    whole_way = (way == "whole") if way else workflow.active("unit") == "v4"
    if way == "classroom" and not again:
        # unit@v5 (2026-12-06): the unit as a classroom, slides narrated and quizzes between ideas; every
        # scene made at once, so the sitting holds them all from the start and is covered when it opens.
        turn, whole = _classroom_unit(book_md, unit, r["plan"], model, timeout)
        group = list(range(len(whole["parts"])))
        hand = None
    elif by_ideas and not again and whole_way:
        # unit@v4 (2026-12-05): the whole unit in one reply, cut into turns; no plan of ideas.
        brief = r.get("brief_local") if (local_llm.is_local(model) and r.get("brief_local") is not None) else system
        turn, whole = _whole_unit(book_md, unit, r["plan"], brief, model, timeout)
        group = list(range(len(whole["parts"])))
        hand = None
    elif by_ideas:
        kept = read_plan(slug, unit) if again else (read_plan(slug, unit) or plan_ideas(book_md, unit, r["plan"]["title"], model))
        if kept is None:
            raise FileNotFoundError("%s has no plan of its ideas to go on from" % unit)
        if n > len(kept["groups"]):
            raise ValueError("%s is taught: its plan has %d sitting(s)" % (unit, len(kept["groups"])))
        group = kept["groups"][n - 1]
        brief = r.get("brief_local") if (local_llm.is_local(model) and r.get("brief_local") is not None) else system
        turn = _idea_turn(book_md, unit, r["plan"], kept, group[0], brief, model, timeout, last_turn)
        hand = None
    elif teach and not again:
        # Taught crux first: the opening finds the crux, and the sitting keeps it for every later turn.
        import hybrid
        turn = _turn(r["lesson"], system, model, timeout, draft_path(slug, unit),
                     system_local=r.get("brief_local"), teach=teach,
                     extras={"seen": hybrid.seen_brief(slug), "earlier": hybrid.earlier_units_of(book_md, unit),
                             "questions": r["plan"]["knobs"].get("questions", "inline")})
        crux = turn.pop("crux", None)
    elif crux:
        # A continuation of a crux-first sitting goes on from its layers.
        system, system_local, lesson = _later(book_md, unit, slug, crux, system, r.get("brief_local"), r["lesson"],
                                              r["plan"]["knobs"].get("questions", "inline"))
        turn = _turn(lesson, system, model, timeout, draft_path(slug, unit), system_local=system_local)
    else:
        turn = _turn(r["lesson"], system, model, timeout, draft_path(slug, unit),
                     system_local=r.get("brief_local"))
    # No `due` on a continuation, for the reason `say` has none: which beat
    # is owed depends on what the sitting before got through, and that
    # lives in the handoff's prose rather than anywhere decidable from
    # here. Judged against beat one, the first continuation written scored
    # `taught_what_was_due: false` for correctly carrying on into beat two
    # -- and a check that fires on the right answer teaches you to ignore
    # it.
    turn["audit"] = audit(turn["text"], r["plan"], inter, ladder, cid,
                              None if (again or by_ideas) else due_labels(r["plan"]))

    rec = {
        "unit": unit,
        "book": slug,
        "seq": n,
        "title": r["plan"]["title"],
        "started": _now(),
        "channel": cid,
        "model": model,
        "knobs": r["plan"]["knobs"],
        "profile": r["plan"]["profile"]["confidence"],
        "beats": [["Segment %d" % b["n"]] for b in r["plan"]["beats"]],
        "brief_chars": len(system),
        "lesson_chars": len(r["lesson"]),
        # Kept so every later turn of this sitting rebuilds the same
        # lesson. Without it `say` would drop the handoff on turn two and
        # the continuation would politely open the unit again.
        "handoff": hand,
        # Crux first (`hybrid.py`): the workflow that opened it, and the crux and layers every later
        # turn is built on.
        **({"teach": teach, "crux": crux} if crux else {}),
        # Taught by ideas: the plan's ideas, by index, this sitting teaches, one a turn.
        **({"teach": teach, "ideas": group} if group is not None else {}),
        # Taught whole (unit@v4): every turn written at once; each Next shows the next.
        **({"whole": whole} if whole else {}),
        "turns": [turn],
    }
    if whole and whole.get("scenes"):
        # A classroom is played whole by its player: every scene is a turn of the record from the start,
        # so what was taught can be kept as soon as it is made.
        for k, part in enumerate(whole["parts"][1:], 2):
            rec["turns"].append({"workflow": whole["workflow"], "role": "tutor", "at": _now(), "ms": 0, "text": part["text"],
                                 "idea": k, "title": part["title"], "model": model, "input_tokens": 0, "cached_tokens": 0,
                                 "output_tokens": 0, "cost_usd": 0})
    write(rec)
    return rec


def _later(book_md, unit: str, slug: str, crux: dict, system: str, system_local: str | None,
           message: str, questions: str = "inline") -> tuple[str, str | None, str]:
    """A later turn of a crux-first sitting: the brief with the rules for going on (read straight through
    when `questions` is off), and the message with the crux, its layers, what the learner has seen and
    the source's earlier units."""
    import hybrid
    later, later_local = (hybrid.LATER_READ, hybrid.LATER_READ_LOCAL) if questions == "off" else (hybrid.LATER, hybrid.LATER_LOCAL)
    block = hybrid.crux_block(crux, hybrid.seen_brief(slug), hybrid.earlier_units_of(book_md, unit))
    return (system + "\n\n" + later,
            (system_local + "\n\n" + later_local) if system_local is not None else None,
            message + "\n\n" + block)


# ------------------------------------------------------- taught by a plan of ideas
#
# Crux first with no questions, a unit is taught by its ideas rather than its segments: planned once
# when its first sitting starts, with the steps of the Sandbox's unit@v3 (`workflows/unit.py`), and
# each turn teaching the plan's next idea as v3 does. A sitting holds one of the plan's groups.


def plan_path(slug: str, unit: str) -> Path:
    """Where a unit taught by its ideas keeps its plan: a folder of its own, so nothing counts it as a sitting."""
    return STATE / slug / "plans" / ("%s.json" % unit)


def read_plan(slug: str, unit: str) -> dict | None:
    """The unit's plan; one left in sittings/ before plans/ existed is read too."""
    for f in (plan_path(slug, unit), STATE / slug / "sittings" / ("%s.plan.json" % unit)):
        if f.exists():
            return json.loads(f.read_text(encoding="utf-8"))
    return None


def _unit_trace(model: str, version: str = "v3"):
    """A trace under unit@v3 (or the version named), whose steps these are."""
    import workflow
    return workflow.Trace(workflow.versions("unit")[version], model)


def plan_ideas(book_md, unit: str, title: str, model: str, write: bool = True) -> dict:
    """The unit's ideas, planned as unit@v3 plans them: the plan, checked, repaired twice at most,
    settled by code and grouped into sittings. Kept in plans/, with the sentences it numbers."""
    import unitplan
    local = local_llm.is_local(model)
    sents = unitplan.unit_sentences(book_md, unit)
    count = len(sents)
    t = _unit_trace(model)
    asked = "# UNIT: %s (%d sentences)\n\n%s" % (title, count, unitplan.numbered(sents))
    brief = unitplan.PLAN_V3_LOCAL if local else unitplan.PLAN_V3
    doc = unitplan.read_plan(t.ask("plan", asked, brief).get("text") or "")
    problems = unitplan.check_plan(doc, count)
    t.note("check plan", ok=not problems, problems=problems[:20], ideas=len(doc["ideas"]))
    for rnd in (1, 2):
        if not problems:
            break
        again = "%s\n\n## YOUR PLAN\n\n%s\n\n## ITS PROBLEMS\n\n- %s\n\n%s" % (
            asked, json.dumps(doc, ensure_ascii=False), "\n- ".join(problems),
            unitplan.PLAN_REPAIR_LOCAL if local else unitplan.PLAN_REPAIR)
        doc2 = unitplan.read_plan(t.ask("plan again %d" % rnd, again, brief).get("text") or "")
        problems2 = unitplan.check_plan(doc2, count)
        t.note("check plan again %d" % rnd, ok=not problems2, problems=problems2[:20], ideas=len(doc2["ideas"]))
        if doc2["ideas"] and len(problems2) <= len(problems):
            doc, problems = doc2, problems2
    plan, attached = unitplan.settle(doc, count)
    t.note("settle", ok=not attached, attached=attached, ideas=len(plan["ideas"]),
           furniture=sum(len(f["sentences"]) for f in plan["furniture"]))
    kept = {"unit": unit, "title": title, "made": _now(), "workflow": t.workflow.name,
            "model": t.answered_by or model, "cost_usd": t.cost, "ideas": plan["ideas"],
            "furniture": plan["furniture"], "attached": attached, "groups": unitplan.sittings(plan, sents),
            "sentences": sents, "steps": t.steps}
    if not write:
        return kept
    f = plan_path(book_slug(Path(book_md)), unit)
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps(kept, indent=1, ensure_ascii=False), encoding="utf-8")
    return kept


def _idea_turn(book_md, unit: str, p: dict, kept: dict, k: int, system: str, model: str,
               timeout: int, last_turn: str) -> dict:
    """One turn teaching idea `k` of the plan, as unit@v3 teaches it: v3's rules and message, the
    picture checked and repaired, coverage checked (on Haiku unless the model is local) and what it
    missed appended."""
    import hybrid
    import teach
    import unitplan
    from sandbox_tasks.tutor import drawable
    from workflows.unit import COVER_MODEL, _ask_with

    t0 = time.time()
    slug = book_slug(Path(book_md))
    local = local_llm.is_local(model)
    t = _unit_trace(model)
    sents = kept["sentences"]
    plan = {"ideas": kept["ideas"], "furniture": kept["furniture"]}
    idea = plan["ideas"][k]
    figures = teach.figures(p.get("material") or "")
    cover = unitplan.COVER_LOCAL if local else unitplan.COVER
    add = unitplan.ADD_LOCAL if local else unitplan.ADD
    repair = hybrid.REPAIR_LOCAL if local else hybrid.REPAIR
    checker = model if local else COVER_MODEL
    system = system + "\n\n" + unitplan.rules(idea, sents, k == len(plan["ideas"]) - 1, hybrid.PICTURES, local, "v3")
    msg = unitplan.message(p["title"], plan, k, sents, figures, hybrid.seen_brief(slug),
                           hybrid.earlier_units_of(book_md, unit), last_turn)
    draft = draft_path(slug, unit)
    try:
        text = t.ask("idea %d" % (k + 1), msg, system, timeout=timeout,
                     on_text=_drafting(draft) if local else None).get("text") or ""
    finally:
        if local:
            draft.unlink(missing_ok=True)
            draft.with_suffix(".tmp").unlink(missing_ok=True)
    problems = [x for x in hybrid.check_turn(text, drawable, labels=True)
                if not re.match(r"^\d+ words; at most", x) and not x.startswith(("filler", "said twice"))]
    t.note("check idea %d" % (k + 1), ok=not problems, problems=problems, words=len(hybrid.prose(text).split()))
    if problems:
        fix = "%s\n\n## YOUR TURN\n\n%s\n\n## ITS PROBLEMS\n\n- %s" % (msg, text, "\n- ".join(problems))
        text = t.ask("idea %d repair" % (k + 1), fix, system + "\n\n" + repair, timeout=timeout).get("text") or text
    c = unitplan.read_cover(_ask_with(t, "cover %d" % (k + 1), unitplan.cover_message(idea, sents, text), cover,
                                      checker).get("text") or "")
    t.note("cover %d checked" % (k + 1), ok=not (c["missing"] or c["wrong"]), **c)
    if c["missing"] or c["wrong"]:
        ask = "%s\n\n## YOUR TURN\n\n%s\n\n## WHAT IT MISSED OR GOT WRONG\n\n- %s" % (
            msg, text, "\n- ".join(["missed: " + x for x in c["missing"]] + ["wrong: " + x for x in c["wrong"]]))
        extra = (t.ask("idea %d add" % (k + 1), ask, system + "\n\n" + add, timeout=timeout).get("text") or "").strip()
        if extra:
            text = text.rstrip() + "\n\n" + extra
    asked = [s for s in t.steps if s.get("kind") == "model"]
    return {
        "workflow": t.workflow.name,
        "role": "tutor",
        "at": _now(),
        "ms": int((time.time() - t0) * 1000),
        "text": text,
        "idea": k + 1,
        "title": idea["title"],
        "model": t.answered_by or model,
        "input_tokens": sum(s.get("input_tokens") or 0 for s in asked),
        "cached_tokens": 0,
        "output_tokens": sum(s.get("output_tokens") or 0 for s in asked),
        "cost_usd": t.cost,
        # What code decided about the turn: its picture's check, and what the coverage check found.
        "checked": [s for s in t.steps if s.get("kind") == "code"],
    }


def _whole_system(system: str, sents: list[dict], local: bool) -> str:
    import hybrid
    import unitplan
    rules = (unitplan.ONESHOT_LOCAL if local else unitplan.ONESHOT).replace(
        "{budget}", str(unitplan.oneshot_budget(sents))).replace("{pictures}", hybrid.PICTURES)
    return system + "\n\n" + rules


def _part_title(text: str) -> tuple[str, str]:
    """A turn's title and first sentence, for the page's strip: its first heading or its first words."""
    import hybrid
    head = next((l.lstrip("#").strip() for l in text.splitlines() if l.startswith("#")), "")
    prose = hybrid.prose(text).strip()
    first = re.split(r"(?<=[.!?])\s", prose, maxsplit=1)[0] if prose else ""
    return (head or " ".join(first.split()[:8]).rstrip(",;:") or "Part"), first


def _whole_unit(book_md, unit: str, p: dict, system: str, model: str, timeout: int) -> tuple[dict, dict]:
    """The whole unit taught in one reply, as unit@v4 teaches it: crux first, every idea hung on it, cut
    into turns; each turn's picture checked and repaired. Answers the first turn and what the record
    keeps of every turn. The coverage check comes later (`_cover_whole`), while the first is read."""
    import hybrid
    import teach
    import unitplan
    from sandbox_tasks.tutor import drawable

    t0 = time.time()
    slug = book_slug(Path(book_md))
    local = local_llm.is_local(model)
    t = _unit_trace(model, "v4")
    sents = unitplan.unit_sentences(book_md, unit)
    full = _whole_system(system, sents, local)
    msg = unitplan.oneshot_message(p["title"], sents, teach.figures(p.get("material") or ""),
                                   hybrid.seen_brief(slug), hybrid.earlier_units_of(book_md, unit))
    draft = draft_path(slug, unit)
    try:
        reply = t.ask("unit", msg, full, timeout=timeout, on_text=_drafting(draft) if local else None).get("text") or ""
    finally:
        if local:
            draft.unlink(missing_ok=True)
            draft.with_suffix(".tmp").unlink(missing_ok=True)
    texts = unitplan.oneshot_turns(reply)
    if not texts:
        raise ValueError("the unit could not be taught in one reply")
    repair = hybrid.REPAIR_LOCAL if local else hybrid.REPAIR
    for k, text in enumerate(texts):
        problems = [x for x in hybrid.check_turn(text, drawable, labels=True)
                    if not re.match(r"^\d+ words; at most", x) and not x.startswith(("filler", "said twice"))]
        t.note("check turn %d" % (k + 1), ok=not problems, problems=problems)
        if problems:
            fix = "%s\n\n## YOUR TURN\n\n%s\n\n## ITS PROBLEMS\n\n- %s" % (msg, text, "\n- ".join(problems))
            texts[k] = (t.ask("turn %d repair" % (k + 1), fix, full + "\n\n" + repair, timeout=timeout).get("text") or text).strip()
    parts = []
    for text in texts:
        title, first = _part_title(text)
        parts.append({"title": title, "crux": first, "text": text})
    asked = [s for s in t.steps if s.get("kind") == "model"]
    turn = {"workflow": t.workflow.name, "role": "tutor", "at": _now(), "ms": int((time.time() - t0) * 1000),
            "text": parts[0]["text"], "idea": 1, "title": parts[0]["title"], "model": t.answered_by or model,
            "input_tokens": sum(s.get("input_tokens") or 0 for s in asked), "cached_tokens": 0,
            "output_tokens": sum(s.get("output_tokens") or 0 for s in asked), "cost_usd": t.cost,
            "checked": [s for s in t.steps if s.get("kind") == "code"]}
    return turn, {"workflow": t.workflow.name, "parts": parts, "covered": False, "ms": turn["ms"], "cost_usd": t.cost}


def _classroom_unit(book_md, unit: str, p: dict, model: str, timeout: int) -> tuple[dict, dict]:
    """The unit as a classroom, as unit@v5 makes it (`workflows/classroom.py`): an outline that places every
    sentence, each scene a slide whose parts the narration reveals and lights or a quiz, the whole checked
    against every sentence with scenes added for what it missed. Answers the first turn and the record of
    every scene: its words for the reader of the sitting and for keeping, and the scene for the player."""
    import hybrid
    import workflow
    import unitplan

    t0 = time.time()
    slug = book_slug(Path(book_md))
    sents = unitplan.unit_sentences(book_md, unit)
    inputs = {"plan": p, "sentences": sents, "seen": hybrid.seen_brief(slug), "earlier": hybrid.earlier_units_of(book_md, unit)}
    out, trace = workflow.run("unit", inputs, model, "v5")
    if out.get("failed"):
        raise ValueError("the classroom could not be made: %s" % out["failed"])
    scenes = out["scenes"]
    parts = [{"title": t.get("title") or "Scene %d" % k, "crux": "", "text": t["text"]} for k, t in enumerate(out["turns"], 1)]
    asked = [x for x in trace["steps"] if x.get("kind") == "model"]
    ms = int((time.time() - t0) * 1000)
    turn = {"workflow": "unit@v5", "role": "tutor", "at": _now(), "ms": ms, "text": parts[0]["text"], "idea": 1,
            "title": parts[0]["title"], "model": trace.get("model") or model,
            "input_tokens": sum(x.get("input_tokens") or 0 for x in asked), "cached_tokens": 0,
            "output_tokens": sum(x.get("output_tokens") or 0 for x in asked), "cost_usd": trace["cost_usd"],
            "checked": [x for x in trace["steps"] if x.get("kind") == "code"]}
    return turn, {"workflow": "unit@v5", "parts": parts, "scenes": scenes, "covered": True, "ms": ms,
                  "cost_usd": trace["cost_usd"]}


def _cover_whole(book_md, rec: dict, p: dict, system: str, model: str, timeout: int) -> None:
    """unit@v4's check: everything taught against every sentence of the unit (on Haiku unless the model
    is local), and one more turn for what it missed or got wrong, put after the others."""
    import unitplan
    from workflows.unit import COVER_MODEL, _ask_with
    local = local_llm.is_local(model)
    t = _unit_trace(model, "v4")
    sents = unitplan.unit_sentences(book_md, rec["unit"])
    w = rec["whole"]
    whole = "\n\n".join(x["text"] for x in w["parts"])
    c = unitplan.read_cover(_ask_with(t, "cover", unitplan.cover_all_message(sents, whole),
                                      unitplan.COVER_LOCAL if local else unitplan.COVER,
                                      model if local else COVER_MODEL).get("text") or "")
    if c["missing"] or c["wrong"]:
        import hybrid
        import teach
        slug = book_slug(Path(book_md))
        msg = unitplan.oneshot_message(p["title"], sents, teach.figures(p.get("material") or ""),
                                       hybrid.seen_brief(slug), hybrid.earlier_units_of(book_md, rec["unit"]))
        ask = "%s\n\n## YOUR TURNS\n\n%s\n\n## WHAT IT MISSED OR GOT WRONG\n\n- %s" % (
            msg, whole, "\n- ".join(["missed: " + x for x in c["missing"]] + ["wrong: " + x for x in c["wrong"]]))
        add = (unitplan.ADD_LOCAL if local else unitplan.ADD).replace("(at most 150)", "(at most 300)")
        extra = (t.ask("add", ask, _whole_system(system, sents, local) + "\n\n" + add, timeout=timeout).get("text") or "").strip()
        if extra:
            title, first = _part_title(extra)
            w["parts"].append({"title": title, "crux": first, "text": extra, "cost_usd": t.cost})
            rec["ideas"].append(len(w["parts"]) - 1)
    w["covered"] = True
    w["cover"] = {"missing": c["missing"], "wrong": c["wrong"], "cost_usd": t.cost}


def _taught(rec: dict) -> list[int]:
    """The plan's ideas, by index, this sitting's turns have taught."""
    return [t["idea"] - 1 for t in rec.get("turns") or [] if t.get("role") == "tutor" and t.get("idea")]


def by_plan(rec: dict) -> dict:
    """For a sitting taught by ideas: the plan as the page shows it, whether this sitting has taught
    its group, and how many ideas later sittings hold. Derived on the way out, like the budget."""
    if not rec.get("ideas"):
        return {}
    if rec.get("whole"):
        parts = rec["whole"]["parts"]
        taught = set(_taught(rec))
        return {"plan": {"ideas": [{"title": x["title"], "crux": x.get("crux", ""), "words": len(x["text"].split())} for x in parts],
                         "groups": [list(range(len(parts)))], "attached": []},
                "done": bool(rec["whole"].get("covered")) and all(k in taught for k in rec["ideas"]), "left": 0}
    kept = read_plan(rec["book"], rec["unit"])
    if not kept:
        return {}
    words = {s["n"]: s["words"] for s in kept["sentences"]}
    taught = set(_taught(rec))
    return {
        "plan": {"ideas": [{"title": i["title"], "crux": i["crux"],
                            "words": sum(words.get(n, 0) for n in i["sentences"])} for i in kept["ideas"]],
                 "groups": kept["groups"], "attached": kept.get("attached") or []},
        "done": all(k in taught for k in rec["ideas"]),
        "left": sum(len(g) for g in kept["groups"][int(rec.get("seq") or 1):]),
    }


def ahead_path(slug: str, unit: str) -> Path:
    """The turn made ahead of the learner. Not in `sittings/`, where every `.json` counts as a sitting."""
    return STATE / slug / "ahead" / ("%s.json" % unit)


def _ahead_key(rec: dict) -> list:
    """What a turn made ahead was made for: this sitting, with this many turns, the last written at
    this moment. A sitting that moved on, was reset or was begun again has another key."""
    turns = rec.get("turns") or []
    return [rec.get("seq", 1), len(turns), turns[-1].get("at") if turns else None]


def _ahead_kept(slug: str, rec: dict) -> dict | None:
    """The turn made ahead for `rec` as it stands now, or None; one made for anything else is dropped."""
    f = ahead_path(slug, rec["unit"])
    if not f.exists():
        return None
    try:
        kept = json.loads(f.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        kept = None
    if not kept or kept.get("key") != _ahead_key(rec):
        f.unlink(missing_ok=True)
        return None
    return kept


def ahead_ready(book_md, unit: str) -> bool:
    rec = read(book_md, unit)
    return bool(rec and _ahead_kept(book_slug(Path(book_md)), rec))


def take_ahead(book_md, unit: str) -> dict | None:
    """Put the turn made ahead into the record, after the learner's "Next.", in order. None when there
    is none for the sitting as it stands."""
    book_md = Path(book_md)
    rec = read(book_md, unit)
    if rec is None:
        return None
    slug = book_slug(book_md)
    kept = _ahead_kept(slug, rec)
    if kept is None:
        return None
    rec["turns"].extend([kept["learner"], kept["turn"]])
    write(rec)
    ahead_path(slug, unit).unlink(missing_ok=True)
    return rec


def _settle(book_md: Path, rec: dict, turn: dict, key: list, ahead: bool) -> dict:
    """Append the turn and write the record; made ahead, keep it beside the record instead."""
    if not ahead:
        rec["turns"].append(turn)
        write(rec)
        return rec
    learner = rec["turns"].pop()
    now = read(book_md, rec["unit"])
    # The sitting moved on while the turn was being made (an answer, a reset): the turn is no use.
    if now is None or _ahead_key(now) != key:
        return now or rec
    f = ahead_path(book_slug(book_md), rec["unit"])
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps({"key": key, "learner": learner, "turn": turn}, ensure_ascii=False), encoding="utf-8")
    return rec


def say(book_md, unit: str, text: str, timeout: int = 900, ahead: bool = False) -> dict:
    """Answer the tutor, and get the next turn.

    The knobs and the model come off the record, not from the caller: a
    sitting runs under the settings it opened with.

    With `ahead`, the turn is made but not added to the record: it waits in `ahead/` for `take_ahead`,
    and is dropped if the sitting moves on first. An answer of the learner's own drops it at once.
    """
    book_md = Path(book_md)
    rec = read(book_md, unit)
    if rec is None:
        raise FileNotFoundError("%s has no sitting to reply to" % unit)
    if rec.get("ended"):
        raise ValueError("%s's sitting has ended; reopen it to answer" % unit)
    if not text.strip():
        raise ValueError("an empty reply is not a turn")
    slug = book_slug(book_md)
    if ahead:
        if _ahead_kept(slug, rec) or (not rec.get("ideas") and budget(rec)["full"]):
            return rec
    else:
        ahead_path(slug, unit).unlink(missing_ok=True)
    key = _ahead_key(rec)

    cid = rec.get("channel") or CHANNEL
    # The handoff is rebuilt into every turn of a continuation, not just
    # its first. The replay is stateless, so a lesson that forgets this is
    # sitting two re-teaches beat one from the top on turn two.
    r = prompt(book_md, unit, rec["knobs"], cid, rec.get("handoff"))
    inter, ladder = load_interaction(), load_ladder()
    system = r["brief"]

    if rec.get("whole"):
        model = rec.get("model") or teach_model()
        if not rec["whole"].get("covered"):
            # The coverage check, made while the learner reads the first turn (the page asks ahead).
            brief = r.get("brief_local") if (local_llm.is_local(model) and r.get("brief_local") is not None) else system
            _cover_whole(book_md, rec, r["plan"], brief, model, timeout)
            write(rec)
        rest = [k for k in rec["ideas"] if k not in set(_taught(rec))]
        if not rest and ahead:
            return rec
        if not rest:
            raise ValueError("this sitting has taught the unit")
        part = rec["whole"]["parts"][rest[0]]
        rec["turns"].append({"role": "learner", "at": _now(), "text": text.strip()})
        turn = {"workflow": rec["whole"].get("workflow", "unit@v4"), "role": "tutor", "at": _now(), "ms": 0,
                "text": part["text"], "idea": rest[0] + 1, "title": part["title"], "model": model,
                "input_tokens": 0, "cached_tokens": 0, "output_tokens": 0, "cost_usd": part.get("cost_usd", 0)}
        turn["audit"] = audit(turn["text"], r["plan"], inter, ladder, cid)
        return _settle(book_md, rec, turn, key, ahead)

    if rec.get("ideas"):
        # Taught by ideas: the next of this sitting's ideas, and none past its group.
        kept = read_plan(rec["book"], unit)
        if kept is None:
            raise FileNotFoundError("%s has no plan of its ideas to go on from" % unit)
        rest = [k for k in rec["ideas"] if k not in set(_taught(rec))]
        if not rest and ahead:
            return rec
        if not rest:
            raise ValueError("this sitting has taught its ideas -- start the next sitting")
        last_turn = next((t["text"] for t in reversed(rec["turns"]) if t.get("role") == "tutor"), "")
        model = rec.get("model") or teach_model()
        brief = r.get("brief_local") if (local_llm.is_local(model) and r.get("brief_local") is not None) else system
        rec["turns"].append({"role": "learner", "at": _now(), "text": text.strip()})
        turn = _idea_turn(book_md, unit, r["plan"], kept, rest[0], brief, model, timeout, last_turn)
        turn["audit"] = audit(turn["text"], r["plan"], inter, ladder, cid)
        return _settle(book_md, rec, turn, key, ahead)

    rec["turns"].append({"role": "learner", "at": _now(), "text": text.strip()})
    message = replay(r["lesson"], rec["turns"][:-1], text, r["plan"]["knobs"]["questions"])
    system_local = r.get("brief_local")
    if rec.get("crux"):
        system, system_local, message = _later(book_md, unit, book_slug(book_md), rec["crux"], system,
                                               system_local, message, (rec.get("knobs") or {}).get("questions", "inline"))
    turn = _turn(message, system, rec.get("model") or teach_model(), timeout,
                 draft_path(book_slug(book_md), unit), system_local=system_local)
    # No `due` on a reply. Which beat a mid-sitting turn owes depends on
    # what the learner just did -- a wrong answer sends it back to re-teach
    # the beat it was already on -- and that is not decidable from here, so
    # the coverage check reports not-applicable instead of guessing.
    turn["audit"] = audit(turn["text"], r["plan"], inter, ladder, cid)
    return _settle(book_md, rec, turn, key, ahead)


# ------------------------------------------------------------------ the bench


def parse_arm(spec: str) -> dict:
    """`explanation_mode=socratic,tone=probing` -> one bench arm.

    `model=` is pulled out rather than passed on: it is not a knob, and
    `Models.md` names it as the thing to change when teaching turns feel
    flat, which makes it the one axis worth benching beside them.
    """
    knobs: dict = {}
    model = None
    for part in re.split(r"[;,]", spec):
        part = part.strip()
        if not part:
            continue
        if "=" not in part:
            raise ValueError("an arm wants name=value, got %r" % part)
        k, v = (x.strip() for x in part.split("=", 1))
        if k == "model":
            model = v
        else:
            knobs[k] = v
    return {"knobs": knobs, "model": model}


def arm_label(arm: dict) -> str:
    bits = ["%s=%s" % (k, v) for k, v in sorted(arm["knobs"].items())]
    if arm.get("model"):
        bits.append("model=%s" % arm["model"])
    label = ", ".join(bits) or "defaults"
    return "%s  #%d" % (label, arm["run"]) if arm.get("run") else label


def repeat(arms: list[dict], times: int) -> list[dict]:
    """Each arm, n times over.

    One sample of a stochastic process is not a reading. Benched once,
    `direct` asked four questions; benched again with nothing changed it
    asked none -- and choosing a setting off either run alone would be
    choosing off the noise.
    """
    if times <= 1:
        return arms
    return [dict(a, run=i + 1) for a in arms for i in range(times)]


def bench(book_md, unit: str, arms: list[dict], jobs: int = 3,
          timeout: int = 900) -> dict:
    """The same opening turn under several settings, side by side.

    Opening turns only, and that is the design rather than a shortcut: the
    first turn is where `explanation_mode`, `tone` and `pace` are visible,
    and comparing two settings over a whole sitting would compare two
    different conversations as much as two configurations.

    Arms run concurrently because each is its own `claude` process and the
    alternative is waiting eight times in a row. Nothing is written to the
    sitting file -- a bench is a question about the settings, not a sitting.
    """
    book_md = Path(book_md)
    inter, ladder = load_interaction(), load_ladder()
    base = teach_model()

    def run(arm: dict) -> dict:
        label = arm_label(arm)
        try:
            r = prompt(book_md, unit, arm["knobs"], CHANNEL)
            system = r["brief"]
            model = arm.get("model") or base
            turn = _turn(r["lesson"], system, model, timeout, system_local=r.get("brief_local"))
            return {
                "label": label,
                "knobs": r["plan"]["knobs"],
                "model": turn["model"],
                "beats": [["Segment %d" % b["n"]] for b in r["plan"]["beats"]],
                "next_sitting": len(r["plan"]["next_sitting"]),
                "brief_chars": len(system),
                "lesson_chars": len(r["lesson"]),
                "turn": turn,
                "audit": audit(turn["text"], r["plan"], inter, ladder,
                                CHANNEL, due_labels(r["plan"])),
            }
        except Exception as e:  # one bad arm must not lose the other seven
            return {"label": label, "knobs": arm["knobs"],
                    "model": arm.get("model") or base, "error": str(e)}

    with ThreadPoolExecutor(max_workers=max(1, jobs)) as pool:
        out = list(pool.map(run, arms))

    rec = {"unit": unit, "book": book_slug(book_md), "at": _now(),
           "channel": CHANNEL, "arms": out}
    f = STATE / rec["book"] / "bench" / ("%s.json" % unit)
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps(rec, indent=1, ensure_ascii=False), encoding="utf-8")
    return rec


def read_bench(book_md, unit: str) -> dict | None:
    f = STATE / book_slug(Path(book_md)) / "bench" / ("%s.json" % unit)
    if not f.exists():
        return None
    return json.loads(f.read_text(encoding="utf-8"))


def reset_bench(book_md, unit: str) -> dict:
    f = STATE / book_slug(Path(book_md)) / "bench" / ("%s.json" % unit)
    if not f.exists():
        return {"removed": False, "path": str(f)}
    f.unlink()
    return {"removed": True, "path": str(f)}


# --------------------------------------------------------------------- cli


def _table(rec: dict) -> str:
    """The bench as a table. The text is in the file; this is for scanning."""
    head = ("%-34s %-8s %6s %5s %4s %4s %4s %5s %7s"
            % ("setting", "model", "words", "cov", "q", "esc", "num", "opts", "asks@"))
    out = [head, "-" * len(head)]
    for a in rec["arms"]:
        if a.get("error"):
            out.append("%-34s %-8s  %s" % (a["label"][:34], a["model"][:8],
                                           a["error"][:60]))
            continue
        d = a["audit"]
        fails = [k for k, v in d["checks"].items() if v is False]
        out.append("%-34s %-8s %6d %4.0f%% %4d %4d %4d %5d %6s%s"
                   % (a["label"][:34], str(a["model"])[:8], d["words"],
                      100 * (d["coverage"] or 0), d["questions"], d["escapes"],
                      d["numbers"], d["options"],
                      "-" if d["asks_first_at"] is None else
                      "%.2f" % d["asks_first_at"],
                      ("  FAILS: " + ",".join(fails)) if fails else ""))
    return "\n".join(out)


def main() -> None:
    import argparse
    import sys

    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")

    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("book", help="a stitched book.md")
    ap.add_argument("--unit", required=True, help="a unit id, e.g. 015-02")
    ap.add_argument("--start", action="store_true", help="open the sitting")
    ap.add_argument("--again", action="store_true",
                    help="open the next sitting of a unit, keeping the last")
    ap.add_argument("--say", help="answer the tutor")
    ap.add_argument("--ahead", action="store_true",
                    help="with --say: make the next turn and keep it beside the record, not in it")
    ap.add_argument("--take", action="store_true",
                    help="put the turn made ahead into the record, after the learner's Next")
    ap.add_argument("--show", action="store_true", help="the transcript so far")
    ap.add_argument("--sitting", type=int, metavar="N",
                    help="which sitting to show or reset; the latest by default")
    ap.add_argument("--reset", action="store_true",
                    help="throw one sitting away; the latest by default")
    ap.add_argument("--end", action="store_true",
                    help="mark the sitting ended: it takes no more replies; the latest by default")
    ap.add_argument("--reopen", action="store_true", help="take the ended mark away")
    ap.add_argument("--bench", action="append", default=[], metavar="k=v,k=v",
                    help="one setting to compare; repeat for more arms")
    ap.add_argument("--knob", action="append", default=[], metavar="name=value")
    ap.add_argument("--model", help="override Models.md for this run")
    ap.add_argument("--teach", metavar="VERSION",
                    help="open crux first through this tutor workflow (v6), keeping its crux for the later turns")
    ap.add_argument("--way", choices=("whole", "ideas", "crux", "classroom"),
                    help="the tutor the flow chose: the whole unit in one reply (unit@v4), its plan of ideas (unit@v3), "
                         "crux first over its segments, or a classroom of slides and quizzes (unit@v5); read straight through")
    ap.add_argument("--jobs", type=int, default=3, help="bench arms at once")
    ap.add_argument("--repeat", type=int, default=1,
                    help="run each bench arm this many times, to see the spread")
    ap.add_argument("--show-bench", action="store_true", help="the last bench")
    ap.add_argument("--reset-bench", action="store_true", help="throw it away")
    ap.add_argument("--reset-unit", action="store_true",
                    help="start the unit over: set every sitting aside (kept in sittings/_reset)")
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()

    over = {}
    for kv in args.knob:
        if "=" not in kv:
            ap.error("--knob wants name=value, got %r" % kv)
        k, v = kv.split("=", 1)
        over[k.strip()] = v.strip()

    if args.show_bench:
        rec = read_bench(args.book, args.unit)
        print(json.dumps(rec if rec else {"bench": None, "unit": args.unit},
                         indent=1, ensure_ascii=False) if args.json
              else (_table(rec) if rec else "no bench for %s yet" % args.unit))
        return

    if args.reset_unit:
        r = reset_unit(args.book, args.unit)
        print(json.dumps(r, indent=1) if args.json else
              ("set aside %d sitting(s) in %s" % (r["moved"], r["to"]) if r["moved"] else "no sitting to set aside"))
        return

    if args.reset_bench:
        r = reset_bench(args.book, args.unit)
        print(json.dumps(r, indent=1) if args.json else
              ("removed %s" % r["path"] if r["removed"]
               else "nothing to reset at %s" % r["path"]))
        return

    if args.reset:
        r = reset(args.book, args.unit, args.sitting)
        print(json.dumps(r, indent=1) if args.json else
              ("removed %s (%d turns, %d left)"
               % (r["path"], r["turns"], r["remaining"]) if r["removed"]
               else "nothing to reset at %s" % r["path"]))
        return

    if args.bench:
        rec = bench(args.book, args.unit,
                    repeat([parse_arm(s) for s in args.bench], args.repeat),
                    jobs=args.jobs)
        print(json.dumps(rec, indent=1, ensure_ascii=False) if args.json
              else _table(rec))
        return

    if args.end or args.reopen:
        rec = end(args.book, args.unit, args.sitting, reopen=args.reopen)
    elif args.take:
        rec = take_ahead(args.book, args.unit)
        if rec is None:
            print(json.dumps({"sitting": None, "unit": args.unit, "taken": False}))
            return
    elif args.say and args.ahead:
        say(args.book, args.unit, args.say, ahead=True)
        print(json.dumps({"ahead": ahead_ready(args.book, args.unit)}))
        return
    elif args.start or args.again:
        rec = start(args.book, args.unit, over, args.model, again=args.again, teach=args.teach, way=args.way)
    elif args.say:
        rec = say(args.book, args.unit, args.say)
    else:
        rec = read(args.book, args.unit, args.sitting)
        if rec is None:
            if args.json:
                print(json.dumps({"sitting": None, "unit": args.unit}))
                return
            print("no sitting for %s yet -- --start one" % args.unit)
            return
        rec = audits(args.book, rec)

    # Derived on the way out, for every path: the desk needs the round-trip
    # budget to know whether to offer a continuation, and the list of
    # sittings to let you look back at an earlier one. Neither belongs in
    # the file -- one is a reading of config that moves, the other a
    # reading of a directory.
    rec = dict(rec, **budget(rec),
               seqs=sequence(rec["book"], rec["unit"]), **by_plan(rec))

    if args.json:
        print(json.dumps(rec, indent=1, ensure_ascii=False))
        return
    print("%s %s | sitting %d of %d | %s | %s"
          % (rec["unit"], rec["title"], rec.get("seq", 1),
             len(rec["seqs"]) or 1, rec["model"],
             ", ".join("%s=%s" % kv for kv in sorted(rec["knobs"].items()))))
    if rec.get("handoff"):
        h = rec["handoff"]
        print("continues sitting %d (%d round trips; %d turns carried, %d not)"
              % (h["seq"], h["round_trips"], len(h["tail"]), h["dropped"]))
    for t in rec["turns"]:
        print()
        print("=" * 72)
        if t["role"] == "learner":
            print("LEARNER")
            print("=" * 72)
            print(t["text"])
            continue
        d = t.get("audit") or {}
        print("TUTOR  (%d words, %d questions, %.0f%% coverage, %dms)"
              % (d.get("words", 0), d.get("questions", 0),
                 100 * (d.get("coverage") or 0), t["ms"]))
        print("=" * 72)
        print(t["text"])
        fails = [k for k, v in (d.get("checks") or {}).items() if v is False]
        if fails:
            print()
            print("-- failed checks: %s" % ", ".join(fails))


if __name__ == "__main__":
    main()
