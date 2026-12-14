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
