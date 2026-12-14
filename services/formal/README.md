# services/formal

The part of what the sources teach that can be stated exactly, in Lean 4 with
Mathlib. The Diagrams window in frontend C draws it; `formalgraph.py` builds it
and lists what it holds into `graph.json` (generated, git-ignored).

| File | What |
|---|---|
| `Formal/Learn.lean` | The category of learners from *Backprop as Functor*; gradient descent as a learner; backprop as composition. |
| `Formal/GAN.lean` | The optimal discriminator, the game's value at `p_g = p_data`, Goodfellow's Theorem 1, and the two players as learners. |
| `Formal/Auto/` | Drafted by a model with `autoformal.py`, one module per unit, each with a sidecar `.json`. |
| `Export.lean` | Lists every declaration with its type, source lines, uses and whether it holds a `sorry`. |

A file names what it formalizes in its first lines:

```lean
-- source: understandingdeeplearning-02-09-26-c
-- reads: chapter 15, Generative adversarial networks
```

## Installing Lean

Everything goes on D:. elan, Lean's version manager, lives in `D:\lean\elan`;
the toolchain this project pins (`lean-toolchain`) and Mathlib's prebuilt files
(about 5 GB, in `.lake/`) follow from there. In PowerShell:

```powershell
[Environment]::SetEnvironmentVariable('ELAN_HOME', 'D:\lean\elan', 'User'); $env:ELAN_HOME = 'D:\lean\elan'
& D:\lean\elan-init.ps1 -NoPrompt 1 -DefaultToolchain none
```

Then, in a new terminal, fetch Mathlib's prebuilt files rather than compiling
Mathlib (hours) and build:

```powershell
cd services\formal; lake exe cache get; lake build
```

`formalgraph.py` finds `lake` through `KE_ELAN_HOME`, then `ELAN_HOME`, then
`D:\lean\elan`, then PATH.

## Status, and what it means

- **proved** (∎): Lean accepted it and nothing beneath it is admitted.
- **sorry**: the statement is exact and its proof is admitted.
- **rests**: proved, on top of something admitted.
- **defined** (≔): a definition.

A `sorry` is fine to commit. A statement that is wrong is not: if a theorem is
stated, it should be true as stated, with its hypotheses, and its docstring
should say where in the literature it comes from.

## Drafting with a model

```bash
cd services/ingest
.venv/Scripts/python.exe pipeline/autoformal.py "<book.md>" --unit 008-01 --model opus --graph
```

Or Lean → Formalize a unit... in the Diagrams window. Each round is a model call and a
Lean check of about half a minute. What is kept compiled; what each declaration claims
to formalize is in its `> quote`, and what was judged unformalizable is in the sidecar.
