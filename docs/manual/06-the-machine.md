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
