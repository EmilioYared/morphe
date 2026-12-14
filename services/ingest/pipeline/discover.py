"""Discovering correspondences: given a mathematical structure in Lean, what else is it?

A structure goes in as Lean declarations, pasted or taken from a kept node. What comes out is a
handful of candidate correspondences with other structures (in Mathlib, or among the nodes kept
from sittings), each classified by what kind of correspondence it claims, with the map, the
assumptions it needs and what it preserves, and a Lean statement with a proof. Lean decides what
stands:

- **proved**: the statement and its proof check, with no `sorry`;
- **stated**: the statement checks, the proof does not, and is admitted with `sorry`;
- **refused**: Lean refuses the statement itself, after the repair rounds;
- **analogy**: claimed as a likeness only, with no statement, so nothing to check.

Independent of the sources and the knowledge graph: it reads only Lean, Mathlib's index and, as
candidates, the nodes already kept. It shares the Lean machinery with `autoformal.py` (its lint,
its check, its repair with Mathlib's closest names) so one rule decides what a draft may do.

Every hypothesis is checked in one Lean file, each in a namespace of its own: loading Mathlib
takes minutes, and a file of five is checked in the time one takes. Lean's errors are mapped back
to the hypothesis they fall in, and only those are asked again.

    discover.py --input input.json --out discoveries/<id>.json [--model sonnet]

`input.json` is {"title": ..., "lean": <declarations>, "from": "pasted" | "node:<key>"}.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime
from pathlib import Path

import autoformal
import claude_cli
import explore
import formalgraph
import leansearch
import profiles
import shapes
from common import ROOT, extract_json

#: The kinds of correspondence a hypothesis may claim, weakest last. An analogy is never checked.
KINDS = ["isomorphism", "equivalence", "duality", "adjunction", "shared structure", "representation", "analogy"]
MAX_HYPOTHESES = 5
ROUNDS = 2
KEPT = ROOT / "knowledge" / "taught"
TAUGHT_LEAN = formalgraph.FORMAL / "Formal" / "Taught"

QUERY_BRIEF = """You help search Mathlib, the Lean 4 mathematics library, for structures related to
one given structure. Read its Lean declarations and write up to ten short search queries in
Mathlib's own vocabulary for structures it might correspond to: the same structure under another
name, its dual or opposite, an equivalent formulation, a structure it is an instance of, or one
it maps to and from (e.g. "Equiv", "OrderDual", "Opposite", "Adjunction", "Monoid", "MulEquiv",
"Function.LeftInverse", "Real.log", "entropy").
Then write up to five statements in plain mathematical English of what the structure is and of
what it may correspond to ("the logarithm of a product is the sum of the logarithms", "an order
reversing bijection between two lattices"): a search by meaning reads these.
Reply with one JSON object: {"queries": ["...", "..."], "informal": ["...", "..."]}"""

# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
QUERY_BRIEF_LOCAL = """You help search Mathlib, the Lean 4 mathematics library, for structures related to
one given structure. Read its Lean declarations and write up to ten short search queries in
Mathlib's own vocabulary for structures it might correspond to: the same structure under another
name, its dual or opposite, an equivalent formulation, a structure it is an instance of, or one
it maps to and from (e.g. "Equiv", "OrderDual", "Opposite", "Adjunction", "Monoid", "MulEquiv",
"Function.LeftInverse", "Real.log", "entropy").
Then write up to five statements in plain mathematical English of what the structure is and of
what it may correspond to ("the logarithm of a product is the sum of the logarithms", "an order
reversing bijection between two lattices"): a search by meaning reads these.
Reply with one JSON object: {"queries": ["...", "..."], "informal": ["...", "..."]}"""

BRIEF = """You look for mathematical correspondences. You are given one structure as Lean 4
declarations (with Mathlib), declarations from Mathlib that may be related, and structures kept
from earlier study. Propose up to five correspondences between the given structure and another,
each one a claim Lean can check. When a question is given, it says what to relate, and may name
two parts of the given structure: answer it first, with at least two of the correspondences
between what it names, as deep as you can state and prove; a restatement of a definition does
not answer it.

Classify each honestly, by what you can actually state and prove:
- "isomorphism": an invertible map that preserves the structure (both round trips are the identity);
- "equivalence": an equivalence in the appropriate sense (Equiv, an order isomorphism, an
  equivalence of categories), possibly weaker than an isomorphism of all the structure;
- "duality": a correspondence that reverses something (arrows, an order, an inclusion);
- "adjunction": two constructions related by a universal property;
- "shared structure": both are instances of one more general structure;
- "representation": two formal descriptions of the same object;
- "analogy": a likeness you cannot state as mathematics. Use it rather than overclaiming.

For every correspondence except an analogy, write Lean that states it and proves it:
declarations only (no imports, no namespace, no `#` commands, no axioms), able to use the given
structure's declarations by their names and anything in Mathlib. State exactly what is claimed,
with every hypothesis it needs. Prefer a true statement with a proof left as `sorry` to a false
one; never weaken a statement until it says nothing. Prefer a correspondence with a structure in
Mathlib or among the kept ones; one with a structure you define yourself must say why it matters.

You are given what the structure's parts were shown to do, and Mathlib's concepts whose properties
match theirs, names ignored: leads, found by behaviour, toward what the structure may be under
another name or in another field. Follow the strongest: a relationship the input does not state
(that it is an instance of a Mathlib structure, equivalent to one, dual to one, adjoint to one) is
worth more than a consequence of its definitions. Change representation where it helps (a
predicate as a set, a function as a relation, an order read backwards).

One declaration must be named `corr`, and its type must be the correspondence itself, in Mathlib's
vocabulary for its kind. Code reads that type, and a kind whose `corr` has the wrong type is not
granted, however the rest is proved:
- isomorphism: a bijection that keeps the structure, such as `α ≃o β`, `M ≃* N`, `M ≃+ N`,
  `R ≃+* S`, `V ≃ₗ[K] W`, `X ≃ₜ Y` or `X ≅ Y` (a plain `α ≃ β` is an equivalence, not an isomorphism);
- equivalence: any of those, `α ≃ β`, `P ↔ Q`, or `C ≌ D`;
- duality: one of those into a dual or an opposite, such as `α ≃o βᵒᵈ` or `C ≌ Dᵒᵖ`, or a Galois
  connection into `βᵒᵈ`;
- adjunction: `GaloisConnection l u`, `GaloisInsertion l u`, or `F ⊣ G`;
- representation: `α ≃ β`, `α ↪ β`, or `Function.Injective f`;
- shared structure: instead of `corr`, two declarations `corr_left : C A` and `corr_right : C B`,
  instances of the same class or structure `C`.
Build the map in `corr`'s value (a `def`, or a `theorem` when its type is a proposition), with
whatever helper declarations it needs before it.

A result worth stating on its own besides `corr`, such as a bound, one direction of a round trip
or how close a round trip comes, goes in a theorem named `claim_<what>` (at most three a
correspondence). Each is checked and shown beside the correspondence, and asked of Mathlib like
`corr`: whether one existing lemma already states it.

Reply with one JSON object:
{"hypotheses": [{"kind": "...", "title": "<the correspondence, in a few words>",
 "other": "<the other structure: a Mathlib name, a kept node's title, or one you define>",
 "other_from": "mathlib" | "kept" | "new",
 "mapping": "<the map or transformation, in words>",
 "assumptions": ["..."], "preserves": ["..."],
 "why": "<why it holds, in two or three sentences>",
 "lean": "<declarations stating and proving it, or empty for an analogy>"}]}"""

# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
BRIEF_LOCAL = """You look for mathematical correspondences. You are given one structure as Lean 4
declarations (with Mathlib), declarations from Mathlib that may be related, and structures kept
from earlier study. Propose up to five correspondences between the given structure and another,
each one a claim Lean can check. When a question is given, it says what to relate, and may name
two parts of the given structure: answer it first, with at least two of the correspondences
between what it names, as deep as you can state and prove; a restatement of a definition does
not answer it.

Classify each honestly, by what you can actually state and prove:
- "isomorphism": an invertible map that preserves the structure (both round trips are the identity);
- "equivalence": an equivalence in the appropriate sense (Equiv, an order isomorphism, an
  equivalence of categories), possibly weaker than an isomorphism of all the structure;
- "duality": a correspondence that reverses something (arrows, an order, an inclusion);
- "adjunction": two constructions related by a universal property;
- "shared structure": both are instances of one more general structure;
- "representation": two formal descriptions of the same object;
- "analogy": a likeness you cannot state as mathematics. Use it rather than overclaiming.

For every correspondence except an analogy, write Lean that states it and proves it:
declarations only (no imports, no namespace, no `#` commands, no axioms), able to use the given
structure's declarations by their names and anything in Mathlib. State exactly what is claimed,
with every hypothesis it needs. Prefer a true statement with a proof left as `sorry` to a false
one; never weaken a statement until it says nothing. Prefer a correspondence with a structure in
Mathlib or among the kept ones; one with a structure you define yourself must say why it matters.

You are given what the structure's parts were shown to do, and Mathlib's concepts whose properties
match theirs, names ignored: leads, found by behaviour, toward what the structure may be under
another name or in another field. Follow the strongest: a relationship the input does not state
(that it is an instance of a Mathlib structure, equivalent to one, dual to one, adjoint to one) is
worth more than a consequence of its definitions. Change representation where it helps (a
predicate as a set, a function as a relation, an order read backwards).

One declaration must be named `corr`, and its type must be the correspondence itself, in Mathlib's
vocabulary for its kind. Code reads that type, and a kind whose `corr` has the wrong type is not
granted, however the rest is proved:
- isomorphism: a bijection that keeps the structure, such as `α ≃o β`, `M ≃* N`, `M ≃+ N`,
  `R ≃+* S`, `V ≃ₗ[K] W`, `X ≃ₜ Y` or `X ≅ Y` (a plain `α ≃ β` is an equivalence, not an isomorphism);
- equivalence: any of those, `α ≃ β`, `P ↔ Q`, or `C ≌ D`;
- duality: one of those into a dual or an opposite, such as `α ≃o βᵒᵈ` or `C ≌ Dᵒᵖ`, or a Galois
  connection into `βᵒᵈ`;
- adjunction: `GaloisConnection l u`, `GaloisInsertion l u`, or `F ⊣ G`;
- representation: `α ≃ β`, `α ↪ β`, or `Function.Injective f`;
- shared structure: instead of `corr`, two declarations `corr_left : C A` and `corr_right : C B`,
  instances of the same class or structure `C`.
Build the map in `corr`'s value (a `def`, or a `theorem` when its type is a proposition), with
whatever helper declarations it needs before it.

A result worth stating on its own besides `corr`, such as a bound, one direction of a round trip
or how close a round trip comes, goes in a theorem named `claim_<what>` (at most three a
correspondence). Each is checked and shown beside the correspondence, and asked of Mathlib like
`corr`: whether one existing lemma already states it.

Reply with one JSON object:
{"hypotheses": [{"kind": "...", "title": "<the correspondence, in a few words>",
 "other": "<the other structure: a Mathlib name, a kept node's title, or one you define>",
 "other_from": "mathlib" | "kept" | "new",
 "mapping": "<the map or transformation, in words>",
 "assumptions": ["..."], "preserves": ["..."],
 "why": "<why it holds, in two or three sentences>",
 "lean": "<declarations stating and proving it, or empty for an analogy>"}]}"""

PROPS_BRIEF = """You study a mathematical structure given as Lean 4 declarations (with Mathlib), to
learn how its parts behave before anyone says what it is. State up to ten properties of its
definitions, structures and their fields: laws an operation obeys (associative, commutative, has a
unit, has inverses, idempotent), how two parts interact (one distributes over another, one undoes
another, one reverses an order, one sends a product to a sum), orders and their bounds, and what a
definition equals in other terms. Each is a theorem named `prop_<what>`, stated in the structure's
own names, with a proof; a property you cannot prove, leave out. Do not name a known structure or
use one's lemmas to state a property: say what the parts do, not what they are.
Reply with one ```lean block of theorems only: no imports, no namespace, no `#` commands, no axioms."""

# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
PROPS_BRIEF_LOCAL = """You study a mathematical structure given as Lean 4 declarations (with Mathlib), to
learn how its parts behave before anyone says what it is. State up to ten properties of its
definitions, structures and their fields: laws an operation obeys (associative, commutative, has a
unit, has inverses, idempotent), how two parts interact (one distributes over another, one undoes
another, one reverses an order, one sends a product to a sum), orders and their bounds, and what a
definition equals in other terms. Each is a theorem named `prop_<what>`, stated in the structure's
own names, with a proof; a property you cannot prove, leave out. Do not name a known structure or
use one's lemmas to state a property: say what the parts do, not what they are.
Reply with one ```lean block of theorems only: no imports, no namespace, no `#` commands, no axioms."""

REPAIR_BRIEF = """You repair Lean 4 declarations (with Mathlib) that state a mathematical
correspondence. You are given the structure they build on, the declarations, and Lean's errors.
Change only what the errors require; keep what is claimed. If the proof cannot be repaired, keep
the statement and prove it with `sorry`; never change the statement into a weaker one. Keep the
declaration named `corr` (or `corr_left` and `corr_right`) and the kind of its type.
Declarations only: no imports, no namespace, no `#` commands, no axioms.
Reply with the repaired declarations in one ```lean block and nothing else."""

# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
REPAIR_BRIEF_LOCAL = """You repair Lean 4 declarations (with Mathlib) that state a mathematical
correspondence. You are given the structure they build on, the declarations, and Lean's errors.
Change only what the errors require; keep what is claimed. If the proof cannot be repaired, keep
the statement and prove it with `sorry`; never change the statement into a weaker one. Keep the
declaration named `corr` (or `corr_left` and `corr_right`) and the kind of its type.
Declarations only: no imports, no namespace, no `#` commands, no axioms.
Reply with the repaired declarations in one ```lean block and nothing else."""


# ---------------------------------------------------------------- the input


_FENCED = re.compile(r"```[ \t]*(lean4?|Lean4?)?[ \t]*\n(.*?)```", re.S)


def lean_code(text: str) -> str:
    """The Lean in a model's reply: every fenced block marked `lean`, `lean4` or unmarked, joined.
    A reply that fenced its code as `lean4`, or split it over several blocks, read as nothing
    before this, and its theorems were lost without a word."""
    blocks = [m[2].strip() for m in _FENCED.finditer(text)]
    return "\n\n".join(b for b in blocks if b)


def body_of(lean: str) -> str:
    """A Lean file's declarations, without its header comments, imports and namespace lines, so a
    kept node's file can be the structure a run starts from."""
    out = []
    for line in lean.replace("\r\n", "\n").split("\n"):
        s = line.strip()
        if s.startswith("import ") or re.match(r"^(namespace|end)\s+[\w.]+\s*$", s) or s.startswith("-- source:") \
                or s.startswith("-- taught:") or s.startswith("-- drafted:") or s.startswith("-- reads:"):
            continue
        out.append(line)
    return "\n".join(out).strip()


def node_file(module: str) -> Path | None:
    """A kept node's Lean file, from the module its check recorded."""
    if not module.startswith("Formal.Taught."):
        return None
    p = formalgraph.FORMAL.joinpath(*module.split(".")).with_suffix(".lean")
    return p if p.exists() else None


# ---------------------------------------------------------------- one file for every hypothesis


def build_file(base: str, parts: list[str]) -> tuple[str, tuple[int, int], list[tuple[int, int]]]:
    """The structure and every hypothesis in one file, each hypothesis in a namespace of its own.
    Returns the file, the structure's lines and each hypothesis's lines (1-based, inclusive)."""
    head = ["import Mathlib", "", "namespace Discovery", ""]
    lines = list(head)
    b0 = len(lines) + 1
    lines += base.split("\n")
    b1 = len(lines)
    ranges = []
    for i, p in enumerate(parts):
        lines += ["", "namespace H%d" % (i + 1)]
        start = len(lines) + 1
        lines += (p or "-- (an analogy: nothing to check)").split("\n")
        ranges.append((start, len(lines)))
        lines += ["end H%d" % (i + 1)]
    lines += ["", "end Discovery", ""]
    return "\n".join(lines), (b0, b1), ranges


def errors_by_part(errors: list[dict], base: tuple[int, int], ranges: list[tuple[int, int]]) -> tuple[list[str], dict[int, list[str]]]:
    """Lean's errors sorted into the structure's and each hypothesis's, each line counted from the
    start of its own part. An error outside all of them (the file's own lines) goes with the
    structure, since only it can have caused one there."""
    mine: list[str] = []
    theirs: dict[int, list[str]] = {}
    for e in errors:
        at = e["line"]
        hit = next((i for i, (a, b) in enumerate(ranges) if a <= at <= b + 1), None)
        if hit is None:
            mine.append("line %d: %s" % (at - base[0] + 1, e["message"]))
        else:
            theirs.setdefault(hit, []).append("line %d: %s" % (at - ranges[hit][0] + 1, e["message"]))
    return mine, theirs


def has_sorry(lean: str) -> bool:
    code = re.sub(r"/-.*?-/", " ", lean, flags=re.S)
    code = re.sub(r"--[^\n]*", " ", code)
    return re.search(r"\bsorry\b", code) is not None


def parse_hypotheses(text: str) -> list[dict]:
    """The model's hypotheses, each with every field, its kind one of `KINDS`; at most five."""
    try:
        raw = extract_json(text).get("hypotheses", [])
    except (ValueError, AttributeError):
        return []
    out = []
    for h in raw[:MAX_HYPOTHESES]:
        if not isinstance(h, dict):
            continue
        kind = str(h.get("kind", "")).strip().lower()
        kind = kind if kind in KINDS else "analogy"
        lean = str(h.get("lean") or "").strip()
        if "```" in lean:
            lean = lean_code(lean)
        out.append({
            "kind": kind,
            "title": str(h.get("title") or "").strip()[:200],
            "other": str(h.get("other") or "").strip()[:200],
            "other_from": h.get("other_from") if h.get("other_from") in ("mathlib", "kept", "new") else "new",
            "mapping": str(h.get("mapping") or "").strip(),
            "assumptions": [str(a) for a in (h.get("assumptions") or [])][:10],
            "preserves": [str(a) for a in (h.get("preserves") or [])][:10],
            "why": str(h.get("why") or "").strip(),
            "lean": "" if kind == "analogy" else lean,
        })
    return out


# ---------------------------------------------------------------- the candidates


def kept_candidates(base: str, k: int = 8, exclude: str | None = None) -> list[dict]:
    """Kept nodes most likely related to the structure, by the words they share with it."""
    words = set(re.findall(r"[A-Za-z][A-Za-z_]{2,}", base.lower()))
    rows = []
    for f in sorted(KEPT.glob("*/*.json")):
        try:
            rec = json.loads(f.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        for seq, s in (rec.get("sittings") or {}).items():
            for n in s.get("nodes", []):
                key = "%s/%s/%s/%s" % (rec.get("source"), rec.get("unit"), seq, n.get("id"))
                if key == exclude:
                    continue
                text = " ".join([n.get("title", ""), n.get("math", {}).get("statement", ""), " ".join(d.get("signature", "") for d in n.get("categorical", {}).get("declarations") or [])])
                score = len(words & set(re.findall(r"[A-Za-z][A-Za-z_]{2,}", text.lower())))
                rows.append((score, key, n.get("title", ""), n.get("math", {}).get("statement", "")))
    rows.sort(key=lambda r: -r[0])
    return [{"key": key, "title": t, "statement": st} for sc, key, t, st in rows[:k] if sc > 0]


# ---------------------------------------------------------------- the structure, as Lean states it

_DEF = re.compile(r"^\s*(?:@\[[^\]]*\]\s*)?(?:(?:noncomputable|private|protected|partial)\s+)*"
                  r"(def|abbrev|theorem|lemma|structure|class|inductive)\s+([\w'.]+)", re.M)


def checks(base: str) -> list[str]:
    """`#check` lines for each declaration in the structure, written after it (the structure itself
    may hold no commands): its statement, a definition's defining equation, a structure's
    constructor. The shape search reads what Lean prints for them."""
    out = []
    for kind, name in _DEF.findall(base):
        full = "Discovery." + name
        out.append("#check @%s" % full)
        if kind in ("def", "abbrev"):
            out.append("#check @%s.eq_1" % full)
        if kind in ("structure", "class"):
            out.append("#check @%s.mk" % full)
    return out


_STATED = re.compile(r"^(?:\S+:\d+:\d+:\s*info:\s*)?@?(Discovery\.[\w'.]+)\s*:\s?(.*)$")


def stated(output: str) -> list[dict]:
    """What Lean printed for the `#check` lines: each name and its statement, which may run over
    several lines."""
    out: list[dict] = []
    for line in output.splitlines():
        m = _STATED.match(line.strip())
        if m:
            out.append({"name": m[1], "statement": m[2].strip()})
        elif out and line.startswith(" ") and not re.match(r"^\S+:\d+:\d+:", line.strip()):
            out[-1]["statement"] += " " + line.strip()
    return [o for o in out if o["statement"]]


# ---------------------------------------------------------------- what each kind must show

#: Bijections that keep a structure: an order, a group or ring, a module, a topology, an object.
KEEPS = ["≃o", "≃+*", "≃+", "≃*", "≃ₗ", "≃ₐ", "≃ₜ", "≃ᵢ", "≃L", "≃ₛₗ", "≅"]
DUAL = ["ᵒᵈ", "OrderDual", "ᵒᵖ", "Opposite"]
ADJOINT = ["GaloisConnection", "GaloisInsertion", "GaloisCoinsertion", "⊣", "CategoryTheory.Adjunction"]


def _depth0(t: str, ch: str) -> list[int]:
    """Where `ch` stands outside every bracket."""
    depth, at = 0, []
    for i, c in enumerate(t):
        if c in "([{⦃⟨":
            depth += 1
        elif c in ")]}⦄⟩":
            depth -= 1
        elif depth == 0 and c == ch:
            at.append(i)
    return at


def conclusion_text(t: str) -> str:
    """What a type concludes, after its binders and hypotheses. A leading `∀ ...,` ends at its
    first comma outside brackets (a later comma belongs to a `∑ x,` or an `∃ y,` in the claim);
    a hypothesis ends at the last arrow outside brackets before any binder of the claim's own.
    Repeated, since a claim may bind again."""
    t = t.strip()
    while True:
        if t.startswith("∀"):
            commas = _depth0(t, ",")
            if not commas:
                return t
            t = t[commas[0] + 1:].strip()
            continue
        binder = min([k for k in (t.find("∃"), t.find("∑"), t.find("∏"), t.find("fun ")) if k >= 0], default=len(t))
        arrows = [a for a in _depth0(t, "→") if a < binder]
        if not arrows:
            return t
        t = t[arrows[-1] + 1:].strip()


def _has(text: str, marks: list[str]) -> bool:
    return any(m in text for m in marks)


def _plain_equiv(text: str) -> bool:
    return re.search(r"≃(?![o+*ₗₐₜᵢLₛ])", text) is not None


def earned(kind: str, types: dict[str, str]) -> tuple[bool, str]:
    """Whether `corr`'s type (or `corr_left`'s and `corr_right`'s) shows the kind claimed, and why.
    The types are as Lean prints them."""
    if kind == "analogy":
        return False, "An analogy claims nothing to show."
    if kind == "shared structure":
        l, r = types.get("corr_left"), types.get("corr_right")
        if not l or not r:
            return False, "Shared structure needs `corr_left` and `corr_right`; %s missing." % ("both are" if not l and not r else "one is")
        hl, hr = conclusion_text(l).split(" ")[0], conclusion_text(r).split(" ")[0]
        if hl != hr:
            return False, "`corr_left` is a `%s` and `corr_right` a `%s`: not the same structure." % (hl, hr)
        if hl in ("True", "Prop", "Type") or not hl:
            return False, "Both are `%s`, which every structure is." % hl
        return True, "Both sides are instances of `%s`." % hl
    t = types.get("corr")
    if not t:
        return False, "There is no declaration named `corr` stating the correspondence."
    c = conclusion_text(t)
    keeps, plain = _has(c, KEEPS), _plain_equiv(c)
    if kind == "isomorphism":
        if keeps:
            return True, "`corr` is a bijection that keeps the structure: `%s`." % c
        return False, ("`corr` is a plain bijection, `%s`, which keeps no structure: an equivalence, not an isomorphism." % c) if plain else "`corr` is `%s`, not a structure-keeping bijection." % c
    if kind == "equivalence":
        if keeps or plain or "↔" in c or "≌" in c:
            return True, "`corr` is an equivalence: `%s`." % c
        return False, "`corr` is `%s`, not an equivalence." % c
    if kind == "duality":
        if (keeps or plain or "≌" in c or _has(c, ADJOINT)) and _has(c, DUAL):
            return True, "`corr` reverses the structure: `%s`." % c
        return False, "`corr` is `%s`, which reverses nothing: a duality maps into a dual or an opposite." % c
    if kind == "adjunction":
        if _has(c, ADJOINT):
            return True, "`corr` is an adjunction: `%s`." % c
        return False, "`corr` is `%s`, not a Galois connection or an adjunction." % c
    if kind == "representation":
        if keeps or plain or "↪" in c or "Function.Injective" in c or "Embedding" in c:
            return True, "`corr` identifies the two descriptions: `%s`." % c
        return False, "`corr` is `%s`, which identifies nothing: a representation is a bijection or an embedding." % c
    return False, "Unknown kind."


_AXIOMS = re.compile(r"'(Discovery\.[\w'.]+)' (?:depends on axioms: \[([^\]]*)\]|does not depend on any axioms)")


def axioms_of(output: str) -> dict[str, list[str]]:
    """What `#print axioms` said for each declaration: the axioms it rests on, `sorryAx` among them
    when a proof was admitted."""
    return {m[1]: [a.strip() for a in (m[2] or "").split(",") if a.strip()] for m in _AXIOMS.finditer(output)}


def direct(lean: str, name: str = "corr") -> str | None:
    """The Mathlib name `corr` is, when its whole value is one existing declaration applied to
    arguments: the correspondence was already in Mathlib, and was found rather than made."""
    m = re.search(r"\b(?:def|theorem|lemma|abbrev)\s+%s\b.*?:=\s*(.*?)(?=\n\S|\Z)" % re.escape(name), lean, re.S)
    if not m:
        return None
    body = re.sub(r"^by\s+exact\s+", "", m[1].strip())
    if re.search(r"\bfun\b|\bby\b|⟨|\{|\bwhere\b|\n", body):
        return None
    head = re.match(r"^@?\(?([\w'.]+)", body)
    if not head or "." not in head[1]:
        return None
    local = {n for _, n in _DEF.findall(lean)}
    return None if head[1] in local or head[1].split(".")[0] in local else head[1]


#: Tactics that do mathematical work. Unpacking, repacking and `rfl` do none.
WORK = {"simp", "simp_all", "simpa", "sorry", "split_ifs", "rel", "ring", "ring_nf", "linarith", "nlinarith", "norm_num", "omega", "positivity",
        "field_simp", "aesop", "decide", "gcongr", "calc", "induction", "exact?", "apply?", "polyrith",
        "linear_combination", "bound", "continuity", "measurability", "fun_prop", "tauto", "push_cast",
        "norm_cast", "exact_mod_cast", "abel", "group", "noncomm_ring", "interval_cases", "fin_cases"}


def _value(lean: str, name: str) -> str | None:
    m = re.search(r"\b(?:def|theorem|lemma|abbrev|instance)\s+%s\b.*?:=(.*?)(?=\n(?:/--|@\[|noncomputable|def|theorem|lemma|abbrev|instance|structure|class)\b|\Z)" % re.escape(name), lean, re.S)
    if m:
        return m[1]
    m = re.search(r"\b(?:def|instance)\s+%s\b.*?\bwhere\b(.*?)(?=\n(?:/--|@\[|noncomputable|def|theorem|lemma|abbrev|instance|structure|class)\b|\Z)" % re.escape(name), lean, re.S)
    return m[1] if m else None


def restatement(lean: str, base: str, names: tuple[str, ...] = ("corr",)) -> bool:
    """Whether the correspondence only unpacks or repacks what it was given: its value uses no
    tactic that does work and no lemma, only the structure's own names, its fields, projections and
    `rfl`. True of `Predictor X ≃ {p // ...}` built from the structure's own fields; false the
    moment a lemma or `linarith` is needed."""
    local = {n for _, n in _DEF.findall(base)} | {n for _, n in _DEF.findall(lean)}
    local |= set(re.findall(r"^\s+([\w']+)\s*:", base, re.M))  # a structure's fields
    bodies = [v for v in (_value(lean, n) for n in names) if v is not None]
    if not bodies:
        return False
    for body in bodies:
        code = re.sub(r"--[^\n]*", " ", body)
        if re.search(r"\bsimp\b(?!\s+only)", code):
            return False
        if re.search(r"\bsimp\s+only\s*\[", code):
            return False
        for t in WORK - {"simp"}:
            if re.search(r"(?<![\w.])%s(?![\w'])" % re.escape(t), code):
                return False
        # Field names being defined (`toFun P := ...`, `left_inv := ...`) are the shape, not a lemma.
        code = re.sub(r"^\s*([\w']+)(?=[^\n:=]*:=)", " ", code, flags=re.M)
        for ident in re.findall(r"(?<![\w.'])@?([A-Za-z_][\w']*(?:\.[\w']+)*)", code):
            head = ident.split(".")[0]
            if ident.strip("_") == "" or ident in local or head in local or ident in ("rfl", "fun", "by", "exact", "intro", "intros", "cases",
                    "rcases", "obtain", "subst", "constructor", "ext", "funext", "rintro", "refine", "use",
                    "with", "at", "only", "id", "Iff.rfl", "Eq.refl", "trivial", "unfold", "show", "this",
                    "have", "let", "match", "if", "then", "else", "where", "rw", "exact", "congr", "Subtype.ext"):
                continue
            # A projection of a bound name (`P.prob`, `p.2.1`, `h.1`) is unpacking.
            if "." in ident and (head[:1].islower() or len(head) == 1):
                continue
            if "." not in ident and "_" not in ident and (len(ident) <= 2 or ident[:1].islower() and ident.isalpha()):
                continue
            return False
    return True


MAX_CLAIMS = 3


def claim_names(lean: str) -> list[str]:
    """The further results a correspondence states, in theorems named `claim_<what>`."""
    return [n for k, n in _DEF.findall(lean) if n.startswith("claim_") and k in ("theorem", "lemma")][:MAX_CLAIMS]


def obligation_checks(j: int, kind: str, lean: str = "") -> list[str]:
    """`#check` and `#print axioms` for the declarations hypothesis `j` (1-based) must have, and for
    each further claim it states."""
    names = (["corr_left", "corr_right"] if kind == "shared structure" else ["corr"]) + claim_names(lean)
    out = []
    for n in names:
        full = "Discovery.H%d.%s" % (j, n)
        out += ["#check @%s" % full, "#print axioms %s" % full]
    return out


# ---------------------------------------------------------------- how the parts behave

MAX_PROPS = 10


def derive_properties(base: str, model: str, record: dict) -> list[dict]:
    """Properties of the structure's parts, as the model states and proves them, each its own
    declaration: Lean keeps the ones that check, in the structure's own Lean run."""
    r = claude_cli.complete("```lean\n%s\n```" % base, system=PROPS_BRIEF, system_local=PROPS_BRIEF_LOCAL, model=model, cwd=ROOT, timeout=900)
    record["cost_usd"] += r.get("cost_usd") or 0
    text = lean_code(r["text"])
    out = []
    for name in claim_names_like(text, "prop_")[:MAX_PROPS]:
        span = _decl_span(text, name)
        if not span:
            continue
        lean = text[span[0]:span[1]].strip()
        if autoformal.lint(lean):
            continue
        out.append({"name": name, "lean": lean})
    return out


def claim_names_like(lean: str, prefix: str) -> list[str]:
    return [n for k, n in _DEF.findall(lean) if n.startswith(prefix) and k in ("theorem", "lemma")]


def concepts_of(base: str) -> list[str]:
    """The structure's own concepts: its definitions and structures, and its structures' fields
    that are data (not the laws, which are properties)."""
    names = [n for k, n in _DEF.findall(base) if k in ("def", "abbrev", "structure", "class")]
    # A structure's function-valued parameters are parts too: `structure NoShortcut (cost : ℕ → ℕ → ℕ)`.
    for m in re.finditer(r"^\s*(?:structure|class)\s+[\w'.]+((?:\s*[({\[][^)}\]]*[)}\]])*)", base, re.M):
        for g in re.finditer(r"\(([\w' ]+):([^)]*→[^)]*)\)", m[1]):
            names += g[1].split()
    for m in re.finditer(r"^\s+([\w']+)\s*:\s*(.+)$", base, re.M):
        name, ty = m[1], m[2]
        # A field whose type is a statement (`∀ ...`, an `=`) is a law; one that is a map or an
        # element is a part.
        if not re.search(r"∀|=|↔|≤|<|→\s*Prop\b", ty) or re.search(r"→\s*[A-Z]\w*\s*$", ty):
            names.append(name)
    seen, out = set(), []
    for n in names:
        short = n.split(".")[-1]
        if short not in seen:
            seen.add(short)
            out.append(short)
    return out


def behave_like(base: str, statements: list[dict], k: int = 6) -> dict[str, list[dict]]:
    """For each of the structure's concepts, Mathlib's concepts whose property profiles match its
    own in what Lean stated and proved: candidates found by behaviour, names ignored."""
    if not profiles.index():
        return {}
    texts = [st["statement"] for st in statements]
    own = set(concepts_of(base))
    out = {}
    for c in concepts_of(base):
        found = profiles.like(texts, c, k=k + 4)
        # A concept matching another of the structure's own names (a field echoing its structure)
        # says nothing.
        found = [f for f in found if f["name"].split(".")[-1] not in own and not f["name"].startswith("Discovery")][:k]
        if found:
            out[c] = found
    return out


def leads(record: dict) -> str:
    """The proposer's view of what the parts do and what they behave like."""
    parts = []
    if record.get("properties"):
        parts.append("## What the structure's parts were shown to do (proved by Lean)\n\n" +
                     "\n".join("- `%s`: %s" % (p["name"].split(".")[-1], p["statement"][:300]) for p in record["properties"]))
    if record.get("analogies"):
        parts.append(explore.analogies_text(record["analogies"]).strip())
    elif record.get("profiles"):
        parts.append("## Mathlib concepts that behave like its parts (matched on these properties, names ignored)\n\n" +
                     "\n".join("- `%s` behaves like %s" % (c, ", ".join("`%s`" % f["name"] for f in fs)) for c, fs in record["profiles"].items()))
    return "\n\n".join(parts) + ("\n\n" if parts else "")


# ---------------------------------------------------------------- analogies and transport

MAX_TRANSFERS = 24


def _lean_block(text: str) -> str:
    return lean_code(text)


def test_analogies(base: str, record: dict, model: str, log=print) -> list[dict]:
    """Step 3: up to four leads from different fields, each lead's own theorems restated for the
    structure by the model and decided by Lean, one declaration a part so each stands alone."""
    ix = autoformal.index()
    analogies = explore.pick_analogies(record["profiles"], local_names(ix))
    if not analogies:
        return []
    explore.partner_theorems(analogies, ix.rows if ix else [], [p["statement"] for p in record.get("properties", [])])
    analogies = [a for a in analogies if a.get("theorems")]
    if not analogies:
        return []
    r = claude_cli.complete(explore.transfer_message(base, analogies), system=explore.TRANSFER_BRIEF,
                            system_local=explore.TRANSFER_BRIEF_LOCAL, model=model, cwd=ROOT, timeout=1800)
    record["cost_usd"] += r.get("cost_usd") or 0
    text = _lean_block(r["text"])
    xs = explore.transfers_of(text, [n for k, n in _DEF.findall(text) if k in ("theorem", "lemma")])
    if not xs:
        record["notes"].append("The analogies' reply held no xfer_ theorems, so no analogy was tested.")
    keep = []
    for x in xs[:MAX_TRANSFERS]:
        span = _decl_span(text, x["name"])
        if not span:
            continue
        lean = text[span[0]:span[1]].strip()
        if autoformal.lint(lean) or has_sorry(lean) or not (1 <= x["analogy"] <= len(analogies)):
            continue
        keep.append({**x, "lean": lean})
    if keep:
        log("Lean is checking %d transferred law%s" % (len(keep), "" if len(keep) == 1 else "s"))
        src, b, ranges = build_file(base, [x["lean"] for x in keep])
        src += "\n".join("#check @Discovery.H%d.%s" % (j + 1, x["name"]) for j, x in enumerate(keep)) + "\n"
        out = _lean_output(src, "Discovery-analogies")
        _, by = errors_by_part(formalgraph.build_errors(out), b, ranges)
        printed = {st["name"]: st["statement"] for st in stated(out)}
        for j, x in enumerate(keep):
            x["status"] = "proved" if not by.get(j) else "refused"
            x["statement"] = printed.get("Discovery.H%d.%s" % (j + 1, x["name"]), "")
    explore.tally(analogies, keep)
    return analogies


def transport(base: str, hyps: list[dict], record: dict, model: str, log=print) -> None:
    """Step 4: for each proved equivalence (kind shown, not a restatement), more of the partner's
    theorems derived on the structure's side through `corr`, each decided by Lean."""
    ix = autoformal.index()
    rows = local_names(ix)
    todo = []
    for h in hyps:
        o = h.get("obligation") or {}
        if h.get("status") != "proved" or not o.get("earned") or o.get("restatement") or h["kind"] not in explore.TRANSPORTABLE:
            continue
        t = (o.get("types") or {}).get("corr", "")
        partner = next((n for n in re.findall(r"[A-Z][\w']*(?:\.[\w']+)*", conclusion_text(t))
                        if n in rows and not n.startswith("Discovery")), None)
        if not partner:
            continue
        a = {"lead": partner}
        explore.partner_theorems([a], ix.rows if ix else [], [t])
        if a.get("theorems"):
            todo.append((h, partner, a["theorems"]))
    if not todo:
        return
    parts, spans = [], []
    for h, partner, thms in todo[:2]:
        msg = ("## The structure\n\n```lean\n%s\n```\n\n## The correspondence\n\n```lean\n%s\n```\n\n## Theorems about `%s`\n\n%s"
               % (base, h["lean"], partner, "\n".join("- `%s` : %s" % (t["name"], t["type"]) for t in thms)))
        r = claude_cli.complete(msg, system=explore.TRANSPORT_BRIEF, system_local=explore.TRANSPORT_BRIEF_LOCAL,
                                model=model, cwd=ROOT, timeout=1800)
        record["cost_usd"] += r.get("cost_usd") or 0
        text = _lean_block(r["text"])
        found = []
        for k, n in _DEF.findall(text):
            if not n.startswith("transported_"):
                continue
            span = _decl_span(text, n)
            if span and not autoformal.lint(text[span[0]:span[1]]):
                found.append((n, text[span[0]:span[1]].strip()))
        if not found:
            h["transported"] = []
            continue
        part = h["lean"] + "\n\n" + "\n\n".join(t for _, t in found)
        # Where each transported theorem sits in the part, by line, to give it its own errors.
        at, lines = [], part.split("\n")
        for n, t in found:
            first = next(i for i, l in enumerate(lines) if re.search(r"\b%s\b" % re.escape(n), l)) + 1
            at.append((n, first, first + t.count("\n")))
        parts.append(part)
        spans.append((h, at, found))
    if not parts:
        return
    log("Lean is checking theorems transported along %d correspondence%s" % (len(parts), "" if len(parts) == 1 else "s"))
    src, b, ranges = build_file(base, parts)
    src += "\n".join("#check @Discovery.H%d.%s" % (j + 1, n) for j, (_, at, _) in enumerate(spans) for n, _, _ in at) + "\n"
    out = _lean_output(src, "Discovery-transport")
    _, by = errors_by_part(formalgraph.build_errors(out), b, ranges)
    printed = {st["name"]: st["statement"] for st in stated(out)}
    for j, (h, at, found) in enumerate(spans):
        bad = [int(m[1]) for e in by.get(j, []) if (m := re.match(r"line (\d+):", e))]
        lean = dict(found)
        h["transported"] = [{"name": n, "statement": printed.get("Discovery.H%d.%s" % (j + 1, n), ""),
                             "through_corr": explore.through_corr(lean[n], n, _value),
                             "status": "proved" if not any(a <= x <= z for x in bad) and not has_sorry(lean[n])
                             and explore.through_corr(lean[n], n, _value) else "refused"}
                            for n, a, z in at]


# ---------------------------------------------------------------- the three searches

_names = None


def local_names(ix) -> dict:
    """The local index's rows by name, so a name found elsewhere can be kept only if it is real here."""
    global _names
    if _names is None:
        _names = {r["name"]: r for r in ix.rows} if ix else {}
    return _names


_shape_ix = None


def shape_index():
    global _shape_ix
    if _shape_ix is None:
        _shape_ix = shapes.ShapeIndex.load() or False
    return _shape_ix or None


def by_shape(statements: list[dict], k: int = 8) -> list[dict]:
    """Mathlib declarations shaped like the structure's statements. A statement with too little
    shape to tell anything apart (`ℝ → ℝ`) is not searched."""
    ix = shape_index()
    if not ix:
        return []
    out, seen = [], set()
    for st in statements:
        feats = shapes.of(st["statement"])
        # Round 0 lists only inner nodes: `ℝ → ℝ` has one, and matches nothing in particular.
        if sum(1 for f in feats if f.startswith("0:")) < 3:
            continue
        for r in ix.search(feats, k=k):
            if r["name"] not in seen:
                seen.add(r["name"])
                out.append({**r, "query": st["name"]})
    return out


def retrieve(base: str, statements: list[dict], log=print) -> dict:
    """Candidates from Mathlib three ways, each found by words (the local index, queries written in
    Mathlib's vocabulary), by meaning (LeanSearch, from informal statements) and by shape (the
    statements' form, names abstracted). Each candidate says which searches found it."""
    got = {"queries": [], "informal": [], "words": [], "meaning": [], "shape": [], "notes": [], "cost_usd": 0.0}
    ix = autoformal.index()
    if not ix:
        got["notes"].append("There is no Mathlib index, so nothing was searched by words (mathindex.py --build).")
    r = claude_cli.complete(base[:12000], system=QUERY_BRIEF, system_local=QUERY_BRIEF_LOCAL, model=autoformal.QUERY_MODEL, cwd=ROOT, timeout=600)
    got["cost_usd"] += r.get("cost_usd") or 0
    try:
        j = extract_json(r["text"])
        got["queries"] = [str(q) for q in j.get("queries", [])][:10]
        got["informal"] = [str(q) for q in j.get("informal", [])][:5]
    except (ValueError, AttributeError):
        pass
    if ix and got["queries"]:
        got["words"] = [{"name": f["name"], "query": "", "score": f.get("score")} for f in ix.search_many(got["queries"], per=3, k=24)]
    docs = [d.strip() for d in re.findall(r"/--(.*?)-/", base, re.S)][:4]
    found, why = leansearch.search(got["informal"] + docs, per=4)
    if why:
        got["notes"].append(why)
    names = local_names(ix)
    kept = [f for f in found if not names or f["name"] in names]
    if found and len(kept) < len(found):
        got["notes"].append("LeanSearch named %d declaration(s) this Mathlib does not have; they were left out." % (len(found) - len(kept)))
    got["meaning"] = kept
    if shape_index():
        got["shape"] = by_shape(statements)
    else:
        got["notes"].append("There is no shape index, so nothing was searched by shape (shapes.py --build).")
    return got


def merged(got: dict, ix, k: int = 30) -> list[dict]:
    """The three searches as one list, each name once with every search that found it, taking
    turns so no one search crowds out the others."""
    names = local_names(ix)
    order: list[str] = []
    by: dict[str, list[str]] = {}
    lists = [(w, got[w]) for w in ("shape", "meaning", "words")]
    for i in range(max((len(l) for _, l in lists), default=0)):
        for w, l in lists:
            if i < len(l):
                n = l[i]["name"]
                if n not in by:
                    order.append(n)
                    by[n] = []
                if w not in by[n]:
                    by[n].append(w)
    out = []
    for n in order[:k]:
        row = names.get(n) or next((f for f in got["meaning"] if f["name"] == n), {"name": n})
        out.append({"name": n, "kind": row.get("kind"), "type": (row.get("type") or "")[:300], "doc": (row.get("doc") or "")[:200], "by": by[n]})
    return out


# ---------------------------------------------------------------- a run


def run(inp: dict, model: str = "local", log=print, rounds: int = ROUNDS) -> dict:
    """A whole run (see the module's docstring). A Lean check that runs past its time ends the run
    with what it had, the timeout recorded as a problem, rather than losing everything."""
    holder: dict = {}
    try:
        return _run(inp, model, log, rounds, holder)
    except LeanTimeout as e:
        rec = holder.get("record") or {"title": inp.get("title"), "hypotheses": [], "cost_usd": 0.0, "problems": []}
        rec["problems"].append(str(e))
        rec.setdefault("hypotheses", [])
        rec["finished"] = datetime.now().isoformat(timespec="seconds")
        log(str(e))
        return rec


def _run(inp: dict, model: str, log, rounds: int, holder: dict) -> dict:
    title = inp.get("title") or "A structure"
    base = body_of(inp.get("lean") or "")
    started = datetime.now().isoformat(timespec="seconds")
    record = {"title": title, "from": inp.get("from", "pasted"), "input": base, "model": model, "started": started,
              "question": str(inp.get("question") or "").strip()[:1000],
              "statements": [], "properties": [], "profiles": {}, "analogies": [], "queries": [], "informal": [], "mathlib": [], "kept": [], "hypotheses": [],
              "notes": [], "cost_usd": 0.0, "problems": []}
    holder["record"] = record
    if not base:
        record["problems"].append("There is no Lean to start from.")
        return record
    banned = autoformal.lint(base)
    if banned:
        record["problems"] += banned
        return record

    sw = explore.switches(inp.get("switches"))
    record["switches"] = sw
    log("Asking how the structure's parts behave" if sw["profiles"] else "Checking the structure in Lean")
    props = derive_properties(base, model, record) if sw["profiles"] else []
    log("Checking the structure and %d propert%s in Lean" % (len(props), "y" if len(props) == 1 else "ies"))
    src, b, ranges = build_file(base, [p["lean"] for p in props])
    src = src + "\n".join(checks(base) + ["#check @Discovery.H%d.%s" % (j + 1, p["name"]) for j, p in enumerate(props)]) + "\n"
    out = _lean_output(src, "Discovery-input")
    errors = formalgraph.build_errors(out)
    # Errors on the `#check` lines (a name with no defining equation) say nothing about the structure,
    # and a property Lean refuses is only dropped.
    errs = [e for e in errors if e["line"] <= b[1] + 2]
    if errs:
        record["problems"] += ["Lean refuses the structure itself: line %d: %s" % (e["line"] - b[0] + 1, e["message"]) for e in errs[:8]]
        return record
    _, by = errors_by_part(errors, b, ranges)
    printed = stated(out)
    record["statements"] = [st for st in printed if not re.match(r"Discovery\.H\d+\.", st["name"])]
    record["properties"] = [{"name": p["name"], "statement": next((st["statement"] for st in printed if st["name"] == "Discovery.H%d.%s" % (j + 1, p["name"])), "")}
                            for j, p in enumerate(props) if not by.get(j) and not has_sorry(p["lean"])]
    record["properties"] = [p for p in record["properties"] if p["statement"]]
    record["profiles"] = behave_like(base, record["statements"] + record["properties"]) if sw["profiles"] else {}

    # Step 3: leads from different fields, each tested law by law.
    record["analogies"] = []
    if sw["analogies"] and record["profiles"]:
        log("Testing analogies law by law")
        record["analogies"] = test_analogies(base, record, model, log)

    log("Searching Mathlib by words, meaning and shape")
    got = retrieve((record["question"] + "\n\n" if record["question"] else "") + base, record["statements"], log)
    record["cost_usd"] += got["cost_usd"]
    record["queries"], record["informal"], record["notes"] = got["queries"], got["informal"], got["notes"]
    record["mathlib"] = merged(got, autoformal.index())
    exclude = inp.get("from", "")[5:] if str(inp.get("from", "")).startswith("node:") else None
    record["kept"] = kept_candidates(base, exclude=exclude)

    log("Proposing correspondences")
    import mathindex
    asked = ("## The question\n\n%s\n\n" % record["question"] if record["question"] else "") + "## The structure: %s\n\n```lean\n%s\n```\n\n%s## Mathlib declarations that may be related\n\n%s\n\n## Structures kept from earlier study\n\n%s" % (
        title, base, leads(record), "\n".join("%s  [found by %s]" % (mathindex.render([m]), ", ".join(m["by"])) for m in record["mathlib"]) or "(none found)",
        "\n".join("- %s: %s" % (c["title"], c["statement"]) for c in record["kept"]) or "(none)")
    r = claude_cli.complete(asked, system=BRIEF, system_local=BRIEF_LOCAL, model=model, cwd=ROOT, timeout=1800)
    record["cost_usd"] += r.get("cost_usd") or 0
    hyps = parse_hypotheses(r["text"])
    if not hyps:
        record["problems"].append("The model proposed nothing that could be read.")
        return record

    check_hypotheses(base, hyps, model, record, rounds, log)

    # Step 4: a proved equivalence carries more of the partner's theory across.
    if sw["transport"]:
        transport(base, hyps, record, model, log)
    for h in hyps:
        h["round"] = 1
        h["score"] = explore.score(h)

    # Step 5: further rounds, past the best found so far.
    for extra in range(sw["loop"]):
        log("Looking further, round %d" % (extra + 2))
        more = claude_cli.complete(explore.found_so_far(hyps) + "\n" + asked,
                                   system=BRIEF + "\n\n" + explore.LOOP_BRIEF, system_local=BRIEF_LOCAL + "\n\n" + explore.LOOP_BRIEF_LOCAL,
                                   model=model, cwd=ROOT, timeout=1800)
        record["cost_usd"] += more.get("cost_usd") or 0
        new = parse_hypotheses(more["text"])[:3]
        if not new:
            break
        check_hypotheses(base, new, model, record, rounds, log)
        for h in new:
            h["round"] = extra + 2
            h["score"] = explore.score(h)
        hyps += new

    # Step 6: close what was half proved.
    if sw.get("close"):
        hyps += close(base, hyps, record, asked, model, rounds, log)
    record["hypotheses"] = hyps
    record["cost_usd"] = round(record["cost_usd"], 4)
    record["finished"] = datetime.now().isoformat(timespec="seconds")
    counts = {s: sum(1 for h in hyps if h["status"] == s) for s in ("proved", "stated", "refused", "analogy")}
    granted = sum(1 for h in hyps if (h.get("obligation") or {}).get("earned"))
    log("%d correspondences: %s; %d shown as the kind claimed; $%.3f" % (len(hyps), ", ".join("%d %s" % (n, s) for s, n in counts.items() if n), granted, record["cost_usd"]))
    return record


MAX_CLOSING = 4  # answers to closing questions checked in one Lean round


def close(base: str, hyps: list[dict], record: dict, asked: str, model: str, rounds: int = ROUNDS, log=print) -> list[dict]:
    """The halves the proved results leave open, asked and checked. Code reads each proved
    statement's shape and asks for what it leaves open (an inequality's equality case and whether
    it is sharp, an implication's converse, an injective map's image); the model states and proves
    each, and Lean decides. Returns the new hypotheses, marked round "close"."""
    questions = explore.closing_questions(hyps, conclusion_text)
    record["closing"] = questions
    if not questions:
        return []
    log("Closing %d half-proved result%s" % (len(questions), "" if len(questions) == 1 else "s"))
    more = claude_cli.complete(explore.closing_text(questions) + "\n" + asked,
                               system=BRIEF + "\n\n" + explore.CLOSE_BRIEF, system_local=BRIEF_LOCAL + "\n\n" + explore.CLOSE_BRIEF_LOCAL,
                               model=model, cwd=ROOT, timeout=1800)
    record["cost_usd"] = record.get("cost_usd", 0) + (more.get("cost_usd") or 0)
    new = parse_hypotheses(more["text"])[:MAX_CLOSING]
    if not new:
        record.setdefault("problems", []).append("The closing round proposed nothing that could be read.")
        return []
    check_hypotheses(base, new, model, record, rounds, log)
    for h in new:
        h["round"] = "close"
        h["score"] = explore.score(h)
    return new


def check_hypotheses(base: str, hyps: list[dict], model: str, record: dict, rounds: int, log=print) -> None:
    """Lean's verdict on each hypothesis, in place: checked in one file, refusals repaired up to
    `rounds` times, each `corr` judged against its kind, its claims judged, and every proved or
    stated statement asked of Mathlib."""
    for h in hyps:
        h["problems"] = autoformal.lint(h["lean"]) if h["lean"] else []
        h["rounds"] = 0
    for rnd in range(rounds + 1):
        todo = [i for i, h in enumerate(hyps) if h["lean"] and not h["problems"] and h.get("status") is None]
        if not todo:
            break
        log("Lean is checking %d hypothes%s, round %d" % (len(todo), "is" if len(todo) == 1 else "es", rnd + 1))
        src, b, ranges = build_file(base, [hyps[i]["lean"] for i in todo])
        # After the file: each hypothesis's `corr`, its type and the axioms it rests on. An error
        # here (no `corr`) falls outside every hypothesis and is the obligation's, not Lean's.
        src += "\n".join(c for j, i in enumerate(todo) for c in obligation_checks(j + 1, hyps[i]["kind"], hyps[i]["lean"])) + "\n"
        out = _lean_output(src, "Discovery-hypotheses")
        exe_errors = formalgraph.build_errors(out)
        _, by = errors_by_part(exe_errors, b, ranges)
        types = {st["name"]: st["statement"] for st in stated(out)}
        axioms = axioms_of(out)
        for j, i in enumerate(todo):
            h = hyps[i]
            h["rounds"] = rnd + 1
            errs = by.get(j, [])
            if not errs:
                pre = "Discovery.H%d." % (j + 1)
                mine = {k[len(pre):]: v for k, v in types.items() if k.startswith(pre)}
                ax = sorted({a for k, v in axioms.items() if k.startswith(pre) for a in v})
                # Lean says whether the correspondence rests on an admitted proof; the text is only
                # read when Lean said nothing about `corr`.
                core = ("corr_left", "corr_right") if h["kind"] == "shared structure" else ("corr",)
                core_ax = sorted({a for n in core for a in axioms.get(pre + n, [])})
                # Lean says whether the correspondence rests on an admitted proof (a claim beside it
                # may be admitted without it being); the text is read only when Lean said nothing.
                admitted = "sorryAx" in core_ax if any(pre + n in axioms for n in core) else has_sorry(h["lean"])
                ax = core_ax or ax
                h["status"] = "stated" if admitted else "proved"
                ok, why = earned(h["kind"], mine)
                h["obligation"] = {"types": mine, "earned": ok, "why": why, "axioms": ax,
                                   "direct": direct(h["lean"]) if h["kind"] != "shared structure" else None,
                                   "restatement": restatement(h["lean"], base, ("corr_left", "corr_right") if h["kind"] == "shared structure" else ("corr",)),
                                   "mathlib": None}
                h["claims"] = [{"name": n, "type": mine.get(n), "axioms": axioms.get(pre + n, []),
                                "status": "stated" if "sorryAx" in axioms.get(pre + n, []) else "proved",
                                "restatement": restatement(h["lean"], base, (n,)), "direct": direct(h["lean"], n), "mathlib": None}
                               for n in claim_names(h["lean"]) if n in mine]
                h["errors"] = []
                continue
            h["errors"] = errs
            if rnd == rounds:
                h["status"] = "refused"
                continue
            fix = claude_cli.complete(
                "## The structure\n\n```lean\n%s\n```\n\n## The declarations\n\n```lean\n%s\n```\n\n## Lean's errors\n\n%s" % (base, h["lean"], "\n".join(autoformal.with_suggestions(errs))),
                system=REPAIR_BRIEF, system_local=REPAIR_BRIEF_LOCAL, model=model, cwd=ROOT, timeout=1200)
            record["cost_usd"] += fix.get("cost_usd") or 0
            code = lean_code(fix["text"])
            if code:
                h["lean"] = code
                h["problems"] = autoformal.lint(h["lean"])
    for h in hyps:
        if h["kind"] == "analogy" or not h["lean"]:
            h["status"] = "analogy"
        elif h["problems"]:
            h["status"] = "refused"
        h.setdefault("status", "refused")
        h.setdefault("errors", [])
        h.setdefault("obligation", None)
        h.setdefault("claims", [])
    probe_mathlib(base, hyps, log)


class LeanTimeout(RuntimeError):
    """Lean ran past its time: on a machine short of memory, loading Mathlib can."""


def _lean_output(src: str, name: str, json_messages: bool = False) -> str:
    """Lean's whole output for a file, which `formalgraph.build_errors` reads."""
    import subprocess
    exe, env = autoformal.lake_env()
    autoformal.DRAFTS.mkdir(parents=True, exist_ok=True)
    f = autoformal.DRAFTS / ("%s.lean" % name)
    f.write_text(src, encoding="utf-8", newline="\n")
    try:
        r = subprocess.run([exe, "env", "lean", *(["--json"] if json_messages else []), str(f.relative_to(formalgraph.FORMAL))], cwd=formalgraph.FORMAL, env=env,
                           capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=autoformal.CHECK_TIMEOUT)
    except subprocess.TimeoutExpired:
        raise LeanTimeout("Lean took more than %d minutes over %s" % (autoformal.CHECK_TIMEOUT // 60, name))
    return r.stdout + r.stderr


_MSG = re.compile(r"^(\S+?):(\d+):(\d+):\s*(info|warning|error)(?:\([\w.]+\))?:", re.M)
_TRY = re.compile(r"Try this:\s*(?:\[apply\]\s*)?(?:exact|refine)\s+@?\(?([^\s()]+)", re.S)


def messages(output: str) -> list[dict]:
    """Lean's messages, each with its line and severity and its whole text. Read from `lean --json`
    (one object a line) when it is that: on the command line Lean prints an `info` message, such as
    `exact?`'s suggestion, with no file and line before it, so only the JSON says where it belongs."""
    out = []
    for line in output.splitlines():
        if line.startswith("{") and '"severity"' in line:
            try:
                m = json.loads(line)
            except ValueError:
                continue
            sev = {"information": "info"}.get(m.get("severity"), m.get("severity"))
            out.append({"line": int((m.get("pos") or {}).get("line", 0)), "severity": sev, "text": m.get("data", "")})
    if out:
        return out
    heads = list(_MSG.finditer(output))
    return [{"line": int(m[2]), "severity": m[4], "text": output[m.end():heads[k + 1].start() if k + 1 < len(heads) else len(output)].strip()}
            for k, m in enumerate(heads)]


def _decl_span(lean: str, name: str) -> tuple[int, int, str] | None:
    """Where a theorem's declaration starts and ends in `lean`, and its signature (binders and
    statement, up to `:=`)."""
    m = re.search(r"^(?:@\[[^\]]*\]\s*)?(?:theorem|lemma)\s+%s\b" % re.escape(name), lean, re.M)
    if not m:
        return None
    # The docstring before it belongs to it.
    start = m.start()
    doc = re.search(r"/--(?:(?!-/).)*-/\s*$", lean[:start], re.S)
    if doc:
        start = doc.start()
    depth, i = 0, m.end()
    while i < len(lean) - 1:
        c = lean[i]
        if c in "([{⦃⟨":
            depth += 1
        elif c in ")]}⦄⟩":
            depth -= 1
        elif depth == 0 and lean.startswith(":=", i):
            break
        i += 1
    sig = lean[m.end():i]
    nxt = re.search(r"\n(?=(?:/--|@\[|noncomputable\s|private\s|def\s|theorem\s|lemma\s|abbrev\s|instance\s|structure\s|class\s|inductive\s))", lean[i:])
    end = i + nxt.start() if nxt else len(lean)
    return start, end, sig


def probe_source(lean: str, names: list[str], tag: str) -> str:
    """The hypothesis's Lean with each named theorem replaced by its bare statement and `exact?`:
    asked of the library, before the theorem itself exists to be found."""
    spans = sorted((sp, n) for n in names if (sp := _decl_span(lean, n)))
    out, at = [], 0
    for (start, end, sig), n in spans:
        out.append(lean[at:start])
        out.append("example%s := by\n  exact? -- probe:%s:%s\n" % (sig.rstrip(), tag, n))
        at = end
    out.append(lean[at:])
    return "".join(out)


def probe_mathlib(base: str, hyps: list[dict], log=print) -> None:
    """Whether Mathlib already states each proved or stated claim: its statement, as a bare goal,
    closed by `exact?` with one existing lemma. Asked in one Lean file for every claim. A
    correspondence that is data (a `def corr`, a bijection) is not asked: `exact?` would build some
    bijection, not find this one."""
    asked = []
    for j, h in enumerate(hyps):
        if h.get("status") not in ("proved", "stated") or not h.get("lean"):
            continue
        names = [c["name"] for c in h.get("claims", [])]
        if _decl_span(h["lean"], "corr"):
            names = ["corr"] + names
        if names:
            asked.append((j, names))
    if not asked:
        return
    log("Asking Mathlib whether it already states %d claim%s" % (sum(len(n) for _, n in asked), "" if sum(len(n) for _, n in asked) == 1 else "s"))
    parts = [probe_source(hyps[j]["lean"], names, "H%d" % (j + 1)) for j, names in asked]
    src, b, ranges = build_file(base, parts)
    lines = src.split("\n")
    try:
        out = _lean_output(src, "Discovery-probe", json_messages=True)
    except Exception as e:  # a probe that cannot run leaves the claims as they were
        log("The Mathlib probe could not run: %s" % e)
        return
    found: dict[tuple[str, str], str] = {}
    for msg in messages(out):
        m = _TRY.search(msg["text"])
        tag = re.search(r"-- probe:(H\d+):([\w']+)", lines[msg["line"] - 1]) if 0 < msg["line"] <= len(lines) else None
        if m and tag:
            found[(tag[1], tag[2])] = m[1]
    for j, names in asked:
        h = hyps[j]
        local = {n for _, n in _DEF.findall(h["lean"])} | {n for _, n in _DEF.findall(base)}
        for n in names:
            lemma = found.get(("H%d" % (j + 1), n))
            # Closed by a declaration of its own (a helper it states first) is not Mathlib's.
            if lemma and (lemma.split(".")[0] in local or lemma in local or lemma.startswith("Discovery")):
                lemma = None
            if n == "corr" and h.get("obligation"):
                h["obligation"]["mathlib"] = lemma
            for c in h.get("claims", []):
                if c["name"] == n:
                    c["mathlib"] = lemma


def rescore(record: dict) -> dict:
    """A saved run's obligations judged again from what it recorded (each `corr`'s type as Lean
    printed it, and its Lean), asking no model and running no Lean: for when the rules change."""
    for h in record.get("hypotheses", []):
        o = h.get("obligation")
        if not o:
            continue
        o["earned"], o["why"] = earned(h["kind"], o.get("types") or {})
        names = ("corr_left", "corr_right") if h["kind"] == "shared structure" else ("corr",)
        o["restatement"] = restatement(h["lean"], record.get("input", ""), names)
        o["direct"] = direct(h["lean"]) if h["kind"] != "shared structure" else None
    return record


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--input", help="a JSON file: title, lean, from, question")
    ap.add_argument("--out", help="where to write the record")
    ap.add_argument("--model", default="local")
    ap.add_argument("--rounds", type=int, default=ROUNDS, help="repair rounds after Lean refuses a claim (default %(default)s)")
    ap.add_argument("--no-profiles", action="store_true", help="skip deriving properties and matching behaviour (and so analogies)")
    ap.add_argument("--no-analogies", action="store_true", help="give leads as a list instead of testing them law by law")
    ap.add_argument("--no-transport", action="store_true", help="do not carry theorems along proved equivalences")
    ap.add_argument("--loop", type=int, default=explore.SWITCHES["loop"], help="further rounds past the best so far (default %(default)s)")
    ap.add_argument("--rescore", nargs="+", metavar="RECORD", help="judge saved runs' obligations again, in place")
    ap.add_argument("--probe", nargs="+", metavar="RECORD", help="ask Mathlib again whether saved runs' claims are already in it (Lean, no model)")
    ap.add_argument("--close", metavar="RECORD", help="run only the closing step on a saved run, written beside it as <record>.closed.json")
    a = ap.parse_args(argv)
    if a.probe:
        for f in a.probe:
            path = Path(f)
            rec = json.loads(path.read_text(encoding="utf-8"))
            probe_mathlib(rec.get("input", ""), rec.get("hypotheses", []), log=lambda m: print(m, flush=True))
            path.write_text(json.dumps(rec, indent=1, ensure_ascii=False), encoding="utf-8")
            for h in rec["hypotheses"]:
                o = h.get("obligation") or {}
                print("%s: corr %s; %s" % (h["title"][:60], "in Mathlib as %s" % o["mathlib"] if o.get("mathlib") else "not found in Mathlib",
                      ", ".join("%s %s" % (c["name"], "in Mathlib as %s" % c["mathlib"] if c.get("mathlib") else "not found") for c in h.get("claims", [])) or "no further claims"))
        return 0
    if a.close:
        path = Path(a.close)
        rec = json.loads(path.read_text(encoding="utf-8"))
        asked = "## The structure: %s\n\n```lean\n%s\n```\n" % (rec.get("title", "A structure"), rec.get("input", ""))
        new = close(rec.get("input", ""), rec.get("hypotheses", []), rec, asked, a.model, a.rounds, log=lambda m: print(m, flush=True))
        rec["hypotheses"] = rec.get("hypotheses", []) + new
        out = path.with_name(path.stem + ".closed.json")
        out.write_text(json.dumps(rec, indent=1, ensure_ascii=False), encoding="utf-8")
        for h in new:
            print("%s | %s" % (h["status"], h["title"][:100]), flush=True)
        print(json.dumps({"out": str(out), "closing": len(new)}), flush=True)
        return 0
    if a.rescore:
        for f in a.rescore:
            path = Path(f)
            rec = rescore(json.loads(path.read_text(encoding="utf-8")))
            path.write_text(json.dumps(rec, indent=1, ensure_ascii=False), encoding="utf-8")
            judged = [h for h in rec["hypotheses"] if h.get("obligation")]
            print("%s: %s" % (path.name, ", ".join("%s %s" % (h["kind"], "shown" if h["obligation"]["earned"] else "not shown") for h in judged) or "nothing to judge"))
        return 0
    if not a.input or not a.out:
        ap.error("--input and --out are needed to run")
    inp = json.loads(Path(a.input).read_text(encoding="utf-8"))
    inp.setdefault("switches", {"profiles": not a.no_profiles, "analogies": not a.no_analogies,
                                 "transport": not a.no_transport, "loop": a.loop})
    rec = run(inp, a.model, log=lambda s: print(s, flush=True), rounds=a.rounds)
    out = Path(a.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(rec, indent=1, ensure_ascii=False), encoding="utf-8")
    print(json.dumps({"out": str(out), "hypotheses": len(rec["hypotheses"]), "problems": rec["problems"]}), flush=True)
    return 0 if not rec["problems"] else 1


if __name__ == "__main__":
    sys.exit(main())
