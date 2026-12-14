# Around the sources

## Today

The day's list: what you mean to get done, and what you did. A task has a size, small, medium or big,
and is worth that many points. Finishing one plants a pattern in the day's field below the list, a
still block, a blinker or a glider, and Conway's game of life runs from there, so a full day is a busy
one. Days in a row with something finished make the streak; the last twelve weeks are drawn as
pixels. Unfinished tasks carry over with the day they came from.

## The Roadmap

Where this is going: the learner's goal, five objectives, and tracks of phases on a timeline of
months. Each phase lists its resources, marked when the library already holds them, and the
milestones that check it, ticked as they are reached. The roadmap is also how the system judges
itself: a change is better if it moves these milestones sooner or deeper.

## Talk to Morphe

One face for the assistants, in the corner of every page.

- **On a lesson** it is the lesson assistant: questions about this lesson, answered from Wikipedia
  or the Python documentation with quotes it found, never from memory.
- **Everywhere else** it is the Librarian: it answers from a brief of your shelf (each source and
  how far it has gone, today's list, what was kept), the system's own map, and the kept nodes a
  question is about. It answers how the system works from that map alone, and may offer buttons to
  open a place in the app. It does not teach; that is the tutor's job.

## Settings and Control Panel

A sitting's own **Settings and tools** (under the tutor's turns) holds the tutor's knobs for that
sitting: pace, tone, how it questions you, whether it asks at all; their defaults live in
`packages/tutor/config/`. **Settings**, at the foot of the left rail, is Control Panel: the face for
each job (reading, code, maths, the chrome, a book's own text), the colours, and the model the
Librarian answers with. Fonts are packaged with the app, never fetched.

## The models

Every task asks its model through one function, and a model named `local` runs on this machine
through Ollama. **The local model is the default everywhere**, free and private; every menu also
offers Claude (Haiku, Sonnet, Opus) for the runs where a stronger model is worth paying for.
`packages/tutor/config/Models.md` names the standing defaults: the tutor's model, the graph agent's,
the embedding model for search by meaning.

**Every task has two prompts**, Claude's and the local model's, because a small model needs a
different prompt to do the same job, and tuning one must not move the other. A test fails any model
call that does not pass both.

**A task the local model does is a workflow**, named and versioned (`segment@v1`, `graphqa@v4`):
its steps, ask, parse, check, ask again, each recorded in a trace. `workflows/active.json` names the
version in use. A new version is measured in the Sandbox before it is put in use, and a version in
use is never edited.
