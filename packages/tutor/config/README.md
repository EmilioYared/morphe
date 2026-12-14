---
type: meta
tags: [system/config]
---

# _Tutor — the control panel

Everything the AI tutor does is governed by the seven notes in this folder. They are plain markdown: open one in any editor, edit the `yaml` block, save. No skill file needs touching.

## The seven components

| Component | Controls | Open when you want to change |
|---|---|---|
| `[[Layers]]` | **What the four layers mean** — definitions, worked examples, how to place a note | You are unsure where a note goes |
| `[[Ontology]]` | The knowledge graph — layers, folders, parent fields, grading rubrics | How notes are organised or graded |
| `[[Knobs]]` | How the tutor adapts — every dial, its triggers, its timing | When and why the tutor changes behaviour |
| `[[Sources]]` | Where material comes from — books and parse adapters | Adding a book, or a new parse format |
| `[[Interaction]]` | The back-and-forth — channel, batching, hints, invariants | How questions reach you |
| `[[Models]]` | Which model does which job | Spending more or less |
| `[[Ladder]]` | The seven difficulty rungs | Almost never. Expensive to change. |

## How the pieces connect

```mermaid
graph TD
  src[Sources - books and adapters]:::cfg
  lad[Ladder - difficulty rungs]:::cfg
  lay[Layers - what the four layers mean]:::cfg
  ont[Ontology - layers and rubrics]:::cfg
  knb[Knobs - adaptation dials]:::cfg
  intr[Interaction - channel and invariants]:::cfg
  mdl[Models - which model does which job]:::cfg

  ing[1 ingest]:::st
  map[2 map]:::st
  loc[3 locate]:::st
  tch[4 teach]:::st
  asg[5 assign]:::st
  rev[6 review]:::st

  bk[Book state]:::store
  gr[Your notes - the graph]:::store

  src --> ing
  ing --> map
  lad --> map
  lay --> ont
  ont --> map
  mdl --> map
  mdl --> tch
  mdl --> rev
  map --> loc
  gr --> loc
  ont --> loc
  lad --> loc
  bk --> loc
  loc --> tch
  knb --> tch
  intr --> tch
  tch --> asg
  ont --> asg
  knb --> asg
  asg --> gr
  gr --> rev
  ont --> rev
  rev --> bk
  bk --> tch

  classDef cfg fill:#fff3cd,stroke:#ffc107,color:#664d03
  classDef st fill:#d4edda,stroke:#28a745,color:#155724
  classDef store fill:#cfe2ff,stroke:#0d6efd,color:#084298
```

Yellow is configuration — what you edit. Green is the pipeline — six stages, each reading config and never hardcoding. Blue is state — the book's record and your own notes.

The loop that makes it a tutor rather than a syllabus reader is `review → book state → teach`. What you wrote last chapter changes how the next one is taught.

## The rule that keeps it swappable

**No pipeline stage reads another stage's internals, and no stage hardcodes a value that lives in config.** Stages communicate through the fixed data shapes in `.claude/skills/tutor/references/contracts.md` — `Chapter`, `ConceptMap`, `Profile`, `Beat`, `Assignment`, `Review`.

That is what makes a component swappable: change the adapter and `Chapter` still arrives in the same shape, so nothing downstream notices. Change the channel and `ask`/`tell`/`wait` still mean the same thing, so no stage notices.

## After you change anything here

```
python packages/tutor/config/validate.py
```

It checks that every block parses, that the folders and templates the config points at exist, that no two layers claim the same rung, that the parent-field chain is wired consistently, that every knob declares all of `values` / `default` / `effect` / `evaluated_at` / `triggers`, and that the active channel is one that is actually defined.

It also checks the places where config is **deliberately duplicated**, which is where silent drift lives:

- `layer_rungs` appears in both `[[Ladder]]` and `[[Ontology]]` so each file reads alone.
- Each agent's model appears in `[[Models]]` and in that agent's own frontmatter. Config wins at spawn time, but if a stage ever forgets to pass the override the agent falls back to its frontmatter — so a mismatch is a silent wrong-model bug rather than an error.
- `skill.model` in `[[Models]]` must match `model:` in `SKILL.md`, since a skill's frontmatter is read before the stage is known and cannot be set from config at runtime.

Finally it runs an **interconnection audit**: every key declared in these six notes must be referenced by some pipeline procedure, every contract shape must be consumed by a stage, and every stage must hand off to the next.

That last group is the one that catches the dangerous class of bug. Config nothing reads is not merely unused — it *lies*. When `blocking_flags` was replaced by a measured `blocking_rule`, the ingest procedure kept implementing the old rule, so the config described behaviour the system did not have. An orphan key is the signature of exactly that, and it is invisible to every other check here.

Exit code is non-zero on failure.

## Runtime files

`packages/tutor/state/` holds one state file per registered book, plus its generated `maps/` and `lessons/`. `packages/tutor/config/Runtime/` is scratch for the local-UI channel and stays empty until that channel is built.

Nothing is ever written into `library/Books/**` — it is denied write access in `.claude/settings.json`. Chapter markdown is source of truth, so you can re-parse a book and overwrite the whole folder without losing any tutoring work.
