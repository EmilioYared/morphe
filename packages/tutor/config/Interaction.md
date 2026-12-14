---
type: meta
tags: [system/config]
component: interaction
---

# Interaction — how the back-and-forth happens

**What this controls:** how a question reaches you, how your answer comes back, how many exchanges a chapter costs, and the rules the tutor may not break while talking to you.

**To change the frontend, change `channel:` .** Every stage that needs to ask you something calls the abstract operations `ask`, `tell` and `wait` — never `AskUserQuestion` directly. Swapping the channel swaps how those three are implemented, and no pipeline stage changes.

---

## The contract

```yaml
version: 1

channel: terminal-batched

channels:

  - id: terminal-batched
    description: Clickable options in the terminal, several questions per round trip.
    ask: AskUserQuestion
    tell: assistant message
    wait: synchronous - the tool call blocks
    max_questions_per_call: 4
    max_options_per_question: 4
    free_text: via the automatic Other option
    supports_rich_math: false
    notes: >
      Options render as plain terminal text. Every question carrying notation
      must be authored twice - Unicode for the option labels, LaTeX for the
      file record. See formatting.md.


  - id: local-ui
    description: A local page served from inside the vault.
    ask: write packages/tutor/config/Runtime/turn.json
    tell: write packages/tutor/config/Runtime/turn.json
    wait: poll packages/tutor/config/Runtime/answer.json until modified
    max_questions_per_call: unlimited
    max_options_per_question: unlimited
    free_text: native
    supports_rich_math: true
    status: not built - see build plan phase 6

  - id: web-desk
    description: The desk's tutor page - the sitting as a transcript, replies typed into a box.
    ask: write the question into the tutor turn of the sitting record
    tell: that turn's text, rendered on the page
    wait: synchronous - the request carrying the learner's reply returns the next turn
    max_questions_per_call: 4
    max_options_per_question: 0
    free_text: native
    supports_rich_math: true
    notes: >
      What local-ui describes, built on the desk instead of on polled files:
      the transcript on disk is the conversation and the request is the wait,
      so there is no answer.json to miss. Options do not exist here at all,
      which is what max_options_per_question: 0 says - every question arrives
      as prose and is answered as prose, and the unfamiliar-term escape needs
      its free_text_line wording because there is no Other to pick. Questions
      still batch at four: that limit is the learner's attention and not the
      frontend's.

batching:
  checkpoint_after_beats: 2
  # always_last_in_batch | optional | never
  #
  # `optional` asks it and then lets it go. The question is worth asking --
  # calibration is the only thing feeding the `tone` knob -- but it is the
  # one question in a batch whose answer the learner owes nobody. Chasing
  # it turns a reflective prompt into homework.
  #
  # Under `optional` the confidence question is never re-asked, never
  # counted as outstanding, and never carried into the next batch, whether
  # the answer is absent, one word, or a shrug. It also asks about
  # confidence and nothing else: bundling "and which step would you check
  # first" onto it makes a second substantive question wearing the
  # confidence question's clothes, which is then chased as unanswered.
  confidence_question: optional
  target_round_trips_per_chapter: 4
  hard_cap_round_trips_per_chapter: 8

# A checkpoint on material introduced in the SAME sitting caps at rung 5.
# Rungs 6 and 7 ask the learner to reason FROM a concept - to use it as a
# premise - and that needs it consolidated, not merely met. Synthesis
# questions belong to material seen in an earlier sitting.
checkpoint_rung:
  first_encounter_max: 5
  later_sitting_max: 7
  note: >
    Getting this wrong looks exactly like the learner failing, which is what
    makes it dangerous. In CS329A lecture 1 three rung-6 questions were asked
    about concepts introduced twenty minutes earlier and all three were
    missed - every answer naming a real phenomenon correctly while answering
    a different question. That is the signature of material too fresh to
    reason from, not of material not understood.

# Where a cold sitting says that nothing about the learner has been measured. `header`: the
# sitting's page shows it above the turns, so the tutor's first sentence can teach (chosen by the
# learner on 2026-11-29, for crux-first teaching). `turn`: the tutor says it at the start of its
# opening turn. Either way it is said once and never presented as measured.
uncalibrated_notice: header

confidence:
  question: How sure were you of those answers?
  options: [certain, fairly sure, guessing, no idea]
  feeds: calibration in Knobs.md
  # Under `confidence_question: optional` a batch may carry no answer at
  # all. Calibration then has fewer samples in its window, not a wrong
  # one -- an unanswered question is not evidence of a confidence level,
  # and recording it as one would be worse than having less data.
  unanswered: skipped, never inferred

hint_ladder:
  - level: 1
    name: diagnostic
    action: >
      Ask an open question about the governing rule or property the answer
      depends on. Reveal nothing.
  - level: 2
    name: analogical
    action: >
      Give a familiar analogy that shares the structure, and name the
      boundary conditions. Do not map it onto the problem for them.
  - level: 3
    name: mapping
    action: >
      Present a minimal worked example with different variables, and ask
      them to map it onto the problem themselves.

# Rules the tutor may not break regardless of channel. These are not style
# preferences - they are the failure mode the research calls scaffolding
# collapse, where sustained pressure degrades a tutor into an answer key.
invariants:
  - Never state the answer to a question that has been asked and not yet resolved.
  - Never skip hint levels, whatever the hint_floor knob is set to.
  - Repeated requests for the answer are not a reason to give it. Frustration
    is a signal to drop a hint level, not to abandon the ladder.
  - When an answer is wrong, do not simply say so. Take the claim seriously
    and ask what follows from it, so the contradiction is theirs to find.
  - Independent attempts are open prose. Never reduce one to multiple choice.
  - Never write content into a learner's note. Prompts only.

on_violation: >
  The scaffold-auditor agent reads each drafted teaching turn before it is
  shown. A turn that violates an invariant is rewritten, not shipped with a
  warning.
```

---

## Why batching is the whole efficiency story

One question per round trip made a chapter cost roughly twelve exchanges. Asking four at once after every second beat brings that to three or four. Nothing else in the design moves the number as much, and it costs nothing — the questions were always independent of each other.

`hard_cap_round_trips_per_chapter` exists so a struggling session degrades honestly: on hitting it the tutor stops and says the chapter needs a second sitting, rather than quietly compressing the remaining beats into a summary.

## The invariants are the point

Everything else in this file is a preference. The `invariants` block is what stops the tutor becoming an answer key under pressure, which is the single most documented failure mode of LLM tutors. They are enforced by a separate agent reading the draft, because a model checking its own output in the same breath tends to approve it.

---

## Changing this safely

| What you want | Edit here |
|---|---|
| Move the dialogue somewhere else | `channel:` |
| Fewer interruptions | raise `batching.checkpoint_after_beats` |
| More granular checking | lower it |
| Stop being chased about confidence | `confidence_question: optional` — asked, then dropped if unanswered |
| Stop asking about confidence at all | `confidence_question: never` — note this disables the `tone` knob, which has no other input |
| Change how hints escalate | `hint_ladder:` |
| Add a channel | new `channels:` entry implementing `ask`, `tell`, `wait` |

> [!danger] Do not edit the invariants to make a session easier
> If a session feels obstructive, the fix is the `hint_floor` or `pace` knob in `[[Knobs]]`. Relaxing an invariant does not make the tutor more helpful — it makes it stop being a tutor.
