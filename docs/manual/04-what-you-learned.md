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
