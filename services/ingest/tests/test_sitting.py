"""The sitting, without a model.

Everything here is the part that would still be wrong if the tutor were
perfect: the audit's verdicts, the replay's shape, the record on disk, and
the channel wording. No `claude` call -- a test that needs the model tests
the model, and that is what `--bench` is for.

Most of these checks exist because the thing they check was wrong once.
Each such case says so, because a check whose reason is lost gets deleted
by the next person who finds it inconvenient.
"""
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REPO = ROOT.parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "pipeline"))

from pipeline.sitting import (DEFER_PHRASES, HANDOFF_CHARS,  # noqa: E402
                              OPTION_LINE, _norm,
                              options,
                              arm_label, audit, budget, due_labels, handoff,
                              parse_arm, repeat, replay, sitting_path)
from pipeline.teach import (channel, escape_line, load_interaction,  # noqa: E402
                            load_ladder, options_rule)

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


INTER = load_interaction()
LADDER = load_ladder()

COLD = {"confidence": "none", "bands": {}, "coverage": {}, "source": None}
WARM = {"confidence": "medium", "bands": {"model": {"floor": 3, "ceiling": 5}},
        "coverage": {}, "source": "x.md"}


def p(beats, profile=None, nxt=None):
    """A plan with just the fields the audit reads."""
    return {"beats": beats, "next_sitting": nxt or [],
            "profile": profile or COLD}


def cs(*labels):
    return [{"id": l, "label": l, "layer": "model", "rung": 4} for l in labels]


# --------------------------------------------------- the channel's own wording

print("\n-- a channel is told what it can offer, because it was not")

web = channel(INTER, "web-desk")
term = channel(INTER, "terminal-batched")

check("web-desk exists and takes free text natively",
      web.get("free_text") == "native", web.get("free_text"))
check("and declares that it has no options at all",
      int(web["max_options_per_question"]) == 0, web.get("max_options_per_question"))

rule = options_rule(web)
check("so its brief forbids lettered choices outright",
      "no options" in rule.lower() and "prose" in rule, rule[:80])
check("and the terminal's brief allows its four",
      "4 options" in options_rule(term), options_rule(term)[:80])

# This is the bug that cost two benched arms. `direct` and `laddered` both
# wrote A/B/C options into a plain text box, because the channel's option
# budget was declared in Interaction.md and read by nothing.
check("the rule names a budget rather than a preference",
      options_rule({"max_options_per_question": 2}).startswith("At most 2"),
      options_rule({"max_options_per_question": 2}))
check("an unlimited channel is not treated as zero",
      options_rule({"max_options_per_question": "unlimited"}).startswith("At most 99"))

print("\n-- the unfamiliar-term escape is worded for the channel it reaches")

t_line = escape_line(LADDER, term)
w_line = escape_line(LADDER, web)
check("the terminal wording names its Other option", "Other" in t_line, t_line)
check("the web wording does not, because there is no Other to pick",
      "Other" not in w_line, w_line)
check("and both still ask for the term rather than a guess",
      "unfamiliar" in t_line and "unfamiliar" in w_line)
check("they are different lines", t_line != w_line)

# Ladder.md is the register of both wordings; a stage that hardcodes either
# is a stage that stops tracking the file.
raw = LADDER["unfamiliar_term_escape"]
check("both wordings live in Ladder.md",
      "line" in raw and "free_text_line" in raw, sorted(raw))


# ------------------------------------------------------------------ the audit

print("\n-- what the audit counts")

TURN = """## Beat 1: Residual connection

Take x = (2, -1, 3, 0) and s = (1, 1, -2, 0.5). Then x + s = (3, 0, 1, 0.5).

## Beat 1: Layer normalisation

The mean is 1.125 and the deviation 1.139.

## Guided practice

Using the table, what embedding does token 4 get? Show the column you select.

%s

Nothing has been measured for this book, so this sitting is taught at a
default level.
""" % escape_line(LADDER, web)

plan = p([{"n": 1}])
d = audit(TURN, plan, INTER, LADDER, "web-desk", due_labels(plan))

# A question mark anywhere, not a line that ends in one. The real question
# in the first benched turn was "what embedding does token 4 get? Show the
# column you select." -- counting line endings scored that turn as asking
# nothing at all.
check("a question is counted even when its line ends in a full stop",
      d["questions"] == 1, d["questions"])
check("the escape line is found despite the dash", d["escapes"] == 1, d["escapes"])
check("real numbers are counted", d["numbers"] > 5, d["numbers"])
check("no options, so open prose passes", d["checks"]["open_prose"] is True)
check("a segment has no name to look for, so whether it was taught is not scored",
      d["checks"]["taught_what_was_due"] is None and d["coverage"] is None)
check("and the audit says so rather than guessing",
      any("segment it owed" in u for u in d["unchecked"]), d["unchecked"])
turn_says = audit(TURN, plan, dict(INTER, uncalibrated_notice="turn"), LADDER, "web-desk", due_labels(plan))
check("and the cold start was declared, when the turn is where it is said",
      turn_says["checks"]["said_uncalibrated"] is True)
page_says = audit(TURN, plan, dict(INTER, uncalibrated_notice="header"), LADDER, "web-desk", due_labels(plan))
check("when the page says it, the turn is not asked to",
      page_says["checks"]["said_uncalibrated"] is None, page_says["checks"])

print("\n-- a check that does not apply is not a failure")

# A reply three turns in is not failing to cover beat one, and marking it
# as a failure makes every later turn look broken.
mid = audit("Thanks, that is right. Now consider the next step.", plan,
            INTER, LADDER, "web-desk")
check("coverage is not judged on a turn with nothing due",
      mid["checks"]["taught_what_was_due"] is None, mid["checks"])
check("nor is the cold-start line, which is said once",
      mid["checks"]["said_uncalibrated"] is None, mid["checks"])
check("a turn asking nothing is not failed for carrying no escape line",
      mid["checks"]["escape_line"] is None, mid["checks"])
check("and no applicable check failed",
      [k for k, v in mid["checks"].items() if v is False] == [],
      mid["checks"])

warm = audit("Some text.", p([cs("A")], profile=WARM), INTER, LADDER, "web-desk",
             ["A"])
check("a measured learner is not asked for a cold-start line",
      warm["checks"]["said_uncalibrated"] is None, warm["checks"])

print("\n-- multiple choice is caught, and is the invariant it looks like")

MC = """Which is the residual output?

A) f(x)
B) x * f(x)
C) x + f(x)
"""
d2 = audit(MC, plan, INTER, LADDER, "web-desk")
check("three lettered options are three options", d2["options"] == 3, d2["options"])
check("so open prose fails", d2["checks"]["open_prose"] is False)
check("and the offending lines are reported, not just counted",
      len(d2["option_lines"]) == 3, d2["option_lines"])

check("A. and (a) are options too",
      len(options(["A. (2, 0.3)", "(a) foo", "- B) bar"])) == 3,
      options(["A. (2, 0.3)", "(a) foo", "- B) bar"]))

# Asked two open questions, the tutor labelled them `A.` and `B.`, which is
# what a batch of two should look like. Matching on the label alone flagged
# the best turn of the sitting for breaking an invariant it had kept, and a
# check that fires on the right answer is one you learn to ignore.
LABELLED = [
    "A. In the token 2 example the one-hot vector was (0, 0, 1, 0, 0). "
    "Counting from zero, which position holds the 1?",
    "B. Suppose the block's output is zero and the residual addition is "
    "dropped. What does the next layer receive for that token?",
]
check("a labelled open question is not an option", options(LABELLED) == [],
      options(LABELLED))
check("a long labelled line is prose even without a question mark",
      options(["A. " + "word " * 30]) == [])
check("but a short labelled noun phrase still is",
      len(options(["A) f(x)", "B) x + f(x)"])) == 2)
# A numbered checkpoint batch is the spec's own shape -- `up to four
# questions at once` -- so matching it would fail every compliant turn.
check("a numbered list is not an option list",
      not any(OPTION_LINE.match(s) for s in
              ("1. For the embedding lookup, which entry is 1?",
               "2. If the block output were all zeros, what then?")))

print("\n-- dropping a beat, and saying you dropped nothing")

# The bare words `defer` and `skip` fired on "Nothing is deferred", which
# is the tutor obeying the cold-start instruction. A check that fails on
# compliance teaches you to ignore it.
good = audit("Nothing is deferred. I am starting with Beat 1.", plan,
             INTER, LADDER, "web-desk")
check("`Nothing is deferred` is not a dropped beat",
      good["defer_phrases"] == [], good["defer_phrases"])
bad = audit("That one is beyond the scope here, so we will skip it.", plan,
            INTER, LADDER, "web-desk")
check("but skipping one is", len(bad["defer_phrases"]) == 2, bad["defer_phrases"])
# The real rule is not "phrases have spaces" but "no phrase fires on a
# turn that is obeying the instruction", so check that directly.
OBEDIENT = ("Nothing is deferred. I am starting with Beat 1.",
            "Nothing has been measured, so nothing is deferred.",
            "Two further beats belong to a second sitting; here they are.")
check("no phrase fires on a turn that is obeying the cold-start rule",
      all(not audit(t, plan, INTER, LADDER, "web-desk")["defer_phrases"]
          for t in OBEDIENT),
      [t for t in OBEDIENT
       if audit(t, plan, INTER, LADDER, "web-desk")["defer_phrases"]])

print("\n-- where the first question falls shows the mode took effect")

early = audit("What do you expect this to do? " + ("Then we look. " * 30), plan,
              INTER, LADDER, "web-desk")
late = audit(("Here is the rule. " * 40) + "Now, what does it give?", plan,
             INTER, LADDER, "web-desk")
check("socratic-shaped turns ask near the start",
      early["asks_first_at"] < 0.4, early["asks_first_at"])
check("direct-shaped turns ask near the end",
      late["asks_first_at"] > 0.8, late["asks_first_at"])
check("a turn with no question has no position at all",
      audit("No question here.", plan, INTER, LADDER)["asks_first_at"] is None)

print("\n-- due is one beat, not the sitting")

three = p([{"n": 1}, {"n": 2}, {"n": 3}])
# Every explanation_mode ends a beat with the independent attempt, which is
# a round trip -- so a turn cannot reach beat two without the learner.
check("the first beat is what an opening turn owes", due_labels(three) == ["Segment 1"],
      due_labels(three))
check("and an empty plan owes nothing", due_labels(p([])) == [])


# ----------------------------------------------------------------- the replay

print("\n-- the replay is the whole conversation, and says not to restart")

turns = [{"role": "tutor", "text": "Beat one, taught."},
         {"role": "learner", "text": "Got it."}]
m = replay("THE UNIT", turns, "What about beat two?")
check("the unit comes first", m.startswith("THE UNIT"), m[:40])
check("both earlier turns are carried", "Beat one, taught." in m and "Got it." in m)
check("the new reply is last and whole", "What about beat two?" in m)
check("tutor and learner are told apart",
      "You, teaching:" in m and "The learner:" in m)
# Without this a stateless replay re-teaches beat one, politely, forever.
check("and it is told not to start again",
      "start the sitting again" in m and "Do not repeat it" in m)

first = replay("THE UNIT", [], "Begin.")
check("an opening replay carries no transcript section",
      "The sitting so far" not in first)
check("an empty earlier turn is not carried as a blank exchange",
      "The sitting so far" not in replay("U", [{"role": "tutor", "text": "  "}], "x"))
asked = replay("U", turns, "What is a fibration?", "on_request")
check("when the learner asks, the replay does not ask for scoring",
      "score it" not in asked and "stay on that" in asked)
check("and by default it still does", "score it" in replay("U", turns, "x"))


# ------------------------------------------------------------------ bench arms

print("\n-- a bench arm is knobs, and model is not one of them")

a = parse_arm("explanation_mode=socratic,tone=probing")
check("two knobs parse", a["knobs"] ==
      {"explanation_mode": "socratic", "tone": "probing"}, a)
check("and no model was invented", a["model"] is None, a)

b = parse_arm("pace=slow; model=sonnet")
check("model is pulled out of the knobs", b["model"] == "sonnet", b)
check("and does not reach settings() as one", "model" not in b["knobs"], b)
check("defaults are an arm too", parse_arm("")["knobs"] == {})
check("the label of no knobs says so", arm_label(parse_arm("")) == "defaults")

try:
    parse_arm("pace")
    check("an arm without a value is refused", False)
except ValueError as e:
    check("an arm without a value is refused", "name=value" in str(e), e)

print("\n-- one sample of a stochastic process is not a reading")

# Benched once, `direct` asked four questions; benched again with nothing
# changed it asked none.
arms = repeat([parse_arm("pace=slow"), parse_arm("pace=fast")], 3)
check("three runs of two arms is six", len(arms) == 6, len(arms))
check("each run is numbered", sorted(a["run"] for a in arms) == [1, 1, 2, 2, 3, 3],
      [a.get("run") for a in arms])
check("and the number reaches the label", arm_label(arms[0]).endswith("#1"),
      arm_label(arms[0]))
check("a single run is not renumbered",
      repeat([parse_arm("pace=slow")], 1)[0].get("run") is None)


# ------------------------------------------------------------- the handoff

print("\n-- the handoff a continuation carries")

# Whole turns from the end, not the whole transcript: replaying everything
# is exactly what the round-trip cap exists to stop. The close is the part
# worth having, because `4-teach.md` tells a tutor stopping at the cap to
# name what is still owed -- so the handoff is a list of the remaining
# beats written by the tutor that taught the earlier ones.
long_rec = {
    "seq": 1,
    "turns": [{"role": "tutor", "text": "a" * 2000},
              {"role": "learner", "text": "b" * 2000},
              {"role": "tutor", "text": "taught beat one"},
              {"role": "learner", "text": "understood"},
              {"role": "tutor", "text": "beat two is still owed"}],
}
h = handoff(long_rec)
check("the close is carried", h["tail"][-1]["text"] == "beat two is still owed", h)
check("and as many whole turns before it as the budget allows",
      len(h["tail"]) == 4, [len(t["text"]) for t in h["tail"]])
check("the turn that would have overrun is left behind whole, not cut",
      h["dropped"] == 1 and all("a" * 50 not in t["text"] for t in h["tail"]), h)
check("the budget is respected", h["chars"] <= HANDOFF_CHARS, h)
check("round trips are counted from the tutor's turns", h["round_trips"] == 3, h)
check("and the number of the sitting being continued is kept", h["seq"] == 1, h)

# A close longer than the whole budget is still carried. A handoff of
# nothing is a second sitting that opens the unit again at beat one, which
# is the failure this whole mechanism exists to prevent.
big = handoff({"turns": [{"role": "tutor", "text": "x"},
                         {"role": "tutor", "text": "y" * (HANDOFF_CHARS + 500)}]})
check("an over-long close is carried anyway", len(big["tail"]) == 1, big["dropped"])
check("and nothing is truncated mid-turn",
      len(big["tail"][0]["text"]) == HANDOFF_CHARS + 500)

# An empty turn is not a turn. A record whose last entry is a blank reply
# would otherwise hand the next sitting a blank as its instruction.
check("empty turns are skipped",
      handoff({"turns": [{"role": "tutor", "text": "real"},
                         {"role": "learner", "text": "  "}]})["tail"]
      == [{"role": "tutor", "text": "real"}])

print("\n-- the round-trip budget, which puts the continue button on the desk")

# Derived, never stored: the cap is config and config moves, so a sitting
# that was full at eight is not full at ten.
b8 = budget({"turns": [{"role": "tutor"}] * 8 + [{"role": "learner"}] * 8})
check("round trips count the tutor's turns only", b8["trips"] == 8, b8)
check("the cap comes off Interaction.md", b8["cap"] == 8, b8)
check("eight of eight is full", b8["full"] is True, b8)
check("seven is not", budget({"turns": [{"role": "tutor"}] * 7})["full"] is False)
check("and a sitting with no turns is not", budget({})["full"] is False, budget({}))


# ----------------------------------------------------------- the file on disk

print("\n-- the record, and resetting it")

tmp = Path(tempfile.mkdtemp())
try:
    import pipeline.sitting as S

    book = tmp / "book.md"
    book.write_text('---\nbook: "abook"\n---\n\n# One\n\ntext\n',
                    encoding="utf-8", newline="")

    was = S.STATE
    S.STATE = tmp / "state"
    try:
        f = S.sitting_path("abook", "015-02")
        check("a sitting is filed per book and per unit",
              f.parent.parent.name == "abook" and f.name == "015-02.json", f)

        check("reading one that was never run gives None, not an error",
              S.read(book, "015-02") is None)
        check("and resetting one says it removed nothing",
              S.reset(book, "015-02") == {"removed": False, "path": str(f),
                                          "turns": 0, "seq": 1,
                                          "remaining": 0},
              S.reset(book, "015-02"))

        S.write({"book": "abook", "unit": "015-02", "knobs": {"pace": "slow"},
                 "turns": [{"role": "tutor", "text": "hi"},
                           {"role": "learner", "text": "ok"}]})
        check("a written sitting is found by the book path", f.exists(), f)
        back = S.read(book, "015-02")
        check("and reads back whole",
              back["unit"] == "015-02" and len(back["turns"]) == 2, back)

        gone = S.reset(book, "015-02")
        check("resetting removes it", gone["removed"] and not f.exists(), gone)
        # Knowing how much was thrown away is the difference between a
        # reset you can confirm and one you hope you meant.
        check("and says how many turns went with it", gone["turns"] == 2, gone)
        check("including the knobs it was running under",
              gone["knobs"] == {"pace": "slow"}, gone)

        print("\n-- a second sitting, beside the first and not over it")
        # The cap tells the tutor to say the unit needs a second sitting,
        # and before sequences there was nowhere to put one: the path was
        # keyed by unit alone, so the only way past the cap was to delete
        # the transcript that earned it.
        check("the first sitting keeps the bare filename",
              S.sitting_path("abook", "015-02", 1).name == "015-02.json")
        check("and the second is numbered",
              S.sitting_path("abook", "015-02", 2).name == "015-02-2.json")

        S.write({"book": "abook", "unit": "015-02", "seq": 1,
                 "turns": [{"role": "tutor", "text": "one"}]})
        S.write({"book": "abook", "unit": "015-02", "seq": 2,
                 "turns": [{"role": "tutor", "text": "two"}]})
        check("both are on disk at once", S.sequence("abook", "015-02") == [1, 2],
              S.sequence("abook", "015-02"))
        # `015-021` is not a sitting of `015-02`. The suffix is anchored at
        # both ends so a unit id that merely starts with another's cannot
        # be swept up as its continuation.
        (S.STATE / "abook" / "sittings" / "015-021.json").write_text(
            "{}", encoding="utf-8")
        check("a unit sharing a prefix is not counted as a continuation",
              S.sequence("abook", "015-02") == [1, 2],
              S.sequence("abook", "015-02"))

        check("reading without a number gives the latest",
              S.read(book, "015-02")["turns"][0]["text"] == "two")
        check("and an earlier one is still readable by number",
              S.read(book, "015-02", 1)["turns"][0]["text"] == "one")
        # A record written before sequences existed has no number, and the
        # one it should get is the one it was found at.
        check("a record with no stored number reads as the one it was found at",
              S.read(book, "015-02", 1)["seq"] == 1)

        gone = S.reset(book, "015-02")
        check("resetting takes the latest, not the lot",
              gone["seq"] == 2 and gone["remaining"] == 1, gone)
        check("and the first sitting survives it",
              S.read(book, "015-02")["turns"][0]["text"] == "one")

        # Both guards fire before the model is called, which is why they
        # can be checked here at all.
        try:
            S.start(book, "016-01", again=True)
            check("continuing a unit that has no sitting is refused", False)
        except FileNotFoundError:
            check("continuing a unit that has no sitting is refused", True)
        except Exception as e:  # noqa: BLE001
            check("continuing a unit that has no sitting is refused", False, e)
        try:
            S.start(book, "015-02")
            check("and starting over one that does is still refused", False)
        except FileExistsError:
            check("and starting over one that does is still refused", True)
        except Exception as e:  # noqa: BLE001
            check("and starting over one that does is still refused", False, e)
    finally:
        S.STATE = was
finally:
    import shutil
    shutil.rmtree(tmp, ignore_errors=True)

print("\n-- normalising, which every text check depends on")

check("an em dash and a hyphen normalise alike",
      _norm("one - two") == _norm("one — two"))
check("case and punctuation go", _norm("A, B!") == "a b")
check("an apostrophe becomes a break, which the phrases account for",
      _norm("won't") == "won t")

print("\n-- a turn being written")
import tempfile as _tf  # noqa: E402

_draft = Path(_tf.mkdtemp()) / "sittings" / "001-01.draft.txt"
_seen = []
_held = S.claude_cli.complete


def _streaming(message, system=None, model=None, timeout=900, on_text=None, cwd=None, system_local=None, local=None):
    on_text("Over")
    _seen.append(_draft.read_text("utf-8"))
    on_text("Overfitting is when")
    _seen.append(_draft.read_text("utf-8"))
    on_text("## A heading\nand a line under it")
    _seen.append(_draft.read_bytes())
    return {"text": "Overfitting is when", "model": "local:x", "input_tokens": 1, "cached_tokens": 0,
            "output_tokens": 3, "cost_usd": 0.0}


def _whole(message, system=None, model=None, timeout=900, cwd=None, system_local=None, local=None):
    _seen.append("claude was not offered on_text")
    return {"text": "whole", "model": "haiku", "input_tokens": 1, "cached_tokens": 0,
            "output_tokens": 1, "cost_usd": 0.001}


def _failing(message, system=None, model=None, timeout=900, on_text=None, cwd=None, system_local=None, local=None):
    on_text("half a turn")
    raise S.claude_cli.ClaudeError("the model stopped")


def S_hybrid_later():
    import hybrid
    return hybrid.LATER


print("\n-- crux first: the opening keeps its crux, and every later turn builds on it")
_ctmp = Path(tempfile.mkdtemp())
_cbook = _ctmp / "book.md"
_cbook.write_text('---\nbook: "cbook"\n---\n\n# One\n\ntext\n', encoding="utf-8", newline="")
_calls = []
_crux = {"crux": "A matrix records where the basis vectors land.", "rests_on": [], "needs": [], "picture": "",
         "ladder": [{"layer": "crux", "segments": [1]}]}


def _fake_turn(message, system, model, timeout, draft=None, system_local=None, teach=None, extras=None):
    _calls.append({"message": message, "system": system, "system_local": system_local, "teach": teach, "extras": extras})
    out = {"workflow": "tutor@%s" % teach if teach else None, "role": "tutor", "at": "now", "ms": 1, "text": "turn %d" % len(_calls),
           "model": model, "input_tokens": 0, "cached_tokens": 0, "output_tokens": 0, "cost_usd": 0}
    if teach:
        out["crux"] = _crux
    return out


_was = (S.STATE, S._turn, S.prompt, S.audit)
S.STATE = _ctmp / "state"
S._turn = _fake_turn
S.prompt = lambda book_md, unit, overrides=None, cid=None, hand=None: {
    "lesson": "LESSON", "brief": "BRIEF", "brief_local": "BRIEF_LOCAL",
    "plan": {"title": "T", "knobs": {"questions": "inline"}, "profile": {"confidence": "none"}, "beats": [{"n": 1}]}}
S.audit = lambda *a, **k: {}
try:
    rec = S.start(_cbook, "001-01", model="sonnet", teach="v6")
    check("a sitting opened with --teach runs its opening through that workflow, with what was seen",
          _calls[0]["teach"] == "v6" and "seen" in (_calls[0]["extras"] or {}), _calls[0])
    check("and keeps the crux with the sitting, not on the turn",
          rec.get("teach") == "v6" and rec.get("crux") == _crux and "crux" not in rec["turns"][0], rec)
    rec = S.say(_cbook, "001-01", "It is where i-hat and j-hat go.")
    later = _calls[-1]
    check("a later turn is asked with the rules for going on, both twins",
          later["teach"] is None and later["system"].endswith(S_hybrid_later()) and "LATER" not in later["system"][:5]
          and later["system_local"].startswith("BRIEF_LOCAL"), later["system"][-80:])
    check("and its message carries the crux and its layers", "THE CRUX" in later["message"] and _crux["crux"] in later["message"])
    S.start(_cbook, "001-01", again=True)
    check("a continuation of a crux-first sitting goes on from its layers",
          _calls[-1]["teach"] is None and "THE CRUX" in _calls[-1]["message"], _calls[-1]["message"][-120:])
    # Read straight through, crux first: since 2026-12-02 (unit@v3's way) the unit is taught by a plan
    # of its ideas, planned once when its first sitting starts; the opening teaches its group's first idea.
    S.prompt = lambda book_md, unit, overrides=None, cid=None, hand=None: {
        "lesson": "LESSON", "brief": "BRIEF", "brief_local": "BRIEF_LOCAL",
        "plan": {"title": "T", "knobs": {"questions": "off"}, "profile": {"confidence": "none"}, "beats": [{"n": 1}]}}
    _was_ideas = (S.plan_ideas, S._idea_turn, S.read_plan)
    _planned, _taught = [], []
    S.read_plan = lambda slug, unit: None
    S.plan_ideas = lambda book_md, unit, title, model: _planned.append(unit) or {
        "ideas": [{"title": "A"}, {"title": "B"}, {"title": "C"}], "furniture": [], "groups": [[0, 1], [2]], "sentences": []}
    S._idea_turn = lambda book_md, unit, p, kept, k, system, model, timeout, last_turn: _taught.append(k) or {
        "role": "tutor", "at": "now", "ms": 1, "text": "idea %d" % k, "model": model,
        "input_tokens": 0, "cached_tokens": 0, "output_tokens": 0, "cost_usd": 0}
    import workflow as _wf
    _real_active = _wf.active
    _wf.active = lambda task, mode=None: "v3" if task == "unit" else _real_active(task, mode)
    try:
        n_calls = len(_calls)
        rec = S.start(_cbook, "003-01", model="sonnet", teach="v6")
        check("a crux-first sitting read straight through plans the unit's ideas once, and teaches by them",
              _planned == ["003-01"] and _taught == [0] and rec.get("ideas") == [0, 1], (_planned, _taught, rec.get("ideas")))
        check("and its opening is not the crux-first opening", len(_calls) == n_calls, _calls[n_calls:])
    finally:
        S.plan_ideas, S._idea_turn, S.read_plan = _was_ideas
        _wf.active = _real_active
    # Taught whole (unit@v4, 2026-12-05): one reply cut into turns, no plan; each Next shows the next turn
    # without asking a model, and the coverage check is made on the first Next (the page asks it ahead).
    _was_whole = (S._whole_unit, S._cover_whole, S.plan_ideas)
    _covered = []
    S.plan_ideas = lambda *a, **k: (_ for _ in ()).throw(AssertionError("a whole unit is not planned"))
    S._whole_unit = lambda book_md, unit, p, system, model, timeout: (
        {"role": "tutor", "at": "now", "ms": 1, "text": "part one", "idea": 1, "title": "One", "model": model,
         "input_tokens": 0, "cached_tokens": 0, "output_tokens": 0, "cost_usd": 0.5},
        {"workflow": "unit@v4", "parts": [{"title": "One", "text": "part one"}, {"title": "Two", "text": "part two"}], "covered": False})

    def _fake_cover(book_md, rec, p, system, model, timeout):
        _covered.append(rec["unit"])
        rec["whole"]["parts"].append({"title": "Missed", "text": "what was missed"})
        rec["ideas"].append(2)
        rec["whole"]["covered"] = True
    S._cover_whole = _fake_cover
    try:
        n_calls = len(_calls)
        rec = S.start(_cbook, "004-01", model="sonnet", teach="v6")
        check("a unit taught whole opens on its first part, with every part kept and none planned",
              rec["turns"][0]["text"] == "part one" and rec.get("ideas") == [0, 1] and len(rec["whole"]["parts"]) == 2, rec.get("ideas"))
        r2 = S.say(_cbook, "004-01", "Next.")
        r3 = S.say(_cbook, "004-01", "Next.")
        check("each Next shows the next part without asking a model; the coverage check runs once and adds a part",
              r2["turns"][-1]["text"] == "part two" and r3["turns"][-1]["text"] == "what was missed"
              and _covered == ["004-01"] and len(_calls) == n_calls, (_covered, len(_calls) - n_calls))
        check("its plan is its parts, and it is done when every part is shown",
              S.by_plan(S.read(_cbook, "004-01"))["done"] is True and [i["title"] for i in S.by_plan(r3)["plan"]["ideas"]] == ["One", "Two", "Missed"])
        try:
            S.say(_cbook, "004-01", "Next.")
            check("past its last part, a Next is refused", False)
        except ValueError:
            check("past its last part, a Next is refused", True)
        try:
            S.start(_cbook, "004-01", again=True)
            check("a unit taught whole has no second sitting", False)
        except ValueError:
            check("a unit taught whole has no second sitting", True)
        # The tutor a source's flow chose (2026-12-05): `way` decides, whatever active.json names.
        _wf.active = lambda task, mode=None: "v3" if task == "unit" else _real_active(task, mode)
        _asked_knobs = []
        _real_prompt = S.prompt
        S.prompt = lambda book_md, unit, overrides=None, cid=None, hand=None: (_asked_knobs.append(dict(overrides or {})) or _real_prompt(book_md, unit, overrides, cid, hand))
        try:
            recw = S.start(_cbook, "005-01", {"questions": "inline", "pace": "normal"}, model="sonnet", way="whole")
            check("the flow's one-shot way opens the whole unit, whatever version active.json names",
                  recw["turns"][0]["text"] == "part one" and bool(recw.get("whole")), recw.get("knobs"))
            check("and it is read straight through, whatever the page's knobs said (a reply box once showed)",
                  _asked_knobs and _asked_knobs[-1].get("questions") == "off" and _asked_knobs[-1].get("pace") == "normal", _asked_knobs)
        finally:
            S.prompt = _real_prompt
            _wf.active = _real_active
    finally:
        S._whole_unit, S._cover_whole, S.plan_ideas = _was_whole
    S.prompt = lambda book_md, unit, overrides=None, cid=None, hand=None: {
        "lesson": "LESSON", "brief": "BRIEF", "brief_local": "BRIEF_LOCAL",
        "plan": {"title": "T", "knobs": {"questions": "inline"}, "profile": {"confidence": "none"}, "beats": [{"n": 1}]}}
    plain = S.start(_cbook, "002-01", model="sonnet")
    check("a sitting opened without --teach is taught as before",
          _calls[-1]["teach"] is None and "crux" not in plain and _calls[-1]["message"] == "LESSON")
    # Ending a unit (2026-12-04): the tutor said the unit was done and the box still took replies.
    # Ending is the learner's press, recorded on the sitting; an ended sitting refuses a reply.
    ahead = S.ahead_path("cbook", "002-01")
    ahead.parent.mkdir(parents=True, exist_ok=True)
    ahead.write_text("{}", encoding="utf-8")
    ended = S.end(_cbook, "002-01")
    check("ending a sitting records when, and drops a turn made ahead for it",
          bool(ended.get("ended")) and S.read(_cbook, "002-01").get("ended") == ended["ended"] and not ahead.exists(), ended)
    n_calls = len(_calls)
    try:
        S.say(_cbook, "002-01", "one more thing")
        refused = False
    except ValueError:
        refused = True
    check("an ended sitting refuses a reply, and asks no model", refused and len(_calls) == n_calls)
    again = S.end(_cbook, "002-01")
    check("ending it twice keeps the first time", again["ended"] == ended["ended"])
    S.end(_cbook, "002-01", reopen=True)
    check("reopened, it takes a reply again", "ended" not in S.read(_cbook, "002-01")
          and S.say(_cbook, "002-01", "one more thing")["turns"][-1]["role"] == "tutor")
finally:
    S.STATE, S._turn, S.prompt, S.audit = _was
    shutil.rmtree(_ctmp, ignore_errors=True)

try:
    S.claude_cli.complete = _streaming
    _t = S._turn("lesson", "brief", "local", 60, _draft)
    check("a local model's turn is written to the draft as it grows",
          _seen[:2] == ["Over", "Overfitting is when"], _seen)
    check("and its line breaks are written as they are, so the page reads a heading as one",
          _seen[2] == "## A heading\nand a line under it".encode("utf-8"), _seen[2:])
    check("and the draft is gone once the turn is done", not _draft.exists())
    check("the turn itself is kept as usual", _t["text"] == "Overfitting is when" and _t["output_tokens"] == 3, _t)

    _seen.clear()
    S.claude_cli.complete = _whole
    S._turn("lesson", "brief", "haiku", 60, _draft)
    check("Claude's turn writes no draft, since it arrives whole",
          _seen == ["claude was not offered on_text"] and not _draft.exists(), _seen)

    S.claude_cli.complete = _failing
    try:
        S._turn("lesson", "brief", "local", 60, _draft)
        check("a turn that fails still raises", False)
    except S.claude_cli.ClaudeError:
        check("a turn that fails still raises", True)
    check("and leaves no draft behind", not _draft.exists())
    check("a draft is not counted as a sitting", _draft.suffix == ".txt")
finally:
    S.claude_cli.complete = _held

# Segmenting is a block a flow may leave out (2026-12-05): a unit not segmented is one segment, the whole unit.
import teach as _T  # noqa: E402
with tempfile.TemporaryDirectory() as _d:
    _b = Path(_d) / "book.md"
    _b.write_text('---\nbook: "x"\n---\n\n# One\n\nA first sentence. A second one.\n\nThird here.\n', encoding="utf-8")
    _was_state = _T.STATE
    _T.STATE = Path(_d) / "state"
    try:
        _segs = _T.load_segments(_b, {"id": "001-01", "start_line": 5, "end_line": 9})
    finally:
        _T.STATE = _was_state
    check("a unit not segmented is taught as one segment, the whole unit",
          len(_segs) == 1 and _segs[0]["last_sentence"] == 3 and "Third here." in _segs[0]["text"], _segs)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
