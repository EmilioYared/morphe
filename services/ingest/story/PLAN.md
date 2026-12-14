# Stories: explaining a unit the way the best explainers do

A new way to be taught a unit, beside the tutor and touching nothing of it: the unit told as a
story in scenes, each a picture that changes while a few sentences are said, after Grant Sanderson
(3Blue1Brown), Steve Brunton and Zachary Huang.

## Why the tutor is good but not great

Asked to compare, a person understood Physics-Informed Neural Networks faster from Steve Brunton's
lecture than from the tutor on the same paper. Read against the tutor's own brief (`teach.py`),
the reasons are structural, not the model's:

| The tutor | The explainers |
|---|---|
| Teaches the author's text in the author's order: a segment is "a contiguous stretch of the author's own text, in the author's order", taught "one at a time and in order". A paper's order (abstract, prior work, setup, method, experiments) is written to convince referees. | Start from the problem and why anyone would want it solved, then build one picture everything hangs on. |
| "Teach what is in them. Do not reach for material outside the unit." | Lean on what the learner already knows, and on analogy, saying which is which. |
| Its honesty is spoken: under `source_trust: normal` a doubtful passage is "taught and marked uncertain", and the learner hears "that is the author's wording and I have not checked it". | Check before speaking; a doubt is a quiet mark, not a sentence in the middle of an explanation. |
| A transcript of prose, with the book's figures as still images. | A picture that changes while the voice talks: concrete first, abstraction after, beauty shown, the learner asked to predict before being told. |
| No arc: each segment explained, nothing tying them together. | One question with stakes, an attempt that fails, the insight, the mechanism, the payoff. |

## What a story is

`story.py` reads a converted unit (the same text Partition cut and the tutor reads) and writes
`packages/tutor/state/<source>/story/<unit>.json`, once, for any sitting to use:

1. **Ideas, not segments.** What the unit teaches as ideas: each the question it answers, the
   sentences it rests on (anywhere in the unit, not one contiguous stretch), the ideas it depends
   on, and the confusion a newcomer is likely to have. Every quoted sentence is found in the unit by
   code (`common.locate`); an idea none of whose sentences can be found is marked, not spoken about.
2. **An arc.** Scenes in an order made for understanding, not the author's: a **hook** (a concrete
   puzzle with stakes), the **naive attempt** and why it fails, the **insight**, the **mechanism**
   built on real numbers, the **payoff**, a **recap**. What comes from outside the unit (what a
   gradient is, an analogy) is allowed and flagged as background.
3. **Scenes.** Each a few short spoken sentences and one visual that changes with them:
   - `equation`: a formula that becomes the next, step by step;
   - `diagram`: boxes and arrows that appear as they are named;
   - `plot`, `grid`, `net`: the tutor's live figures, with sliders, checked the same way;
   - `figure`: the book's own figure, by its number;
   - `numbers`: a small table of real values;
   - `statement`: one sentence held large.

   A scene may pause to ask the learner to predict, before showing the answer.

Code checks every scene before it is kept: each visual well formed (a plot's expressions only in
the arithmetic the live figures allow, a diagram's arrows between its own boxes, a figure one the
unit has), each idea a scene names one the story has.

## How it is watched

A **Story** screen in frontend J (`/s/<source>/story?unit=`): the scenes along the top like fibres,
the visual large, the sentences beside it advancing one at a time (→, space), the picture following
them; predict-then-reveal; the browser's own voice reading it aloud on request (free, local); the
assistant one key away to ask about whatever is on screen. Scenes morph into each other.

## Later

- Narration with a better voice (a local text-to-speech model).
- Export a story as a video through Manim, from the same scenes, with a render-review-repair loop
  (the idea of manim-ai-agent) to keep frames uncluttered.
- Stories that span units, for a topic taught across chapters.
- A sandbox set and a local-model workflow for the storyboard, as for every model task.

## How we know it is better

Start where the tutor lost: PINN, unit 001-01. Watch its story beside the tutor's sitting and
Steve Brunton's lecture; the learner judges, and the cards made afterwards show what stayed.
