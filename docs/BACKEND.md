# MORPHE: the backend

**A personal learning system that turns any source into measured lessons, keeps what was learnt as
checked knowledge, and improves itself under the learner's control.**

MORPHE takes a book, a paper, a course, a video playlist, a code repository, a website or a folder of
notes, and carries it through a pipeline: it converts the source to clean text, cuts it into units a
model can be given whole, teaches each unit as a lesson, and keeps what was taught, down to formal
statements that Lean or Agda check. Around that pipeline sit a benchmark harness that measures every
model-driven step, and an outer loop in which an agent changes the system itself, measured before the
learner accepts it.

The backend is Python (stdlib-first, 81 pipeline modules, about 35,000 lines, 77 test files), a Lean 4
project on Mathlib, a Cubical Agda library, and a set of versioned prompts and workflows. Models are
reached through one function, so every step can run on a local model (Qwen 3.5 through Ollama, the
default) or on Claude.

---

## 1. The shape of it

```mermaid
flowchart LR
  subgraph S["Source level: the same four stages for every kind of source"]
    C["Convert<br/>PDF, video, repo, site, notes → text"] --> P["Prepare<br/>clean · partition · segments / ideas"]
    P --> T["Tutor<br/>a lesson per unit (classroom)"]
    T --> N["Notes / Keep<br/>what was learnt"]
  end
  subgraph G["Knowledge level"]
    K["Kept nodes<br/>maths · HoTT form · Lean / Agda"] --> D["Correspondences<br/>decided by Lean"]
    K --> KG["Knowledge graph"]
  end
  subgraph M["Measurement"]
    SB["Sandbox<br/>frozen sets · answer keys · judges"]
    W["Workflows & flows<br/>versioned, blocks"]
  end
  subgraph R["Self-improvement"]
    A["Agent in its own worktree"] --> PR["Probe in the Sandbox"] --> U{"Learner accepts?"}
  end
  N --> K
  W -.drives.-> S
  SB -.measures.-> W
  U -- yes --> W
```

Every stage has one input and one output, written as plain files beside the source. That is what lets
an implementation be swapped (a different segmenter, a different tutor) without touching the stages
around it, and what lets each be measured on its own.

## 2. Pre-processing: from a source to units

**Conversion.** PDFs are converted on a Kaggle GPU (MinerU), started and collected by the pipeline
through Kaggle's API, and stitched back into one `book.md` with a page index (`kaggle_api.py`,
`mineru_import.py`, `assemble.py`). Formulas are validated structurally before anything reads them
(`mathcheck.py`: balanced delimiters and environments, never truth). Courses, playlists (transcribed
audio and video), papers, websites (crawled, `crawl.py`) and documents each have their own intake;
a code repository is not converted but **read as a graph** (`codegraph.py`: Python through its parser,
JavaScript and TypeScript through patterns, each file saying which) and planned into units by a model
that must place every file or say why it skipped it (`codeplan.py`).

**Cleaning without deleting.** `clean.py` finds what a PDF repeats on its pages (running heads, page
numbers, footers): paragraphs recurring on more than a fifth of the pages, compared by their words,
never touching maths, code or headings. It writes a *clean view* beside the book; the book itself is
never changed, and every later stage reads the same view, so they agree on what line 120 is.

**Partition, by a rule rather than a quota.** "A chapter is a unit, and a chapter too big to be one is
cut on its own sub-chapter headings until the pieces fit" (`partition.py`). Front and back matter are
recorded but never taught. When a book's top level is its parts, a small model is asked only *which
headings begin a chapter*; code still makes every cut, because models got the word arithmetic wrong
(`partmodel.py`). A document can grow after it is cut: new text becomes new units after the last,
and every existing unit keeps its lines, its id and everything made from it (`partition.extend`).

**Segments, by sentence numbers only.** A unit's sentences are numbered and the model is asked one
question: where does an explanation reach a natural stopping point? It answers with numbers, no
concepts, no summaries; the segments rejoin to the unit's exact text (`teachable.py`).

## 3. Teaching, measured

The default tutor makes each unit a **classroom** (`workflows/classroom.py`): an outline in which every
sentence of the unit is placed in a scene or set aside with a reason (checked by code), scenes written
four at a time as slides whose parts the narration reveals and lights, quizzes between ideas, and a
final check of everything taught against every sentence, with scenes added for anything missed. The
model is free to teach in its own order and with its own examples; **coverage is held**.

Measured on the same Opus-written answer key (65 points for one textbook unit) and the same judge:
this classroom covered **1.00** of the key, faithful 1.00, in about two minutes; OpenMAIC's open-source
classroom on the same unit covered **0.89**.

## 4. Lean: what can be stated exactly

**Kept knowledge, in three steps** (`taught.py`). After a lesson, each piece of mathematics taught
becomes a node: the tutor's own words, *located* in the transcript, beside the book's sentence they
explain, *located* in the unit (a node whose quotes cannot be found is dropped and recorded). Then:

1. **Mathematics**: notation, plain English, every symbol said.
2. **Its form in homotopy type theory, in the shape it was taught**: a context, types with their level
   (proposition, set, higher), maps, and laws written as types pointing at their sentences. Code checks
   that maps compose, that a square's sides meet, that a recursion's step has its map on both sides;
   a type is "higher" only when a law shows it.
3. **The check, routed by code**: to **Lean with Mathlib** when every type is a set or a proposition and
   nothing needs univalence, otherwise to **Cubical Agda**. Each law ends up proved, true by definition,
   admitted, or missing.

**Lean decides what stays** (`autoformal.py`). A model drafts declarations only; the stage writes imports
and namespace. Every declaration's docstring must quote a sentence found in the source. A lint refuses
anything that runs code at compile time or assumes what it proves (`#eval`, `macro`, `axiom`,
`native_decide`, `IO`...). Lean's errors go back for three repair rounds; a last round may admit
*proofs* with `sorry`, never statements. A false statement is never committed.

**Retrieval before drafting.** Every Mathlib declaration (about 290,000 after generated names are dropped)
is indexed once per Mathlib version (`mathindex.py`). Because a book's words are the wrong words to
search Mathlib with, a small model first rewrites the unit into Mathlib's vocabulary; queries are
searched by BM25, and LeanSearch adds search by meaning (`leansearch.py`). When Lean says a name is
unknown, the repair is told the closest real names.

**The library as a graph** (`formalgraph.py`, `Export.lean`): Lean lists every declaration with its type,
lines, uses and whether it rests on a `sorry`. Every edge is a use Lean found in an elaborated term.

**Correspondences** (`discover.py`): given a structure in Lean, what else is it, in another field? A model
proposes candidates (the map, the assumptions, what is preserved, a Lean statement and proof); **Lean
decides** which stand.

## 5. Measurement: the Sandbox

Nothing model-driven reaches the app unmeasured (`sandbox.py`, ten tasks in `sandbox_tasks/`):

- **Frozen sets**: each piece holds its own copy of the text, so re-cutting a book changes nothing measured.
- **Answer keys written by a stronger model** (every point a learner must come away with, each tied to
  sentences; code checks every sentence is accounted for).
- **Judges whose evidence is checked**: a "taught" mark must quote the lesson, and a quote code cannot
  find downgrades the mark. A broken judge reply is read point by point, and re-asked if half is missing.
- **Noise is measured**: `--repeat N` gives every metric its spread, and `compare` calls a winner only
  beyond the noise; the judge's agreement with the learner's own blind votes is tracked.
- **Uncertainty of the local model** (`probe.py`, after CAELUM): epistemic and aleatoric uncertainty
  per piece, and whether being unsure predicts being wrong.

**Workflows** are named and versioned (`segment@v1`, `unit@v5`...); a version in use is never edited, a
change is a new version, and `active.json` moves only when the new one scores better. **Flows** compose
blocks (segment, ideas, story, tutor, keep, correspond, graph), each filled by one implementation and
validated so that everything a block takes comes from an earlier block (`blocks.py`, `flow.py`); each
source may run its own flow.

## 6. Recursive self-improvement, with the learner in the loop

The system changes itself from inside the app, after Harness² (arXiv 2610.14224):

- **The harness is files.** Each prompt a task gives a model is a file of its own, with what role it plays
  (subagent, skill, tool guidance, guardrail), so a change to one is a diff with a history
  (`harness.py`, `packages/tutor/config/harness/`).
- **The agent works in its own worktree.** The learner says what should be different; an agent (Claude
  through its CLI, file tools only, no shell, no web) makes the change on a branch `change/<id>`, so
  nothing in use moves.
- **Probe before accept.** A change to the tutor's prompts is run through the Sandbox with the candidate
  harness against the version in use.
- **The learner starts every change and accepts every change.** Accepted, it is committed and merged, and
  any backend part goes the way every backend change goes; reverted, nothing was ever touched.
- **Memory**: a library of lessons the agent reads before each task, kept by the learner.
- **The system knows its own shape**: `selfgraph.py` builds MORPHE's own circuit, including the links no
  import shows (a web file that runs a pipeline script, a prompt read from the harness).

## 7. Local-first, and honest by construction

- **Every model call has two prompts**, Claude's and the local model's, because a small model needs a
  different prompt for the same job; a test fails any call that lacks the local one.
- **Models propose, code decides**: cuts, coverage, composition of maps, routing to Lean or Agda, and
  acceptance of a workflow are decided by code or by a checker, never by a model's say-so.
- **Everything kept quotes its source**, located in the text rather than trusted.
- **A config key no stage reads fails validation**, so the system cannot grow knobs nobody uses.

## 8. In progress

- **Notes as the first knowledge layer** (`notes.py`, not yet committed): every idea a lesson taught, in
  any subject, written down fast and linked to what it builds on. Formal nodes stay for mathematics.
- **An inter-source graph** above the notes: distil what is worth remembering from each source, find
  abstractions and correspondences across sources, and let the tutor read from it to know what to teach.
- **The self-improvement loop** is built and its mechanics tested end to end; its use on real changes is
  the next step.
