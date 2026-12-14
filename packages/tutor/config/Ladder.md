---
type: meta
tags: [system/config]
component: ladder
---

# Ladder — the difficulty scale

**What this controls:** the seven cognitive levels every question and beat is measured against: the difficulty axis.

**This is a constant.** It does not change per book, per topic or per session. Changing it is a real decision — every recorded ability band in every `_Book.md` is expressed in these numbers, so a change silently reinterprets all existing state.

---

## The contract

```yaml
version: 1

rungs:
  - n: 1
    name: Vocabulary
    can: Recognise the terms and tell them apart from terms of other subjects
    shape: Which of these is a term from TOPIC?
  - n: 2
    name: Definitions
    can: State what a term means, precisely enough to be checkable
    shape: Which statement correctly completes the definition of TERM?
  - n: 3
    name: Canonical examples
    can: Identify standard instances, and reject things that look like instances but are not
    shape: Which of these is or is not an example of CONCEPT?
  - n: 4
    name: Mechanics
    can: Apply a definition or procedure to a specific case they are handed
    shape: Given CASE, what is the result of applying DEFINITION?
  - n: 5
    name: Relations
    can: Connect two concepts - compare, contrast, or state how one constrains the other
    shape: What is the relationship between A and B?
  - n: 6
    name: Justification
    can: Derive or prove a claim using the subject's own rules
    shape: Which step justifies CLAIM?
  - n: 7
    name: Transfer
    can: Recognise and apply the idea in a domain where it was not introduced
    shape: In UNRELATED DOMAIN, which situation is an instance of CONCEPT?

question_rules:
  - id: rung-not-syllabus
    rule: >
      A question must be answerable at its rung and not at the rung below.
      It may only rely on content the learner has already used, or on the
      subject's unavoidable core vocabulary. Never build a high-rung question
      around a named construction they have not met - that measures coverage,
      not cognitive level, and reads a vocabulary gap as a reasoning ceiling.
    test: >
      If the learner has never heard this term, can they still reason their
      way to the answer? If no, rebuild the question.
  - id: plausible-distractors
    rule: >
      All options plausible to someone who does not know. Distractors encode
      real misconceptions at that rung, not noise. No joke options, no
      giveaway lengths, no "all of the above".
  - id: no-difficulty-signalling
    rule: Never say a question is advanced, tricky, or a stretch.
  - id: standalone
    rule: Never reference an earlier question. Each stands alone.
  - id: vary-position
    rule: Never put the correct option in a fixed slot.

unfamiliar_term_escape:
  line: >
    If a term here is unfamiliar, pick Other and say which one - that is more
    useful than guessing.
  # The same escape, for a channel whose free_text is native. The wording
  # above names the terminal channel's Other option; sent into a text box it
  # tells the learner to click something that is not there, and a learner who
  # follows it reports nothing - so the coverage gap this escape exists to
  # collect is exactly what gets lost. Channels, not taste: the stage picks
  # by free_text, it is not a second phrasing to choose between.
  free_text_line: >
    If a term here is unfamiliar, say which one instead of answering - that is
    more useful than guessing.
  append_to: every probe and checkpoint question
  scoring: >
    Counts as incorrect for any search, because they could not answer. But it
    is recorded as a `gap` rather than a miss, because it means something
    different - a coverage hole, not a reasoning ceiling. A learner who names
    the term they have not met has given strictly more information than one
    who guessed wrong.

```

---

## Changing this safely

| What you want | Edit here | Cost |
|---|---|---|
| Reword what a rung means | `can:` / `shape:` | Free |
| Add or tighten a question rule | `question_rules:` | Free |
| Change the unfamiliar-term wording | `unfamiliar_term_escape.line`, and `free_text_line` beside it | Free — change both, or the wording differs by channel for no reason |
| **Add or remove a rung** | `rungs:` | **Expensive** — every `floor`/`ceiling` in every `_Book.md` is a number on this scale and would need remapping by hand |

