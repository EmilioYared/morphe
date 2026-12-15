<!-- Built by apps/web/scripts/manual.ts from docs/manual/ and src/lib/architecture.ts. Edit those, then run `npm run manual`. -->

# MORPHE: the manual

Everything about the system and how to use it: first what it is and how to use it, then a
reference to every stage and part, generated from the system's own map of itself.

# What MORPHE is

MORPHE is a learning system you run on your own computer. You give it what you want to learn from:
books, papers, lecture courses, video playlists, code repositories. It reads each one, cuts it into
units you can learn in a sitting, and teaches you each unit with a tutor. What you learn is kept,
stated exactly as mathematics where that is possible, checked by a proof assistant, and joined into
one knowledge graph that grows with everything you study. It then brings what you learned back
before you forget it.

Behind the app you study in stands the machine that makes it. Its code and its prompts are open to
read and change from inside the app, and an agent can change them for you when you say what should
be different. Every change is measured before you decide to keep it. The system improves itself,
and you decide every step.

## The three ideas it rests on

**Everything kept quotes its source.** A segment of a lesson is an exact slice of the book. A node
of what was taught carries the tutor's own words and the book's own sentence, both found again in
the text by code, never trusted from a model. A quote that cannot be found is dropped and recorded.

**A model proposes, code and proof decide.** Models write: they cut units, plan ideas, teach, state
mathematics, draft proofs, propose correspondences. But what stays is decided by code that checks
the answer, by Lean or Agda that checks a proof, or by you. Every link in the knowledge graph says
how sure it is: proved, checked, located or proposed.

**Measured before it changes.** A task the local model does runs as a versioned workflow. A new
version is tried in the Sandbox over frozen pieces with answer keys, and is put in use only when it
scores better. A version in use is never edited. A change to the system is tried in a copy of its
own and kept only when you accept it.

## Who it is for

It was built for one learner working toward becoming an applied research scientist, studying
mathematics, machine learning and the systems around them, and it is shaped by that: the Roadmap is
that learner's plan, and the system measures itself by whether that plan moves faster. Anyone who
learns from long, hard material can use it the same way.

## How this manual is made

This manual is two things joined. The chapters before the reference are written by hand: what the
system is and how to use it. The reference at the end is generated from the system's own map of
itself (`apps/web/src/lib/architecture.ts`), the same map the How it works tab draws and the
Librarian answers from, so it describes every stage as the code describes it. The last chapter says
how to keep both up to date.

# Getting started

## Running it

MORPHE is a Next.js web app with a Python pipeline behind it. Everything runs on this machine on a
local model; only converting PDFs and recordings reaches out, to Kaggle's free GPUs.

Install Node 20+, Python 3.11+ and [Ollama](https://ollama.com/download), then run `./setup.ps1`
(Windows) or `./setup.sh` (macOS, Linux) once, from the repository's folder. Start the app from
`apps/web`, never from anywhere else: it finds its data two folders up.

```bash
cd apps/web
npm run app     # the production build on http://localhost:3140
npm run dev     # the development server on http://localhost:3141, compiled as you go
```

The first time, it opens on **Setup**: choose a size of Qwen 3.5 to download, and sign in to Kaggle
in the browser. Claude Code is optional; without it, the stages written for Claude run on Qwen.
Setup stays reachable from Settings.

`KE_ROOT` points the app at another checkout's data, `KE_LIBRARY` and `KE_TODAY` at other folders.

## The screen

The room is the app you study in. Along the left are its areas, like a binder's tabs:

- **Sources**: everything you are learning from, with today's list and the cards due beside them.
- **Today**: the day's list of things to get done.
- **Cards**: what you were taught, brought back before you forget it.
- **Diagrams**: what you kept, as mathematics, as a graph, and in 3D; and a box to ask what you
  were taught.
- **Roadmap**: where all of this is going.
- **Discover**: what else a structure is, decided by Lean.

At the foot of the left rail: **ctrl k find**, **Settings**, **Hide** (folds the areas away for
more room), **Machine** (opens the machine around the room), **Light** or **Night** (the paper or
the dark sheet), and **Inspect** (point at anything to see what made it).

**Talk to Morphe** is always at the corner: on a lesson it is the lesson assistant, answering
questions about that lesson; everywhere else it is the Librarian, answering about your shelf and
how the system works.

## Your first source

1. Open **Sources** and press **Add a source**. A source can be a book (a PDF), a hybrid
   (Markdown files, PDFs and folders of them, in the order you give), a YouTube playlist or a code
   repository.
2. The source opens as a room of its own, its stages along the top as channels. Run them in order;
   each says what it costs before you press it. For a book: Convert (the PDF becomes text, on
   Kaggle), Clean (furniture the pages repeat is hidden), Partition (units of a sitting's length),
   Ideas (each unit cut into segments, or planned into its ideas), Story (the unit told first, as
   a narrated animation), Tutor (the sittings), Diagram (what you kept), Correspondences.
3. Open the **Tutor** channel on a unit and start a sitting.
4. At the end of a sitting, press **Keep what was taught**: each piece of mathematics the tutor
   taught becomes a node, stated, given its form and checked. It appears in Diagrams and as a card.

## Keys

Everything a click does has a key.

| Key | Does |
|---|---|
| `Ctrl+K` or `/` | the finder: a place, this source's channels, or an action, found by a few letters |
| `f` | straight into the find box for sources |
| `g` then a letter | go to a place |
| `?` | every key |
| `1` to `9` | the numbered channels along the top; on a source, its own stages (Shift with a digit for the top channels) |
| `Esc` | closes the topmost thing, one press at a time |
| `[` | hide or show the areas |
| `` ` `` | open or close the machine |
| `Alt+I` | Inspect |
| `Alt+1` to `Alt+5` | the machine's groups: the room, Changes, Measure, System, Files |

# From a source to a lesson

A source goes through a pipeline: a row of stages, each reading what the one before it wrote. Every
stage is a script in `services/ingest/pipeline/` that can also be run by hand, and every stage's
output is a file you can open. The pipeline differs by kind of source at the start and is the same
from Partition on.

## Getting the text

**A book (a PDF).** A PDF is pictures of pages. *Bound* finds where each chapter starts
from the PDF's outline or its printed table of contents (seconds, free: run it first, it is the
stage that fails). *Split* cuts the PDF into batches of pages. *Convert* turns the pages into text on
Kaggle's free GPU with MinerU (hours for a book; it cannot be stopped once started). *Assemble*
stitches the batches into one `book.md` with a page index, so every line knows its page. The reader
shows the scan beside the text, page for page.

**A hybrid.** Anything in any order: Markdown files, PDFs, and folders of both. Add them one after
another (typed paths, chosen files, a chosen folder, or files dropped); a folder stands for its own
Markdown and PDFs, by name, numbers read as numbers. Every file is a chapter, and the list is the
order: drag an entry or move it with its arrows, and rename it. Markdown is read at once, every
picture it shows copied beside its chapter (one that is not on this machine becomes a note saying
so). PDFs are converted on Kaggle in one job, as a book's pages are. Then everything is stitched,
in your order, into one `book.md`. A hybrid of Markdown alone needs no Kaggle and is ready as soon
as it is made. It replaced the paper, the course of several PDFs and the document.

**A playlist.** Each video's audio is transcribed on Kaggle (with the slides, when there are any),
and the transcripts are stitched into one text, a lecture a chapter.

**A code repository.** It is never converted. *Graph* reads which file and function uses which
(Python through its parser, JavaScript and TypeScript through patterns), and *Plan* has a model
choose where to start and the units in order, every file placed or skipped with a reason. The plan
writes a `book.md` and a partition so every later stage works unchanged.

**A document** (made before hybrid). Markdown or plain text, given as it is: notes, or this
manual. Nothing to convert; its headings are its chapters, and its room opens at Partition. In the
machine's How it works, **Put it on the shelf** gives the system this manual as a document, so the
system can teach itself; offered again after the manual changes, it refreshes the document.

## Clean

What a PDF repeats on its pages, running heads, footers, page numbers, is hidden before Partition,
never deleted: `book.md` stays as it was, and a clean view beside it hides the furniture. Partition
cuts the clean view, and every stage that slices a unit reads that same text, so they agree on what
line 120 is.

## Partition

The text is cut into **units**, each about a sitting's worth. A heading is a cut point, not a unit:
a short chapter stays one unit whatever its headings, and a long one is cut where its headings fall
past the size limit. Front and back matter are marked and not taught. When a book's top level is its
parts, a model can be asked which headings begin a chapter of their own; code still makes every cut
and refuses headings like "Exercises" as chapters.

## Ideas: segments and the plan of ideas

A unit is cut into **segments**: contiguous slices at the points where its explanation stops. A
model is asked only where an explanation ends, by sentence number, and the segments rejoin to the
unit's exact text, so nothing is dropped, moved or rewritten. Figures, captions and exercises stay
where the book placed them.

A unit can also be **planned into its ideas**: a model lists the ideas the unit teaches, each the
sentences that teach it and the ideas it needs; code checks the plan, repairs it twice at most,
settles every sentence into an idea or as furniture, and groups the ideas into sittings. You can read
the plan before you sit. A sitting read straight through is taught by this plan.

## Story

Before the tutor, a unit can be told as a story: beats animated in Manim, narrated by a local voice
(Kokoro), each frame checked for layout. It gives the whole picture first, so the tutor can go into
the parts. A story runs on Sonnet, about five minutes and two dollars a unit.

## The tutor

A **sitting** teaches a unit. The tutor opens crux first: it finds the one idea the unit turns on and
starts there, then builds each later turn on it. You answer, ask, or press Next. The tutor's
settings, the knobs (pace, tone, how it questions you, whether it asks at all), live in Control
Panel and in `packages/tutor/config/`; a sitting read straight through asks nothing and teaches the
unit's plan of ideas, idea by idea.

Each turn carries what could be checked about it mechanically, the sitting's own audit, and what
could not. A turn on the local model streams as it is written. The next turn is made ahead while you
read, so Next does not wait.

**Ending a unit.** When the tutor says the unit is done, the desk offers **✓ End the unit** (and
**End the unit here** is always under the reply box). Ended, the sitting takes no more replies: the
box is replaced by a green tick and the date, the unit is ticked in the unit list, and **Keep what
was taught** stays below. **Reopen** takes the mark away; the transcript is never touched. Whether a
unit is finished is the tutor's judgement and yours to accept, so ending is always your press.

Beside a lesson, **Talk to Morphe** is the lesson assistant: it answers from what it looks up, in
Wikipedia for ideas or the official Python documentation for how Python behaves, quotes what it
found, and answers nothing from its own memory. Its chats are kept per source, and the tutor never
sees them.

## Keeping what was taught

At the end of a sitting, **Keep what was taught** reads the tutor's turns and the unit and keeps each
piece of mathematics taught as a node: the tutor's own words beside the book's sentence they explain,
both located in the text. Each node is then:

1. stated **as mathematics**, in notation and plain English, each symbol said;
2. given its **form in homotopy type theory, in the shape it was taught**: a context, types each with
   a level (proposition, set, higher), the maps taught, laws written as types each pointing at its
   sentence, and the shape as structure (composites, squares, recursions), checked by code;
3. **checked**: in Lean with Mathlib when every type is a set or a proposition, otherwise in Cubical
   Agda; each law marked proved, true by definition, admitted, or missing.

What mathematics cannot state is listed apart, with why. A kept node is also a card, and a piece of
the knowledge graph.

# What you learned: Diagrams, the graph and Cards

## Diagrams

Diagrams is where what you kept lives. It has three views and a question box above them.

**The nodes.** Each kept node, by source and unit, read in its four layers: the tutor's words beside
the book's, the mathematics (typeset, each symbol explained), its form in homotopy type theory (a
drawing of its maps placed by ELK, the laws as types beside their sentences), and its check in Lean
or Agda, each law marked. Help, *How to read Diagrams*, walks through it.

**The graph they make.** Every node in one graph (a source's graph is the same graph filtered):

- **Ideas**: nodes that state the same concept, taught twice, are one idea. Candidates are pairs
  with the same form (their signature, names numbered by kind) or close meaning; a model proposes,
  you decide. One idea can be a case of another.
- **Needs**: what a unit's plan says an idea needs becomes a link.
- **Structures**: each idea is an instance of the structures its form shows: morphism, composite,
  commutative square, functor, universal property, and others.
- **Compositions**: a node made of others, in order: built from (code sees the composite use a map
  each part declares) or proposed (a model names it).
- **Correspondences**: what the Correspondences engine found, from a node to another node or to
  Mathlib, with Lean's verdict.

Every link says how sure it is, and is drawn so: solid proved, dashed checked, dotted proposed. Below
the graph, **To decide** lists what waits for your say: one idea or two, a case of another, a
composition kept or rejected. A model's decision is used, marked proposed, until you make it yours.

**In 3D.** The same graph two ways, each a 3D scene you turn, zoom and click:

- **Abstraction**: every piece is a pillar of its levels, from what the tutor said at the bottom,
  through the mathematics and its HoTT form, to its proof (green checked, yellow admitted, grey not
  yet); the structures it is an instance of float above. The floor is meaning: pieces about the
  same thing stand together, whatever source taught them. An orange arc is a correspondence,
  joining two pillars at proof height, labelled with what it claims.
- **Composition**: parts on the floor, each composite a storey above its parts.

Clicking anything shows it and its own connections only; the empty floor brings everything back.
The panel beside the scene reads a level in full, each law beside its proof's verdict. The source
buttons filter both views, and are remembered.

**Ask what you were taught.** A question in plain words ("Have I learned what a bijection is?",
"What did the NLP course teach me?") is answered by an agent from the graph alone: it looks up the
nodes the question is about (by words, by meaning, and along the graph's links), may look further
with a few tools, and answers citing the nodes, with where and when they were taught. Code checks the
answer before you see it: a cited node must have been found, a quote must be in the node, "taught"
needs a citation and "not taught" cites none. When something was not taught, it says so, and names a
neighbouring idea that was. It runs on the local model by default; the menu beside it chooses another.

## Cards

Every kept node is a card. The front names it and asks for it in your own words; the back is the
tutor's words and the book's sentence with the mathematics. Write your answer and press Check: a
model proposes a grade, hard, good or easy, and what you missed. The next review falls where the
chance of still remembering it drops to nine in ten (FSRS). Cards are built from their nodes each
time, so keeping a sitting again refreshes them.

## Discover: correspondences

Discover takes a structure (a kept node's checked Lean, or Lean you paste) and asks what else it is:
an isomorphism, an equivalence, a duality, an adjunction, a shared structure, a representation, or
only an analogy. A model proposes a handful of correspondences, each with a Lean statement and proof,
searching Mathlib for partners by meaning and by shape; Lean decides each: proved, stated (the proof
admitted), refused, or an analogy with nothing to check. A run holds Lean and Mathlib in memory for
minutes, one run at a time. A finding can be explained as a story, and becomes part of the knowledge
graph.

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

# The machine: changing and measuring the system

Behind the room stands the machine that makes it. Press `` ` `` (or **Machine** at the foot of the
left rail) and the room is framed by it: the repository's explorer on the left, the machine's tabs on
top, **This change** on the right, and what is running at the bottom. The room stays where it was;
`` ` `` folds the machine away.

The machine's tabs come in four groups, `Alt+1` to `Alt+4`, and a fifth for the files you open
(`Alt+5`). Each group reopens on the tab you last used in it; the arrow keys move along a row.

| Group | Tabs | Go there to |
|---|---|---|
| The room | The room | use the app |
| Changes | The agent, The change, Preview, Lineage | ask for a change, read it, try it, see its history |
| Measure | Sandbox, Taste, Flows | measure workflows, compare blind, swap blocks and benchmark flows |
| System | Circuit, Models, How it works | see the code's graph, which model runs what, how it all works |
| Files (n) | each file you opened | read and edit code |

The colours mean the same everywhere in the machine: **yellow** code, **green** prompts and models,
**blue** data and runs, **red** a change on the move.

## Asking for a change

1. **Aim it.** Turn on **Inspect** (`Alt+I`), point at the part of the page you want different, click
   it, and choose *Aim a change here*. The card lists everything that made that part: its components,
   and for a tutor's turn the prompts and workflow that wrote it. Or skip aiming and let the agent
   find where the thing lives.
2. **Say what should be different**, in the box under *This change*, choose the model, and press
   **Start the change**. The agent works in its own copy of the app, with file tools only (no shell,
   no web); its steps arrive as it works.
3. **Two candidates, then compose** asks for two at once: one the general way, one the narrow way,
   each in its own copy. You compare them and compose the change from both, or take one. It costs
   about three times one.
4. **Read and try it.** When it is done you see what it says it changed and its files; *The change*
   tab shows the diff, and **Preview** serves the change's copy on its own port so you can use it.
   When the change touches the tutor's prompts, a **probe** runs it in the Sandbox against the
   version in use.
5. **Accept or revert.** Accept commits it; revert throws the copy away. Nothing you use changes
   until you accept. Either way a lesson is drafted for the agent's library: what worked, what did
   not. It is kept only if you keep it, and the next change reads the lessons nearest it.

**The agent** tab shows what the change agent is made of, after Harness²: its eight components
(system prompt, guardrails, memory, skills, tool guidance, scripts, subagents, evaluation), each a
file with its versions, and its library of kept lessons. Changing the agent is a change like any
other.

**Lineage** draws every part the machine can change as a line of versions: the agent's harness, and
each task's workflows placed by the score they earned. The white line is what was kept; dashed
branches were tried and dropped; red rings are candidates a change probed; a red bud is a change in
flight. A version opens its history; a run opens in the Sandbox.

## Measuring

**The Sandbox** is where a workflow or a model is measured before it reaches the app. A *set* is a
handful of pieces frozen from real sources (each its own copy, so re-cutting a book changes nothing
measured) with answer keys. A *run* sends every piece through one workflow version on one model and
scores the answers against the keys; every step's trace is kept. Two runs compare side by side.
Tasks with sets: segmentation, partition, tutoring (scored by the sitting's own checks, its figures,
and a Sonnet judge), forms of kept nodes, the graph agent's answers, and more. Only the versions in
use, and the ones each was measured against, are kept to run.

**Taste** is for what no key can score: two tutoring runs' openings shown unlabelled, and your vote
for the one that got the idea in faster.

**Flows** is the pipeline as blocks. Each stage is a block that declares what it needs (and what it
only uses when it is there) and what it gives, and the implementations that can fill it: code, a
local-model workflow, a Claude model, or an agent with tools. A **flow** names an implementation for
every block; the one in use is what the app's buttons run.

- Click a block to see what can fill it; choosing another makes a draft; **Save as a new version**
  writes a new flow, never changing the old one.
- **Benchmark against the flow in use** runs both flows on a frozen set of units, each in a copy of
  the pipeline of its own so your sources are never touched, measures every output, judges the
  tutor's openings, and reports, unit by unit, the first block where the two flows part.
- **Put in use** is your press.

Every block's output is checked before anything after it reads it, and remembered: run the same thing
again and it comes back from the cache. The app's buttons for a unit's Segment, Ideas and Story, for
Keep what was taught and for rebuilding the graph all run through the flow in use.

## Seeing the system

**Circuit** draws what a file depends on and what depends on it, as a board: the picked file in the
middle, what it uses to its left, what uses it to its right, followed until every chain reaches a
page on screen.

**Models** shows which model runs what, and the files that say so.

**How it works** shows the system two ways, switched at its top. **The manual** is this manual,
read in place: its chapters down the side, the chosen one beside them. **The circuit** is the whole
system as one circuit: each kind of source's journey through its stages, scrolled, and the parts
around them (the knowledge graph, the assistants, the Sandbox, the machine), each stage with what it
reads and writes, what it costs, its steps, its rules and its files, and **Read this stage in the
manual**, which opens the manual at that stage. Both are drawn from the same map. At the top right,
**Put it on the shelf** gives the manual to the system as a document, for the tutor to teach.

The explorer and the editor (Monaco) let you read and change any file by hand: `Ctrl+S` saves into
the working tree, never commits.

# Where things live

The system is files in folders, and every stage reads and writes files you can open.

| Path | What it holds |
|---|---|
| `apps/web/` | the app: everything the browser touches |
| `services/ingest/pipeline/` | the pipeline: a script a stage, the workflows, the Sandbox's tasks, blocks and flows |
| `services/ingest/transcribe/` | audio and video intake |
| `services/formal/` | the Lean library on Mathlib; each kept node's Lean under `Formal/Taught/` |
| `services/agda/` | Cubical Agda, for what needs homotopy type theory |
| `packages/tutor/config/` | the control panel: knobs, the ladder of hints, the teaching model, `Models.md`, the tutor's prompts |
| `packages/tutor/state/<source>/` | per source: segments, plans of ideas, stories, sittings, chats; and `cards.json` |
| `knowledge/taught/<source>/<unit>.json` | what each sitting taught, kept as nodes |
| `knowledge/graph/` | the knowledge graph (`graph.json`), its index (`graph.db`), your decisions |
| `discoveries/` | correspondence runs, each its input and its record |
| `library/` | source material: PDFs and the text made from them. Never written over by anything else |
| `today/` | the day's list, a file a day |
| `services/ingest/sandbox/` | the Sandbox's frozen sets and runs, and the flow benchmark's sets |

**Branches.** The app is the `frontend-notebook` branch (worktree KW-notebook). The pipeline and the
tutor's config are made on the `backend` branch first and copied into the app's checkout, never
merged. The main checkout holds the data.

**Source material is safe.** `library/` is the one thing that must survive everything else: a book
can be converted again and its folder written over without losing work, because what you learned
lives elsewhere.

## Checking that it works

```bash
cd apps/web && npm test && npx tsc --noEmit      # the app
python packages/tutor/config/validate.py           # the config: every key read by some stage
cd services/ingest && .venv/Scripts/python.exe tests/test_<part>.py   # each part of the pipeline
cd services/formal && lake build                   # the Lean
```

The repository's `CLAUDE.md` lists every test and the conventions the code follows.

# Keeping this manual current

This manual is built, not written in one piece, so that it stays true as the system changes.

- **The chapters** are the files in `docs/manual/`, joined in the order of their numbers. Each is
  about one subject, so a change to the system touches one of them. Write them for someone using the
  system, in plain words.
- **The reference** that follows is generated from `apps/web/src/lib/architecture.ts`: every
  pipeline and every part, each stage with what it reads and writes, where it runs, what it costs,
  its steps, its rules and its files. That file must already be kept current (How it works draws it,
  the Librarian answers from it), so keeping it current keeps the reference current.

To rebuild the manual:

```bash
cd apps/web
npm run manual       # writes docs/MORPHE.md from the chapters and the architecture
```

`npm test` fails when `docs/MORPHE.md` is not what the chapters and the architecture would build
today, and says to run `npm run manual`. So a change to the system that is described in the
architecture cannot leave the manual behind.

When the system gains a part:

1. give it a stage in `lib/architecture.ts` (its steps, rules and files);
2. if it changes how the system is used, say so in the chapter it belongs to, or add a chapter;
3. run `npm run manual`, and give the new `docs/MORPHE.md` back to the system as a source.

# Reference: A book

A pipeline, stage by stage, as the code describes it. From a PDF on this machine to lessons with a tutor.

A PDF is pictures of pages. Everything before the stitch exists to turn those pictures into text without losing where on the page anything was.

## 1. Bound

The book's own table of contents becomes a page range per chapter.

- **Reads:** a PDF on this machine
- **Writes:** outline.json
- **Runs:** on this machine
- **Costs:** Seconds, and free to re-run. It is deliberately the cheapest stage in the flow.

What it does:

1. Read the PDF's embedded bookmarks, which most published books carry.
2. Fall back to the printed table of contents when there are none, matching its entries to the pages they name.
3. Turn each entry into a start page, and each chapter's end into the page before the next one starts.
4. Record how each boundary was found, so a chapter resting on a guess is visible as one.

Its rules:

- **This runs before any GPU time is spent.** A book whose structure cannot be read is worth knowing about for the price of three seconds, not after hours of conversion.
- An outline is a claim about page ranges and nothing else. It never decides what a unit is; that happens after the conversion, locally, where a mistake is free.
- A chapter the outline misses is not lost. The assembler gives an unclaimed page to the last chapter that starts before it, so a thin outline costs accuracy rather than text.

Keeping the bounding out of the converter is the same principle the whole flow is built on: nothing that can be decided locally is decided on a rented machine. Getting the outline wrong costs one re-run of a local file.

Its files: `services/ingest/pipeline/outline.py`.

## 2. Split

The PDF is cut into flat batches of pages.

- **Reads:** a PDF on this machine
- **Writes:** p0001-0025.pdf, p0026-0050.pdf, …
- **Runs:** on this machine
- **Costs:** Seconds. It only slices the file.

What it does:

1. Read the page count.
2. Cut it into fixed page ranges covering every page exactly once.
3. Name each part for its own first and last page.

Its rules:

- **A batch is a page range and nothing else** -- never a chapter. The converter renders one page at a time with no context beyond it, so a boundary drawn on chapters tells the model nothing.
- Every page is in exactly one batch, including pages no outline mentions.
- The part's filename carries its own first page, so the absolute page of any block is recoverable from the output alone, with no manifest to lose.

Chapter-shaped parts were the first design, and cost three things worth naming. Page numbers came back relative to the part, so absolute pages had to be rebuilt from the outline -- which put the outline inside the GPU stage. Anything the outline failed to list was never converted at all. And the result arrived pre-partitioned, so every later idea about how to divide the book meant paying for the GPU again.
The batch size is chosen so that per-part overhead is noise, a failure costs minutes rather than a book, and the shard balancer has enough units to spread across the GPUs.

Its files: `services/ingest/pipeline/pagesplit.py`.

## 3. Convert

A vision model reads the page images and returns text.

- **Reads:** the page batches
- **Writes:** one output directory per batch: blocks, and an images folder
- **Runs:** on a rented GPU
- **Costs:** Hours per book. The slowest stage in the system, and the only one that leaves this machine.

What it does:

1. Upload the batches as a dataset.
2. Run the converter on rented GPUs, one page at a time, with batches spread across the available devices.
3. Download the raw output untouched: per batch, a list of blocks each carrying the page it was found on, plus the images lifted off those pages.

Its rules:

- A failed batch is retried on its own. A failure never costs the whole book.
- The raw output is kept exactly as the converter wrote it. Everything after this is re-runnable against it without spending GPU again.
- This stage makes no decision about structure. It reads pages and returns blocks; what counts as a chapter is decided afterwards, locally.

This is the only stage that leaves the machine and the only one measured in hours. Everything that does not strictly need a GPU was deliberately moved off it, so that every semantic decision -- where chapters begin, how the book is cut, what a unit is -- happens afterwards, where getting it wrong is free.

Its files: `services/ingest/pipeline/kaggle_convert.ipynb`, `services/ingest/pipeline/kaggle_notebook.py`, `services/ingest/pipeline/mineru_import.py`.

## 4. Assemble

The converted pages become one book file with chapters.

- **Reads:** the raw converter output, and the book's outline
- **Writes:** library/Books/<book>/book.md, and page_index.json beside it
- **Runs:** on this machine
- **Costs:** Seconds, and re-runnable on output already downloaded.

What it does:

1. Collect the parts in page order, recovering each block's absolute page from its part's name.
2. Assign every page to a chapter by page number, using the outline.
3. Copy the images out and rewrite their links to point at their new home.
4. Demote every heading inside a chapter body by one level, fence-aware, so the chapter title is the only heading at its level.
5. Drop a chapter title the converter emitted twice.
6. Write frontmatter, then each chapter as a heading followed by a machine-readable marker, then its pages.
7. Write the page index as a separate file, recording which lines of the book each printed page became.

Its rules:

- Chapters are applied by **page range**, after the conversion rather than before it. A mistake in the outline costs a re-run of this file, never a re-run of the GPUs.
- **No page is dropped on the floor.** A page no chapter's range claims goes to the last chapter that starts before it, rather than being discarded for not being in the outline.
- A chapter the converter produced nothing for is kept, empty and named, so the gap is recorded instead of closing silently.
- A fence is closed only by the character that opened it, on a line of nothing but that character. The loose rule mis-closes on rules and ornaments that merely look like fences.
- **The page index is a separate file, not markers in the text.** One marker per chapter is affordable; one per page is not.

Headings inside the content are the trap this stage exists to handle. Converters emit the printed page heading as a top-level heading of its own, which would otherwise sit at the same level as the chapter containing it; and a code listing is full of comment characters that, counted as headings, invent chapters that were never there.
Keeping the page index outside the book is a decision with an arithmetic behind it, and the arithmetic is the opposite of what it looks like. The partitioner's word count skips comments, so a chapter marker costs it nothing -- but the chunker, whose output is pinned against an older implementation, counts every line that is not blank, a table rule or a figure, and an HTML comment is none of those. The chapter markers a book already carries are therefore phantom words to it, and a marker per page would add hundreds more lines of them. Teaching the chunker to skip comments would move its output, which is not a change worth making for bookkeeping. So the bookkeeping goes outside, and carries the book's line and byte count so a reader can tell whether it still describes the same file.
The result lives beside the PDF in the write-denied library, because it can always be rebuilt from the PDF. That is what the library is for: material safe to overwrite, because something more primitive is still held.

Its files: `services/ingest/pipeline/pageassemble.py`, `services/ingest/pipeline/pagebook.py`, `services/ingest/pipeline/assemble.py`.

## 5. Clean

What a PDF repeats on its pages that is not the book is hidden from every stage after this one.

- **Reads:** book.md and its page index
- **Writes:** library/Books/<book>/book.clean.md, page_index.clean.json and clean.json beside book.md, which is never changed
- **Runs:** on this machine
- **Costs:** A second or two, and nothing to undo but a file.

What it does:

1. Split the converted book into paragraphs, leaving out maths, code, headings and the frontmatter, which are never furniture.
2. Compare them by their words alone, so copies that differ in how the converter read an icon on each page are one block; in a paragraph of a dozen words or fewer, numbers count as wild, for running headers and date lines.
3. Call a block furniture when it recurs on more than a fifth of the pages: prose does not repeat like that, and a notice on every page does.
4. Show what was found, each block with how often it repeats and the words it holds, and hide it only when asked.
5. Write the clean view beside book.md, renumber the page index to its lines, and cut the book again from it.

Its rules:

- **book.md is never changed.** It is what the conversion produced, and the reader compares it with the scan; the clean view is derived from it and can be dropped at any time.
- **Every stage after this one reads the text Partition cut,** which partition.json names, so they all agree on what line 120 is. A clean view made from an older book.md is not used.
- **Sections are not hidden here.** An appendix or a bibliography is the book's own text; Partition marks front and back matter, and only body units are taught.

The first book it met carried a pre-publication notice on every page, about a fifth of everything the converted text said, between the paragraphs of its proofs. Partition counted it, segments would have cut around it, and the tutor would have read it out.

Its files: `services/ingest/pipeline/clean.py`, `apps/web/src/components/c/CleanStage.tsx`.

## 6. Partition

Each chapter is cut into units small enough to teach.

- **Reads:** book.md, and page_index.json where there is one
- **Writes:** partition.json
- **Runs:** a model call
- **Costs:** About a second by the headings alone, and free. With a model, a call for each long chapter: about a cent on Haiku, or free and slower on the local model.

What it does:

1. Scan the file for headings, fence-aware, and read the chapter markers the stitch left behind.
2. Classify each chapter by its name, and by its size and position: front matter, body, or back matter.
3. Count prose words, skipping blank lines, headings, table rules, image links, HTML comments and raw tables, so only the text a person would read is counted.
4. A chapter under the threshold is one unit, whole.
5. With a model chosen, each chapter over the threshold has its headings read first, one chapter at a time, for the chapters it holds of its own: a book whose top level is its parts puts every chapter one level down. The model names headings and nothing else; a unit starts at each one kept, and each is cut by the rule below.
6. A chapter over it is cut on its own section headings, in two moves. First *how many* pieces: fill each one to the brim, which uses the fewest. Then *where* they fall: arrange that many pieces as evenly as the headings allow, by minimising the sum of their squared sizes.
7. Record the sections beside the units, and which unit each one landed in.
8. Record each unit's line range, word count, headings and page span, and flag any unit still over the threshold.

Its rules:

- **Every boundary in the output is one the author wrote.** Nothing is ever cut at an arbitrary word count.
- **A model finds chapters; code makes the cut.** A model asked for the cuts as well got the word sums wrong, so it is asked only which headings begin a chapter. A heading that names a kind of text (exercises, notes) or a numbered statement (a definition, a theorem) is refused whatever it says, and a chapter whose answer cannot be used is cut by its headings alone, so the worst a model can do is the cut there was without one. What it named and what was kept is recorded in partition.json.
- A section heading is a cut *point*, not a unit. Otherwise a long chapter of many short sections becomes a pile of scraps.
- Front and back matter are recorded whole and never cut. There is nothing authored to cut a bibliography on and nobody is taught from one, but a citation still has to be able to point at it.
- A section bigger than the threshold on its own comes back as one oversized piece, flagged, rather than cut somewhere its author did not. A chapter with no sub-headings at all is flagged twice over.
- The index records the file's line and byte count, so a reader can tell whether its line numbers still describe the file rather than quietly pointing at the wrong lines.

This is the opposite of walking the text accumulating words toward a target, and the two disagree about what a boundary is *for*. A size walk gives even pieces and arbitrary edges -- every cut lands wherever the counter ran out, which is usually mid-argument. This gives no arbitrary edges at all.
Filling each piece to the brim is the obvious way to do that and it is **not** what happens, because it strands the remainder in a stub -- a long chapter comes out as three full pieces and one short one, and the short one is an artefact of the arithmetic rather than anything in the text. So filling is used only to settle how many pieces there should be, and then that many are arranged as evenly as the authored boundaries permit. Nothing is added or lost by the rearrangement; the spread just halves.
The sections are recorded next to the cut, which answers a question the units alone cannot. Looking at a unit you can only ask whether it is the right size. Looking at the sections it covers you can ask whether it is in the right *place*, which is the better question.
The threshold is a measurement rather than a preference. Set it too low and sub-headings overflow on their own, so the rule cannot be satisfied by cutting on authored boundaries at all; set it too high and the pieces run from a page to a chapter. It sits at the largest value whose spread is still tight and the smallest at which nothing overflows.
It is local and cheap on purpose. Every decision about how to divide a source was deliberately moved off the stage that costs GPU time, so that getting one wrong costs seconds.

Its files: `services/ingest/pipeline/partition.py`, `services/ingest/pipeline/partmodel.py`.

## 7. Segment

Each unit is cut into contiguous teachable segments, at the points where its explanation stops, and may be planned into its ideas ahead of a sitting. The channel is called Ideas.

- **Reads:** one unit of book.md
- **Writes:** segments/<unit>.seg.json; a unit planned into ideas, packages/tutor/state/<source>/plans/<unit>.json
- **Runs:** a model call
- **Costs:** One call per unit, on the cheapest model by default, with every tool off. A second only when the first answer is refused.

What it does:

1. Slice the unit's line range out of the stitched file and number its sentences in their original order.
2. Ask one question: at which points does the explanation reach a natural stopping point before another instructional progression begins?
3. Check that the answer is a rising list of sentence numbers inside the unit.
4. Turn the numbers into character offsets, so each segment is a slice of the original text.
5. Write the segments only if the answer passes. A refused answer leaves the unit as it was.
6. Planned into ideas (for a sitting read straight through, crux first): the unit's sentences are numbered and a model plans its ideas, each the sentences that teach it and the ideas it needs; code checks the plan, it is repaired twice at most, settled so every sentence belongs to an idea or is furniture, and grouped into sittings. The learner can read the plan before any sitting; the sitting that starts later reads it instead of planning again.

Its rules:

- **The model names positions and nothing else.** No concepts, no summaries and no titles.
- **Joined in order, the segments are the unit exactly.** Nothing is dropped, moved or rewritten, so a gap or an overlap cannot be written down.
- A display equation, code block, table or image counts as one sentence, and a heading stays with what follows it, so a cut can never split one or end on one.
- Exercises, notes and captions are material for the tutor, and stay where the book placed them.
- A result remembers the text it was cut from. If that text changes, the page says the segments are out of date and the tutor will not teach from them.
- Segmenting a whole source skips the units already done, so a failed run only has the rest to do.

Keeping the original order is the point. A segment is taught from its full text, and the author's progression survives because nothing was reordered to make the cut.

Its files: `services/ingest/pipeline/teachable.py`, `services/ingest/pipeline/planideas.py`, `services/ingest/pipeline/unitplan.py`.

## 8. Teach

The segments are taught one at a time, in the author's order, after the unit's story has given the whole picture.

- **Reads:** the unit's segments, with their complete text; for a repository planned the grounded way, the unit's chapter in the study too
- **Writes:** packages/tutor/state/<source>/sittings/
- **Runs:** with a person
- **Costs:** A call per turn. The transcript is kept on disk as it goes.

What it does:

1. **Build.** Assemble the prompt from the tutor's config, with the unit's text marked into its segments.
2. **Teach.** Run one segment per beat, in order, with its whole text, including its exercises and captions.
3. **Check.** Ask a checkpoint at the end of each segment, before the next begins, with a hint ladder that starts by asking rather than telling.
4. **Continue.** A unit with more segments than one sitting allows carries on in the next, from the segment the last one named.
5. **Ask.** Beside the sitting, an assistant answers questions about the lesson from Wikipedia or the official Python documentation, choosing which to look in, and each quote it relies on is looked for in the excerpt it came from.

Its rules:

- **The story comes first.** The unit's story channel sits just before the tutor's, and every sitting opens with a link to it: the whole picture, then the detail.
- **Each segment is taught from its complete text.** Nothing is reordered, and an exercise is set as work for the learner rather than solved for them.
- A grounded repository's chapter is given whole to every sitting of its unit; it is not yet cut along the segments. Measured in the Sandbox on fly-in's first three units: the sitting's own checks 47% without it, 75% with it.
- **Difficulty bands are off.** Every unit is taught at a default level, and the tutor says so.
- `pace` bounds how many segments one sitting teaches. A unit that needs another sitting gets one rather than a faster first one.
- **Never state the answer to a question that is still open.** A pattern match cannot decide that, so the audit beside each turn is mechanical and lists what it did not check. The separate scaffold auditor runs only in the terminal skill.
- A sitting is not a measurement. Reading a transcript tells you whether the tutor is any good; it does not tell you what the learner knows.
- A unit with no figures is told so in as many words. The section used to be omitted when it was empty, which left no way to tell an empty list from one that failed to load.

The file is the conversation. There is no session to lose: every turn replays the unit's material and the transcript so far, which costs input tokens and buys a sitting that survives a restart of anything.

Its files: `services/ingest/pipeline/teach.py`, `services/ingest/pipeline/sitting.py`, `services/ingest/pipeline/assistant.py`, `packages/tutor/config/`.

## 9. Diagram

What each sitting taught, kept as nodes and read beside the tutor.

- **Reads:** a sitting's transcript and the unit it taught
- **Writes:** knowledge/taught/<source>/<unit>.json, and services/formal/Formal/Taught/ for each node's Lean
- **Runs:** a model call
- **Costs:** Nothing to read. Keeping a sitting is a few model calls a node and a Lean check a round, minutes and up to a dollar or two on Claude Sonnet; the learner presses it at the end of a sitting, never the system on its own.

What it does:

1. At the end of a sitting, the learner keeps what it taught: each piece of mathematics the tutor taught becomes a node, in the tutor's words, then as mathematics, then in homotopy type theory in the shape it was taught, checked in Lean or Agda.
2. This stage shows this source's nodes, opening on the unit the tutor is on; Diagrams shows every source's.
3. The tutor and this stage follow each other: the unit open in one is the unit the other opens on.

Its rules:

- **A node represents what was taught, not the whole unit.** Keeping a sitting reads that sitting's transcript; what the tutor did not teach is not kept.
- A sitting is kept when the learner says so, because it costs model calls and is theirs to decide.

The stage counts the units that have kept something from a sitting.

Its files: `apps/web/src/components/c/SourceDiagram.tsx`, `apps/web/src/components/TaughtFromSitting.tsx`, `services/ingest/pipeline/taught.py`.

## 10. Correspondences

The last stage: what else the mathematics this source taught is, in another field, each correspondence decided by Lean.

- **Reads:** a kept node's checked Lean (knowledge/taught/, services/formal/Formal/Taught/), and Mathlib's index
- **Writes:** discoveries/<id>.json, a run started from the node (`from: node:<source>/<unit>/<seq>/<node>`)
- **Runs:** a model call
- **Costs:** A run is roughly 50 cents to a dollar on Sonnet and 10 to 15 minutes, Lean checking every claim; the learner starts it, one node at a time.

What it does:

1. Pick a node kept from one of this source's sittings whose Lean was checked; its Lean is the structure a run starts from.
2. The run is the Correspondences engine's own: properties derived and checked, partners found by how they behave, analogies tested law by law, correspondences proposed and checked in Lean, the best grown in a second round.
3. What it proves is what the source's mathematics also is elsewhere: a bijection with binary trees, a ring isomorphism, a group it represents.

Its rules:

- **Lean decides what stands**, as on the Correspondences page; a restatement of what was given is marked and never counted as found.
- It is the last stage because it needs what every stage before it made: a unit taught, a node kept, its Lean checked.
- The engine is measured in the sandbox on blind structures (set `discover-core`), so a change to it is judged before it is trusted here.

The stage counts the runs started from this source's nodes; the page lists only those, beside the source's nodes that can start one.

Its files: `apps/web/src/app/books/[slug]/page.tsx`, `apps/web/src/components/b/Correspond.tsx`, `services/ingest/pipeline/discover.py`.

# Reference: Hybrid: Markdown, PDFs and folders, in order

A pipeline, stage by stage, as the code describes it. From Markdown files, PDFs and folders of them, in the order you give (notes, a guide with its figures, lecture decks, papers) to lessons with a tutor.

Anything in any order becomes one source: each file a chapter, in the order you give. Markdown is read as it is, the pictures it shows copied beside it; PDFs are converted on Kaggle in one job. Everything is stitched into one book.md, and from the stitch on it is taught as a book is. It replaced the paper, the several PDFs and the document.

## 1. Order

The files are put in the order you give, before anything is spent.

- **Reads:** Markdown files, PDFs and folders of them, in the order you give (notes, a guide with its figures, lecture decks, papers)
- **Writes:** course.json (kind hybrid): the chapters in order, each a Markdown file or a PDF
- **Runs:** with a person
- **Costs:** Nothing.

What it does:

1. Whatever is added goes at the end of the list: a typed path, chosen files, a chosen folder or dropped files. A folder stands for its own Markdown and PDF files, by their paths inside it, numbers read as numbers (hybridsource.py expand).
2. Files chosen in the browser are copied to this machine first, a folder with its own layout, so a Markdown file still finds the pictures beside it.
3. Each entry is one chapter, named by its first heading or its file name; drag it, or move it with its arrows, and rename it.
4. Making the source records the order; it is never re-read from the names. Its Markdown is read at once (course.prepare_md), every picture it shows on this machine copied beside its chapter; one that is not there becomes a note saying so.

Its rules:

- **The order is the learner's.** Nothing is sorted after the list is made.
- **A source of Markdown alone needs no Kaggle**: it is stitched when it is made and can be cut and taught at once.

Kept under the course's name inside (library/Courses, course.json), so everything that serves a course (its PDF beside a chapter, its page index) serves a hybrid source too; a Markdown chapter simply has no PDF.

Its files: `services/ingest/pipeline/hybridsource.py`, `services/ingest/pipeline/course.py`, `apps/web/src/components/HybridIntake.tsx`, `apps/web/src/app/api/hybrid/route.ts`, `apps/web/src/app/api/hybrid/upload/route.ts`.

## 2. Convert

Its PDFs are converted on Kaggle in one job, as a book's pages are; its Markdown is already read.

- **Reads:** course.json and the PDFs
- **Writes:** one book.md a part, under the course's folder
- **Runs:** on a rented GPU
- **Costs:** Kaggle GPU time, as for a book of the same pages; parts run one at a time.

What it does:

1. Take each part in order; skip one already converted, so a run that stops resumes where it stopped.
2. Convert it with the book converter (run.py, MinerU on Kaggle) as a plain run of pages: a deck has no contents page, so no outline is looked for.
3. Record a part that fails, with why, and go on to the next; stitch what did convert at the end either way.

Its rules:

- Each PDF converts separately, so where one ends and the next begins is exact rather than found again in the text.
- Parts run in sequence, not at once, so a course does not race itself for the GPU quota.

Converting the PDFs one by one, rather than stitching the PDFs into one first, keeps each chapter's edges exact: stitched first, the converter would have to find again where one deck ends and the next begins, and nothing in the pages says so reliably.

Its files: `services/ingest/pipeline/course.py`, `services/ingest/pipeline/run.py`.

## 3. Stitch

The parts' markdown is joined into the one book.md every later stage reads, each lecture a chapter.

- **Reads:** the parts' book.md files, in course order
- **Writes:** book.md with a ke:chapter marker naming each lecture, and the page index
- **Runs:** on this machine
- **Costs:** Seconds.

What it does:

1. Join each lecture's parts in part order into one chapter, its figures renamed so they cannot collide.
2. Mark each chapter with its lecture number, so the reader can show the PDF it came from.
3. Report any part that did not convert rather than leave a silent gap.
4. From here the source is a book: Clean, Partition, Segments, the tutor and keeping run on it unchanged.

Its rules:

- **Every later stage is the book's.** Nothing downstream has a course case: the stitch writes what a book's stitch writes.
- A part missing from the stitch is named in its report, never left as a silent gap between lectures.

Because each lecture becomes a marked chapter, no contents page or outline is needed: Partition reads the chapter markers the stitch left, the way it reads a book's.

Its files: `services/ingest/pipeline/course.py`.

## 4. Partition

Each lecture is cut into units small enough to teach.

- **Reads:** book.md, and page_index.json where there is one
- **Writes:** partition.json
- **Runs:** a model call
- **Costs:** About a second by the headings alone, and free. With a model, a call for each long chapter: about a cent on Haiku, or free and slower on the local model.

What it does:

1. Scan the file for headings, fence-aware, and read the chapter markers the stitch left behind.
2. Classify each lecture by its name, and by its size and position: front matter, body, or back matter.
3. Count prose words, skipping blank lines, headings, table rules, image links, HTML comments and raw tables, so only the text a person would read is counted.
4. A lecture under the threshold is one unit, whole.
5. With a model chosen, each lecture over the threshold has its headings read first, one lecture at a time, for the lectures it holds of its own: a book whose top level is its parts puts every chapter one level down. The model names headings and nothing else; a unit starts at each one kept, and each is cut by the rule below.
6. A lecture over it is cut on its own section headings, in two moves. First *how many* pieces: fill each one to the brim, which uses the fewest. Then *where* they fall: arrange that many pieces as evenly as the headings allow, by minimising the sum of their squared sizes.
7. Record the sections beside the units, and which unit each one landed in.
8. Record each unit's line range, word count, headings and page span, and flag any unit still over the threshold.

Its rules:

- **Every boundary in the output is one the author wrote.** Nothing is ever cut at an arbitrary word count.
- **A model finds chapters; code makes the cut.** A model asked for the cuts as well got the word sums wrong, so it is asked only which headings begin a chapter. A heading that names a kind of text (exercises, notes) or a numbered statement (a definition, a theorem) is refused whatever it says, and a chapter whose answer cannot be used is cut by its headings alone, so the worst a model can do is the cut there was without one. What it named and what was kept is recorded in partition.json.
- A section heading is a cut *point*, not a unit. Otherwise a long lecture of many short sections becomes a pile of scraps.
- Front and back matter are recorded whole and never cut. There is nothing authored to cut a bibliography on and nobody is taught from one, but a citation still has to be able to point at it.
- A section bigger than the threshold on its own comes back as one oversized piece, flagged, rather than cut somewhere its author did not. A lecture with no sub-headings at all is flagged twice over.
- The index records the file's line and byte count, so a reader can tell whether its line numbers still describe the file rather than quietly pointing at the wrong lines.

This is the opposite of walking the text accumulating words toward a target, and the two disagree about what a boundary is *for*. A size walk gives even pieces and arbitrary edges -- every cut lands wherever the counter ran out, which is usually mid-argument. This gives no arbitrary edges at all.
Filling each piece to the brim is the obvious way to do that and it is **not** what happens, because it strands the remainder in a stub -- a long chapter comes out as three full pieces and one short one, and the short one is an artefact of the arithmetic rather than anything in the text. So filling is used only to settle how many pieces there should be, and then that many are arranged as evenly as the authored boundaries permit. Nothing is added or lost by the rearrangement; the spread just halves.
The sections are recorded next to the cut, which answers a question the units alone cannot. Looking at a unit you can only ask whether it is the right size. Looking at the sections it covers you can ask whether it is in the right *place*, which is the better question.
The threshold is a measurement rather than a preference. Set it too low and sub-headings overflow on their own, so the rule cannot be satisfied by cutting on authored boundaries at all; set it too high and the pieces run from a page to a chapter. It sits at the largest value whose spread is still tight and the smallest at which nothing overflows.
It is local and cheap on purpose. Every decision about how to divide a source was deliberately moved off the stage that costs GPU time, so that getting one wrong costs seconds.

Its files: `services/ingest/pipeline/partition.py`, `services/ingest/pipeline/partmodel.py`.

## 5. Segment

Each unit is cut into contiguous teachable segments, at the points where its explanation stops, and may be planned into its ideas ahead of a sitting. The channel is called Ideas.

- **Reads:** one unit of book.md
- **Writes:** segments/<unit>.seg.json; a unit planned into ideas, packages/tutor/state/<source>/plans/<unit>.json
- **Runs:** a model call
- **Costs:** One call per unit, on the cheapest model by default, with every tool off. A second only when the first answer is refused.

What it does:

1. Slice the unit's line range out of the stitched file and number its sentences in their original order.
2. Ask one question: at which points does the explanation reach a natural stopping point before another instructional progression begins?
3. Check that the answer is a rising list of sentence numbers inside the unit.
4. Turn the numbers into character offsets, so each segment is a slice of the original text.
5. Write the segments only if the answer passes. A refused answer leaves the unit as it was.
6. Planned into ideas (for a sitting read straight through, crux first): the unit's sentences are numbered and a model plans its ideas, each the sentences that teach it and the ideas it needs; code checks the plan, it is repaired twice at most, settled so every sentence belongs to an idea or is furniture, and grouped into sittings. The learner can read the plan before any sitting; the sitting that starts later reads it instead of planning again.

Its rules:

- **The model names positions and nothing else.** No concepts, no summaries and no titles.
- **Joined in order, the segments are the unit exactly.** Nothing is dropped, moved or rewritten, so a gap or an overlap cannot be written down.
- A display equation, code block, table or image counts as one sentence, and a heading stays with what follows it, so a cut can never split one or end on one.
- Exercises, notes and captions are material for the tutor, and stay where the book placed them.
- A result remembers the text it was cut from. If that text changes, the page says the segments are out of date and the tutor will not teach from them.
- Segmenting a whole source skips the units already done, so a failed run only has the rest to do.

Keeping the original order is the point. A segment is taught from its full text, and the author's progression survives because nothing was reordered to make the cut.

Its files: `services/ingest/pipeline/teachable.py`, `services/ingest/pipeline/planideas.py`, `services/ingest/pipeline/unitplan.py`.

## 6. Teach

The segments are taught one at a time, in the author's order, after the unit's story has given the whole picture.

- **Reads:** the unit's segments, with their complete text; for a repository planned the grounded way, the unit's chapter in the study too
- **Writes:** packages/tutor/state/<source>/sittings/
- **Runs:** with a person
- **Costs:** A call per turn. The transcript is kept on disk as it goes.

What it does:

1. **Build.** Assemble the prompt from the tutor's config, with the unit's text marked into its segments.
2. **Teach.** Run one segment per beat, in order, with its whole text, including its exercises and captions.
3. **Check.** Ask a checkpoint at the end of each segment, before the next begins, with a hint ladder that starts by asking rather than telling.
4. **Continue.** A unit with more segments than one sitting allows carries on in the next, from the segment the last one named.
5. **Ask.** Beside the sitting, an assistant answers questions about the lesson from Wikipedia or the official Python documentation, choosing which to look in, and each quote it relies on is looked for in the excerpt it came from.

Its rules:

- **The story comes first.** The unit's story channel sits just before the tutor's, and every sitting opens with a link to it: the whole picture, then the detail.
- **Each segment is taught from its complete text.** Nothing is reordered, and an exercise is set as work for the learner rather than solved for them.
- A grounded repository's chapter is given whole to every sitting of its unit; it is not yet cut along the segments. Measured in the Sandbox on fly-in's first three units: the sitting's own checks 47% without it, 75% with it.
- **Difficulty bands are off.** Every unit is taught at a default level, and the tutor says so.
- `pace` bounds how many segments one sitting teaches. A unit that needs another sitting gets one rather than a faster first one.
- **Never state the answer to a question that is still open.** A pattern match cannot decide that, so the audit beside each turn is mechanical and lists what it did not check. The separate scaffold auditor runs only in the terminal skill.
- A sitting is not a measurement. Reading a transcript tells you whether the tutor is any good; it does not tell you what the learner knows.
- A unit with no figures is told so in as many words. The section used to be omitted when it was empty, which left no way to tell an empty list from one that failed to load.

The file is the conversation. There is no session to lose: every turn replays the unit's material and the transcript so far, which costs input tokens and buys a sitting that survives a restart of anything.

Its files: `services/ingest/pipeline/teach.py`, `services/ingest/pipeline/sitting.py`, `services/ingest/pipeline/assistant.py`, `packages/tutor/config/`.

## 7. Diagram

What each sitting taught, kept as nodes and read beside the tutor.

- **Reads:** a sitting's transcript and the unit it taught
- **Writes:** knowledge/taught/<source>/<unit>.json, and services/formal/Formal/Taught/ for each node's Lean
- **Runs:** a model call
- **Costs:** Nothing to read. Keeping a sitting is a few model calls a node and a Lean check a round, minutes and up to a dollar or two on Claude Sonnet; the learner presses it at the end of a sitting, never the system on its own.

What it does:

1. At the end of a sitting, the learner keeps what it taught: each piece of mathematics the tutor taught becomes a node, in the tutor's words, then as mathematics, then in homotopy type theory in the shape it was taught, checked in Lean or Agda.
2. This stage shows this source's nodes, opening on the unit the tutor is on; Diagrams shows every source's.
3. The tutor and this stage follow each other: the unit open in one is the unit the other opens on.

Its rules:

- **A node represents what was taught, not the whole unit.** Keeping a sitting reads that sitting's transcript; what the tutor did not teach is not kept.
- A sitting is kept when the learner says so, because it costs model calls and is theirs to decide.

The stage counts the units that have kept something from a sitting.

Its files: `apps/web/src/components/c/SourceDiagram.tsx`, `apps/web/src/components/TaughtFromSitting.tsx`, `services/ingest/pipeline/taught.py`.

## 8. Correspondences

The last stage: what else the mathematics this source taught is, in another field, each correspondence decided by Lean.

- **Reads:** a kept node's checked Lean (knowledge/taught/, services/formal/Formal/Taught/), and Mathlib's index
- **Writes:** discoveries/<id>.json, a run started from the node (`from: node:<source>/<unit>/<seq>/<node>`)
- **Runs:** a model call
- **Costs:** A run is roughly 50 cents to a dollar on Sonnet and 10 to 15 minutes, Lean checking every claim; the learner starts it, one node at a time.

What it does:

1. Pick a node kept from one of this source's sittings whose Lean was checked; its Lean is the structure a run starts from.
2. The run is the Correspondences engine's own: properties derived and checked, partners found by how they behave, analogies tested law by law, correspondences proposed and checked in Lean, the best grown in a second round.
3. What it proves is what the source's mathematics also is elsewhere: a bijection with binary trees, a ring isomorphism, a group it represents.

Its rules:

- **Lean decides what stands**, as on the Correspondences page; a restatement of what was given is marked and never counted as found.
- It is the last stage because it needs what every stage before it made: a unit taught, a node kept, its Lean checked.
- The engine is measured in the sandbox on blind structures (set `discover-core`), so a change to it is judged before it is trusted here.

The stage counts the runs started from this source's nodes; the page lists only those, beside the source's nodes that can start one.

Its files: `apps/web/src/app/books/[slug]/page.tsx`, `apps/web/src/components/b/Correspond.tsx`, `services/ingest/pipeline/discover.py`.

# Reference: A lecture course

A pipeline, stage by stage, as the code describes it. From a playlist or video URL to lessons with a tutor.

A course arrives as speech, in pieces somebody else chose. The work before the stitch is turning sound into text; the work of the stitch is finding where the real chapters are, because a video is not one.

## 1. Fetch

The audio is downloaded, here.

- **Reads:** a playlist or video URL
- **Writes:** one audio file per video, and a record of what each is
- **Runs:** on this machine
- **Costs:** Network time. Resumable, and it skips what it already has.

What it does:

1. Resolve the URL to a list of entries. A playlist and a single video are both lists, so there is no second code path.
2. Ask for the **original** audio track, then any English one, and only then whatever is on offer.
3. Ask for a low bitrate while doing it.
4. Download each entry's audio, resuming a partial file and skipping any already finished.
5. Record the title, duration and identity of each, numbered in playlist order.

Its rules:

- **The audio is fetched from this machine, not from the GPU.** The host serves a couple of requests to a datacentre and then refuses with a bot check, so the download has to come from somewhere that looks like a person.
- **The original audio track is demanded by name.** Asking for the best audio is not the same thing and is actively wrong here.
- A low bitrate is asked for deliberately. Speech recognition resamples to 16 kHz mono on arrival, so anything much above that is bytes thrown away, and asking for less roughly halves the upload.
- The download resumes rather than restarting, and never deletes a part file on failure, so a dropped connection costs only the file it was on.
- Playlist order is recorded here and used everywhere downstream. It is the one ordering that is actually authored.

Fetching on the kernel would have been better and was tried first. The probe found the host serving two requests and then refusing three in a row with a bot check, which is why this stage exists separately on the near side of the network.
**The track selection is the expensive lesson in this flow.** The host auto-dubs videos into other languages and offers each dub as its own audio track, and the obvious request -- best audio -- takes whichever sorts first. On one playlist that silently delivered a different language for half the videos. The transcripts were not hallucinated: the model correctly transcribed a dub, and nothing in the word count, the coverage or the window statistics looked wrong. A failure that every downstream number agrees with is the kind you only catch by reading the output, so the fix is in the request rather than in a check afterwards.
No audio processing happens here. The stream is taken as served and the resampling is done where there is already an ffmpeg, which keeps this stage to a network call and a file.

Its files: `services/ingest/transcribe/fetch.py`, `services/ingest/transcribe/run.py`.

## 2. Window

Each recording is cut into windows, in silence.

- **Reads:** the uploaded audio
- **Writes:** a list of window boundaries per recording
- **Runs:** on a rented GPU
- **Costs:** Part of the same kernel run as the transcription. Its arithmetic is testable here without spending any.

What it does:

1. Resample the audio and run a silence detector over it, collecting the quiet intervals.
2. Turn those into window boundaries, preferring a cut in a silence near the target length.
3. Fall back to a hard cut only where speech genuinely runs past the maximum window.

Its rules:

- **Cuts land in silence, never on a clock.** A blind cut eventually falls mid-word, and the two halves are then transcribed as two different plausible words.
- That failure is invisible in the output -- it reads as a perfectly ordinary sentence -- which is why the rule is structural rather than something checked afterwards.
- A window has a maximum as well as a target, because the model is trained on utterances of a few tens of seconds and silently stops early on much more than that.

This runs on the kernel, with the transcription, because that is where the audio and the ffmpeg are. It is written as a module of its own anyway, and the notebook embeds its source verbatim at build time -- so there is one copy of the arithmetic, and it can be tested on this machine rather than by spending GPU quota to find out it is wrong.

Its files: `services/ingest/transcribe/segment.py`.

## 3. Transcribe

Speech becomes text, window by window.

- **Reads:** the audio and its windows
- **Writes:** a plain-text transcript per video, and a record of each window's start
- **Runs:** on a rented GPU
- **Costs:** The expensive stage of this flow. It and the windowing are the same kernel run, and the only work that leaves this machine.

What it does:

1. Ship the audio to a rented GPU as a dataset, with the video list beside it so the kernel needs no lookup of its own.
2. Transcribe each window with a speech model, a batch of windows at a time.
3. Stitch the window texts back into one transcript, keeping the time each window started.
4. Measure how English the result reads, and flag any transcript that comes back far below the rest.
5. Download the results into an emptied directory, and copy out only the files this run's manifest names.

Its rules:

- Window starts are kept because they are the only provenance a transcript has. There is no page number to cite.
- **A transcript that does not read as the expected language is flagged, not dropped.** It is the signature of an auto-dub that got through the track selection, and the model transcribing a dub correctly looks like success everywhere else.
- The download goes into a directory emptied first, and only files named in this run's manifest are promoted. Fetching into a directory that already has results keeps the previous run's and reports them as this one's.
- The server-side time cap is never left off: it is the only cancel this side has.

A transcript is a weaker source than a converted page: no typography, no emphasis, and no structure beyond the clock. Everything the rest of this flow does to it is an attempt to recover structure the medium never carried.
The audio is not thrown away -- it stays in the working directory, which is what lets a re-run skip what it already has. It is working material rather than source: the transcript is what every later stage reads, and it is the transcript that is kept under the library.

Its files: `services/ingest/transcribe/run.py`, `services/ingest/transcribe/notebook.py`, `services/ingest/transcribe/lang_probe.py`.

## 4. Merge

Each transcript becomes a markdown document the rest of the desk can read.

- **Reads:** the transcripts, and slide text where a stage produces any
- **Writes:** NN-<title>.md — frontmatter, and a timestamp heading per window
- **Runs:** on this machine
- **Costs:** Seconds. Off by default, which is a trap: without it a wholly successful run leaves only plain text.

What it does:

1. Take each successful transcript and give it frontmatter: title, duration, word count.
2. Write a heading at each window's start time, then what was said in it.
3. Where slide text exists, assign each window to the slide it spent most of its time on and write the two as separate labelled blocks.
4. Where a slide is shown again, reference the first time rather than reprinting it.

Its rules:

- **Every sentence appears exactly once.** A window straddling a slide change goes to the slide it spent most of its time on, not to both -- duplicated speech reads as the speaker repeating themselves.
- **Shown and said are never blended.** Slide text was read off a screen by a converter and spoken text came from an audio model; they have different failure modes, so they stay in separate labelled blocks and whatever reads this can weigh them differently.
- No slides is not a failure. The document degrades to a timestamped transcript, because a lecture with no slides is still a lecture and a failed slide pass should not cost the transcript too.
- A repeated slide is counted once. A lecture camera cuts to the room and back, so the same slide is captured many times, and counting the captures would overstate the deck.

**As the pipeline stands, this always runs without slides**, because nothing upstream captures any yet. So in practice it is the stage that turns a plain transcript into a document with frontmatter and timestamps -- and that frontmatter is what every consumer downstream actually globs for. It is off by default, which is why a transcription can succeed completely and still leave nothing the next stage will pick up.
The slide weave is written and waiting. Separately each half is half a lecture: a transcript full of “as you can see here” with no here, and a deck of bullet points with no argument connecting them. Together and in order they are the lecture.
The document is built for something that will read it without having watched the video, so exactly-once and never-blended matter more than how it looks.

Its files: `services/ingest/transcribe/merge.py`.

## 5. Stitch

The per-video files become one book with real chapters.

- **Reads:** library/Playlists/<course>/*.md
- **Writes:** packages/tutor/state/<course>/book.md
- **Runs:** on this machine
- **Costs:** Seconds. It reads what the transcription already wrote and downloads nothing.

What it does:

1. Read the videos in playlist order.
2. Read the numbering out of the titles, and group consecutive videos into chapters on it.
3. Fold each video's timestamp headings into comments.
4. Keep the timestamps as headings in any video too long to cut another way, because there they are the only structure that exists.
5. Write the result as one file: frontmatter, a chapter per lecture, a section per video.

Its rules:

- **Order comes from the playlist, never from the parsed numbers.** Numbering in the wild repeats, skips, and collides with hands-on sessions that share a lecture's number. A parsed number only decides *whether a new chapter starts*, and only when it is the next one up.
- **A timestamp is not a section.** Left as headings they are cut points named after a clock, and the partitioner would faithfully produce units called by the time of day. They are provenance, so they become comments -- skipped by every word count, still readable by anything that wants to jump to the moment.
- Where a source has no numbering at all, every video becomes its own chapter. That is a worse shape, and it is the honest one.

**A video is not a chapter**, and that is the whole difficulty of this flow. A course of short videos is a pile of short chapters, and the partitioner -- which exists to cut a chapter down to something teachable -- has nothing left to do with them. The titles usually already say where the real chapters are, so the grouping reads that, and the file comes out with a book's shape: the shape every later stage was built for.
Nothing here downloads, transcribes or spends GPU. It is pure restructuring of text already on disk, so getting the grouping wrong costs a re-run of one local file.

Its files: `services/ingest/pipeline/playlist.py`.

## 6. Partition

Each lecture is cut into units small enough to teach.

- **Reads:** book.md, and page_index.json where there is one
- **Writes:** partition.json
- **Runs:** a model call
- **Costs:** About a second by the headings alone, and free. With a model, a call for each long chapter: about a cent on Haiku, or free and slower on the local model.

What it does:

1. Scan the file for headings, fence-aware, and read the chapter markers the stitch left behind.
2. Classify each lecture by its name, and by its size and position: front matter, body, or back matter.
3. Count prose words, skipping blank lines, headings, table rules, image links, HTML comments and raw tables, so only the text a person would read is counted.
4. A lecture under the threshold is one unit, whole.
5. With a model chosen, each lecture over the threshold has its headings read first, one lecture at a time, for the lectures it holds of its own: a book whose top level is its parts puts every chapter one level down. The model names headings and nothing else; a unit starts at each one kept, and each is cut by the rule below.
6. A lecture over it is cut on its own video headings, in two moves. First *how many* pieces: fill each one to the brim, which uses the fewest. Then *where* they fall: arrange that many pieces as evenly as the headings allow, by minimising the sum of their squared sizes.
7. Record the videos beside the units, and which unit each one landed in.
8. Record each unit's line range, word count, headings and page span, and flag any unit still over the threshold.

Its rules:

- **Every boundary in the output is one the author wrote.** Nothing is ever cut at an arbitrary word count.
- **A model finds chapters; code makes the cut.** A model asked for the cuts as well got the word sums wrong, so it is asked only which headings begin a chapter. A heading that names a kind of text (exercises, notes) or a numbered statement (a definition, a theorem) is refused whatever it says, and a chapter whose answer cannot be used is cut by its headings alone, so the worst a model can do is the cut there was without one. What it named and what was kept is recorded in partition.json.
- A video heading is a cut *point*, not a unit. Otherwise a long lecture of many short videos becomes a pile of scraps.
- Front and back matter are recorded whole and never cut. There is nothing authored to cut a bibliography on and nobody is taught from one, but a citation still has to be able to point at it.
- A video bigger than the threshold on its own comes back as one oversized piece, flagged, rather than cut somewhere its author did not. A lecture with no sub-headings at all is flagged twice over.
- The index records the file's line and byte count, so a reader can tell whether its line numbers still describe the file rather than quietly pointing at the wrong lines.

This is the opposite of walking the text accumulating words toward a target, and the two disagree about what a boundary is *for*. A size walk gives even pieces and arbitrary edges -- every cut lands wherever the counter ran out, which is usually mid-argument. This gives no arbitrary edges at all.
Filling each piece to the brim is the obvious way to do that and it is **not** what happens, because it strands the remainder in a stub -- a long chapter comes out as three full pieces and one short one, and the short one is an artefact of the arithmetic rather than anything in the text. So filling is used only to settle how many pieces there should be, and then that many are arranged as evenly as the authored boundaries permit. Nothing is added or lost by the rearrangement; the spread just halves.
The videos are recorded next to the cut, which answers a question the units alone cannot. Looking at a unit you can only ask whether it is the right size. Looking at the videos it covers you can ask whether it is in the right *place*, which is the better question.
The threshold is a measurement rather than a preference. Set it too low and sub-headings overflow on their own, so the rule cannot be satisfied by cutting on authored boundaries at all; set it too high and the pieces run from a page to a chapter. It sits at the largest value whose spread is still tight and the smallest at which nothing overflows.
It is local and cheap on purpose. Every decision about how to divide a source was deliberately moved off the stage that costs GPU time, so that getting one wrong costs seconds.

Its files: `services/ingest/pipeline/partition.py`, `services/ingest/pipeline/partmodel.py`.

## 7. Segment

Each unit is cut into contiguous teachable segments, at the points where its explanation stops, and may be planned into its ideas ahead of a sitting. The channel is called Ideas.

- **Reads:** one unit of book.md
- **Writes:** segments/<unit>.seg.json; a unit planned into ideas, packages/tutor/state/<source>/plans/<unit>.json
- **Runs:** a model call
- **Costs:** One call per unit, on the cheapest model by default, with every tool off. A second only when the first answer is refused.

What it does:

1. Slice the unit's line range out of the stitched file and number its sentences in their original order.
2. Ask one question: at which points does the explanation reach a natural stopping point before another instructional progression begins?
3. Check that the answer is a rising list of sentence numbers inside the unit.
4. Turn the numbers into character offsets, so each segment is a slice of the original text.
5. Write the segments only if the answer passes. A refused answer leaves the unit as it was.
6. Planned into ideas (for a sitting read straight through, crux first): the unit's sentences are numbered and a model plans its ideas, each the sentences that teach it and the ideas it needs; code checks the plan, it is repaired twice at most, settled so every sentence belongs to an idea or is furniture, and grouped into sittings. The learner can read the plan before any sitting; the sitting that starts later reads it instead of planning again.

Its rules:

- **The model names positions and nothing else.** No concepts, no summaries and no titles.
- **Joined in order, the segments are the unit exactly.** Nothing is dropped, moved or rewritten, so a gap or an overlap cannot be written down.
- A display equation, code block, table or image counts as one sentence, and a heading stays with what follows it, so a cut can never split one or end on one.
- Exercises, notes and captions are material for the tutor, and stay where the book placed them.
- A result remembers the text it was cut from. If that text changes, the page says the segments are out of date and the tutor will not teach from them.
- Segmenting a whole source skips the units already done, so a failed run only has the rest to do.

Keeping the original order is the point. A segment is taught from its full text, and the author's progression survives because nothing was reordered to make the cut.

Its files: `services/ingest/pipeline/teachable.py`, `services/ingest/pipeline/planideas.py`, `services/ingest/pipeline/unitplan.py`.

## 8. Teach

The segments are taught one at a time, in the author's order, after the unit's story has given the whole picture.

- **Reads:** the unit's segments, with their complete text; for a repository planned the grounded way, the unit's chapter in the study too
- **Writes:** packages/tutor/state/<source>/sittings/
- **Runs:** with a person
- **Costs:** A call per turn. The transcript is kept on disk as it goes.

What it does:

1. **Build.** Assemble the prompt from the tutor's config, with the unit's text marked into its segments.
2. **Teach.** Run one segment per beat, in order, with its whole text, including its exercises and captions.
3. **Check.** Ask a checkpoint at the end of each segment, before the next begins, with a hint ladder that starts by asking rather than telling.
4. **Continue.** A unit with more segments than one sitting allows carries on in the next, from the segment the last one named.
5. **Ask.** Beside the sitting, an assistant answers questions about the lesson from Wikipedia or the official Python documentation, choosing which to look in, and each quote it relies on is looked for in the excerpt it came from.

Its rules:

- **The story comes first.** The unit's story channel sits just before the tutor's, and every sitting opens with a link to it: the whole picture, then the detail.
- **Each segment is taught from its complete text.** Nothing is reordered, and an exercise is set as work for the learner rather than solved for them.
- A grounded repository's chapter is given whole to every sitting of its unit; it is not yet cut along the segments. Measured in the Sandbox on fly-in's first three units: the sitting's own checks 47% without it, 75% with it.
- **Difficulty bands are off.** Every unit is taught at a default level, and the tutor says so.
- `pace` bounds how many segments one sitting teaches. A unit that needs another sitting gets one rather than a faster first one.
- **Never state the answer to a question that is still open.** A pattern match cannot decide that, so the audit beside each turn is mechanical and lists what it did not check. The separate scaffold auditor runs only in the terminal skill.
- A sitting is not a measurement. Reading a transcript tells you whether the tutor is any good; it does not tell you what the learner knows.
- A unit with no figures is told so in as many words. The section used to be omitted when it was empty, which left no way to tell an empty list from one that failed to load.

The file is the conversation. There is no session to lose: every turn replays the unit's material and the transcript so far, which costs input tokens and buys a sitting that survives a restart of anything.

Its files: `services/ingest/pipeline/teach.py`, `services/ingest/pipeline/sitting.py`, `services/ingest/pipeline/assistant.py`, `packages/tutor/config/`.

## 9. Diagram

What each sitting taught, kept as nodes and read beside the tutor.

- **Reads:** a sitting's transcript and the unit it taught
- **Writes:** knowledge/taught/<source>/<unit>.json, and services/formal/Formal/Taught/ for each node's Lean
- **Runs:** a model call
- **Costs:** Nothing to read. Keeping a sitting is a few model calls a node and a Lean check a round, minutes and up to a dollar or two on Claude Sonnet; the learner presses it at the end of a sitting, never the system on its own.

What it does:

1. At the end of a sitting, the learner keeps what it taught: each piece of mathematics the tutor taught becomes a node, in the tutor's words, then as mathematics, then in homotopy type theory in the shape it was taught, checked in Lean or Agda.
2. This stage shows this source's nodes, opening on the unit the tutor is on; Diagrams shows every source's.
3. The tutor and this stage follow each other: the unit open in one is the unit the other opens on.

Its rules:

- **A node represents what was taught, not the whole unit.** Keeping a sitting reads that sitting's transcript; what the tutor did not teach is not kept.
- A sitting is kept when the learner says so, because it costs model calls and is theirs to decide.

The stage counts the units that have kept something from a sitting.

Its files: `apps/web/src/components/c/SourceDiagram.tsx`, `apps/web/src/components/TaughtFromSitting.tsx`, `services/ingest/pipeline/taught.py`.

## 10. Correspondences

The last stage: what else the mathematics this source taught is, in another field, each correspondence decided by Lean.

- **Reads:** a kept node's checked Lean (knowledge/taught/, services/formal/Formal/Taught/), and Mathlib's index
- **Writes:** discoveries/<id>.json, a run started from the node (`from: node:<source>/<unit>/<seq>/<node>`)
- **Runs:** a model call
- **Costs:** A run is roughly 50 cents to a dollar on Sonnet and 10 to 15 minutes, Lean checking every claim; the learner starts it, one node at a time.

What it does:

1. Pick a node kept from one of this source's sittings whose Lean was checked; its Lean is the structure a run starts from.
2. The run is the Correspondences engine's own: properties derived and checked, partners found by how they behave, analogies tested law by law, correspondences proposed and checked in Lean, the best grown in a second round.
3. What it proves is what the source's mathematics also is elsewhere: a bijection with binary trees, a ring isomorphism, a group it represents.

Its rules:

- **Lean decides what stands**, as on the Correspondences page; a restatement of what was given is marked and never counted as found.
- It is the last stage because it needs what every stage before it made: a unit taught, a node kept, its Lean checked.
- The engine is measured in the sandbox on blind structures (set `discover-core`), so a change to it is judged before it is trusted here.

The stage counts the runs started from this source's nodes; the page lists only those, beside the source's nodes that can start one.

Its files: `apps/web/src/app/books/[slug]/page.tsx`, `apps/web/src/components/b/Correspond.tsx`, `services/ingest/pipeline/discover.py`.

# Reference: A repository

A pipeline, stage by stage, as the code describes it. From a local path or a repository URL to lessons with a tutor.

A repository is already text, so nothing is converted. Its code is read into a graph of what depends on what, a model plans where to start and which files make up each unit, and those units are segmented and taught like any other source.

## 1. Resolve

The repository is located, and cloned only if it is not already here.

- **Reads:** a local path or a repository URL
- **Writes:** nothing, when it is already on disk
- **Runs:** on this machine
- **Costs:** Nothing for a local path; one shallow clone otherwise.

What it does:

1. A path is used where it lies.
2. A URL is cloned at depth one, with no tags, no submodules and the hooks path pointed at nothing.
3. A clone that is already there is reused rather than fetched again.

Its rules:

- A clone is shallow, takes no submodules and runs with hooks disabled. A repository is untrusted input, and a hook is executable.
- Only a recognised repository URL is cloned. Anything else has to be a directory that already exists, or the stage stops.
- Nothing is copied into the library. The repository is already on the machine, so everything derived lands in the state directory beside the other artefacts.

The library exists for material that cannot be recovered -- a converted book beside its PDF, a transcript whose audio is gone. A repository is neither: it has its own origin and its own history, so copying it in would mean storing a worse copy of something that already versions itself.

Its files: `services/ingest/pipeline/codebase.py`.

## 2. Survey

What the system is: its stack, its entry points, its areas and its commands.

- **Reads:** the repository, for reading only
- **Writes:** packages/tutor/state/<repo>/survey.json and codebase.json
- **Runs:** on this machine
- **Costs:** Seconds. It opens files and closes them.

What it does:

1. Walk the tree, skipping everything that is not source: version control, virtual environments, caches, build output, lockfiles, minified bundles and binaries.
2. Mark anything over the size cap as oversized, rather than dropping it.
3. Classify what is left as prose, code or data, and count the languages.
4. Name the stack from whichever manifests are present.
5. Find the entry points: files named like one, or a top-level module that runs itself.
6. Lift the commands a person would run out of the make targets and the package scripts.
7. Group the files by top-level directory into areas, heaviest first, and ask git for the branch and commit.

Its rules:

- **Nothing in a repository is ever executed.** Not a build, not a test, not a hook, not a script. The survey records the test command as *text* so a person can run it.
- The one command this stage runs is git, read-only, and only where there is a checkout to ask. Never a fetch, never a write: a survey that mutated the thing it surveyed would be a bug.
- A file over the size cap is marked, not dropped, so the shape of the area stays honest.
- Everything here is read off the tree and the manifests, so it costs nothing and **cannot invent**. The judgements -- where to begin, what a design is for -- belong to the plan and the tutor.

Skipping the environment is most of the work. A checkout can be hundreds of megabytes on disk and a fraction of a percent of that in actual source; the difference is a virtual environment, a type-checker cache and compiled files. Reading those would bury the thing being learned under machine output.
A repository is untrusted input, and the one safe thing to do with untrusted input is read it.
The survey deliberately stops short of understanding. It is the structural half -- stack, entry points, areas, tests, commands -- and it is separate precisely because it is the half that cannot be wrong in an interesting way.

Its files: `services/ingest/pipeline/codebase.py`.

## 3. Graph

What depends on what, read from the code: between files, inside a file, and along one function's path.

- **Reads:** every source file in the repository, for reading only
- **Writes:** packages/tutor/state/<repo>/codegraph.json
- **Runs:** on this machine
- **Costs:** Seconds, with no model and nothing executed. It is built when the repository is added, and can be built again from its page.

What it does:

1. Find what each file imports, and resolve each import to a file in the repository where it names one.
2. Find each file's functions, classes and methods: with Python's own parser for Python, and by pattern for JavaScript and TypeScript.
3. For each function, find which other functions it refers to, in its own file and through its imports.
4. Name the groups of files that depend on each other.

Its rules:

- **Nothing in the repository is run.** A parser builds a tree of the code and does not execute it.
- **Each file says how far it can be trusted:** read by a parser, found by pattern, or imports only.
- A method called on an object cannot be followed without running type inference, so it is not drawn. A missing link means not found, not absent.
- Tests are left out, because they import everything and would crowd out the real structure.

Foundations sit on the left and what depends on them on the right, so the order to read a repository in can be seen from the drawing.

Its files: `services/ingest/pipeline/codegraph.py`, `services/ingest/pipeline/imports.py`.

## 4. Plan

A model reads the graph and decides where to start, and what to teach in what order.

- **Reads:** codegraph.json, the survey's entry points, and the README
- **Writes:** codeplan.json, and the text and units the later stages read
- **Runs:** a model call
- **Costs:** One call for the whole repository, and a second only when the first answer is refused.

What it does:

1. List every source file so that it follows what it depends on, with its size, functions and links.
2. Ask for the one file a newcomer should read first, and an ordered list of units, each a group of files teaching one idea.
3. Check that every file is in exactly one unit or is skipped with a reason, and send any faults back for one retry.
4. Write the units as hidden text, with each function as its own block so a segment can end at a function.
5. **Grounded, the other approach** (after PocketFlow-Tutorial-Codebase-Knowledge, tried first in the sandbox's codestudy task): a model finds the repository's core abstractions, ideas that may span files, relates them and orders them for a newcomer, and writes a chapter on each. Each abstraction becomes a unit, split into parts when it is longer than a sitting. Every relationship is checked against the graph, every chapter's code is quoted as written or labelled simplified, and the study is kept in codestudy.json and shown under the plan. A study reviewed in the sandbox can be adopted as it is, with no model asked.

Its rules:

- **The model decides and the code checks.** A plan that loses a file or invents one is refused, and the last good plan stays in place.
- A unit too large to learn in one go is refused, unless it is a single large file.
- Nobody reads the text it writes. A repository is logically readable already, so the Convert and Partition pages redirect here.
- A file taught before something it depends on is allowed and shown, since starting from the entry point can be the clearer way in.
- A new plan changes what each unit holds, so all segments are discarded and any sittings are moved aside rather than deleted.

The graph can say what depends on what. It cannot say where a person should begin, which is a judgement about what makes the rest make sense.

Its files: `services/ingest/pipeline/codeplan.py`, `services/ingest/pipeline/codestudy.py`, `apps/web/src/components/CodePlan.tsx`.

## 5. Segment

Each unit is cut into contiguous teachable segments, at the points where its explanation stops, and may be planned into its ideas ahead of a sitting. The channel is called Ideas.

- **Reads:** one unit of the plan, and the graph's call links inside it
- **Writes:** segments/<unit>.seg.json; a unit planned into ideas, packages/tutor/state/<source>/plans/<unit>.json
- **Runs:** a model call
- **Costs:** One call per unit, on the cheapest model by default, with every tool off. A second only when the first answer is refused.

What it does:

1. Take the unit's code and number its entries in order, where one function, or the code around the functions, is one entry.
2. Add which entries call which, from the graph, as evidence for where a job begins and ends.
3. Ask one question: at which points does the explanation reach a natural stopping point before another instructional progression begins?
4. Check that the answer is a rising list of sentence numbers inside the unit.
5. Turn the numbers into character offsets, so each segment is a slice of the original text.
6. Write the segments only if the answer passes. A refused answer leaves the unit as it was.
7. Planned into ideas (for a sitting read straight through, crux first): the unit's sentences are numbered and a model plans its ideas, each the sentences that teach it and the ideas it needs; code checks the plan, it is repaired twice at most, settled so every sentence belongs to an idea or is furniture, and grouped into sittings. The learner can read the plan before any sitting; the sitting that starts later reads it instead of planning again.

Its rules:

- **The model names positions and nothing else.** No concepts, no summaries and no titles.
- **Joined in order, the segments are the unit exactly.** Nothing is dropped, moved or rewritten, so a gap or an overlap cannot be written down.
- A display equation, code block, table or image counts as one sentence, and a heading stays with what follows it, so a cut can never split one or end on one.
- **A cut falls between functions, never inside one,** however long the function is. A call link is evidence and not a rule, because a widely used helper can stand on its own.
- A result remembers the text it was cut from. If that text changes, the page says the segments are out of date and the tutor will not teach from them.
- Segmenting a whole source skips the units already done, so a failed run only has the rest to do.

Keeping the order is the point. The plan set the order of the files and the source set the order of the functions, and this only decides where to stop.

Its files: `services/ingest/pipeline/teachable.py`, `services/ingest/pipeline/planideas.py`, `services/ingest/pipeline/unitplan.py`.

## 6. Teach

The segments are taught one at a time, in the author's order, after the unit's story has given the whole picture.

- **Reads:** the unit's segments, with their complete text; for a repository planned the grounded way, the unit's chapter in the study too
- **Writes:** packages/tutor/state/<source>/sittings/
- **Runs:** with a person
- **Costs:** A call per turn. The transcript is kept on disk as it goes.

What it does:

1. **Build.** Assemble the prompt from the tutor's config, with the unit's code marked into its segments, and tell the tutor to read it as a program. When the repository was planned the grounded way, the unit's chapter follows as the tutor's teaching plan: start from its use case, reuse its analogies, follow its order, and quote only the unit's own code.
2. **Teach.** Run one segment per beat, in order, with its whole text, including its exercises and captions.
3. **Check.** Ask a checkpoint at the end of each segment, before the next begins, with a hint ladder that starts by asking rather than telling.
4. **Continue.** A unit with more segments than one sitting allows carries on in the next, from the segment the last one named.
5. **Ask.** Beside the sitting, an assistant answers questions about the lesson from Wikipedia or the official Python documentation, choosing which to look in, and each quote it relies on is looked for in the excerpt it came from.

Its rules:

- **The story comes first.** The unit's story channel sits just before the tutor's, and every sitting opens with a link to it: the whole picture, then the detail.
- **Each segment is taught from its complete text.** Nothing is reordered, and an exercise is set as work for the learner rather than solved for them.
- A grounded repository's chapter is given whole to every sitting of its unit; it is not yet cut along the segments. Measured in the Sandbox on fly-in's first three units: the sitting's own checks 47% without it, 75% with it.
- **Difficulty bands are off.** Every unit is taught at a default level, and the tutor says so.
- `pace` bounds how many segments one sitting teaches. A unit that needs another sitting gets one rather than a faster first one.
- **Never state the answer to a question that is still open.** A pattern match cannot decide that, so the audit beside each turn is mechanical and lists what it did not check. The separate scaffold auditor runs only in the terminal skill.
- A sitting is not a measurement. Reading a transcript tells you whether the tutor is any good; it does not tell you what the learner knows.
- A unit with no figures is told so in as many words. The section used to be omitted when it was empty, which left no way to tell an empty list from one that failed to load.

The file is the conversation. There is no session to lose: every turn replays the unit's material and the transcript so far, which costs input tokens and buys a sitting that survives a restart of anything.

Its files: `services/ingest/pipeline/teach.py`, `services/ingest/pipeline/sitting.py`, `services/ingest/pipeline/assistant.py`, `packages/tutor/config/`.

## 7. Diagram

What each sitting taught, kept as nodes and read beside the tutor.

- **Reads:** a sitting's transcript and the unit it taught
- **Writes:** knowledge/taught/<source>/<unit>.json, and services/formal/Formal/Taught/ for each node's Lean
- **Runs:** a model call
- **Costs:** Nothing to read. Keeping a sitting is a few model calls a node and a Lean check a round, minutes and up to a dollar or two on Claude Sonnet; the learner presses it at the end of a sitting, never the system on its own.

What it does:

1. At the end of a sitting, the learner keeps what it taught: each piece of mathematics the tutor taught becomes a node, in the tutor's words, then as mathematics, then in homotopy type theory in the shape it was taught, checked in Lean or Agda.
2. This stage shows this source's nodes, opening on the unit the tutor is on; Diagrams shows every source's.
3. The tutor and this stage follow each other: the unit open in one is the unit the other opens on.

Its rules:

- **A node represents what was taught, not the whole unit.** Keeping a sitting reads that sitting's transcript; what the tutor did not teach is not kept.
- A sitting is kept when the learner says so, because it costs model calls and is theirs to decide.

The stage counts the units that have kept something from a sitting.

Its files: `apps/web/src/components/c/SourceDiagram.tsx`, `apps/web/src/components/TaughtFromSitting.tsx`, `services/ingest/pipeline/taught.py`.

## 8. Correspondences

The last stage: what else the mathematics this source taught is, in another field, each correspondence decided by Lean.

- **Reads:** a kept node's checked Lean (knowledge/taught/, services/formal/Formal/Taught/), and Mathlib's index
- **Writes:** discoveries/<id>.json, a run started from the node (`from: node:<source>/<unit>/<seq>/<node>`)
- **Runs:** a model call
- **Costs:** A run is roughly 50 cents to a dollar on Sonnet and 10 to 15 minutes, Lean checking every claim; the learner starts it, one node at a time.

What it does:

1. Pick a node kept from one of this source's sittings whose Lean was checked; its Lean is the structure a run starts from.
2. The run is the Correspondences engine's own: properties derived and checked, partners found by how they behave, analogies tested law by law, correspondences proposed and checked in Lean, the best grown in a second round.
3. What it proves is what the source's mathematics also is elsewhere: a bijection with binary trees, a ring isomorphism, a group it represents.

Its rules:

- **Lean decides what stands**, as on the Correspondences page; a restatement of what was given is marked and never counted as found.
- It is the last stage because it needs what every stage before it made: a unit taught, a node kept, its Lean checked.
- The engine is measured in the sandbox on blind structures (set `discover-core`), so a change to it is judged before it is trusted here.

The stage counts the runs started from this source's nodes; the page lists only those, beside the source's nodes that can start one.

Its files: `apps/web/src/app/books/[slug]/page.tsx`, `apps/web/src/components/b/Correspond.tsx`, `services/ingest/pipeline/discover.py`.

# Reference: A document (before hybrid)

A pipeline, stage by stage, as the code describes it. From a Markdown file to lessons with a tutor.

Text that is already text: notes, a paper written in Markdown, or this system's own manual given back to it to be taught. Nothing to convert; its headings are its chapters. New Markdown comes in as a hybrid source; documents made before it, and the manual, still work this way.

## 1. Put in

A Markdown file becomes a source: its text kept as it is, registered so the shelf lists it.

- **Reads:** a Markdown file
- **Writes:** packages/tutor/state/<slug>/book.md (the text, under a short header) and document.json (its registration)
- **Runs:** on this machine
- **Costs:** Nothing.

What it does:

1. Add a source, A document: choose a .md or .txt file and give it a title. Or, in the machine's How it works, Learn this system gives the system its own manual (docs/MORPHE.md).
2. The title becomes the source's name (lower case, words joined by hyphens); a header of its own frontmatter is dropped, and the text is kept as it is under a header naming the source.
3. document.json registers it, so the shelf lists it as a document and its room opens at Partition: there is nothing to convert, and Clean does not apply to text with no pages.

Its rules:

- A name another kind of source already holds is refused, so a document never writes over a playlist or a repository.
- Putting in a document of the same name refreshes it: the stages after it see their outputs are out of date, and sittings already taught stay as they were.
- At most 4 MB of text.

It was made so the system could be taught itself: its manual, generated from this same map, goes in as a document and comes out as sittings, the way any book does.

Its files: `apps/web/src/app/api/sources/document/route.ts`.

## 2. Partition

Each chapter is cut into units small enough to teach.

- **Reads:** book.md, and page_index.json where there is one
- **Writes:** partition.json
- **Runs:** a model call
- **Costs:** About a second by the headings alone, and free. With a model, a call for each long chapter: about a cent on Haiku, or free and slower on the local model.

What it does:

1. Scan the file for headings, fence-aware, and read the chapter markers the stitch left behind.
2. Classify each chapter by its name, and by its size and position: front matter, body, or back matter.
3. Count prose words, skipping blank lines, headings, table rules, image links, HTML comments and raw tables, so only the text a person would read is counted.
4. A chapter under the threshold is one unit, whole.
5. With a model chosen, each chapter over the threshold has its headings read first, one chapter at a time, for the chapters it holds of its own: a book whose top level is its parts puts every chapter one level down. The model names headings and nothing else; a unit starts at each one kept, and each is cut by the rule below.
6. A chapter over it is cut on its own section headings, in two moves. First *how many* pieces: fill each one to the brim, which uses the fewest. Then *where* they fall: arrange that many pieces as evenly as the headings allow, by minimising the sum of their squared sizes.
7. Record the sections beside the units, and which unit each one landed in.
8. Record each unit's line range, word count, headings and page span, and flag any unit still over the threshold.

Its rules:

- **Every boundary in the output is one the author wrote.** Nothing is ever cut at an arbitrary word count.
- **A model finds chapters; code makes the cut.** A model asked for the cuts as well got the word sums wrong, so it is asked only which headings begin a chapter. A heading that names a kind of text (exercises, notes) or a numbered statement (a definition, a theorem) is refused whatever it says, and a chapter whose answer cannot be used is cut by its headings alone, so the worst a model can do is the cut there was without one. What it named and what was kept is recorded in partition.json.
- A section heading is a cut *point*, not a unit. Otherwise a long chapter of many short sections becomes a pile of scraps.
- Front and back matter are recorded whole and never cut. There is nothing authored to cut a bibliography on and nobody is taught from one, but a citation still has to be able to point at it.
- A section bigger than the threshold on its own comes back as one oversized piece, flagged, rather than cut somewhere its author did not. A chapter with no sub-headings at all is flagged twice over.
- The index records the file's line and byte count, so a reader can tell whether its line numbers still describe the file rather than quietly pointing at the wrong lines.

This is the opposite of walking the text accumulating words toward a target, and the two disagree about what a boundary is *for*. A size walk gives even pieces and arbitrary edges -- every cut lands wherever the counter ran out, which is usually mid-argument. This gives no arbitrary edges at all.
Filling each piece to the brim is the obvious way to do that and it is **not** what happens, because it strands the remainder in a stub -- a long chapter comes out as three full pieces and one short one, and the short one is an artefact of the arithmetic rather than anything in the text. So filling is used only to settle how many pieces there should be, and then that many are arranged as evenly as the authored boundaries permit. Nothing is added or lost by the rearrangement; the spread just halves.
The sections are recorded next to the cut, which answers a question the units alone cannot. Looking at a unit you can only ask whether it is the right size. Looking at the sections it covers you can ask whether it is in the right *place*, which is the better question.
The threshold is a measurement rather than a preference. Set it too low and sub-headings overflow on their own, so the rule cannot be satisfied by cutting on authored boundaries at all; set it too high and the pieces run from a page to a chapter. It sits at the largest value whose spread is still tight and the smallest at which nothing overflows.
It is local and cheap on purpose. Every decision about how to divide a source was deliberately moved off the stage that costs GPU time, so that getting one wrong costs seconds.

Its files: `services/ingest/pipeline/partition.py`, `services/ingest/pipeline/partmodel.py`.

## 3. Segment

Each unit is cut into contiguous teachable segments, at the points where its explanation stops, and may be planned into its ideas ahead of a sitting. The channel is called Ideas.

- **Reads:** one unit of book.md
- **Writes:** segments/<unit>.seg.json; a unit planned into ideas, packages/tutor/state/<source>/plans/<unit>.json
- **Runs:** a model call
- **Costs:** One call per unit, on the cheapest model by default, with every tool off. A second only when the first answer is refused.

What it does:

1. Slice the unit's line range out of the stitched file and number its sentences in their original order.
2. Ask one question: at which points does the explanation reach a natural stopping point before another instructional progression begins?
3. Check that the answer is a rising list of sentence numbers inside the unit.
4. Turn the numbers into character offsets, so each segment is a slice of the original text.
5. Write the segments only if the answer passes. A refused answer leaves the unit as it was.
6. Planned into ideas (for a sitting read straight through, crux first): the unit's sentences are numbered and a model plans its ideas, each the sentences that teach it and the ideas it needs; code checks the plan, it is repaired twice at most, settled so every sentence belongs to an idea or is furniture, and grouped into sittings. The learner can read the plan before any sitting; the sitting that starts later reads it instead of planning again.

Its rules:

- **The model names positions and nothing else.** No concepts, no summaries and no titles.
- **Joined in order, the segments are the unit exactly.** Nothing is dropped, moved or rewritten, so a gap or an overlap cannot be written down.
- A display equation, code block, table or image counts as one sentence, and a heading stays with what follows it, so a cut can never split one or end on one.
- Exercises, notes and captions are material for the tutor, and stay where the book placed them.
- A result remembers the text it was cut from. If that text changes, the page says the segments are out of date and the tutor will not teach from them.
- Segmenting a whole source skips the units already done, so a failed run only has the rest to do.

Keeping the original order is the point. A segment is taught from its full text, and the author's progression survives because nothing was reordered to make the cut.

Its files: `services/ingest/pipeline/teachable.py`, `services/ingest/pipeline/planideas.py`, `services/ingest/pipeline/unitplan.py`.

## 4. Teach

The segments are taught one at a time, in the author's order, after the unit's story has given the whole picture.

- **Reads:** the unit's segments, with their complete text; for a repository planned the grounded way, the unit's chapter in the study too
- **Writes:** packages/tutor/state/<source>/sittings/
- **Runs:** with a person
- **Costs:** A call per turn. The transcript is kept on disk as it goes.

What it does:

1. **Build.** Assemble the prompt from the tutor's config, with the unit's text marked into its segments.
2. **Teach.** Run one segment per beat, in order, with its whole text, including its exercises and captions.
3. **Check.** Ask a checkpoint at the end of each segment, before the next begins, with a hint ladder that starts by asking rather than telling.
4. **Continue.** A unit with more segments than one sitting allows carries on in the next, from the segment the last one named.
5. **Ask.** Beside the sitting, an assistant answers questions about the lesson from Wikipedia or the official Python documentation, choosing which to look in, and each quote it relies on is looked for in the excerpt it came from.

Its rules:

- **The story comes first.** The unit's story channel sits just before the tutor's, and every sitting opens with a link to it: the whole picture, then the detail.
- **Each segment is taught from its complete text.** Nothing is reordered, and an exercise is set as work for the learner rather than solved for them.
- A grounded repository's chapter is given whole to every sitting of its unit; it is not yet cut along the segments. Measured in the Sandbox on fly-in's first three units: the sitting's own checks 47% without it, 75% with it.
- **Difficulty bands are off.** Every unit is taught at a default level, and the tutor says so.
- `pace` bounds how many segments one sitting teaches. A unit that needs another sitting gets one rather than a faster first one.
- **Never state the answer to a question that is still open.** A pattern match cannot decide that, so the audit beside each turn is mechanical and lists what it did not check. The separate scaffold auditor runs only in the terminal skill.
- A sitting is not a measurement. Reading a transcript tells you whether the tutor is any good; it does not tell you what the learner knows.
- A unit with no figures is told so in as many words. The section used to be omitted when it was empty, which left no way to tell an empty list from one that failed to load.

The file is the conversation. There is no session to lose: every turn replays the unit's material and the transcript so far, which costs input tokens and buys a sitting that survives a restart of anything.

Its files: `services/ingest/pipeline/teach.py`, `services/ingest/pipeline/sitting.py`, `services/ingest/pipeline/assistant.py`, `packages/tutor/config/`.

## 5. Diagram

What each sitting taught, kept as nodes and read beside the tutor.

- **Reads:** a sitting's transcript and the unit it taught
- **Writes:** knowledge/taught/<source>/<unit>.json, and services/formal/Formal/Taught/ for each node's Lean
- **Runs:** a model call
- **Costs:** Nothing to read. Keeping a sitting is a few model calls a node and a Lean check a round, minutes and up to a dollar or two on Claude Sonnet; the learner presses it at the end of a sitting, never the system on its own.

What it does:

1. At the end of a sitting, the learner keeps what it taught: each piece of mathematics the tutor taught becomes a node, in the tutor's words, then as mathematics, then in homotopy type theory in the shape it was taught, checked in Lean or Agda.
2. This stage shows this source's nodes, opening on the unit the tutor is on; Diagrams shows every source's.
3. The tutor and this stage follow each other: the unit open in one is the unit the other opens on.

Its rules:

- **A node represents what was taught, not the whole unit.** Keeping a sitting reads that sitting's transcript; what the tutor did not teach is not kept.
- A sitting is kept when the learner says so, because it costs model calls and is theirs to decide.

The stage counts the units that have kept something from a sitting.

Its files: `apps/web/src/components/c/SourceDiagram.tsx`, `apps/web/src/components/TaughtFromSitting.tsx`, `services/ingest/pipeline/taught.py`.

## 6. Correspondences

The last stage: what else the mathematics this source taught is, in another field, each correspondence decided by Lean.

- **Reads:** a kept node's checked Lean (knowledge/taught/, services/formal/Formal/Taught/), and Mathlib's index
- **Writes:** discoveries/<id>.json, a run started from the node (`from: node:<source>/<unit>/<seq>/<node>`)
- **Runs:** a model call
- **Costs:** A run is roughly 50 cents to a dollar on Sonnet and 10 to 15 minutes, Lean checking every claim; the learner starts it, one node at a time.

What it does:

1. Pick a node kept from one of this source's sittings whose Lean was checked; its Lean is the structure a run starts from.
2. The run is the Correspondences engine's own: properties derived and checked, partners found by how they behave, analogies tested law by law, correspondences proposed and checked in Lean, the best grown in a second round.
3. What it proves is what the source's mathematics also is elsewhere: a bijection with binary trees, a ring isomorphism, a group it represents.

Its rules:

- **Lean decides what stands**, as on the Correspondences page; a restatement of what was given is marked and never counted as found.
- It is the last stage because it needs what every stage before it made: a unit taught, a node kept, its Lean checked.
- The engine is measured in the sandbox on blind structures (set `discover-core`), so a change to it is judged before it is trusted here.

The stage counts the runs started from this source's nodes; the page lists only those, beside the source's nodes that can start one.

Its files: `apps/web/src/app/books/[slug]/page.tsx`, `apps/web/src/components/b/Correspond.tsx`, `services/ingest/pipeline/discover.py`.

# Reference: The knowledge graph

A part of the system, piece by piece, as the code describes it. From what a sitting taught to nodes in four layers: the tutor's words, mathematics, its form in homotopy type theory as it was taught, and its check in Lean or Agda.

Only what mathematics can state is kept, each piece as it was taught, then stated and checked. What a sitting taught that cannot be stated is listed apart, with why.

## 1. What was taught

Each piece of mathematics a sitting taught, kept as a node: in the tutor's words, as mathematics, in homotopy type theory in the shape it was taught, and checked in Lean or Agda.

- **Reads:** one sitting's transcript and the unit it taught
- **Writes:** knowledge/taught/<source>/<unit>.json, and services/formal/Formal/Taught/ for each node's Lean
- **Runs:** a model call
- **Costs:** A few model calls a node, Claude Sonnet by default, and a Lean check a round: minutes, and cents to a dollar or two a sitting. Only when the learner presses Keep what was taught.

What it does:

1. At the end of a sitting, the learner keeps what it taught. A model reads the tutor's turns and the unit and lists each piece of mathematics taught: its words are the tutor's own, an excerpt located in the transcript, beside the book's sentence they explain, located in the unit. What was taught that mathematics cannot state is listed apart, with why.
2. A node is mathematics as the book states it, or structure: not stated as mathematics but meaningful with a mathematical shape, a few types and one law in one of four shapes: a decision (a rule choosing by a condition), an order (one thing rises or falls with another), a decomposition (every thing of a kind splits into given parts) or a correspondence (a map between two domains that keeps a named relation). Its form names the shape and the law that states it. What needs prose to state is not a node.
3. Step one: the node as mathematics, in notation and read in plain English, each symbol said.
4. Step two: its form in homotopy type theory: a context, types and type families each with a level (prop, set, higher), the maps and elements taught, and laws written as types, each pointing at the sentence that states it by its number. The shape it was taught in is part of the form: composites (maps in order), squares (two composites joined by one of its laws), recursions (the map, what it recurses on, the laws that are its base and step). Code checks that maps compose, a square's sides meet, a step has its map on both sides, and that a composite, commutative or recursive framing shows its shape.
5. A type is higher only when what was taught shows it: a need for higher paths takes a law about paths between paths, univalence an equivalence. A claim no law shows is taken back by code (the need dropped, the type a set) and recorded, so the node is not lost over it.
6. Step three: the route is code's. Lean's equality is a proposition, so a form goes to Lean with Mathlib, as a translation in which every law must arrive under its own name, only when every type is a set or a proposition and it needs no univalence or higher inductive types; anything else stays in HoTT and Cubical Agda checks it. Both go through lint, check and repair rounds; a last round may admit proofs (sorry, or a postulate), never statements.
7. Each law is then marked: proved; true by definition, when its proof only unfolds what the draft defined (right for a book's definition, empty for a claim); admitted; or missing.
8. Diagrams opens on them: each node in its four layers, its form drawn. `taught.py --redo S1-N4,...` runs steps two and three again for chosen nodes alone; `--reconsider` reads again only what was set aside as not mathematics, keeping what is structure and splitting what was bundled.

Its rules:

- **Represent how it was taught, not the thing.** The same idea can be put together many ways; the node holds the one the book used, as structure in the form rather than a label beside it.
- **Step two is measured.** The sandbox's Form task scores it on frozen nodes against keys: the facts taught, the shape, the checker.
- **Every word is located.** The tutor's words are found in the transcript and the book's sentence in the unit; a node whose quotes cannot be found is dropped and recorded.
- **Only what is meaningful.** Structure is kept sparingly: a shape the lesson leans on, not every sentence that could be written as a law.
- Nothing that mathematics cannot state becomes a node. Nodes connect in the knowledge graph built from them (the next stages), not in their records.
- Extracting a sitting again replaces only the nodes from that sitting.

It replaced a knowledge base of unit ologs and a central graph, cleared on 2026-11-13: those read whole units into concepts and relations, much of it noise and hard to read. A node here starts from what was actually taught, in words the learner has already read.

Its files: `services/ingest/pipeline/taught.py`, `services/ingest/tests/test_taught.py`, `services/agda/taught.agda-lib`, `services/ingest/pipeline/workflows/form.py`, `services/ingest/pipeline/sandbox_tasks/form.py`, `apps/web/src/components/TaughtFromSitting.tsx`, `apps/web/src/components/c/Taught.tsx`, `apps/web/src/lib/taught.ts`, `apps/web/src/lib/taughttypes.ts`, `apps/web/src/app/api/taught/route.ts`.

## 2. The Lean library

Formalizations of what the sources teach, written in Lean 4 with Mathlib, in `services/formal/`.

- **Reads:** the sources, read by whoever writes the Lean
- **Writes:** services/formal/Formal/*.lean
- **Runs:** with a person
- **Costs:** Nothing to run. Lean and Mathlib's prebuilt files take about 6 GB on D:.

What it does:

1. A file names the source it formalizes in its first lines: `-- source: <slug>` and `-- reads: <where in the source>`.
2. `Formal/Learn.lean` holds the category of learners from *Backprop as Functor* (Fong, Spivak, Tuyéras): a learner is parameters, a forward pass, an update and a request, and learners compose. Associativity and identity are proved, up to relabelling the parameters, and gradient descent is a learner.
3. `Formal/GAN.lean` holds the GAN game: the optimal discriminator at a point and the game's value when the generator matches the data are proved, and the two players are learners, the generator trained through the discriminator by composition.
4. `Formal/Auto/` holds what a model drafted, one module per unit, and `Formal/Auto.lean` imports them all.

Its rules:

- **A `sorry` may be committed; a false statement may not.** A theorem is stated with the hypotheses it needs to be true, and says where in the literature it comes from.
- Two theorems are stated and admitted for now: backpropagation is composition (Theorem 3.2 of *Backprop as Functor*, for the request), and Goodfellow's Theorem 1.
- The project pins Lean and Mathlib together (`lean-toolchain`, `lakefile.toml`); moving one means moving both and fetching Mathlib's cache again.

Formal and not general, on purpose. Representing everything a source says would mean drawing edges nobody can check; restricting the graph to what Lean accepts means an edge is a fact, a node says exactly how far it is proved, and two topics meet where their definitions really do. GANs connect to backpropagation because the generator's learner is a composition of learners, not because both mention gradients.

Its files: `services/formal/Formal/Learn.lean`, `services/formal/Formal/GAN.lean`, `services/formal/lakefile.toml`, `services/formal/README.md`.

## 3. Check

Lean builds the library, and only what it accepts is kept.

- **Reads:** services/formal/
- **Writes:** services/formal/.lake/ (compiled, git-ignored)
- **Runs:** on this machine
- **Costs:** About a minute for the library; about half a minute to check one draft, most of it loading Mathlib.

What it does:

1. `lake build` compiles every module against Mathlib's prebuilt files.
2. A draft is checked on its own with `lake env lean`, in `services/formal/.drafts/`, before it joins the library.
3. Errors are read from Lean's and Lake's output, file and line, with the lines that follow them.

Its rules:

- A build that fails keeps the last good graph, marked as stale, with the errors beside it.
- Elan lives in `D:\lean\elan`; the stage finds `lake` through `KE_ELAN_HOME`, `ELAN_HOME`, then that folder, then PATH.

Lean is the referee and the only one. Nothing about a declaration's status comes from a model or from the page: it is what the kernel accepted.

Its files: `services/formal/lean-toolchain`, `services/formal/lakefile.toml`, `services/ingest/pipeline/formalgraph.py`.

## 4. Export

Lean lists every declaration: its statement, its lines, what it uses, and whether anything beneath it is admitted.

- **Reads:** the built library
- **Writes:** services/formal/graph.json (git-ignored)
- **Runs:** on this machine
- **Costs:** About thirty seconds, most of it importing Mathlib.

What it does:

1. `Export.lean` imports the library with Mathlib's extensions loaded, so statements print in Lean's notation.
2. For each declaration: its kind, its type, its statement as the infoview shows a goal (the explicit hypotheses, then `⊢` and what is to be shown), its docstring and its lines.
3. What it uses is read from its elaborated term. Uses inside the library are edges; uses in Mathlib are kept as names, without instances, type classes, structure projections or tactics' inner workings.
4. Which axioms it rests on, at any depth. An admitted proof is the axiom `sorryAx`.
5. `formalgraph.py` folds structure fields into their structure, drops what Lean generated for itself, and marks each node proved, defined, `sorry`, or resting on a `sorry`.

Its rules:

- **Every edge is a use Lean found in a finished term.** A missing edge means no use.
- **Any axiom past Lean's standard three (`propext`, `Classical.choice`, `Quot.sound`) is a gap, exactly as `sorry` is.**
- A drafted module's names are shown without their long namespace, and its sidecar adds its informal list.

Status comes from the axioms and not from searching proofs for the word `sorry`, because the axioms are Lean's own answer and they reach through every use: a theorem proved on an admitted lemma is marked as resting on it.

Its files: `services/formal/Export.lean`, `services/ingest/pipeline/formalgraph.py`, `services/ingest/tests/test_formalgraph.py`.

## 5. Diagrams

What sittings taught, a node at a time in its four layers; and the Lean library beneath, files and their definitions and theorems as categories.

- **Reads:** knowledge/taught/ and services/formal/graph.json
- **Writes:** nothing
- **Runs:** on this machine
- **Costs:** Nothing.

What it does:

1. It opens on what was taught: the nodes on the left, by source and unit, and the picked one on the right in the order it was made. The tutor's words beside the book's sentence; the mathematics, set by KaTeX, read in plain English with each symbol said; its form in homotopy type theory, with the types' levels, the shape it was taught in, a drawing ELK places and the laws as types beside their sentences; and its check in Lean or Agda, each law marked proved, true by definition or admitted.
2. What a sitting taught that mathematics cannot state is listed apart, with why.
3. A second view, The graph they make, draws the knowledge graph (the next stages): taught nodes, the ideas that join them and the structures above, links by how sure they are, with what waits for the learner's say beneath; above both, Ask what you were taught.
4. A third, In 3D, draws it two ways (graph3d.py lays it out). Abstraction: each piece a pillar of its levels, the tutor's words, the mathematics, its HoTT form, its proof, the structures above; pieces about the same thing stand together on the floor, by meaning; a correspondence is an arc between pillars at proof height, labelled with its claim. Composition: parts on the floor, each composite a storey above its parts. Clicking anything shows only it and its connections; the source filter is one for both views. three.js draws; the panel beside reads a level in full, each law beside its proof.
5. The Lean library is one crumb along: a card catalogue of its files, or one diagram of them. Inside a file each definition is an object and a theorem an arrow between the definitions its statement names, labelled with its relation (`=`, `≤`, `↔`) and its status, printed as a 1-bit seal: solid proved, outline defined, checker admitted.
6. Beside a declaration: the statement as an infoview goal, the Lean source, the sentence it quotes, and what it takes from Mathlib.

Its rules:

- Which definitions a theorem relates is what Lean found it uses; the arrow's direction is only the order its statement names them in. The exact statement is always beside it.
- Lean's text is set in the app's one mono, JetBrains Mono, which has Greek and logic in it, so a statement reads in one hand.

An earlier drawing made every declaration a box and every use an arrow, and thirty declarations were already a thicket. Reading definitions as objects and theorems as morphisms halves the boxes and makes the picture say what the theorems say.

Its files: `apps/web/src/components/c/Diagrams.tsx`, `apps/web/src/components/n/Graph3D.tsx`, `apps/web/src/app/api/graph/3d/route.ts`, `services/ingest/pipeline/graph3d.py`, `apps/web/src/components/c/Taught.tsx`, `apps/web/src/lib/taught.ts`, `apps/web/src/lib/formal.ts`, `apps/web/src/lib/formal.server.ts`, `apps/web/src/app/api/taught/route.ts`, `apps/web/src/app/api/formal/route.ts`.

## 6. The graph of what was taught

Every kept node in one graph, per source a filter of it: the ideas they are, what each needs, the structures they are instances of, what combines into what, and what corresponds to what.

- **Reads:** knowledge/taught/, the plans' ideas and needs, discoveries/, and the learner's decisions (knowledge/graph/identity.json, compositions.json)
- **Writes:** knowledge/graph/graph.json, the record; knowledge/graph/graph.db, its index (words, meanings, links)
- **Runs:** on this machine
- **Costs:** Seconds, and the embedding model on this machine (Models.md, embedding) for a node not embedded before. Rebuilt from Diagrams when something was kept since.

What it does:

1. Every taught node is read with where and when it was taught, its form and its check.
2. **Ideas.** Nodes are joined into one idea when the learner, or a model the learner has not overruled, decided they are the same; candidates are pairs with an equal signature (the form with its names numbered by kind) or close meanings. One idea can also be a case of another.
3. **Needs.** What a unit's plan of ideas says each idea needs becomes a link, matched by title.
4. **Structures.** Each idea is an instance of the structures its form shows (morphism, composite, commutative, functor, universal...), each link as sure as the form: proved, checked, or proposed when only a model's note says it also fits.
5. **Compositions.** A record with three ends or more, a composite and its parts in order: built from, when code finds the composite's form using a map each part declares, within a source; proposed, when a model names it.
6. **Correspondences.** Each finding of a correspondence run started from a kept node, to a kept node (by title), a Mathlib declaration or a structure of its own; Lean's proved stays proved, stated is checked, an analogy is proposed, refused is left out.
7. The index: SQLite full-text search (BM25) over each node's words, vectors of its meaning, and every link, for search to spread along.

Its rules:

- **One graph.** A source's graph is the whole one filtered, never a second copy.
- **Every link says how sure it is:** proved, checked, located or proposed, and the view draws it so: solid, dashed, dotted.
- Nothing a model decided stands above the learner's say; a rejected proposal stays rejected when proposed again.
- A composition is proved only by a Lean theorem that the composite is the combination of its parts: not yet, since kept nodes are checked alone and none imports another.

Composition is a record and not two links, because 'A is part of C' and 'B is part of C' lose that A and B combine. Abstraction is the structures, and correspondences join structures and ideas across sources: what makes the graph one graph.

Its files: `services/ingest/pipeline/graph.py`, `services/ingest/pipeline/identity.py`, `services/ingest/pipeline/compose.py`, `services/ingest/pipeline/workflows/identity.py`, `services/ingest/pipeline/workflows/compose.py`, `services/ingest/tests/test_graph.py`, `apps/web/src/components/n/GraphView.tsx`, `apps/web/src/app/api/graph/route.ts`.

## 7. The learner's say

What a model proposed about the graph waits for the learner: one idea or two, a case of another, a composition kept or rejected.

- **Reads:** knowledge/graph/graph.json and the decisions so far
- **Writes:** knowledge/graph/identity.json or compositions.json, then the graph built again
- **Runs:** with a person
- **Costs:** Nothing but the rebuild, seconds.

What it does:

1. Under the graph in Diagrams, To decide lists a model's decision that two taught nodes are one idea (or one a case of the other), a pair close enough that no one has decided, and a composition a model proposed.
2. One idea, a case of either, or different; keep or reject. The say is recorded and the graph built and redrawn.

Its rules:

- A model's decision is used, marked proposed, until the learner makes it their own; the learner's is checked.

Its files: `services/ingest/pipeline/graphreview.py`, `apps/web/src/app/api/graph/review/route.ts`.

## 8. Asking the graph

An agent answers what was taught, from the graph alone: where and when, citing the nodes, and says so plainly when something was not taught.

- **Reads:** the graph and its index, and a question
- **Writes:** nothing
- **Runs:** a model call
- **Costs:** The local model by default (Models.md, graph_agent), free and a minute or two; on Haiku about a tenth of a cent a question.

What it does:

1. Code looks up first: the sources, the nodes the question is about (words, meaning and the links, fused), what a source it names taught, a prerequisite's needs, a structure it names.
2. The model may look further, a few rounds of at most three calls: find, neighbours, path, taught, show, structures.
3. Then it answers, citing node ids; code checks the answer before it is shown.

Its rules:

- **Only from what the tools returned.** A cited node must have been returned; 'taught' needs a citation and 'not taught' cites none; a neighbouring idea is named apart, as related.
- **Every quote is located** in the nodes it cites, or the answer is refused and asked again once.
- A prerequisite is said only when a needs link was returned; a node is an instance of a structure only when that link was returned, with its status.
- **Measured before it changes.** It runs a versioned workflow (graphqa@v4 in use); a new version is benchmarked in the Sandbox against questions with keys first.

The pattern is HippoRAG 2's: link the question to nodes, spread along the graph's links (Personalized PageRank), fuse with plain search, and answer from what was retrieved, through a few typed tools rather than a query language.

Its files: `services/ingest/pipeline/graphqa.py`, `services/ingest/pipeline/workflows/graphqa.py`, `services/ingest/pipeline/sandbox_tasks/graphqa.py`, `services/ingest/tests/test_graphqa.py`, `apps/web/src/components/n/AskGraph.tsx`, `apps/web/src/app/api/graph/ask/route.ts`.

# Reference: Around the sources

A part of the system, piece by piece, as the code describes it. From your shelf to the help beside it.

What stands beside the pipelines: someone to ask about your shelf, someone to ask about a lesson, a model that runs here, and the day's list.

## 1. The Librarian

The figure on the desktop you can talk to: it answers from what it can see of your shelf, of this architecture, and of what your sittings taught.

- **Reads:** a brief the app writes: each source and how far it has gone, today's list, how many nodes have been kept; this architecture, with the parts a question is about in full; and the kept nodes a question is about, with the tutor's words, the mathematics, the framing and the Lean status
- **Writes:** nothing; a reply may offer doors to open
- **Runs:** a model call
- **Costs:** One call per message, on the model Control Panel names, Claude Haiku by default.

What it does:

1. Write the brief in plain lines: the sources with their finished and next stages, today's tasks and streak, and how many nodes have been kept from sittings.
2. Add the architecture: every pipeline and part, one line per stage, and in full the few stages whose words match the question best.
3. Add the kept nodes the question is most about: what the tutor taught, as mathematics, how the book framed it, and how far Lean accepted it.
4. Ask the model, with the last eight turns of the conversation.
5. Turn any closing `OPEN: <address> | <label>` lines into buttons, keeping only addresses inside the app.

Its rules:

- **It answers from the brief and nothing else.** It never invents a source, a count or a date, and about how the system works it answers from the architecture, naming the stage, or says the architecture does not say.
- It does not teach the material; that is the tutor's work.
- Its voice is dreamcore and Borges: brief, gentle, a little uncanny, and it names a thought experiment only when one fits.

The architecture it reads is this page's own data, so what it says about the system cannot drift from what Help says.

Its files: `apps/web/src/lib/librarian.ts`, `apps/web/src/lib/archbrief.ts`, `services/ingest/pipeline/librarian.py`, `apps/web/src/components/c/Librarian.tsx`.

## 2. Stories

A unit told story first, then in Manim: a protagonist and one question held to the end, the script written in order and edited, each scene animated and voiced, and a narrated map of its sections.

- **Reads:** the unit's text, as Partition cut it and the tutor reads it, and its figures; for a repository planned the grounded way, the unit's chapter in the study
- **Writes:** packages/tutor/state/<source>/story/<unit>.json
- **Runs:** a model call
- **Costs:** A few dollars a unit on Sonnet, its length what the ideas need (the LeJEPA lecture in the Sandbox: every scene drawn, $6.66 with the script reused). Stories are made on Sonnet; Haiku looks at the frames.

What it does:

1. Read the unit for its ideas: each the question it answers, the exact sentences it rests on wherever they sit in the unit, the ideas it needs first, and the confusion a newcomer will have.
2. Tell them in an arc: a hook (a concrete puzzle with stakes), the obvious attempt and why it falls short, the insight, the mechanism on real numbers, the payoff, a recap.
3. Give each scene two to five spoken sentences and one visual that changes with them: an equation step by step, a diagram built up, a table of real values, the book's own figure, one sentence held large, or a live plot to drag; some scenes ask the learner to predict first.
4. Check every scene before keeping it: each quoted sentence found in the unit, each visual well formed, live figures by the app's own check.
5. **Story first, in Manim (`story.py --mode video`, the default; `videolab.py`):** a spine (a protagonist, one question, beats in the order the problems arise), the script written in order with a ledger of what was said, an editor pass that removes repetition and checks every claim against the unit, then each scene voiced by Kokoro and animated in Manim, paced to its narration, and the map of sections narrated. The earlier beats in Manim stay as `--mode manim`.

Its rules:

- **Honesty is checked, not spoken.** A sentence that cannot be found marks its idea and the scenes on it; the narration never hedges or says what it checked.
- What comes from outside the unit (what a newcomer already knows, an analogy) is allowed and marked as background on its scene.
- It answers why the tutor is good but not great (`services/ingest/story/PLAN.md`): the tutor teaches the author's text in the author's order, may not reach outside the unit, and speaks its doubts.
- **The story comes before the tutor**, for every source: its channel sits just before the tutor's, every sitting opens with a link to the unit's story, and the story ends on one to the tutor.
- **The pictures are checked by looking at them.** Measured in the Sandbox (`explain`, a quiz answered from the pictures alone): 88% with the look and repair, 51% without; Manim beat the checked scenes in a head-to-head vote on two units of three.
- **Manim is the visual mode everywhere** (the learner's choice, 2026-11-22): a unit's story, and a finding explained (`explain.py --mode manim`).
- A repository planned the grounded way is told from the unit's chapter (its use case, analogies and walk through a call), not from its raw code.
- The voice is Kokoro's fp16 model on the CPU: a beat's narration in about 8 seconds (int8 took 47). DirectML could not run Kokoro on the GPU.

A Manim story plays beat by beat: each beat's video with its voice, the sentence being said lit from the voice's own timings, play-through, the arrows and space; a beat that would not render keeps its words and voice (`components/b/ManimStory.tsx`). Older stories of drawn scenes are watched on a source's Story channel, just before the tutor's: the scenes along the top, the picture large, the sentences one at a time (→, space), read aloud by the browser's own voice on request (V), the assistant one key away (A). Reaching the last sentence marks it watched (`story.py --seen`), so stories made later from the sources linked by citation build on it.

Its files: `services/ingest/pipeline/story.py`, `services/ingest/pipeline/explainlab.py`, `services/ingest/story/PLAN.md`, `apps/web/src/components/b/Story.tsx`, `apps/web/src/lib/storytypes.ts`, `apps/web/src/lib/story.ts`.

## 3. The lesson assistant

Beside a sitting, it answers questions about the lesson from what it looks up, or not at all.

- **Reads:** the question, the lesson, Wikipedia, and the official Python documentation
- **Writes:** packages/tutor/state/<source>/chats/
- **Runs:** a model call
- **Costs:** A few calls per question: one to choose where to look, then as many lookups as the topic needs, within limits.

What it does:

1. Choose where to look: Wikipedia for ideas, or the Python documentation for how Python behaves.
2. Find names in the documentation's own index (`objects.inv`, cached a week) and read only the section an entry points at.
3. Keep asking for lookups until every part of the question is explained, within limits on rounds and excerpts.
4. Look for each quote in the answer in the excerpt it names.

Its rules:

- **When nothing matches or a source is unreachable, nothing is answered from the model's memory.**
- Chats are kept per source and run across its units; the tutor never sees them. A new sitting opens a new chat.

Its files: `services/ingest/pipeline/assistant.py`, `services/ingest/pipeline/pydocs.py`, `services/ingest/tests/test_assistant.py`.

## 4. The local model

A model that runs on this machine, as one more choice in every model menu.

- **Reads:** a prompt
- **Writes:** a reply, streamed to a draft file while it grows
- **Runs:** on this machine
- **Costs:** Nothing but this machine's GPU; Qwen 3.5 4B answers at about 35 tokens a second on a 4 GB GPU.

What it does:

1. Every stage asks its model through `claude_cli.complete`, which hands a model named `local` to `local_llm.py` and Ollama.
2. A sitting turn on the local model is written to `sittings/<unit>.draft.txt` as it grows, and the page reads it about once a second.
3. When the `claude` CLI is not on this machine, a step written for Claude runs on the local model with its local prompt, and its reply records which Claude model it stood in for (`claude_cli.stand_in`). Setup can turn this off.

Its rules:

- The local model is the default everywhere; a Claude model is one more choice in each menu.
- `local` means `KE_LOCAL_MODEL`, else the Qwen3.5 chosen in Setup (`morphe.local.json` at the repository's root, git-ignored), else Qwen3.5 4B.

Its files: `services/ingest/pipeline/local_llm.py`, `services/ingest/pipeline/claude_cli.py`.

## 5. Setup

What a new machine needs before every stage runs: a Qwen3.5 of the size it can hold, and Kaggle for conversion; shown first while the shelf is empty.

- **Reads:** Ollama's models, the Kaggle client's sign-in, whether the `claude` CLI is here
- **Writes:** morphe.local.json at the repository's root (the model `local` means, whether Claude steps run locally, Setup finished); the Kaggle session in ~/.kaggle
- **Runs:** on this machine
- **Costs:** Free. A model download is 1 to 22 GB, by size; Kaggle lends about 30 GPU hours a week.

What it does:

1. Python: the pipeline's environment, `services/ingest/.venv`, made by the setup script at the repository's root.
2. A model: Qwen3.5 from 0.8B to 35B, each with its download and the machine it fits; Download pulls it through Ollama's API with its progress shown, and the first one pulled becomes what `local` means.
3. Kaggle: Sign in runs `kaggle auth login`, which opens Kaggle's page in the browser and waits on this machine for the answer; no key is copied. Once signed in, the account and the GPU hours left this week are shown.
4. Claude Code, optional: found or not, and whether Claude's steps run on the local model without it.

Its rules:

- **No API key anywhere**: the local model needs Ollama, Kaggle a browser sign-in, and Claude, if used, Claude Code's own sign-in.
- A pull and a sign-in outlive the page that started them.

Its files: `apps/web/src/lib/setup.ts`, `apps/web/src/lib/machine.ts`, `apps/web/src/components/n/Setup.tsx`, `apps/web/src/app/api/setup/route.ts`, `setup.ps1`, `setup.sh`.

## 6. The sandbox

Where the local model is measured: a workflow run over frozen pieces of real books and scored against an answer key, before it is used for real.

- **Reads:** services/ingest/sandbox/sets/<set>.json, pieces of books frozen with their answer keys
- **Writes:** services/ingest/sandbox/runs/<run>.json, every piece's answer, score and every step's trace (git-ignored); nothing else
- **Runs:** on this machine
- **Costs:** Free on the local model, minutes for a set. A run on Claude, for a line to measure against, costs a few cents.

What it does:

1. A task asked of the local model is a workflow: named, versioned steps (build the question, ask, read the reply, check it, perhaps ask again), each recorded as it runs (`workflow.py`, `workflows/<task>.py`).
2. A set freezes pieces of converted books, each with its own copy of the text, so re-cutting a book never changes what is measured. Convert is not part of it: the sandbox starts from text already converted.
3. Each piece carries an answer key. For segmentation it lists where a tutor must pause and where it may; a cut counts within a couple of sentences of a pause. For a node's form it lists the facts taught, each as the sentences that may carry its law, the shape it was taught in and where it must be checked.
4. A run puts a set through one workflow version, or through Claude, and scores each piece: recall of the musts, precision of the cuts, the longest segment.
5. Two runs are compared piece by piece on a strip of each piece's sentences, the key above the line and each run's cuts below it, with every step of every call one click away.

Its rules:

- **A version in use is never edited.** A change is a new version, measured against the one in use; `workflows/active.json` names the version the app runs, and moves only when the new one is measured better.
- A run that cannot reach the local model is not started, so the history holds only runs that measured something.
- The keys were written by Claude reading each piece sentence by sentence, and say why in a note beside each one.

Its files: `services/ingest/pipeline/sandbox.py`, `services/ingest/pipeline/workflow.py`, `services/ingest/pipeline/workflows/segment.py`, `services/ingest/pipeline/sandbox_tasks/form.py`, `apps/web/src/components/c/Sandbox.tsx`.

## 7. Today

A daily list, a JSON file a day, and a field that each finished task plants a pattern in.

- **Reads:** today/<date>.json
- **Writes:** today/<date>.json (git-ignored)
- **Runs:** on this machine
- **Costs:** Nothing.

What it does:

1. Add, size and tick off tasks; a task left unfinished is offered again the next day.
2. A streak counts the days in a row with something done.

Its rules:

- `KE_TODAY` points it somewhere else.

Its files: `apps/web/src/lib/today.ts`, `apps/web/src/lib/todaygame.ts`.

## 8. Correspondences

A structure goes in as Lean, under any names and with no question; what comes out is what else it is, in another field, each correspondence decided by Lean.

- **Reads:** Lean declarations, pasted or a kept node's checked Lean; Mathlib's index (services/ingest/.cache/), its property profiles and its shape index; LeanSearch for meaning
- **Writes:** discoveries/<id>.input.json and discoveries/<id>.json (git-ignored; KE_DISCOVERIES moves them); Lean's scratch file in services/formal/.drafts/
- **Runs:** a model call
- **Costs:** About 50 cents to a dollar on Sonnet and 10 to 15 minutes a run: two rounds of proposals, each checked in Lean, Mathlib loaded for each check.

What it does:

1. **Properties.** The structure is checked alone, then a model proposes the laws its parts obey (sends sums to products, reverses order, is injective, satisfies a triangle law) and Lean keeps the ones it proves.
2. **Behaviour.** Each part's proved laws, with the part blanked out, are its profile; Mathlib's constants have profiles built the same way from the theorems they appear in. A part and a constant that behave alike are candidate partners, found by how they behave and not by name or topic (after Gauthier and Kaliszyk).
3. **Analogies.** A candidate's own laws are carried across as conjectures about the structure, each tested in Lean: an analogy that holds law by law is evidence, one that fails is dropped (structure mapping, after Gentner).
4. **Retrieval.** Mathlib is also searched by words (a small model turns the structure into Mathlib's vocabulary), by meaning (LeanSearch) and by the shape of statements.
5. **Proposals.** A model proposes correspondences from all of it, each classified (isomorphism, equivalence, embedding, duality, adjunction, representation, shared structure or analogy) with its map, what it preserves and Lean that states and proves it.
6. **Obligations.** Each is checked in Lean, errors sent back to the hypothesis they fall in for two rounds of repair. A kind is granted only when the correspondence's own type shows it; a restatement of what was given is marked; each further `claim_` is checked beside it; Mathlib is asked (`exact?`) whether a proved claim is already one of its theorems.
7. **Transport.** Along a proved equivalence the partner's theorems are carried across and checked, so one correspondence becomes many theorems about the structure.
8. **A scored loop.** Proposals are scored on proved, new to Mathlib, not a restatement, and how much they explain; the best are grown in a second round.
9. **Explanation.** On request, one claim is told as a short story in scenes (`explain.py`): the two things, the map between them drawn, a case worked by hand, what it keeps and what it buys, ending on what Lean decided. It is written beside the record as `<id>.explain-<n>.json` and played like a unit's story. One model call, about 5 to 15 cents on Sonnet.

Its rules:

- **Lean decides what stands.** A claim is never called proved because the model says so, and an analogy states nothing and is never counted.
- A repair may admit a proof with `sorry` but never weaken the statement.
- **It is measured blind.** `discover/blind*.json` and `hard.json` hold structures under innocent names that are secretly one side of a known bridge (the Chinese remainder theorem, Catalan numbers and binary trees, compression and prediction); a run finds the partner when a statement Lean proved names it, and a restatement never counts. The sandbox runs them as task `discover`.
- It is every source's last stage, from a kept node's Lean, and channel 05, discover, for Lean pasted in.
- The same lint as drafting refuses anything that runs code at compile time or assumes what it proves.
- **An explanation answers from the record alone.** Every line it quotes is found in the record or dropped; what Lean decided is written by code from the record, never by the model; a sentence calling an unproved claim proved is taken out and said; a table of worked numbers is marked as not checked by Lean.

On 2026-11-19 it found all eight of `blind3.json` in one run each, and from Kraft's inequality alone proved Gibbs' bound, that no lengths that fit average below the entropy of the weights: compression bounded by prediction, with no logarithm in the input. Mathlib holds most of the others; what it shows is that the engine finds which one a disguised definition is, and proves the tie.
On the page, the structure and the other one are two bodies in four dimensions, whose kind names their shapes (two tesseracts for an isomorphism, a tesseract and its dual 16-cell for a duality, two simplices touching at a corner for an adjunction), closing as far as Lean lets them: one body when proved, flickering when only stated, dashed when refused, loose for an analogy.

Its files: `services/ingest/pipeline/discover.py`, `services/ingest/pipeline/explore.py`, `services/ingest/pipeline/profiles.py`, `services/ingest/pipeline/shapes.py`, `services/ingest/pipeline/leansearch.py`, `services/ingest/pipeline/discover_bench.py`, `services/ingest/pipeline/explain.py`, `services/ingest/discover/PLAN.md`, `apps/web/src/lib/discover.ts`, `apps/web/src/components/b/Correspond.tsx`, `apps/web/src/components/b/Shadows.tsx`, `apps/web/src/components/b/Explain.tsx`, `apps/web/src/lib/explain.ts`.

## 9. The frontends

Two frontends draw the same app, chosen in Settings: the stationery (MORPHE's neo-brutalist sheet on a desk, light or dark) and Philos (the whole window, dark, driven from a console).

- **Reads:** the same files and the same pipeline scripts; which one this browser chose, from a cookie
- **Writes:** nothing of their own: what one frontend writes, the other reads; the choice itself in the cookie `morphe.frontend`
- **Runs:** on this machine
- **Costs:** Nothing.

What it does:

1. The root layout reads the choice (`lib/frontend.ts`) and mounts that frontend's shell, the stationery's binder rail (`NShell`) or Philos's frame and console (`PhilosShell`), with its stylesheet scoped to it.
2. Pages Philos draws differently choose by it too: the home page, a source's room (`components/philos/views/`, with Philos's own Tutor and sitting) and Settings; every other page is shared and simply recoloured.
3. Settings > Frontend shows both, each as a small drawing of itself; choosing one sets the cookie (`/api/frontend`) and redraws the app. Philos's console has `stationery` to switch back.
4. A source is one room at `/books/<slug>` in both; in Philos it opens on an overview and its stages are four: Convert, Prepare, Tutor, Notes.

Its rules:

- Switching never moves data: sources, sittings, notes and settings are the same in both.
- A control one frontend draws in its own way (Philos's console for the original, start over, raw) is still reachable in the other.

Frontends were explored side by side to find how the system should feel; the stationery and Philos were kept.

Its files: `apps/web/src/lib/frontend.ts`, `apps/web/src/lib/frontends.ts`, `apps/web/src/components/FrontendSwitch.tsx`, `apps/web/src/components/n/NShell.tsx`, `apps/web/src/components/philos/PhilosShell.tsx`, `apps/web/src/app/n.css`, `apps/web/src/app/philos.css`.

## 10. Cards

What you were taught, brought back before you forget it: every kept node is a card, scheduled by FSRS.

- **Reads:** knowledge/taught/ (each card built from its node every time it is shown)
- **Writes:** packages/tutor/state/cards.json: each card's schedule and history, nothing else
- **Runs:** a model call
- **Costs:** A model reads your answer and grades it (the local model by default, free); the grade is yours to change.

What it does:

1. A card's front names a node and asks for it in your own words; its back is the tutor's words and the book's sentence, quoted, with the mathematics.
2. Write your answer and press Check: a model compares it with the back and proposes a grade, hard, good or easy, with what you missed.
3. The next review falls where the chance of still remembering it drops to nine in ten (FSRS, `ts-fsrs`).
4. The next card shows what is due first; Every card lists them all.

Its rules:

- Every node is a card: every node came from a sitting, so it was studied.
- Keeping a sitting again refreshes its cards, since a card is built from its node each time.

Its files: `apps/web/src/lib/cards.ts`, `apps/web/src/app/cards/page.tsx`.

## 11. Roadmap

Where this is going: the learner's goal, five objectives, and tracks of phases, each with its resources and the milestones that check it.

- **Reads:** packages/roadmap/roadmap.json, and the library, to mark the resources it holds
- **Writes:** packages/tutor/state/roadmap-progress.json when a milestone is ticked
- **Runs:** on this machine
- **Costs:** Nothing.

What it does:

1. The journey on one sheet: a row a phase on a timeline of months, its progress filled and its milestones as diamonds, and beside it what is read alongside.
2. Each phase folds open on its resources (marked when the library already holds them) and its milestones, ticked as they are reached.

Its rules:

- It is also the benchmark for the system itself: a change is better if it moves these milestones sooner or deeper.

Its files: `apps/web/src/lib/roadmap.ts`, `apps/web/src/components/b/Journey.tsx`, `apps/web/src/app/roadmap/page.tsx`.

## 12. Blocks and flows

The pipeline as blocks you can swap: each way of filling a block declares what it needs and gives, a flow is the blocks a source goes through and what fills each, every source runs a flow (the app's default unless given its own), and two flows are compared end to end on frozen units.

- **Reads:** a source's artifacts, as the stages wrote them; services/ingest/pipeline/flows/; services/ingest/sandbox/flowsets/
- **Writes:** a flow's outputs where the stages write them; services/ingest/pipeline/flows/<name>@v<n>.json when one is saved; .cache/blocks/ (remembered outputs) and sandbox/runs/flows/ (benchmarks), both git-ignored
- **Runs:** on this machine
- **Costs:** Nothing to describe or check. Running a flow costs what its blocks cost; a benchmark adds Sonnet judging the tutor's openings, about ten cents each.

What it does:

1. **Connectors.** Each artifact a stage takes or gives (partition, segments, ideas, story, sitting, taught, discovery, graph) is declared with where it lives and a checker in its stage's own terms: segments still the unit's text and contiguous to its end, every idea in one sitting's group, a graph not older than what it reads.
2. **Blocks.** Each stage is a block: what it needs, what it uses when there, what it gives, and the implementations that can fill it: code, a local-model workflow, a Claude model asked, or an agent (a model with tools and a check loop, as the graph's agent).
3. **Flows.** A flow is the blocks a source goes through and the implementation filling each, with its settings; a block it does not name is not part of it (the one-shot flow has no Segment and no Ideas). Each implementation says what it takes when it differs from its block: the one-shot tutor the partition, the ideas tutor the plan of ideas, the crux and plain tutors the segments. A flow is refused when one of its blocks needs what none of its blocks, nor the intake, gives. Running one goes block by block: kept when its output passes, blocked when its input is missing, otherwise run with the app's own arguments, its output checked before anything after it reads it.
4. **A flow for each source.** `flows/active.json` is the app's default (one-shot@v1); a source can be given its own, chosen at the top of its room (`flow.py use`, `<state>/<source>/flow.json`). The room follows it: a stage whose blocks the flow leaves out is not shown, the Tutor opens when what the flow's tutor takes is there, and Start opens the flow's tutor (`sitting.py --way`).
5. **The benchmark.** Two flows run on a frozen set, each in a copy of the pipeline of its own, so the learner's sources are never touched; at every connector their outputs are compared, and the tutor's openings scored by the Sandbox's own measures. The report names the first block where they part.
6. In the machine, Flows draws the blocks (ELK places them), lets a block's implementation be swapped as a draft, saves it as a new version, benchmarks it against the flow in use, and puts it in use on the learner's press.

Its rules:

- **A flow in use is never edited:** a change is a new version, and only the learner puts one in use.
- A replacement fits a block when it gives the same connectors; it may take fewer or others, which the flow must give. Its output is checked before anything reads it.
- Only blocks whose connectors are all they write are cached.
- **The buttons go through the flow in use** (`flow.py exec`): a unit's Segment, Ideas and Story, Keep what was taught, and the graph's Rebuild. The flow decides the implementation, the button's own choices (its model, a story's style) are laid over it, the script's output reaches the page unchanged, and the output is checked: a connector that fails makes the run fail. Every unit at once still runs each script's own loop.

Built in order of value: connectors, the runner, the cache and the benchmark before the canvas, so the canvas edits something that already runs. A benchmark of three units judged once each cannot yet tell two flows apart; a larger set or repeated judging can.

Its files: `services/ingest/pipeline/blocks.py`, `services/ingest/pipeline/flow.py`, `services/ingest/pipeline/flowbench.py`, `services/ingest/pipeline/agent.py`, `services/ingest/pipeline/correspond.py`, `services/ingest/tests/test_blocks.py`, `services/ingest/tests/test_agent.py`, `apps/web/src/components/machine/FlowsTab.tsx`, `apps/web/src/components/n/FlowPick.tsx`, `apps/web/src/lib/sourceflow.ts`, `apps/web/src/app/api/flows/route.ts`.

## 13. The big picture

A whole source at a glance before its details: every unit's crux, a map of how they connect anchored on the source's root (an offer, a syllabus), and a whole-source classroom taught from that map.

- **Reads:** a partitioned source: every body unit, and its root unit in full
- **Writes:** packages/tutor/state/<source>/overview/: cruxes.json, map.json, OVERVIEW.md (for reading, with a diagram), big-picture.md (the document the tour teaches)
- **Runs:** a model call
- **Costs:** About one Claude Sonnet call a unit for the cruxes (four at a time), one for the map; a few minutes and cents for a 20-unit source. Then one classroom of the big picture.

What it does:

1. Each unit's crux: the one idea the rest rests on, a sentence of the unit carrying it (looked for in the unit, asked again when missing), its key ideas and its kind (core, support, reference).
2. The map, from the cruxes and the root in full: the root's anchors, each quoted from it; 6 to 12 big ideas naming their units; labelled links (answers, builds on, measures, tool for, contrasts with...); an order to teach them in. Code checks every unit is in an idea, every link joins things that exist and every anchor's quote is in the root, and sends what fails back once.
3. The big picture, written from the map alone with the sources' own sentences, becomes a small hybrid source of its own; its classroom is the tour: every idea and link, in teaching order, with quizzes between.

Its rules:

- Level one of three: the map, then each part in its context, then the unit's own tutor for depth.
- Nothing on the map is the model's word alone: each crux carries a quote found in its unit, each anchor a quote found in the root.

Its files: `services/ingest/pipeline/overview.py`, `services/ingest/tests/test_overview.py`.

## 14. Classrooms

A unit taught as a classroom, the default tutor (flow classroom@v1): slides whose parts the narration reveals and lights, with quizzes between ideas, taught the model's own way and checked to cover every sentence of the unit (unit@v5, workflows/classroom.py), played in the Tutor channel (components/n/ClassroomPlayer.tsx).

- **Reads:** the unit's text, as Partition cut it and the tutor reads it
- **Writes:** the unit's sitting (way classroom), its scenes kept whole; while it is made, packages/tutor/state/<source>/classroom-making/<unit>.json names its job
- **Runs:** a model call
- **Costs:** Written for Claude Sonnet through Claude Code: an outline, scenes four at a time, a coverage check and any scenes it adds, two to three minutes a unit. Without Claude Code it runs on the local Qwen, slower and plainer.

What it does:

1. An outline in which every sentence of the unit is placed in a scene or set aside with a reason, checked by code.
2. Scenes written four at a time, each a slide of parts (text, bullets, maths, a table, a figure, code) with the script that reveals and lights them, or a quiz.
3. A last check of everything taught against every sentence; scenes are added for whatever was missed.
4. Made in the background, so several units can be made at once; the player shows the slide, its narration phrase by phrase, full screen and up to twice the speed.
5. A natural voice when asked: the player's Make the natural voice records every phrase with Kokoro-82M on this machine (classroom_voice.py, about a second a phrase, in the background) into the sitting's voice folder; then Voice: Kokoro plays each phrase's clip at the chosen speed, the reveals and highlights in step as with the browser's voice.

Its rules:

- **Coverage is held, not the book's order**: the model teaches in its own order and with its own examples, and every sentence must be taught or set aside with a reason.
- Narration is the browser's own voice unless the learner has the classroom voiced; nothing is voiced unasked.

The shape (slides narrated as they are revealed, quizzes between ideas) is after THU-MAIC's OpenMAIC (MIT); the writing and the coverage check are MORPHE's own.

Its files: `services/ingest/pipeline/workflows/classroom.py`, `services/ingest/pipeline/classroom_player.py`, `services/ingest/pipeline/flows/classroom@v1.json`, `apps/web/src/components/n/ClassroomPlayer.tsx`, `apps/web/src/lib/classroom.ts`, `services/ingest/pipeline/classroom_voice.py`, `services/ingest/pipeline/voice.py`, `apps/web/src/app/api/books/[slug]/voice/[unit]/route.ts`.

# Reference: The machine

A part of the system, piece by piece, as the code describes it. From what the learner wants to be different to a change measured, then kept or reverted by the learner.

Behind the room is the machine that makes it: its code and prompts, open to read and change, an agent that changes them in a copy of its own, and every change measured before the learner keeps it. The system improves itself, and the learner decides every step.

## 1. The machine's frame

The outer app around the room: the repository's explorer, an editor, the machine's tabs in four groups, the change panel and a status bar.

- **Reads:** the repository's files, its git history, the jobs running
- **Writes:** a file you save from its editor, into the working tree (never committed)
- **Runs:** on this machine
- **Costs:** Nothing.

What it does:

1. ` (or the Machine button) opens it around the room, which stays mounted, so a lesson in progress is never lost; ` or Close folds it away.
2. Its tabs come in four groups, Alt+1 to Alt+4: The room; Changes (the agent, the change, preview, lineage); Measure (Sandbox, Taste, Flows); System (Circuit, Models, How it works). Files you open are a fifth group, Files (n), Alt+5. Each group reopens on the tab last used in it; arrow keys move along a row.
3. The explorer is the repository as a tree, each file marked with the colour of what it carries: yellow code, green prompts and models, blue data and runs, red a change on the move.
4. The editor is Monaco: Ctrl+S saves into the working tree; a file the open change touched opens on its diff, the main checkout beside the change's copy.

Its rules:

- Nothing in the frame spends or changes anything without a press.

Its files: `apps/web/src/components/machine/Machine.tsx`, `apps/web/src/components/machine/Explorer.tsx`, `apps/web/src/components/machine/FileView.tsx`, `apps/web/src/app/machine.css`.

## 2. A change

Say what the system should do differently; an agent makes the change in its own copy of the app; you see it, measure it, and keep or revert it.

- **Reads:** what you asked, the files it is aimed at, the agent's harness and library
- **Writes:** a copy of the app for the change (its own worktree); on Accept, commits to the app and, for the pipeline, to the backend; a lesson for the agent's library when you keep one
- **Runs:** a model call
- **Costs:** Claude through the claude CLI, with file tools only (no shell, no web): a small change costs cents, shown when it ends. Two candidates cost about three times one.

What it does:

1. Aim it: Inspect a part of the page and choose Aim a change here, or let the agent find where it lives.
2. Start: the agent works in its own copy; its steps arrive as it works. With Two candidates, then compose, one candidate takes the general way and one the narrow, each in its own copy; you compare them and compose or take one.
3. When it is done: what it says it changed, its files (the diff opens in the editor), Preview to try it, and a probe in the Sandbox when it touches the tutor's prompts.
4. Accept commits it; Revert throws the copy away. Either way a lesson is drafted for the agent's library, kept only if you keep it.

Its rules:

- Nothing you use changes until you accept.
- Every step that spends or changes anything happens only when pressed.

After Harness² (arXiv 2610.14224): a frozen model improved by the harness around it, the lessons its changes leave.

Its files: `apps/web/src/components/machine/ChangePanel.tsx`, `apps/web/src/lib/change.ts`, `apps/web/src/components/machine/DiffView.tsx`.

## 3. Preview

A change seen before it is accepted: its own copy of the app, served on its own port, shown in a frame at the widths it must hold at.

- **Reads:** the change's copy of the code, over the same sources and state as the app you use
- **Writes:** nothing
- **Runs:** on this machine
- **Costs:** A dev server for the copy while it is shown.

What it does:

1. Preview starts the copy (or one candidate's) and shows it; only its code differs from the app you use.

Its files: `apps/web/src/components/machine/PreviewTab.tsx`.

## 4. Lineage

Every part the machine can change, as a line of versions: what was kept, what was tried and dropped, what is in flight.

- **Reads:** git's history of the agent's harness and of each task's workflows, and the Sandbox's runs
- **Writes:** nothing
- **Runs:** on this machine
- **Costs:** Nothing.

What it does:

1. The agent's own harness is the first line, a version for each commit to its files; then each task's workflow, a version for each one git saw registered, placed by the score it earned.
2. The white line is what was kept up to the version in use; dashed branches were tried and not kept; red rings are candidates a change probed; a red dashed bud is a change still in flight.
3. A version opens a card with where it came from and every run that measured it; a run opens in the Sandbox.

Its files: `apps/web/src/components/machine/Lineage.tsx`, `apps/web/src/lib/lineage.ts`.

## 5. Taste

Two tutoring runs of the same set, their openings unlabelled, and your vote for the one that got the idea in faster.

- **Reads:** two Sandbox runs of the tutor
- **Writes:** your votes, the Sandbox's
- **Runs:** with a person
- **Costs:** Nothing.

What it does:

1. Choose a set and two runs, press Compare blind, and vote piece by piece; the votes stand beside the judge's scores in the Sandbox.

Its rules:

- Where there is no answer key, the learner's blind vote decides.

Its files: `apps/web/src/components/machine/TasteTab.tsx`.

## 6. The agent's harness

What the change agent is made of: eight components, each a file it reads or code it runs under, and its library of lessons.

- **Reads:** the harness's files and their versions in git; the lessons kept
- **Writes:** nothing here; a change to the harness is a change like any other
- **Runs:** on this machine
- **Costs:** Nothing.

What it does:

1. Two recursions: every change leaves a lesson (task level), and every decision you make about a change is a verdict the next change reads (harnessing level).
2. Its components: the system prompt, guardrails, memory (the library's index), skills, tool guidance, scripts (the probe), subagents, and the evaluation.

Its rules:

- A lesson is kept only when you keep it.

Its files: `apps/web/src/components/machine/AgentTab.tsx`, `apps/web/src/lib/agent-harness.ts`.

## 7. Circuit

What a file depends on and what depends on it, drawn as a board, followed until every chain reaches a page on screen.

- **Reads:** the repository's imports, the scripts the web runs and the prompts modules read
- **Writes:** nothing
- **Runs:** on this machine
- **Costs:** Nothing.

What it does:

1. The picked file in the middle; to its left what it uses (imports, scripts it runs, prompts it reads), to its right what uses it, column by column.
2. Wires carry the colour of what passes: yellow an import, blue a web file running a pipeline script, green a module reading a prompt. A file re-centres the board; the middle one opens in the editor.

Its files: `apps/web/src/components/machine/Circuit.tsx`, `apps/web/src/lib/circuit.ts`.

## 8. Inspect

From any part of the running app to what made it, the way a browser's DevTools picks an element.

- **Reads:** the components React drew, where each is declared, and for a tutor's turn the prompts and workflow that wrote it
- **Writes:** nothing
- **Runs:** on this machine
- **Costs:** Nothing.

What it does:

1. Alt+I or Inspect turns it on: the part under the pointer is outlined and labelled with the component and its file.
2. A click pins a card listing everything that made that part, innermost first; a line opens its file in the machine, and Aim a change here aims the next change at it. Esc turns it off.

Its rules:

- Only the room is inspected.

Its files: `apps/web/src/components/machine/Inspect.tsx`, `apps/web/src/lib/inspect.ts`, `apps/web/src/lib/turnmade.ts`.
