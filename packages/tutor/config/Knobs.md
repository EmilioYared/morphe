---
type: meta
tags: [system/config]
component: knobs
---

# Knobs — how the tutor adapts to you

**What this controls:** every dial the tutor is allowed to turn, what each one does, what moves it, and when it is allowed to move.

**To change how the tutor adapts, edit the block below and nothing else.** Adding a knob, changing a trigger, or freezing a knob at a fixed value are all one-line edits here.

> [!important] The three questions a knob must answer
> A knob is only well-defined if it says **what it changes**, **what moves it**, and **when it is allowed to move**. A knob missing any of the three is a knob that drifts unpredictably. The `effect`, `triggers` and `evaluated_at` keys are all required.

---

## The contract

```yaml
version: 1

# When knob triggers are evaluated. Knobs never change at any other moment -
# no mid-explanation adjustments, so a session stays reproducible.
evaluation_points:
  - after_checkpoint_batch
  - after_assess
  - session_start

knobs:

  - id: pace
    values: [slow, normal, fast]
    default: normal
    effect: >
      How much is delivered at once. Bounds THREE things, not one - bounding
      only the beat count is how a session gets slower and denser at the same
      time, which is not slowing down.
        beats per sitting:  slow 2,  normal 3-4, fast 5-6
        concepts per beat:  slow 3,  normal 5,   fast 8
        recap of a below-band beat: slow full, normal one line, fast omitted
      A beat carrying more concepts than the bound is SPLIT, not delivered.
      Splitting is always available; the bound is not negotiable against a
      wish to finish the chapter in one sitting.
      The web tutor reads only the first of these: one beat is one segment,
      so it teaches 2, 4 or 6 segments a sitting.
    learned_from: >
      CS329A lecture 1, 2026-09-19. pace was at slow and two beats were
      taught - but one carried seven concepts including two at meta, and the
      checkpoint scored 0 of 3. The letter of the knob was honoured and its
      intent broken, because at the time it only bounded the count.
    evaluated_at: [after_checkpoint_batch, after_assess]
    triggers:
      - when: checkpoint batch fully correct AND confidence was high
        change: up one
      - when: two or more checkpoint failures within one chapter
        change: down one

  - id: hint_floor
    values: [1, 2, 3]
    default: 1
    effect: >
      Which rung of the hint ladder the tutor starts at when you ask for help.
      1 = diagnostic question first. 2 = skip to analogy. 3 = skip to a worked
      example with different variables. Never reveals the answer at any value.
    evaluated_at: [after_checkpoint_batch]
    triggers:
      - when: you reached level 3 on two consecutive hints
        change: up one
      - when: you solved unaided after a level 1 hint
        change: down one

  - id: tone
    values: [probing, neutral, supportive]
    default: neutral
    effect: >
      probing = boundary-testing questions that expose the gap between what
      you said and what follows from it. supportive = validates correct steps
      explicitly before moving on. neutral = neither.
    evaluated_at: [after_checkpoint_batch, after_assess]
    triggers:
      - when: calibration bias is over
        change: set probing
      - when: calibration bias is under
        change: set supportive
      - when: calibration bias is calibrated
        change: set neutral

  - id: verification
    values: ["off", flagged_only, all_claims]
    default: flagged_only
    effect: >
      How much of a drafted explanation goes to the verifier subagent before
      you see it. flagged_only sends numbers, dates, named people, named
      theorems and causal claims. all_claims is slow and rarely worth it.
    evaluated_at: [session_start]
    triggers: []

  - id: questions
    values: [inline, on_request, "off"]
    default: inline
    effect: >
      Who asks the questions. Read by the sitting's brief (`teach.py`).
        inline     - the tutor checks: checkpoints at the end of each segment
                     and the independent attempt. The learner answers as
                     they go.
        on_request - the learner asks. The tutor explains one segment a turn,
                     in full, then asks only whether anything in it is
                     unclear. A question is answered about that segment; a
                     "next" moves to the next one. No checkpoint, attempt,
                     prediction or confidence question is asked.
        off        - no questions either way. One segment a turn, explained,
                     and the learner's next message moves on. Pure reading.
      (A `deferred` value, queueing the questions to answer later, was
      described here once and never built; it is not offered.)
    evaluated_at: [session_start]
    triggers: []
    cost: >
      Under `on_request` and `off` nothing is measured: no answer is scored,
      so no band moves and pacing has no signal to adapt to. The learner's
      own questions show where they were lost, and that is all. Use them for
      reading, or for material the learner would rather question than be
      questioned on.

  - id: test_format
    values: [multiple_choice, prose, mixed]
    default: multiple_choice
    effect: >
      How the end-of-lesson test asks. Hardness is NOT governed here - it is
      a fixed standard in 6-assess.md and applies to every format.
        multiple_choice - four options, no giveaways. Fast to answer and to
                          grade, and a hard one still requires composing two
                          facts rather than recalling one.
        prose           - open written answers. Production evidence, the
                          strongest the system can collect.
        mixed           - prose for the layers with no measured band, multiple
                          choice for the rest.
    evaluated_at: [session_start]
    triggers: []
    cost: >
      Multiple choice is recognition, not production, so it cannot establish
      ability as firmly as writing can. A HARD multiple-choice test sits
      between the two and is recorded as its own evidence class, `applied
      recognition` - see 6-assess.md. It can set a floor, but `locate` must
      weight it below anything written.

  - id: source_trust
    values: [strict, normal, lenient]
    default: normal
    effect: >
      How the tutor treats a chapter whose parse quality flags are bad.
      strict = refuse to teach a flagged section and say why. normal = teach
      it but mark the claim as source-uncertain. lenient = ignore the flags.
    evaluated_at: [session_start]
    triggers: []

  - id: explanation_mode
    values: [direct, socratic, laddered, analogy_first]
    default: direct
    effect: >
      How a beat is delivered. Changes the ORDER and FORM of the
      explanation, never what is taught - the concepts in the beat and
      their rungs are set by the map, and this knob does not add, drop or
      reorder them.
        direct        - worked example, guided practice, independent
                        attempt. The original, and still the default.
        socratic      - reach the idea by questions. Ask what the learner
                        expects, let them predict, then show the result.
                        State a conclusion ONLY after they have attempted
                        it or asked to be told. Three unproductive
                        exchanges on one point ends the questioning and the
                        tutor explains - Socratic is a route to the idea,
                        not a refusal to give it.
        laddered      - the same idea three times at increasing depth:
                        plain language with no notation, then the
                        subject's normal register, then the formal
                        statement with the notation the book uses. Each
                        level is complete on its own, not a fragment.
        analogy_first - open with an analogy and a real-life example, then
                        the formal statement, then say where the analogy
                        BREAKS. An analogy whose limits are unstated is a
                        misconception with a head start.
      Every mode still ends with the beat's independent attempt in open
      prose, and still obeys `pace`.
    evaluated_at: [session_start]
    triggers: []

  - id: practice_mode
    values: [checkpoints, tiered, blooms, recall_then_compare, key_terms]
    default: checkpoints
    effect: >
      What practice is set after a batch of beats. All five produce
      evidence; they differ in what KIND, which is why the choice is the
      learner's rather than the tutor's.
        checkpoints        - the batched checkpoint from Interaction.md.
                             The original, and still the default.
        tiered             - three sets, at rungs 1-3, 4-5 and 6-7. The
                             learner picks where to start and may climb.
                             Starting at the top and succeeding records
                             evidence for the rungs below it; starting at
                             the bottom and failing does not record
                             anything about the rungs above.
        blooms             - one task per rung of the Ladder, 1 through 7,
                             capped by `checkpoint_rung.first_encounter_max`
                             for material introduced this sitting. The
                             Ladder IS the taxonomy here - do not import a
                             second six-level scale beside the seven-rung
                             one, because two scales means every recorded
                             band becomes ambiguous.
        recall_then_compare- the learner writes what they remember FIRST,
                             with the lesson closed. The tutor then diffs
                             it against the chapter and names what is
                             missing, what is wrong, and what is right but
                             imprecise. The order is the whole point: a
                             summary written with the text open measures
                             transcription.
        key_terms          - the tutor lists the chapter's key terms,
                             unsorted and uncategorised, and the LEARNER
                             groups them and names the groups. The tutor
                             then compares the grouping against the map's
                             `depends_on` edges. Handing over ready-made
                             categories is the version of this that teaches
                             nothing.
      Whatever the mode, a result is recorded as a `CheckpointResult` and
      scores the same way, so bands and triggers are unaffected by the
      choice.
    evaluated_at: [session_start]
    triggers: []

# Calibration feeds the tone knob. Confidence is captured as the final
# question of every checkpoint batch - see Interaction.md.
calibration:
  states: [over, calibrated, under]
  rule: >
    Compare stated confidence against checkpoint result across the last
    `window` batches. Confident and wrong pushes toward over. Unconfident
    and right pushes toward under. Needs `min_samples` before it reports
    anything other than calibrated.
  window: 4
  min_samples: 2
```

---

## Where the knob values are stored

The contract above defines the knobs. The **current value** of each lives in the `knobs` object of a book's `_Book.md` state block, so two books can run at different settings — fast and lenient through a familiar book, slow and strict through a hard one.

A knob added here with no entry in an existing `_Book.md` takes its `default` on next run. A knob removed here is ignored if a stale value lingers in state. So you can add and remove knobs without migrating any book.

## Freezing a knob

Set `triggers: []` and the knob holds its value forever, changeable only by editing `_Book.md` by hand. `verification` and `source_trust` ship frozen this way — they are preferences, not adaptations.

---

## Changing this safely

| What you want | Edit here |
|---|---|
| Turn off an adaptation | that knob's `triggers: []` |
| Make the tutor react faster | add a trigger, or widen one's `when` |
| Make the tutor react slower | raise `calibration.window`, or require more failures in a `when` |
| Pin a knob for one book only | leave this file alone; edit `knobs` in that `_Book.md` |
| Add a new dial | new block with all of `values`, `default`, `effect`, `evaluated_at`, `triggers`; then reference it in the pipeline stage that should read it |
| Change when knobs may move | `evaluation_points`, and the `evaluated_at` of each knob |

> [!warning] A knob nothing reads does nothing
> Adding a knob here makes it *exist and adapt*, but some pipeline stage has to actually consult it. `pace` is read by `teach.py`, `explanation_mode` by the sitting's brief, and so on. A new knob needs a line in whichever stage it governs (`validate.py` fails until one does), or it will sit there changing value and affecting nothing.
