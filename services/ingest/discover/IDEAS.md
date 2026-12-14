# Discovering correspondences: ideas parked

What `discover.py` does today: a structure in Lean, candidates from Mathlib found three ways (by
words, by meaning through LeanSearch, by shape through `shapes.py`) and among the kept nodes, up to
five correspondences proposed, and Lean deciding each. `discover_measure.py` scores the searches on
the known pairs in `pairs.json`.

These two were set aside on 2026-11-18, to come back to.

## CatLab: deriving what a set of laws implies

<https://github.com/deepai-org/catlab>. Its Hyperion framework runs equality saturation (e-graphs)
over a theory's axioms in Lean and finds the equations they imply; it is said to derive
Eckmann–Hilton from the algebraic laws.

Where it would fit:

- After a hypothesis ends **stated** (its proof admitted with `sorry`), to search for the missing
  proof when the claim is an equation between algebraic expressions.
- To tell whether two sets of laws prove the same equations: a way to say two presentations of a
  theory are equivalent, which is one kind of correspondence the engine claims.

What it is not: a way to propose correspondences between independently formalized theories.

Before adopting it: check that it builds with this project's Lean (4.35) and Mathlib, how mature
its API is, and whether stated-but-unproved algebraic claims are common enough in real runs to be
worth it.

## Agda: the HoTT nodes as inputs

Nodes kept from sittings are checked in Lean when every type is a set or a proposition, and in
Cubical Agda (`services/agda/`) when they need univalence or higher types. Discovery only takes
nodes checked in Lean, so the HoTT ones cannot be a run's structure. They are where equivalences
of types matter most.

What it would take:

- A second checker in `discover.py`: the structure and the hypotheses written in Agda, checked by
  the same lint, check and repair rounds `taught.py` uses for Agda.
- Retrieval for Agda: the cubical library has no index like Mathlib's. The shape search would carry
  over, given Agda's statements as Agda prints them and a parser for them.
- The page would offer the Agda nodes beside the Lean ones and say which checker decided.
