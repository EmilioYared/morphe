"""What a sitting taught, as nodes: each in the tutor's words, then in mathematics, then in its form
in dependent type theory and the framing the author used, then checked in Lean or Agda.

    python pipeline/taught.py <book.md> --unit 007-01 [--seq 1]          (--seq 100 and up: the unit's checks) [--model sonnet] [--lean-model sonnet] [--no-lean]
    python pipeline/taught.py <book.md> --unit 007-01 --redo S1-N2,S1-N4     steps two and three for those nodes alone
    python pipeline/taught.py <book.md> --unit 007-01 --reconsider          what was set aside, read again for structure
    python pipeline/taught.py <book.md> --unit 007-01 --whole-unit          the whole unit: every sitting as one, each idea judged

A node is one thing a sitting taught that mathematics can state. It starts as **what was taught**:
the tutor's own words, an excerpt located in the sitting's transcript, beside the sentence of the
book it explains, located in the unit. Then three steps, each kept with what it was given:

1. **Mathematics**: the statement in notation, read in plain English, each symbol said.
2. **Its form, and how it was framed**: the node in dependent type theory, which says all of it: a
   context of variables, the types, type families (a type depending on terms, as `x = y` depends
   on x and y), functions and elements that were taught, and every law taught about them written
   as a type (`∀ x → f (g x) ≡ h x`). Beside it, the categorical framing the *author* used (one
   morphism, a composite, a Markov map, HoTT...) and the sentence that shows it, and other framings
   that would fit, kept apart. Sentences are pointed at by number ([B12] the book's, [T5] the
   tutor's), never copied. Code checks the form: signatures read `name : type`, names are unique,
   a law is notation and not prose, and is about something declared.
3. **Checked**, in the checker its content needs (`checker_for`): Lean 4 with Mathlib for ordinary
   mathematics, where equality is a proposition; Cubical Agda when the framing is HoTT or the
   content needs univalence, higher paths or higher inductive types. Either way: draft, lint, check
   and repair; each law is its own declaration quoting the sentence that states it; a proof that
   cannot be given is admitted (`sorry` in Lean, a `postulate` in Agda), never a statement.

What was taught that mathematics cannot state is recorded with why, and makes no node. Nodes do not
connect to one another yet. They are `knowledge/taught/<source>/<unit>.json`, one entry per
sitting, so extracting a sitting again replaces only what came from it. A node's Lean is
`services/formal/Formal/Taught/<Source>/U<unit>_S<seq>_N<k>.lean`, its Agda
`services/agda/Taught/<Source>/U<unit>_S<seq>_N<k>.agda`, each checked alone.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
from collections import Counter
import sys
from datetime import date
from pathlib import Path

import autoformal
import claude_cli
from common import ROOT, STATE, book_slug, extract_json, locate

HOME = ROOT / "knowledge" / "taught"
LEAN_HOME = autoformal.FORMAL / "Formal" / "Taught"
MIN_QUOTE = 12
FRAMINGS = ["morphism", "composite", "commutative", "recursive", "functor", "natural-transformation", "monoidal",
            "markov", "universal", "hott", "other"]


class TaughtRefused(Exception):
    def __init__(self, problems: list[str]):
        super().__init__("; ".join(problems[:6]))
        self.problems = problems


# ---------------------------------------------------------------------------------- reading

def sitting_path(slug: str, unit: str, seq: int = 1) -> Path:
    stem = unit if seq <= 1 else "%s-%d" % (unit, seq)
    return STATE / slug / "sittings" / ("%s.json" % stem)


#: Sitting numbers from here up are a unit's check-first lessons (`frontier.py`): CHECK_SEQ is its
#: first check, CHECK_SEQ + 1 the one after, so the newest is CHECK_SEQ + len(earlier).
CHECK_SEQ = 100


def check_seq(slug: str, unit: str) -> int:
    """The sitting number of a unit's newest check."""
    f = STATE / slug / "frontier" / ("%s.json" % unit)
    rec = json.loads(f.read_text(encoding="utf-8")) if f.exists() else {}
    return CHECK_SEQ + len(rec.get("earlier") or [])


def lesson(slug: str, unit: str, seq: int) -> dict | None:
    """A sitting, or a check's lesson in a sitting's shape (its tutor turns as `role: tutor`)."""
    if seq < CHECK_SEQ:
        path = sitting_path(slug, unit, seq)
        return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None
    f = STATE / slug / "frontier" / ("%s.json" % unit)
    if not f.exists():
        return None
    rec = json.loads(f.read_text(encoding="utf-8"))
    earlier = rec.get("earlier") or []
    i = seq - CHECK_SEQ
    chosen = rec if i == len(earlier) else earlier[i] if 0 <= i < len(earlier) else None
    if not chosen:
        return None
    return {"turns": [{"role": "tutor" if t.get("who") == "tutor" else "learner", "text": t.get("text") or ""}
                      for t in chosen.get("turns") or []]}


def tutor_text(sitting: dict) -> str:
    """Everything the tutor wrote in the sitting, turn after turn."""
    return "\n\n".join(t.get("text") or "" for t in sitting.get("turns", []) if t.get("role") == "tutor")


def located(text: str, quote: str) -> list[int] | None:
    q = (quote or "").strip()
    if len(q) < MIN_QUOTE:
        return None
    at = locate(text, q)
    return list(at) if at else None


def ask(message: str, system: str, system_local: str, model: str) -> tuple[dict, float, str]:
    r = claude_cli.complete(message, system=system, system_local=system_local, model=model, cwd=ROOT, timeout=1200)
    try:
        doc = extract_json(r["text"])
    except ValueError:
        doc = {}
    return doc, r.get("cost_usd") or 0.0, r["text"]


def with_retry(message: str, system: str, system_local: str, model: str, check) -> tuple[dict, list[str], float, int]:
    """Ask, check, and ask once more with the complaints; keep the answer with fewer of them."""
    doc, cost, _ = ask(message, system, system_local, model)
    problems = check(doc)
    if not problems:
        return doc, [], cost, 1
    again = "%s\n\n## Your answer\n\n```json\n%s\n```\n\n## It was refused\n\n%s\n\nFix them and answer again, the whole JSON." % (
        message, json.dumps(doc, ensure_ascii=False)[:6000], "\n".join("- %s" % p for p in problems[:20]))
    doc2, c2, _ = ask(again, system, system_local, model)
    p2 = check(doc2)
    if len(p2) < len(problems):
        return doc2, p2, cost + c2, 2
    return doc, problems, cost + c2, 2


def numbered(text: str, prefix: str) -> dict[str, str]:
    """A text's sentences, numbered with a prefix (B for the book, T for the tutor), as the
    segmentation stage numbers a unit's: what a model points at instead of copying."""
    import teachable
    lines = text.split("\n")
    out = {}
    for s in teachable.sentences(lines, 1):
        shown = " ".join(text[s["start"]:s["end"]].split())
        if len(shown) >= MIN_QUOTE:
            out["%s%d" % (prefix, s["n"])] = shown
    return out


def listing(sentences: dict[str, str]) -> str:
    return "\n".join("[%s] %s" % (k, v) for k, v in sentences.items())


# ---------------------------------------------------------------------------------- step 0: what was taught

STRUCTURE_TEST = """A node is of "kind" "mathematics" when it is mathematics as the book states it. It is of "kind" "structure" when it is not stated as mathematics but has a mathematical shape, and only when all four hold:
1. It constrains: it says something that could be false (a direction, a condition, a decomposition, a correspondence), not a description or a mood.
2. It was taught as such: the tutor or the book says it, in words you can copy.
3. It states as a few types and one law, in one of four shapes, its "structure": "decision" (a rule choosing by a condition: forward differences at the grid's left edge, central inside), "order" (one thing rises or falls with another: lower consistency, lower accuracy), "decomposition" (every thing of a kind splits into given parts: every word into known sub-word tokens), "correspondence" (a map between two domains that keeps a named relation: types read as sets, keeping elements and functions, but not equality's structure). If it needs prose to state, it is not a node.
4. It is not something else: not an instance of a node kept, not an exercise, not logistics.
A structure node's "book_quote" may be "" when only the tutor says it."""

EXTRACT = """You read a tutoring sitting: the unit of a book that was taught, and everything the tutor wrote. You list what was taught that mathematics can state: a definition, a function, a construction, an equation, a law, a theorem, a composition of operations.

Each item is a node. For each, give:
- "title": a few words naming it.
- "taught": the tutor's own words that teach it, copied exactly from the tutor's text: one to four consecutive sentences, at least twelve characters. Do not rewrite, summarise or join pieces from different places.
- "book_quote": the sentence of the book it explains, copied exactly from the unit, at least twelve characters.

Take only what was actually taught in the sitting, as the tutor taught it. One node per idea; do not split one idea into several or merge two.

%s

Everything else (checkpoint questions, feedback on the learner's answers, logistics, instructions for a figure, worked numbers that only instance a rule kept, results read off a table, analogies that map nothing) goes in "not_math" with why.

Reply with JSON only: {"nodes": [{"title": "...", "kind": "mathematics", "taught": "...", "book_quote": "..."}, {"title": "...", "kind": "structure", "structure": "decision", "taught": "...", "book_quote": ""}], "not_math": [{"what": "...", "why": "..."}]}"""

EXTRACT = EXTRACT % STRUCTURE_TEST

# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
EXTRACT_LOCAL = EXTRACT

RECONSIDER = """You read a tutoring sitting again: the unit of a book that was taught, everything the tutor wrote, and the items set aside from it as not mathematics, each with why. Some of them may have a mathematical shape after all. Look at each item, and keep it only if it passes this test:

%s

An item may bundle several claims ("the remarks: residuals keep the input, rare words split into known pieces, ..."): judge each claim on its own, against the tutor's words for it, not the item as a whole.

For each claim kept, give a node: "title", "kind": "structure", "structure", "taught" (the tutor's own words for that claim, copied exactly from the tutor's text: one to four consecutive sentences), "book_quote" (the book's sentence, copied exactly from the unit, or "" when only the tutor says it), and "from": the item's number. Several nodes may come from one item. Whatever of an item is not kept stays set aside: give it in "still_not" with "from" and why it fails the test, once for each item that is not wholly kept. Every item is kept, still set aside, or both when partly kept. Keep few: most set-aside items are rightly set aside.

Reply with JSON only: {"nodes": [{"title": "...", "kind": "structure", "structure": "order", "taught": "...", "book_quote": "", "from": 2}], "still_not": [{"from": 1, "why": "..."}]}""" % STRUCTURE_TEST

# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
RECONSIDER_LOCAL = RECONSIDER

KINDS_OF_NODE = ("mathematics", "structure")
STRUCTURES = ("decision", "order", "decomposition", "correspondence")


def extract_message(unit: dict, unit_text: str, tutor: str) -> str:
    return "## The unit: %s\n\n%s\n\n## What the tutor wrote\n\n%s" % (unit.get("title", ""), unit_text, tutor)


def node_kind(n: dict) -> str:
    return n.get("kind") if n.get("kind") in KINDS_OF_NODE else "mathematics"


def quotes_found(n: dict, unit_text: str, tutor: str) -> bool:
    """A node's words are the tutor's, located; its book sentence is located, or absent for a
    structure only the tutor states."""
    if not located(tutor, n.get("taught", "")):
        return False
    if node_kind(n) == "structure" and not (n.get("book_quote") or "").strip():
        return True
    return bool(located(unit_text, n.get("book_quote", "")))


def check_extract(doc: dict, unit_text: str, tutor: str) -> list[str]:
    problems = []
    nodes = doc.get("nodes")
    if not isinstance(nodes, list):
        return ["the reply has no \"nodes\" list"]
    for i, n in enumerate(nodes, 1):
        if not (n.get("title") or "").strip():
            problems.append("node %d has no title" % i)
        if n.get("kind") is not None and n.get("kind") not in KINDS_OF_NODE:
            problems.append("node %d: \"kind\" must be one of %s" % (i, ", ".join(KINDS_OF_NODE)))
        if node_kind(n) == "structure" and n.get("structure") not in STRUCTURES:
            problems.append("node %d (%s): a structure node's \"structure\" must be one of %s" % (i, n.get("title"), ", ".join(STRUCTURES)))
        if not located(tutor, n.get("taught", "")):
            problems.append("node %d (%s): \"taught\" is not in the tutor's text, copied exactly (at least twelve characters)" % (i, n.get("title")))
        if not quotes_found(n, unit_text, tutor) and located(tutor, n.get("taught", "")):
            problems.append("node %d (%s): \"book_quote\" is not in the unit, copied exactly" % (i, n.get("title")))
    return problems


def check_reconsider(doc: dict, items: list[dict], unit_text: str, tutor: str) -> list[str]:
    """Every set-aside item lands once: kept as a structure node, or still set aside with why."""
    problems = check_extract({"nodes": doc.get("nodes") or []}, unit_text, tutor)
    for i, n in enumerate(doc.get("nodes") or [], 1):
        if node_kind(n) != "structure":
            problems.append("node %d: only structure is kept here; \"kind\" must be structure" % i)
    seen = {x.get("from") for x in (doc.get("nodes") or []) + (doc.get("still_not") or [])}
    aside = [x.get("from") for x in doc.get("still_not") or []]
    missing = [k for k in range(1, len(items) + 1) if k not in seen]
    twice = sorted({k for k in aside if aside.count(k) > 1})
    if missing:
        problems.append("items %s are neither kept nor still set aside" % missing)
    if twice:
        problems.append("items %s are still set aside more than once: give each item's rest once" % twice)
    return problems


# ---------------------------------------------------------------------------------- step 1: mathematics

MATH = """You restate one thing a tutor taught as mathematics. You are given what the tutor wrote and the book's sentence it explains.

Give:
- "statement": the mathematics, in LaTeX between $...$ (inline) or $$...$$ (display), with as few words as needed between. State exactly what was taught: its objects with their types or sets, the maps between them, and any equation or law. Do not add results that were not taught.
- "plain": the same in plain English, two to four sentences, for someone reading it for the first time.
- "symbols": each symbol used, with what it stands for.

Reply with JSON only: {"statement": "...", "plain": "...", "symbols": [{"symbol": "...", "meaning": "..."}]}"""

# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
MATH_LOCAL = MATH


def check_math(doc: dict) -> list[str]:
    problems = []
    if "$" not in (doc.get("statement") or ""):
        problems.append("\"statement\" has no mathematics between $...$")
    if len((doc.get("plain") or "").strip()) < 20:
        problems.append("\"plain\" is missing or too short")
    if not isinstance(doc.get("symbols"), list) or not doc["symbols"]:
        problems.append("\"symbols\" is empty")
    return problems


# ---------------------------------------------------------------------------------- step 2: the form, and how it was framed

FORM = """You give the form of one thing a tutor taught, in homotopy type theory, keeping the shape in which it was taught.

Homotopy type theory says all of what this needs. A type is a collection of things; a type family depends on terms (the identity type x ≡ y depends on x and y); a function maps one type to another; a law is a type whose elements are its proofs (`∀ x → f (g x) ≡ h x`). Write in plain type-theory notation, as Agda would: `(x : A) → B x`, `A → B`, `A × B`, `Σ`, `∀`, `x ≡ y`.

Keep how it was taught, not the thing in general. The same idea has many true forms: a network can be one function, or layers composed through hidden states. Use the one the author used, and write its shape as structure:
- a chain of maps the author composes is a composite: the functions in the order they are applied;
- two ways the author says agree is a square: two composites with the same start and end, and a law that is the path between them;
- a map the author defines by recursion (or a proof by induction) is a recursion: what it recurses on, its base cases and its steps, each a law;
- one map alone is just a function.

A declaration is what the book defines. What the book claims about it (an order of accuracy, a value, a bound) is a law about the definition, never a declaration's value: not `pFwd : ℝ` with `pFwd ≡ 1`, but the forward difference itself, and a law that its error is O(h).

Say each type's level, which decides where it can be checked: "prop" (any two elements are equal), "set" (its equalities are propositions: numbers, functions between sets, most of mathematics), "higher" (its equalities carry structure: a universe under univalence, a circle, a type whose paths are the subject). A type variable in the context has a level too: "set" when the book only ever uses it as a set.

The sentences of the book and of the tutor's text are numbered ([B12] is the book's, [T5] the tutor's). Point at a sentence by its number; never copy or rewrite one.

Give:
- "framing": how the author framed it, one of morphism, composite, commutative, functor, natural-transformation, monoidal, markov, universal, hott, other; "evidence": the number of the sentence that shows it; "why": one sentence on how it shows it.
- "context": the variables it is stated over, [{"name", "type", "level" (for a variable that is a type), "meaning"}].
- "declarations": each type, type family, function, element or structure taught, [{"name", "kind": "type|family|function|element|structure", "signature": "name : its type", "level" (for a type, family or structure: of the types it gives), "meaning"}].
- "shape": {"composites": [{"name", "chain": [function names, first applied first]}], "squares": [{"law": the name of the law that is the path, "left": [chain], "right": [chain]}], "recursions": [{"of": the map defined, "on": what it recurses on, "base": [law names], "step": [law names]}]}; empty lists for what it was not taught as.
- "framing": recursive when the author defines it by recursion or proves it by induction.
- "laws": every fact taught, each a type, in notation and no words: [{"name": an identifier, "statement": the type, "tex": the same in LaTeX between $...$, "about": [names it is about], "evidence": the number of the sentence that states it, "support": "follows" when it follows from what is defined, "reported" when it is found, observed or said and not derived (an empirical result, a rule of thumb)}]. Take every such fact that was taught, and none that was not.
- for a node that is structure: "structure": {"kind": decision, order, decomposition or correspondence, "law": the name of the law that states it}.
- "needs": which of univalence, higher-paths, higher-inductive the taught content relies on; [] for ordinary mathematics.
- "also_fits": other framings that would also describe it, each {"framing", "note"}: not the taught one.

Reply with JSON only: {"framing": "...", "evidence": "B12", "why": "...", "context": [...], "declarations": [...], "shape": {"composites": [], "squares": [], "recursions": []}, "laws": [...], "needs": [...], "also_fits": [...]}, with "structure" beside them for a node that is structure."""

# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
FORM_LOCAL = FORM

KINDS = ("type", "family", "function", "element", "structure")
LEVELS = ("prop", "set", "higher")
NEEDS = ("univalence", "higher-paths", "higher-inductive")
_SIG = re.compile(r"^\s*([^\s:]+)\s*:\s*(\S.*)$", re.S)
# A law is a type. Words like these mean it was written as a sentence instead.
_PROSE = re.compile(r"\\text|\b(?:the|is|are|every|which|that|its|when|then|there)\b", re.I)
_UNIVERSE = re.compile(r"^\s*(?:Type|Set|Prop|Type[₀-₉0-9ℓ]*|Set[₀-₉0-9ℓ]*|Type\s+\S+)\s*$")


def number(x) -> str:
    return str(x or "").strip("[] ")


def arrows(t: str) -> list[str]:
    """A type split at its top-level arrows: `(x : A) → B x → C` is three parts."""
    parts, depth, cur = [], 0, ""
    for ch in t:
        if ch in "([{":
            depth += 1
        elif ch in ")]}":
            depth -= 1
        if ch == "→" and depth == 0:
            parts.append(cur.strip())
            cur = ""
        else:
            cur += ch
    parts.append(cur.strip())
    return [x for x in parts if x]


def _bare(t: str) -> str:
    """`(x : A)` is A, for comparing where a map starts and ends."""
    m = re.match(r"^\(\s*[^:()]+:\s*(.+)\)$", t.strip())
    return " ".join((m.group(1) if m else t).split())


def map_types(form: dict) -> dict[str, tuple[str, str]]:
    """Each function of the form, as where it starts and where it ends."""
    out = {}
    sigs = [(c.get("name"), c.get("type") or "") for c in form.get("context") or [] if isinstance(c, dict)]
    for d in form.get("declarations") or []:
        if isinstance(d, dict):
            m = _SIG.match(d.get("signature") or "")
            if m:
                sigs.append((m.group(1), m.group(2)))
    for name, t in sigs:
        parts = arrows(t)
        if len(parts) >= 2:
            out[name] = (" × ".join(_bare(x) for x in parts[:-1]), _bare(parts[-1]))
    return out


def chain_problems(chain, maps: dict, what: str) -> tuple[list[str], tuple[str, str] | None]:
    """Whether the maps of a chain compose, first applied first; and where the whole runs."""
    if not isinstance(chain, list) or not chain:
        return ["%s is not a list of maps" % what], None
    missing = [f for f in chain if f not in maps]
    if missing:
        return ["%s uses %s, which the form does not declare as maps" % (what, ", ".join("`%s`" % f for f in missing))], None
    for f, g in zip(chain, chain[1:]):
        if maps[f][1] != maps[g][0]:
            return ["%s does not compose: `%s` ends in %s, and `%s` starts from %s" % (what, f, maps[f][1], g, maps[g][0])], None
    return [], (maps[chain[0]][0], maps[chain[-1]][1])


def check_form(doc: dict, sentences: dict[str, str]) -> list[str]:
    """What is wrong with a form, in sentences a model can act on."""
    problems = []
    if doc.get("framing") not in FRAMINGS:
        problems.append("\"framing\" must be one of %s" % ", ".join(FRAMINGS))
    if number(doc.get("evidence")) not in sentences:
        problems.append("\"evidence\" must be the number of a sentence, such as B12 or T5")
    context = [c for c in doc.get("context") or [] if isinstance(c, dict)]
    decls = [d for d in doc.get("declarations") or [] if isinstance(d, dict)]
    laws = [x for x in doc.get("laws") or [] if isinstance(x, dict)]
    if not decls:
        problems.append("there are no declarations: what was taught is a type, a family, a function or an element of something")
    names = [c.get("name") for c in context] + [d.get("name") for d in decls] + [x.get("name") for x in laws]
    for n in {n for n in names if names.count(n) > 1}:
        problems.append("`%s` names more than one thing" % n)
    for c in context:
        if not (c.get("name") and (c.get("type") or "").strip()):
            problems.append("every variable of the context needs a name and a type")
        elif _UNIVERSE.match(c.get("type") or "") and c.get("level") not in LEVELS:
            problems.append("`%s` is a type: give its \"level\", one of %s" % (c.get("name"), ", ".join(LEVELS)))
    for d in decls:
        if d.get("kind") not in KINDS:
            problems.append("declaration `%s`: \"kind\" must be one of %s" % (d.get("name"), ", ".join(KINDS)))
        elif d.get("kind") in ("type", "family", "structure") and d.get("level") not in LEVELS:
            problems.append("declaration `%s` is a %s: give its \"level\", one of %s" % (d.get("name"), d["kind"], ", ".join(LEVELS)))
        m = _SIG.match(d.get("signature") or "")
        if not m or m.group(1) != d.get("name"):
            problems.append("declaration `%s`: its signature must read `%s : its type`" % (d.get("name"), d.get("name")))
    known = {c.get("name") for c in context} | {d.get("name") for d in decls}
    for i, law in enumerate(laws, 1):
        st = (law.get("statement") or "").strip()
        if not st:
            problems.append("law %d has no statement" % i)
        elif _PROSE.search(st):
            problems.append("law %d is written in words; write it as a type, in notation only (`∀ x → f x ≡ g x`)" % i)
        about = law.get("about") or []
        about = [about] if isinstance(about, str) else about
        unknown = [a for a in about if a not in known]
        if unknown:
            problems.append("law %d is about %s, which the context and declarations do not have" % (i, unknown))
        if number(law.get("evidence")) not in sentences:
            problems.append("law %d: \"evidence\" must be the number of the sentence that states it" % i)
        if law.get("support") not in (None, "follows", "reported"):
            problems.append("law %d: \"support\" must be follows or reported" % i)
    shape = doc.get("shape") if isinstance(doc.get("shape"), dict) else {}
    maps = map_types(doc)
    for c in shape.get("composites") or []:
        problems += chain_problems((c or {}).get("chain"), maps, "composite `%s`" % (c or {}).get("name"))[0]
    law_names = {x.get("name") for x in laws}
    for i, sq in enumerate(shape.get("squares") or [], 1):
        sq = sq or {}
        if sq.get("law") not in law_names:
            problems.append("square %d: \"law\" must name the law that is the path between its two sides" % i)
        lp, lr = chain_problems(sq.get("left"), maps, "square %d's left side" % i)
        rp, rr = chain_problems(sq.get("right"), maps, "square %d's right side" % i)
        problems += lp + rp
        if lr and rr and lr != rr:
            problems.append("square %d: its sides do not run between the same types (%s → %s, and %s → %s)" % (i, *lr, *rr))
    by_name = {x.get("name"): x.get("statement") or "" for x in laws}
    for i, r in enumerate(shape.get("recursions") or [], 1):
        r = r or {}
        f = r.get("of")
        if f not in maps:
            problems.append("recursion %d: \"of\" must be a map the form declares" % i)
            continue
        for part in ("base", "step"):
            names = r.get(part) or []
            if not names:
                problems.append("recursion %d of `%s` has no %s: name the laws that are its %s" % (i, f, part, "base cases" if part == "base" else "steps"))
            for n in names:
                if n not in by_name:
                    problems.append("recursion %d of `%s`: `%s` is not a law of the form" % (i, f, n))
                elif not re.search(r"(?<![\w'])%s(?![\w'])" % re.escape(f), by_name[n]):
                    problems.append("recursion %d: law `%s` does not mention `%s`" % (i, n, f))
                elif part == "step" and len(re.findall(r"(?<![\w'])%s(?![\w'])" % re.escape(f), by_name[n])) < 2:
                    problems.append("recursion %d: step `%s` must have `%s` on both sides, the case defined from smaller ones" % (i, n, f))
    if doc.get("framing") == "recursive" and not shape.get("recursions"):
        problems.append("a recursive framing needs its recursion in \"shape\": what it recurses on, its base cases and steps")
    st = doc.get("structure")
    if st is not None:
        if not isinstance(st, dict) or st.get("kind") not in STRUCTURES:
            problems.append("\"structure\" must be {\"kind\": one of %s, \"law\": ...}" % ", ".join(STRUCTURES))
        elif st.get("law") not in by_name:
            problems.append("\"structure\" must name the law that states it")
    if doc.get("framing") == "commutative" and not shape.get("squares"):
        problems.append("a commutative framing needs its square in \"shape\": the two sides and the law that joins them")
    if doc.get("framing") == "composite" and not shape.get("composites"):
        problems.append("a composite framing needs its chain in \"shape\"")
    bad = [x for x in doc.get("needs") or [] if x not in NEEDS]
    if bad:
        problems.append("\"needs\" may hold only %s" % ", ".join(NEEDS))
    problems += higher_problems(doc, laws)
    for a in doc.get("also_fits") or []:
        if a.get("framing") == doc.get("framing"):
            problems.append("\"also_fits\" repeats the taught framing")
    return problems


_PATHS_OF_PATHS = re.compile(r"\b(?:PathP|isSet|isProp|isGroupoid|isContr|hLevel|isOfHLevel)\b")
_UNIVALENT = re.compile(r"≃|\bua\b|\bunivalence\b|\bisEquiv\b")


def higher_problems(doc: dict, laws: list[dict]) -> list[str]:
    """A level above set, and what it needs, must be shown by what was taught, since they decide
    where a node is checked. A type is higher only for a reason in "needs"; higher paths need a law
    about paths between paths (one with ≡ inside ≡, or about h-levels); univalence needs an
    equivalence (≃, ua) in the form. Higher inductive types are taken as said: a declared one shows itself."""
    problems = []
    needs = set(doc.get("needs") or [])
    higher = [x.get("name") for x in list(doc.get("context") or []) + list(doc.get("declarations") or [])
              if isinstance(x, dict) and x.get("level") == "higher"]
    if higher and not needs:
        problems.append("%s %s marked higher, but \"needs\" is empty: name what it needs, or mark it set if the book only uses "
                        "it as a set" % (", ".join("`%s`" % h for h in higher), "is" if len(higher) == 1 else "are"))
    statements = [x.get("statement") or "" for x in laws]
    if "higher-paths" in needs and not any(st.count("≡") >= 2 or _PATHS_OF_PATHS.search(st) for st in statements):
        problems.append("\"needs\" says higher-paths, but no law is about paths between paths: drop it unless a taught law "
                        "relates two paths (≡ inside ≡) or an h-level")
    text = " ".join(statements + [d.get("signature") or "" for d in doc.get("declarations") or [] if isinstance(d, dict)])
    if "univalence" in needs and not _UNIVALENT.search(text):
        problems.append("\"needs\" says univalence, but nothing in the form is an equivalence (≃, ua): drop it unless the "
                        "taught content turns equivalences into paths")
    return problems


def demote(doc: dict) -> tuple[dict, list[str]]:
    """What a form claims about levels and needs and does not show, taken back: a need with no
    law to back it is dropped, and a type marked higher with nothing left that needs it is a set.
    Code can judge this, so a node is not lost over it; what was taken back is recorded."""
    out = json.loads(json.dumps(doc))
    laws = [x for x in out.get("laws") or [] if isinstance(x, dict)]
    statements = [x.get("statement") or "" for x in laws]
    text = " ".join(statements + [d.get("signature") or "" for d in out.get("declarations") or [] if isinstance(d, dict)])
    shown = {"higher-paths": any(st.count("≡") >= 2 or _PATHS_OF_PATHS.search(st) for st in statements),
             "univalence": bool(_UNIVALENT.search(text)), "higher-inductive": True}
    notes = []
    for need in list(out.get("needs") or []):
        if not shown.get(need, True):
            out["needs"].remove(need)
            notes.append("it said %s, which no law shows" % need)
    if not out.get("needs"):
        for x in list(out.get("context") or []) + list(out.get("declarations") or []):
            if isinstance(x, dict) and x.get("level") == "higher":
                x["level"] = "set"
                notes.append("`%s` is a set, since nothing taught needs more" % x.get("name"))
        if out.get("framing") == "hott":
            notes.append("framed in homotopy type theory, with nothing taught above set level")
    return out, notes


def resolve(doc: dict, sentences: dict[str, str]) -> dict:
    """The sentences a form points at, written out beside their numbers."""
    out = dict(doc)
    out["evidence_id"], out["evidence"] = number(doc.get("evidence")), sentences.get(number(doc.get("evidence")), "")
    out["laws"] = [{**x, "evidence_id": number(x.get("evidence")) or None, "evidence": sentences.get(number(x.get("evidence")), "")}
                   for x in doc.get("laws") or []]
    shape = doc.get("shape") if isinstance(doc.get("shape"), dict) else {}
    out["shape"] = {k: list(shape.get(k) or []) for k in ("composites", "squares", "recursions")}
    return out


def levels(form: dict) -> list[str]:
    return [x.get("level") for x in list(form.get("context") or []) + list(form.get("declarations") or [])
            if isinstance(x, dict) and x.get("level")]


def route(form: dict) -> tuple[str, str]:
    """Where a form is checked, and why. Lean's equality is a proposition, so what it states is
    faithful only when every type is a proposition or a set and nothing needs univalence or higher
    inductive types; anything else stays in homotopy type theory, and Cubical Agda checks it."""
    if form.get("needs"):
        return "agda", "it needs %s" % ", ".join(form["needs"])
    higher = [x.get("name") for x in list(form.get("context") or []) + list(form.get("declarations") or [])
              if isinstance(x, dict) and x.get("level") == "higher"]
    if higher:
        return "agda", "%s %s above set level" % (", ".join("`%s`" % h for h in higher), "is" if len(higher) == 1 else "are")
    if form.get("framing") == "hott" and any(x.get("level") == "higher" for x in list(form.get("context") or []) + list(form.get("declarations") or []) if isinstance(x, dict)):
        return "agda", "the author framed it in homotopy type theory"
    return "lean", "every type is a set or a proposition, so Lean states it faithfully"


def checker_for(form: dict) -> str:
    return route(form)[0]


# ---------------------------------------------------------------------------------- step 3: checked, in Lean or Agda

LEAN = """You translate one taught piece of mathematics from homotopy type theory into Lean 4 with Mathlib, faithfully.

You are given what was taught, its mathematics, and its form in homotopy type theory: a context, declarations, its shape and laws. Every type in it is a set or a proposition, so the translation keeps its meaning: `≡` becomes `=`, `Σ` an existential or a subtype, `Type` a Lean type. Use Mathlib's own definitions where they are the same thing. Write declarations only (no imports, no namespace; they are written for you):
- the context as `variable`s;
- each declaration with the signature given, as a `def`, `structure` or `abbrev`, or as a structure field when only its existence is taught;
- each composite of the shape as a definition by composition;
- each law listed under "To state" as its own theorem, named as it is named there (with `_` for `-`), stating exactly that law about your definitions.
Never define a value the book claims so that its law holds by `rfl`: the law is then true by definition and says nothing. Define what the book defines, and prove the claim about it, or admit the proof.
A law marked reported is stated and never proved: write it as `def <name> : Prop := <the law>`, with its docstring and quote like a theorem's. Never prove it, never assume it with `axiom`.
Prove what you can. Where you cannot, write `sorry` as the proof: a law stated with its proof admitted is better than a law left out. Keep to what was taught; do not add results.

Every theorem that states a law has a docstring `/-- ... -/` whose last line is `> ` followed by the sentence given with its law, copied exactly. A helper lemma on the way to a law, and every definition, has a docstring saying what it is, and no quote.

Reply with one ```lean block and nothing else."""

# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
LEAN_LOCAL = LEAN

AGDA = """You state one taught piece of mathematics in Cubical Agda, with the agda/cubical library (v0.9), following its form exactly.

You are given what was taught, its mathematics, and its form in homotopy type theory: a context, declarations, its shape and laws. Write the body of a module only: no `module` line and no pragmas; they are written for you, and `open import Cubical.Foundations.Prelude` is already open. Put any further imports at the top of your body (`open import Cubical.Foundations.Univalence`, `open import Cubical.Data.Nat`, `open import Cubical.Data.Sigma`, `open import Cubical.HITs....`).
- the context as module parameters (`module _ (A : Type) where`) or as arguments;
- each declaration with the signature given, as a definition, a `data` type or a `record`;
- each composite of the shape as a definition by composition;
- each law listed under "To state" as its own declaration, named as it is named there, whose type states exactly that law, with `≡` for paths.
Never define a value the book claims so that its law holds by `refl`: define what the book defines, and prove the claim about it.
A law marked reported is stated and never proved: write it as `<name> : Type` defined as the law's type (`<name> = <the law>`), with its `-- > ` quote above. Never postulate it.
Prove what you can. Where you cannot, put the law's type signature in a `postulate` block instead: a law stated with its proof admitted is better than a law left out. Keep to what was taught; do not add results.

On the line directly above each law's type signature, write a comment `-- > ` followed by the sentence given with its law, copied exactly. Helpers and definitions have no such line.

Reply with one ```agda block and nothing else."""

# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
AGDA_LOCAL = AGDA

AGDA_HOME = ROOT / "services" / "agda"
AGDA_EXE = Path(os.environ.get("KE_AGDA", r"D:\agda\agda-2.8.0\agda.exe"))
AGDA_DIR = os.environ.get("KE_AGDA_DIR", r"D:\agda")
AGDA_FORBIDDEN = [r"\{-#", r"\bprimTrustMe\b", r"^\s*module\s+(?!_\s)", r"\bunsafe", r"--type-in-type"]


def check_quoted(entries: list[dict], laws: list[dict], sources: str) -> list[str]:
    """Each law stated by its own declaration, quoting its own sentence. A sentence may be quoted
    as many times as laws rest on it ("keeps positive values and sets negative values to zero" is
    two), and no more; a helper on the way to a law states none and quotes none."""
    problems = []
    norm = lambda q: " ".join((q or "").split())
    allowed: dict[str, int] = {}
    for law in laws:
        allowed[norm(law.get("evidence"))] = allowed.get(norm(law.get("evidence")), 0) + 1
    quoted = [e for e in entries if norm(e.get("quote"))]
    if len(quoted) < len(laws):
        problems.append("%d law(s) are to be stated, and %d declaration(s) quote a law's sentence: state each law as its own "
                        "declaration with its sentence quoted (a helper needs no quote)" % (len(laws), len(quoted)))
    seen: dict[str, list[str]] = {}
    for e in quoted:
        q = norm(e["quote"])
        if not located(sources, q):
            problems.append("`%s` quotes a sentence that is not in the book or the tutor's text: copy its law's sentence exactly" % e["name"])
        else:
            seen.setdefault(q, []).append(e["name"])
    for q, names in seen.items():
        if len(names) > max(1, allowed.get(q, 0)):
            problems.append("%s quote the same sentence, which states %d law(s): each quotes the sentence of the law it states"
                            % (", ".join("`%s`" % n for n in names), allowed.get(q, 0)))
    return problems


_BY_DEFINITION = re.compile(
    r"^(?:by\s+)?(?:(?:rfl|Iff\.rfl|trivial|decide|norm_num|exact\s+rfl|exact\s+Iff\.rfl|⟨\s*Equiv\.refl\s+_\s*⟩|Equiv\.refl\s+_|"
    r"⟨[^⟨⟩,]*,\s*rfl⟩|unfold\s[^\n;]*|(?:dsimp|simp|rw|simp_rw)(?:\s+only)?(?:\s*\[[^\]]*\])?|show\s[^\n;]*|constructor|"
    r"fun\s[^=]*=>\s*(?:rfl|⟨[^⟩]*,\s*rfl⟩))\s*(?:<;>|;|\n|$)\s*)+$")


def lean_bodies(lean: str) -> dict[str, str]:
    """Each theorem's proof, from `:=` to the next declaration."""
    out = {}
    starts = [m for m in re.finditer(r"^(?:/--|(?:noncomputable\s+)?(?:theorem|lemma|def|abbrev|structure|instance|inductive|section|end|namespace|variable|open|include)\b)", lean, re.M)]
    for i, m in enumerate(starts):
        t = re.match(r"(?:theorem|lemma)\s+([^\s:({\[]+)", lean[m.start():])
        if not t:
            continue
        chunk = lean[m.start():starts[i + 1].start() if i + 1 < len(starts) else len(lean)]
        at = chunk.find(":=")
        out[t.group(1)] = chunk[at + 2:].strip() if at >= 0 else ""
    return out


def agda_bodies(agda: str) -> dict[str, tuple[str, str, bool]]:
    """Each name with a signature: its type, its defining clause's right side, and whether it is postulated."""
    out: dict[str, tuple[str, str, bool]] = {}
    lines = agda.split("\n")
    in_post, post_indent = False, 0
    for i, line in enumerate(lines):
        indent = len(line) - len(line.lstrip())
        if re.match(r"^\s*postulate\b", line):
            in_post, post_indent = True, indent
            continue
        if in_post and line.strip() and indent <= post_indent:
            in_post = False
        m = re.match(r"^\s*([^\s:(){};]+)\s*:(?!=)\s*(.*)$", line)
        if m and not line.lstrip().startswith("--"):
            name = m.group(1)
            body = ""
            for nxt in lines[i + 1:]:
                c = re.match(r"^\s*%s(?:\s[^=]*)?=\s*(.*)$" % re.escape(name), nxt)
                if c:
                    body = c.group(1).strip()
                    break
            out[name] = (m.group(2).strip(), body, in_post)
    return out


def settled(code: str, checker: str, laws: list[dict]) -> dict[str, str]:
    """How each law of the form was settled in the checked code: proved, true by definition
    (its proof only unfolds what was defined: `rfl`, `simp` on definitions, a law that is itself
    a type), admitted, or missing."""
    out = {}
    reported = [x for x in laws if x.get("support") == "reported"]
    laws = [x for x in laws if x.get("support") != "reported"]
    for x in reported:
        name = law_ident(x.get("name") or "")
        here = re.search(r"^\s*(?:noncomputable\s+)?(?:def|abbrev)\s+%s\b|^\s*%s\s*:(?!=)" % (re.escape(name), re.escape(x.get("name") or name)),
                         code, re.M)
        out[x.get("name")] = "the book says" if here else "missing"
    if checker == "lean":
        bodies = {law_ident(k): v for k, v in lean_bodies(code).items()}
        defined = set(re.findall(r"^\s*(?:noncomputable\s+)?(?:def|abbrev)\s+([^\s:({\[]+)", code, re.M))
        for law in laws:
            b = bodies.get(law_ident(law.get("name") or ""))
            if b is None:
                out[law.get("name")] = "missing"
            elif re.search(r"\bsorry\b", b):
                out[law.get("name")] = "admitted"
            elif _BY_DEFINITION.match(re.sub(r"--[^\n]*", "", b).strip()) and only_own(b, defined):
                out[law.get("name")] = "by definition"
            else:
                out[law.get("name")] = "proved"
    else:
        bodies = {law_ident(k): v for k, v in agda_bodies(code).items()}
        for law in laws:
            b = bodies.get(law_ident(law.get("name") or ""))
            if b is None:
                out[law.get("name")] = "missing"
            elif b[2]:
                out[law.get("name")] = "admitted"
            elif re.search(r"(?:→|^)\s*Type[₀-₉0-9ℓ]*\s*$", b[0]) or re.fullmatch(r"refl|λ\s*[^→]*→\s*refl", b[1]):
                out[law.get("name")] = "by definition"
            else:
                out[law.get("name")] = "proved"
    return out


def only_own(proof: str, defined: set[str]) -> bool:
    """Whether every name a proof rewrites or simplifies with is a definition of the same draft:
    then it only unfolds, and `simp [mul_comm]` or `rw [Real.rpow_neg]` is a step of its own."""
    for group in re.findall(r"\[([^\]]*)\]", proof):
        for name in (x.strip().lstrip("←").strip() for x in group.split(",")):
            if name and name.rsplit(".", 1)[0] not in defined and name not in defined:
                return False
    return True


def law_ident(name: str) -> str:
    return re.sub(r"[^\w']", "_", name or "")


def check_named(names: list[str], laws: list[dict]) -> list[str]:
    """Every law of the form arrives, under its own name: the translation is matched to the form law by law."""
    have = {law_ident(n) for n in names}
    lost = [x.get("name") for x in laws if x.get("name") and law_ident(x["name"]) not in have]
    return ["the law%s %s %s not stated: state each under its own name, as the form names it" % (
        "s" if len(lost) > 1 else "", ", ".join("`%s`" % law_ident(n) for n in lost), "are" if len(lost) > 1 else "is")] if lost else []


def check_theorems(lean: str, laws: list[dict], sources: str) -> list[str]:
    """Lean: each law its own theorem, under its name, quoting its own sentence; a reported law its
    own `def ... : Prop`, quoting likewise."""
    reported = {law_ident(x.get("name") or "") for x in laws if x.get("support") == "reported"}
    stated = [d for d in autoformal.declarations(lean)
              if d["kind"] in ("theorem", "lemma") or (d["kind"] == "def" and law_ident(d["name"]) in reported)]
    problems = check_named([d["name"] for d in stated], laws) + check_quoted(stated, laws, sources)
    for name in reported:
        if re.search(r"^\s*(?:theorem|lemma)\s+%s\b" % re.escape(name), lean, re.M):
            problems.append("`%s` is reported: state it as a `def %s : Prop`, never prove it" % (name, name))
    return problems


def agda_quoted(agda: str) -> list[dict]:
    """Each type signature with the `-- > sentence` comment directly above it."""
    lines = agda.split("\n")
    out = []
    for i, line in enumerate(lines):
        m = re.match(r"^\s*--\s*>\s*(.+?)\s*$", line)
        if not m:
            continue
        for nxt in lines[i + 1:]:
            if not nxt.strip() or re.match(r"^\s*--", nxt):
                continue
            s = re.match(r"^\s*([^\s:(){};]+)\s*:", nxt)
            if s:
                out.append({"name": s.group(1), "quote": m.group(1)})
            break
    return out


def agda_names(agda: str) -> list[str]:
    """Every name given a type signature in an Agda draft."""
    return re.findall(r"^\s*([^\s:(){};]+)\s*:(?!=)", agda, re.M)


def agda_lint(agda: str) -> list[str]:
    problems = []
    for pat in AGDA_FORBIDDEN:
        m = re.search(pat, agda, re.M)
        if m:
            problems.append("`%s` is not allowed in a draft" % m.group(0).strip())
    return problems


def agda_check(source: str, offset: int, rel: str) -> list[str]:
    """Agda's errors for a whole file, with line numbers counted in the draft."""
    path = AGDA_HOME / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(source, encoding="utf-8", newline="\n")
    r = subprocess.run([str(AGDA_EXE), rel.replace("/", os.sep)], cwd=AGDA_HOME, env={**os.environ, "AGDA_DIR": AGDA_DIR},
                       capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=autoformal.CHECK_TIMEOUT)
    if r.returncode == 0:
        return []
    path.unlink(missing_ok=True)
    text = (r.stdout + r.stderr).strip()
    def where(m):
        line = int(m.group(1)) - offset
        return "line %d of your draft" % line if line > 0 else "the file's header, which you did not write"
    text = re.sub(r"[^\s]*\.agda:(\d+)(?:[.,]\d+)?(?:-\d+(?:[.,]\d+)?)?", where, text)
    text = "\n".join(l for l in text.split("\n") if not l.startswith("Checking "))
    return [text[-1500:] or "Agda failed without a message"]


def lean_ident(x: str) -> str:
    return re.sub(r"\W", "_", x)


def check_message(node: dict, laws: list[dict]) -> str:
    form = node["categorical"]
    to_state = "\n".join("- %s : %s%s\n  > %s" % (x.get("name") or "law", x.get("statement"),
                                                  "   (reported: state it, do not prove it)" if x.get("support") == "reported" else "",
                                                  x["evidence"]) for x in laws) \
        or "(nothing: write the declarations only)"
    return ("## What was taught\n\n%s\n\n## Its mathematics\n\n%s\n\n## Its form\n\n```json\n%s\n```\n\n"
            "## To state, each as its own declaration with its sentence\n\n%s") % (
        node["taught"], node["math"].get("statement", ""),
        json.dumps({k: form.get(k) for k in ("context", "declarations", "shape")}, ensure_ascii=False, indent=1), to_state)


def check_step(node: dict, sources: str, slug: str, unit: dict, seq: int, k: int, model: str,
               rounds: int = autoformal.ROUNDS, log=print) -> dict:
    """Draft, check and repair a node's form in the checker its content needs."""
    form = node["categorical"]
    checker = checker_for(form)
    laws = [x for x in form.get("laws") or [] if x.get("evidence")]
    base = check_message(node, laws)
    name = "U%s_S%d_N%d" % (lean_ident(unit["id"]), seq, k)
    if checker == "agda":
        if not AGDA_EXE.exists():
            return {"checker": "agda", "status": "not attempted", "why": "Agda is not installed at %s" % AGDA_EXE, "cost_usd": 0}
        # Agda reads `_` in a name as a mixfix hole, and `01` cannot be a part of one: hyphens, then.
        module = "Taught.%s.U%s-S%d-N%d" % (autoformal.source_ident(slug), unit["id"], seq, k)
        system, local, fence = AGDA, AGDA_LOCAL, "agda"
    else:
        module = "Formal.Taught.%s.%s" % (autoformal.source_ident(slug), name)
        system, local, fence = LEAN, LEAN_LOCAL, "lean"
    asked, cost, history, code, stage = base, 0.0, [], None, "draft"
    for attempt in range(rounds + 2):
        r = claude_cli.complete(asked, system=system, system_local=local, model=model, cwd=ROOT, timeout=1800)
        cost += r.get("cost_usd") or 0
        m = re.search(r"```%s\s*\n(.*?)```" % fence, r["text"], re.S)
        if not m:
            problems = ["the reply has no ```%s block" % fence]
        else:
            code = m.group(1)
            if checker == "agda":
                problems = agda_lint(code) + check_named(agda_names(code), laws) + check_quoted(agda_quoted(code), laws, sources)
                if not problems:
                    head = ["{-# OPTIONS --cubical --guardedness #-}", "-- source: %s" % slug,
                            "-- taught: unit %s, sitting %d, node %d" % (unit["id"], seq, k),
                            "-- drafted: taught.py, %s, %s" % (model, date.today().isoformat()),
                            "module %s where" % module, "", "open import Cubical.Foundations.Prelude", ""]
                    source = "\n".join(head + [code, ""])
                    log("  Agda is checking node %d" % k)
                    problems = agda_check(source, len(head), module.replace(".", "/") + ".agda")
            else:
                problems = autoformal.lint(code) + check_theorems(code, laws, sources)
                if not problems:
                    head = ["-- source: %s" % slug, "-- taught: unit %s, sitting %d, node %d" % (unit["id"], seq, k),
                            "-- drafted: taught.py, %s, %s" % (model, date.today().isoformat()),
                            "import Mathlib", "", "namespace %s" % module, ""]
                    source = "\n".join(head + [code, "", "end %s" % module, ""])
                    log("  Lean is checking node %d" % k)
                    problems = autoformal.with_suggestions(autoformal.lean_check(source, len(head), module.replace(".", "-")))
        history.append({"stage": stage, "problems": problems[:20]})
        if not problems:
            if checker == "lean":
                path = autoformal.FORMAL / (module.replace(".", "/") + ".lean")
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(source, encoding="utf-8", newline="\n")
            admitted = bool(re.search(r"\bsorry\b" if checker == "lean" else r"^\s*postulate\b", code, re.M))
            return {"checker": checker, "status": "admitted" if admitted else "checked", "module": module, "code": code,
                    "laws": settled(code, checker, laws), "rounds": len(history), "history": history, "cost_usd": cost}
        if attempt >= rounds + 1:
            return {"checker": checker, "status": "refused", "problems": problems[:20], "code": code, "rounds": len(history),
                    "history": history, "cost_usd": cost}
        stage = "repair" if attempt + 1 <= rounds else "admit"
        if stage == "admit":
            last = ("%s still rejects proofs. Replace every proof that does not check with %s. Keep the statements, and fix "
                    "any statement it rejects.") % (checker.capitalize(), "`sorry`" if checker == "lean" else "a `postulate` of its type")
        else:
            last = "Fix them and reply with the whole ```%s block again." % fence
        asked = "%s\n\n## Your previous draft\n\n```%s\n%s\n```\n\n## It was refused\n\n%s\n\n%s" % (
            base, fence, code or "(none)", "\n".join("- %s" % p for p in problems[:20]), last)
    return {"checker": checker, "status": "refused", "cost_usd": cost}


# ---------------------------------------------------------------------------------- the whole

def form_message(node: dict, sentences: dict[str, str]) -> str:
    """What step two is shown: the node, its mathematics and the numbered sentences."""
    math = node["math"]
    return "%s\n\n## Its mathematics\n\n%s\n\n%s\n\n## The sentences, numbered\n\n%s" % (
        node_message(node), math.get("statement", ""), math.get("plain", ""), listing(sentences))


def form_step(node: dict, sentences: dict[str, str], model: str, version: str | None = None) -> tuple[dict, float, dict | None]:
    """Step two for one node: its form in homotopy type theory, checked, claims no law shows
    taken back, and routed. The local model goes through the `form` workflow; Claude is asked
    directly. Returns the form as kept, its cost, and the workflow's trace when there is one."""
    import local_llm
    message = form_message(node, sentences)
    trace = None
    if local_llm.is_local(model):
        import workflow
        result, trace = workflow.run("form", {"message": message, "sentences": sentences}, model, version)
        form = result.get("form") or {}
        fp = result.get("problems") or ([] if result.get("form") else [result.get("failed", "no answer")])
        cost = trace["cost_usd"]
    else:
        form, fp, cost, _ = with_retry(message, FORM, FORM_LOCAL, model, lambda d: check_form(d, sentences))
    taken_back = []
    if fp and form and set(fp) <= set(higher_problems(form, [x for x in form.get("laws") or [] if isinstance(x, dict)])):
        form, taken_back = demote(form)
        fp = check_form(form, sentences)
    form = resolve(form, sentences)
    checker, because = route(form)
    kept = {**{k2: form.get(k2) for k2 in ("framing", "evidence", "evidence_id", "why", "context",
                                           "declarations", "shape", "structure", "laws", "needs", "also_fits")},
            "checker": checker, "route": because, "taken_back": taken_back, "problems": fp, "holds": not fp}
    return kept, cost, trace


def form_and_check(node: dict, sentences: dict[str, str], sources: str, slug: str, unit: dict, seq: int, k: int,
                   model: str, check_model: str | None, log=print) -> float:
    """Steps two and three for one node, in place: its form and framing, then its check. Returns
    what they cost."""
    node["categorical"], cost, _ = form_step(node, sentences, model)
    fp = node["categorical"]["problems"]
    checker = node["categorical"]["checker"]
    node.pop("lean", None)
    if check_model and not fp:
        node["check"] = check_step(node, sources, slug, unit, seq, k, check_model, log=log)
        cost += node["check"].get("cost_usd") or 0
    elif check_model:
        node["check"] = {"checker": checker, "status": "not attempted", "why": "its form does not hold together yet"}
    return cost


def redo(book_md, unit_id: str, seq: int, ids: list[str], model: str = "local", check_model: str | None = "local",
         log=print) -> dict:
    """Steps two and three again for the named nodes of a sitting already kept, and nothing else:
    what was taught and its mathematics stay as they are. The record says which were redone, when."""
    book_md = Path(book_md)
    slug = book_slug(book_md)
    out_path = HOME / slug / ("%s.json" % unit_id)
    if not out_path.exists():
        raise TaughtRefused(["nothing is kept for unit %s yet: keep the sitting first" % unit_id])
    record = json.loads(out_path.read_text(encoding="utf-8"))
    kept = record["sittings"].get(str(seq))
    if not kept:
        raise TaughtRefused(["sitting %d of unit %s has nothing kept" % (seq, unit_id)])
    by_id = {n["id"]: n for n in kept["nodes"]}
    unknown = [i for i in ids if i not in by_id]
    if unknown:
        raise TaughtRefused(["no node %s in sitting %d (it has %s)" % (", ".join(unknown), seq, ", ".join(by_id))])
    tutor = tutor_text(lesson(slug, unit_id, seq) or {})
    unit, unit_text = autoformal.unit_text(book_md, unit_id)
    sources = unit_text + "\n\n" + tutor
    sentences = {**numbered(unit_text, "B"), **numbered(tutor, "T")}
    cost = 0.0
    for i in ids:
        node = by_id[i]
        k = int(i.rsplit("N", 1)[1])
        log("%s: redoing %s, %s" % (unit_id, i, node["title"]))
        cost += form_and_check(node, sentences, sources, slug, unit, seq, k, model, check_model, log)
    kept.setdefault("redone", []).append({"nodes": ids, "made": date.today().isoformat(), "model": model,
                                          "check_model": check_model, "cost_usd": round(cost, 4)})
    out_path.write_text(json.dumps(record, indent=1, ensure_ascii=False), encoding="utf-8", newline="")
    log("%s: %d node(s) redone, $%.3f" % (unit_id, len(ids), cost))
    return {"source": slug, "unit": unit_id, "seq": seq, "redone": ids, "cost_usd": round(cost, 4),
            "checked": {i: "%s %s" % ((by_id[i].get("check") or {}).get("checker"), (by_id[i].get("check") or {}).get("status")) for i in ids}}


def node_message(node: dict) -> str:
    head = "## What the tutor taught\n\n%s\n\n## The book's sentence it explains\n\n%s" % (
        node["taught"], node["book_quote"] or "(none: only the tutor says it)")
    if node_kind(node) == "structure":
        head += ("\n\n## It is structure, not mathematics as the book states it\n\nIts shape: %s. State that shape and no more; "
                 "a claim that is reported (found, observed, said) and not derived is marked so." % node.get("structure"))
    return head


def new_node(n: dict, seq: int, k: int, unit_text: str, tutor: str) -> dict:
    node = {"id": "S%d-N%d" % (seq, k), "title": n["title"].strip(), "kind": node_kind(n), "taught": n["taught"].strip(),
            "taught_at": located(tutor, n["taught"]), "book_quote": (n.get("book_quote") or "").strip(),
            "book_at": located(unit_text, n.get("book_quote") or "") if (n.get("book_quote") or "").strip() else None}
    if node["kind"] == "structure":
        node["structure"] = n.get("structure")
    return node


def node_steps(node: dict, sentences: dict[str, str], sources: str, slug: str, unit: dict, seq: int, k: int,
               model: str, check_model: str | None, log=print) -> float:
    """A node's three steps, in place: as mathematics, its form, its check. Returns the cost."""
    math, mp, cost, _ = with_retry(node_message(node), MATH, MATH_LOCAL, model, check_math)
    node["math"] = {**{k2: math.get(k2) for k2 in ("statement", "plain", "symbols")}, "problems": mp}
    return cost + form_and_check(node, sentences, sources, slug, unit, seq, k, model, check_model, log)


def reconsider(book_md, unit_id: str, seq: int = 1, model: str = "local", check_model: str | None = "local",
               log=print) -> dict:
    """Read what a kept sitting set aside as not mathematics again, under the structure test: an
    item that constrains, was said, states as a few types and one law in one of four shapes, and is
    not something else becomes a structure node, taken through the three steps and added after the
    sitting's nodes; the rest stay set aside, each with why. Nothing else in the record changes."""
    book_md = Path(book_md)
    slug = book_slug(book_md)
    out_path = HOME / slug / ("%s.json" % unit_id)
    if not out_path.exists():
        raise TaughtRefused(["nothing is kept for unit %s yet: keep the sitting first" % unit_id])
    record = json.loads(out_path.read_text(encoding="utf-8"))
    kept = record["sittings"].get(str(seq))
    if not kept:
        raise TaughtRefused(["sitting %d of unit %s has nothing kept" % (seq, unit_id)])
    items = kept.get("not_math") or []
    if not items:
        return {"source": slug, "unit": unit_id, "seq": seq, "kept": [], "cost_usd": 0}
    tutor = tutor_text(lesson(slug, unit_id, seq) or {})
    unit, unit_text = autoformal.unit_text(book_md, unit_id)
    sources = unit_text + "\n\n" + tutor
    sentences = {**numbered(unit_text, "B"), **numbered(tutor, "T")}
    message = "%s\n\n## Set aside as not mathematics\n\n%s" % (
        extract_message(unit, unit_text, tutor), "\n".join("%d. %s (why: %s)" % (i, x.get("what"), x.get("why")) for i, x in enumerate(items, 1)))
    log("%s: reading %d set-aside item(s) again" % (unit_id, len(items)))
    doc, problems, cost, _ = with_retry(message, RECONSIDER, RECONSIDER_LOCAL, model,
                                        lambda d: check_reconsider(d, items, unit_text, tutor))
    taken = [n for n in doc.get("nodes") or [] if node_kind(n) == "structure" and n.get("structure") in STRUCTURES
             and quotes_found(n, unit_text, tutor)]
    start = max([int(n["id"].rsplit("N", 1)[1]) for n in kept["nodes"]] + [0])
    added = []
    for j, n in enumerate(taken, 1):
        k = start + j
        node = new_node(n, seq, k, unit_text, tutor)
        node["from_set_aside"] = items[n["from"] - 1] if isinstance(n.get("from"), int) and 0 < n["from"] <= len(items) else None
        log("%s: structure %s, %s (%s)" % (unit_id, node["id"], node["title"], node["structure"]))
        cost += node_steps(node, sentences, sources, slug, unit, seq, k, model, check_model, log)
        kept["nodes"].append(node)
        added.append(node)
    why_not = {x.get("from"): x.get("why") for x in doc.get("still_not") or []}
    taken_from: dict[int, list[str]] = {}
    for n in added:
        f = next((t.get("from") for t in taken if t["taught"].strip() == n["taught"]), None)
        taken_from.setdefault(f, []).append(n["id"])
    # An item wholly kept leaves the list; one partly kept stays, with what was taken from it.
    kept["not_math"] = [{**x, "reconsidered": why_not.get(i, x.get("why")), **({"partly_kept": taken_from[i]} if i in taken_from else {})}
                        for i, x in enumerate(items, 1) if i not in taken_from or i in why_not]
    kept.setdefault("reconsidered", []).append({"made": date.today().isoformat(), "model": model, "check_model": check_model,
                                                "items": len(items), "kept": [n["id"] for n in added],
                                                "problems": problems, "cost_usd": round(cost, 4)})
    out_path.write_text(json.dumps(record, indent=1, ensure_ascii=False), encoding="utf-8", newline="")
    log("%s: %d of %d set-aside item(s) kept as structure, $%.3f" % (unit_id, len(added), len(items), cost))
    return {"source": slug, "unit": unit_id, "seq": seq, "items": len(items), "cost_usd": round(cost, 4),
            "kept": [{"id": n["id"], "title": n["title"], "structure": n["structure"],
                      "check": "%s %s" % ((n.get("check") or {}).get("checker"), (n.get("check") or {}).get("status"))} for n in added]}


def run(book_md, unit_id: str, seq: int = 1, model: str = "local", lean_model: str | None = "local",
        log=print) -> dict:
    """Extract what one sitting taught, take each node through its three steps, and store it."""
    book_md = Path(book_md)
    slug = book_slug(book_md)
    sitting = lesson(slug, unit_id, seq)
    if sitting is None:
        raise TaughtRefused(["no %s %s of unit %s" % ("check" if seq >= CHECK_SEQ else "sitting", seq, unit_id)])
    tutor = tutor_text(sitting)
    if len(tutor) < 200:
        raise TaughtRefused(["the sitting has too little of the tutor's writing to read what was taught"])
    unit, unit_text = autoformal.unit_text(book_md, unit_id)
    sources = unit_text + "\n\n" + tutor
    sentences = {**numbered(unit_text, "B"), **numbered(tutor, "T")}
    cost = 0.0

    log("%s: what was taught" % unit_id)
    doc, problems, c, _ = with_retry(extract_message(unit, unit_text, tutor), EXTRACT, EXTRACT_LOCAL, model,
                                     lambda d: check_extract(d, unit_text, tutor))
    cost += c
    kept = [n for n in doc.get("nodes") or [] if quotes_found(n, unit_text, tutor)]
    dropped = [{"title": n.get("title"), "why": "its quotes could not be found"} for n in doc.get("nodes") or [] if n not in kept]
    nodes = []
    for k, n in enumerate(kept, 1):
        log("%s: node %d of %d, %s" % (unit_id, k, len(kept), n.get("title")))
        node = new_node(n, seq, k, unit_text, tutor)
        cost += node_steps(node, sentences, sources, slug, unit, seq, k, model, lean_model, log)
        nodes.append(node)

    out_path = HOME / slug / ("%s.json" % unit_id)
    record = json.loads(out_path.read_text(encoding="utf-8")) if out_path.exists() else {
        "source": slug, "unit": unit_id, "title": unit.get("title"), "sittings": {}}
    record["sittings"][str(seq)] = {
        "made": date.today().isoformat(), "model": model, "lean_model": lean_model, "cost_usd": round(cost, 4),
        "nodes": nodes, "not_math": doc.get("not_math") or [], "dropped": dropped, "problems": problems,
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(record, indent=1, ensure_ascii=False), encoding="utf-8", newline="")
    log("%s: %d node(s), %d not mathematics, $%.3f" % (unit_id, len(nodes), len(doc.get("not_math") or []), cost))
    return {"source": slug, "unit": unit_id, "seq": seq, "nodes": len(nodes), "cost_usd": round(cost, 4),
            # How each node fared, by checker: {"lean checked": 3, "agda admitted": 1, ...}.
            "checked": dict(Counter("%s %s" % ((n.get("check") or {}).get("checker"), (n.get("check") or {}).get("status"))
                                    for n in nodes))}


# ---------------------------------------------------------------------------------- a whole unit

#: The record key a whole unit's keeping is stored under, beside the sittings' own: its nodes are
#: S0-N<k> (U<unit>_S0_N<k> in Lean and Agda), and keeping the unit again replaces only them.
UNIT_SEQ = 0

EXTRACT_UNIT = EXTRACT.replace(
    "You read a tutoring sitting: the unit of a book that was taught, and everything the tutor wrote.",
    "You read a whole unit's teaching: the unit of a book, its segments numbered, and everything the tutor wrote "
    "across all the unit's sittings, read as one lesson.").replace(
    "Take only what was actually taught in the sitting, as the tutor taught it. One node per idea; do not split one idea into several or merge two.",
    "Take only what was actually taught, as the tutor taught it, in its final form (a later sitting may finish what an "
    "earlier one began). One node per idea, kept once however many sittings or segments it spans; do not split one idea "
    "into several or merge two. Give each node \"segments\": the numbers of the segments it comes from.\n\nEvery segment must "
    "be accounted for: either a node lists it in \"segments\", or it is in \"skipped\" with why it taught nothing to keep "
    "(motivation, an overview, a recap, an anecdote, or not taught).").replace(
    '"not_math": [{"what": "...", "why": "..."}]}',
    '"not_math": [{"what": "...", "why": "..."}], "skipped": [{"segment": 1, "why": "..."}]}').replace(
    '"taught": "...", "book_quote": "..."}, {"title"',
    '"taught": "...", "book_quote": "...", "segments": [2, 3]}, {"title"', 1)
# The local model's copy, tuned on its own.
EXTRACT_UNIT_LOCAL = EXTRACT_UNIT

JUDGE_NODE = """You judge one idea extracted from a unit's teaching before it is kept as mathematics. You are given the idea (its title, the tutor's words, the book's sentence) and the unit's title.

Keep it when it is a definition, a function, a construction, an equation, a law, a theorem, or a structure with a mathematical shape, and the tutor taught it. Do not keep it when it is only a worked example of a rule, numbers read off a table, an analogy or picture that maps nothing, a remark about the book or the lesson, or the same idea as one already kept (listed).

Reply with JSON only: {"keep": true, "why": "<one sentence>"}"""
# The local model's copy, tuned on its own.
JUDGE_NODE_LOCAL = JUDGE_NODE


def unit_sittings(slug: str, unit: str) -> list[dict]:
    """Every sitting of a unit, in order (not its checks)."""
    out = []
    for seq in range(1, CHECK_SEQ):
        s = lesson(slug, unit, seq)
        if s is None:
            break
        out.append(s)
    return out


def segmented(segments: list[dict]) -> str:
    """The unit with its segments numbered, as the extractor reads it."""
    return "\n\n".join("===== Segment %d =====\n%s" % (s["n"], s["text"]) for s in segments)


def uncovered(doc: dict, numbers: list[int]) -> list[int]:
    """Segments no node comes from and none said why it taught nothing."""
    seen = {n for node in doc.get("nodes") or [] for n in (node.get("segments") or []) if isinstance(n, int)}
    seen |= {s.get("segment") for s in doc.get("skipped") or [] if isinstance(s, dict)}
    return [n for n in numbers if n not in seen]


def run_unit(book_md, unit_id: str, model: str = "local", lean_model: str | None = "local", log=print) -> dict:
    """Keep what a whole unit taught. Every sitting is read as one lesson and one extractor reads the
    whole unit, its segments numbered: each idea once, in its final form, naming the segments it comes
    from, and each segment with nothing to keep said so. Code checks every segment is accounted for and
    asks again about any that is not, alone. A judge then decides each idea is mathematics the tutor
    taught; each kept goes through the three steps."""
    import teach
    book_md = Path(book_md)
    slug = book_slug(book_md)
    sittings = unit_sittings(slug, unit_id)
    if not sittings:
        raise TaughtRefused(["unit %s has no sitting to read" % unit_id])
    tutor = "\n\n".join(tutor_text(s) for s in sittings)
    if len(tutor) < 200:
        raise TaughtRefused(["the unit's sittings have too little of the tutor's writing to read what was taught"])
    unit, unit_text = autoformal.unit_text(book_md, unit_id)
    segments = teach.prompt(book_md, unit_id)["plan"]["segments"]
    numbers = [s["n"] for s in segments]
    sources = unit_text + "\n\n" + tutor
    sentences = {**numbered(unit_text, "B"), **numbered(tutor, "T")}
    cost = 0.0

    log("%s: reading %d sitting(s) as one, %d segments" % (unit_id, len(sittings), len(segments)))
    message = extract_message(unit, segmented(segments), tutor)
    doc, problems, c, _ = with_retry(message, EXTRACT_UNIT, EXTRACT_UNIT_LOCAL, model,
                                     lambda d: check_extract(d, unit_text, tutor))
    cost += c
    candidates = list(doc.get("nodes") or [])
    skipped = [s for s in doc.get("skipped") or [] if isinstance(s, dict)]
    not_math = list(doc.get("not_math") or [])
    # Every segment accounted for: one asked about alone when the extractor passed it by silently.
    asked_again = uncovered(doc, numbers)
    for n in asked_again:
        seg = next(s for s in segments if s["n"] == n)
        log("%s: segment %d was passed by; asking about it alone" % (unit_id, n))
        again = extract_message(unit, segmented([seg]), tutor) + "\n\n## Already kept from the unit (do not keep these again)\n\n" + \
            "\n".join("- %s" % x.get("title", "") for x in candidates)
        d2, p2, c, _ = with_retry(again, EXTRACT_UNIT, EXTRACT_UNIT_LOCAL, model, lambda d: check_extract(d, unit_text, tutor))
        cost += c
        problems += ["segment %d: %s" % (n, p) for p in p2]
        for x in d2.get("nodes") or []:
            x["segments"] = x.get("segments") or [n]
            candidates.append(x)
        skipped += [s for s in d2.get("skipped") or [] if isinstance(s, dict)]
        not_math += list(d2.get("not_math") or [])
        if not d2.get("nodes") and not any(s.get("segment") == n for s in d2.get("skipped") or []):
            skipped.append({"segment": n, "why": "asked again alone, the extractor named nothing in it"})

    found = [x for x in candidates if quotes_found(x, unit_text, tutor)]
    dropped = [{"title": x.get("title"), "why": "its quotes could not be found"} for x in candidates if x not in found]
    judged, nodes = [], []
    for x in found:
        kept_titles = "\n".join("- %s" % n["title"] for n in nodes) or "(none yet)"
        verdict, c, _ = ask("## The unit\n\n%s\n\n## The idea\n\nTitle: %s\n\nThe tutor's words: %s\n\nThe book's sentence: %s\n\n## Already kept\n\n%s" % (
            unit.get("title", ""), x.get("title", ""), x.get("taught", ""), x.get("book_quote") or "(none)", kept_titles),
            JUDGE_NODE, JUDGE_NODE_LOCAL, model)
        cost += c
        keep = verdict.get("keep") is True
        judged.append({"title": x.get("title"), "keep": keep, "why": str(verdict.get("why") or "")[:300]})
        log("%s: %s, %s: %s" % (unit_id, x.get("title"), "kept" if keep else "set aside", judged[-1]["why"]))
        if not keep:
            continue
        k = len(nodes) + 1
        node = new_node(x, UNIT_SEQ, k, unit_text, tutor)
        node["segments"] = [n for n in (x.get("segments") or []) if isinstance(n, int)]
        cost += node_steps(node, sentences, sources, slug, unit, UNIT_SEQ, k, model, lean_model, log)
        nodes.append(node)

    out_path = HOME / slug / ("%s.json" % unit_id)
    record = json.loads(out_path.read_text(encoding="utf-8")) if out_path.exists() else {
        "source": slug, "unit": unit_id, "title": unit.get("title"), "sittings": {}}
    record["sittings"][str(UNIT_SEQ)] = {
        "made": date.today().isoformat(), "whole_unit": True, "sittings_read": len(sittings), "model": model,
        "lean_model": lean_model, "cost_usd": round(cost, 4), "nodes": nodes, "judged": judged, "skipped": skipped,
        "asked_again": asked_again, "not_math": not_math, "dropped": dropped, "problems": problems,
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(record, indent=1, ensure_ascii=False), encoding="utf-8", newline="")
    log("%s: %d node(s) kept of %d found, %d segment(s) skipped, $%.3f" % (unit_id, len(nodes), len(found), len(skipped), cost))
    return {"source": slug, "unit": unit_id, "seq": UNIT_SEQ, "whole_unit": True, "nodes": len(nodes), "found": len(found),
            "skipped_segments": [s.get("segment") for s in skipped], "cost_usd": round(cost, 4),
            "checked": dict(Counter("%s %s" % ((n.get("check") or {}).get("checker"), (n.get("check") or {}).get("status"))
                                    for n in nodes))}


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("book")
    ap.add_argument("--unit", required=True)
    ap.add_argument("--seq", type=int, default=1, help="the sitting; %d and up, the unit's checks (%d its first)" % (CHECK_SEQ, CHECK_SEQ))
    ap.add_argument("--model", default="local")
    ap.add_argument("--lean-model", default="local")
    ap.add_argument("--no-lean", action="store_true")
    ap.add_argument("--redo", help="node ids, comma-separated (S1-N4,S1-N2): steps two and three again for those alone")
    ap.add_argument("--reconsider", action="store_true", help="read what the sitting set aside again, for structure")
    ap.add_argument("--whole-unit", action="store_true",
                    help="keep what the whole unit taught: every sitting read as one, every segment accounted for, each idea judged")
    a = ap.parse_args()
    try:
        log = lambda m: print(m, flush=True)  # noqa: E731
        check_model = None if a.no_lean else a.lean_model
        if a.whole_unit:
            out = run_unit(a.book, a.unit, a.model, check_model, log)
        elif a.reconsider:
            out = reconsider(a.book, a.unit, a.seq, a.model, check_model, log)
        elif a.redo:
            out = redo(a.book, a.unit, a.seq, [x.strip() for x in a.redo.split(",") if x.strip()], a.model, check_model, log)
        else:
            out = run(a.book, a.unit, a.seq, a.model, check_model, log=log)
    except TaughtRefused as e:
        print("refused:\n" + "\n".join("- " + p for p in e.problems), flush=True)
        sys.exit(1)
    print(json.dumps(out))


if __name__ == "__main__":
    main()
