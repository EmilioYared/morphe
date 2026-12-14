"""Exploring past the nearest partner: analogies tested law by law, transport, and a scored loop.

Steps 3 to 5 of `discover/PLAN.md`. Profiles (`profiles.py`) find Mathlib concepts that behave like
the input's parts; listed as hints, they anchored a model on the nearest one. Here they are used
instead as analogies to test:

3. **Analogies.** Up to four leads, each from a different field of Mathlib, are taken with their
   own theorems. For each, the model states what that theorem would say about the input (the
   input's part in place of the lead's, its other parts where they correspond) and proves it, or
   proves that it fails. Lean decides each. An analogy is as strong as the laws that carried across:
   Gentner's candidate inferences, checked.
4. **Transport.** A correspondence proved as an equivalence carries more of the partner's theory
   across: the model derives partner theorems on the input's side through `corr`, and Lean checks
   them. One discovery becomes many theorems.
5. **A scored loop.** Every claim is scored (proved, its kind shown, not a restatement, not already
   Mathlib's, laws carried across); a further round asks for correspondences that go past the best
   so far, into fields not yet reached.

Each step has a switch, so a benchmark can tell which one helps.
"""

from __future__ import annotations

import json
import re

import shapes

MAX_ANALOGIES = 4
CLOSE = 0.5
PER_ANALOGY = 6
SHORT = 160

# ---------------------------------------------------------------- choosing analogies


def field_of(name: str, rows: dict) -> str:
    """The field a lead comes from: its module two levels down (`Analysis.SpecialFunctions`,
    `Algebra.Group`), its namespace when the index does not know it, or the operator itself."""
    if name in shapes.INFIX or len(name) <= 2 or not re.match(r"[A-Za-z]", name):
        return "operator " + name
    row = rows.get(name) or rows.get(name.split(".")[0] + "." + name) or {}
    mod = row.get("module") or ""
    parts = mod.split(".")
    if len(parts) >= 3:
        return ".".join(parts[1:3])
    return name.split(".")[0] if "." in name else "core " + name


def pick_analogies(profiles: dict[str, list[dict]], rows: dict, k: int = MAX_ANALOGIES) -> list[dict]:
    """Leads to test, taking turns between the input's parts, each from a field not yet taken: the
    obvious partner cannot crowd out the rest."""
    # A lead far behind its part's best match is noise (a recursive count "behaving like"
    # `Metric.ball`): only leads within `CLOSE` of the best are tried.
    queues = []
    for c, fs in profiles.items():
        top = max((f.get("score") or 0 for f in fs), default=0)
        near = [f for f in fs if not top or (f.get("score") or 0) >= CLOSE * top]
        if near:
            queues.append((c, near))
    taken_fields: set[str] = set()
    out: list[dict] = []
    while queues and len(out) < k:
        nxt = []
        for c, fs in queues:
            while fs:
                f = fs.pop(0)
                field = field_of(f["name"], rows)
                if field not in taken_fields:
                    taken_fields.add(field)
                    out.append({"part": c, "lead": f["name"], "field": field, "score": f.get("score")})
                    break
            if fs:
                nxt.append((c, fs))
            if len(out) >= k:
                break
        queues = nxt
    return out


def _own(theorem: str, lead: str) -> int:
    """Whether a theorem is about the lead by its name: in the lead's namespace or named after it
    (`Real.log_mul`, `Nat.choose_symm`), or, for an operator, a law at the root (`mul_comm`)."""
    if lead in shapes.INFIX or not re.match(r"[A-Za-z]", lead):
        return 1 if "." not in theorem else 0
    stem = lead.split(".")[-1]
    ns = lead.rsplit(".", 1)[0] if "." in lead else ""
    return 1 if theorem.startswith(lead + "_") or theorem.startswith(lead + ".") or (ns and theorem.startswith(ns + "." + stem)) else 0


def _mentions(t: str, lead: str) -> bool:
    if lead in shapes.INFIX or not re.match(r"[A-Za-z]", lead):
        return (" %s " % lead) in t or lead + "(" in t or t.startswith(lead)
    return re.search(r"(?<![\w.])%s(?![\w'])" % re.escape(lead), t) is not None


def partner_theorems(analogies: list[dict], words_rows: list[dict], props: list[str], k: int = PER_ANALOGY) -> None:
    """For each analogy, the lead's own short theorems most like the input's proved properties in
    shape, so what is tried first is what the analogy most plausibly carries. In place."""
    want = [set(shapes.of(p)) for p in props if p]
    for a in analogies:
        cands = []
        for r in words_rows:
            t = r.get("type") or ""
            if r.get("kind") != "theorem" or len(t) > SHORT or not _mentions(t, a["lead"]):
                continue
            try:
                f = set(shapes.of(t))
            except RecursionError:
                continue
            near = max((len(f & w) / (len(f | w) or 1) for w in want), default=0.0)
            cands.append((_own(r["name"], a["lead"]), near, -len(t), r["name"], t))
        # The lead's own theorems first (`Real.log_mul` for `Real.log`; root laws such as `mul_comm`
        # for `*`), then those most like the structure's properties: a theorem that only mentions
        # the lead in passing says little about it.
        cands.sort(reverse=True)
        a["theorems"] = [{"name": n, "type": t} for _, _, _, n, t in cands[:k]]


TRANSFER_BRIEF = """You test analogies between a mathematical structure, given as Lean 4 declarations
(with Mathlib), and concepts in Mathlib. Each analogy says that one part of the structure behaves
like a Mathlib concept, and lists theorems about that concept. For each theorem, state what it
would say about the structure: the structure's part in place of the concept, and the structure's
other parts in place of whatever else the theorem uses, where they correspond. Then prove it. If
the counterpart is false, prove its negation instead. If a theorem has no sensible counterpart,
leave it out.

Name each `xfer_<analogy>_<theorem>` (numbers as given), or `xfer_<analogy>_<theorem>_fails` for a
proved negation. Theorems only: no imports, no namespace, no `#` commands, no axioms, no `sorry`.
Reply with one ```lean block."""

# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
TRANSFER_BRIEF_LOCAL = """You test analogies between a mathematical structure, given as Lean 4 declarations
(with Mathlib), and concepts in Mathlib. Each analogy says that one part of the structure behaves
like a Mathlib concept, and lists theorems about that concept. For each theorem, state what it
would say about the structure: the structure's part in place of the concept, and the structure's
other parts in place of whatever else the theorem uses, where they correspond. Then prove it. If
the counterpart is false, prove its negation instead. If a theorem has no sensible counterpart,
leave it out.

Name each `xfer_<analogy>_<theorem>` (numbers as given), or `xfer_<analogy>_<theorem>_fails` for a
proved negation. Theorems only: no imports, no namespace, no `#` commands, no axioms, no `sorry`.
Reply with one ```lean block."""


def transfer_message(base: str, analogies: list[dict]) -> str:
    out = ["## The structure\n\n```lean\n%s\n```\n" % base, "## Analogies to test\n"]
    for i, a in enumerate(analogies, 1):
        out.append("%d. `%s` behaves like `%s` (from %s). Its theorems:" % (i, a["part"], a["lead"], a["field"]))
        for j, t in enumerate(a.get("theorems", []), 1):
            out.append("   %d. `%s` : %s" % (j, t["name"], t["type"]))
    return "\n".join(out)


_XFER = re.compile(r"^xfer_(\d+)_(\d+)(_fails)?$")


def transfers_of(lean: str, decl_names: list[str]) -> list[dict]:
    """The transferred theorems a reply states, each with its analogy and theorem number and
    whether it claims the law fails."""
    out = []
    for n in decl_names:
        m = _XFER.match(n)
        if m:
            out.append({"name": n, "analogy": int(m[1]), "theorem": int(m[2]), "fails": bool(m[3])})
    return out


def tally(analogies: list[dict], results: list[dict]) -> None:
    """Each analogy's laws: carried across (proved), failing (negation proved), or unsettled. In place."""
    for i, a in enumerate(analogies, 1):
        mine = [r for r in results if r["analogy"] == i]
        a["held"] = [r for r in mine if r["status"] == "proved" and not r["fails"]]
        a["broke"] = [r for r in mine if r["status"] == "proved" and r["fails"]]
        a["unsettled"] = [r for r in mine if r["status"] != "proved"]
        a["strength"] = len(a["held"]) - 0.5 * len(a["broke"])


def analogies_text(analogies: list[dict]) -> str:
    """The proposer's view of the analogies, strongest first, with the laws that carried across."""
    if not analogies:
        return ""
    out = ["## Analogies tested (laws carried across from a Mathlib concept, each decided by Lean)\n"]
    for a in sorted(analogies, key=lambda a: -a.get("strength", 0)):
        out.append("- `%s` like `%s` (%s): %d law%s held, %d failed, %d unsettled" % (
            a["part"], a["lead"], a["field"], len(a.get("held", [])), "" if len(a.get("held", [])) == 1 else "s",
            len(a.get("broke", [])), len(a.get("unsettled", []))))
        for r in a.get("held", [])[:4]:
            out.append("  - holds: %s" % (r.get("statement") or r["name"])[:220])
        for r in a.get("broke", [])[:2]:
            out.append("  - fails: %s" % (r.get("statement") or r["name"])[:220])
    out.append("\nPropose at least one correspondence for each analogy that held, saying which; analogies "
               "from different fields are different leads, and the nearest is not always the deepest.")
    return "\n".join(out) + "\n\n"


# ---------------------------------------------------------------- transport


TRANSPORT_BRIEF = """You transport theorems along a proved correspondence. You are given a structure
(Lean 4 declarations, with Mathlib), a declaration `corr` that relates it to a Mathlib concept (an
equivalence, an order isomorphism, a homomorphism...), and theorems about that Mathlib concept.
For each theorem, state its counterpart for the structure and prove it *through `corr`*: rewrite
along `corr`, apply the Mathlib theorem on the other side, and come back. A counterpart already
among the given declarations is not worth stating again.
Name each `transported_<n>`. Theorems only: no imports, no namespace, no `#` commands, no axioms, no
`sorry`. Reply with one ```lean block."""

# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
TRANSPORT_BRIEF_LOCAL = """You transport theorems along a proved correspondence. You are given a structure
(Lean 4 declarations, with Mathlib), a declaration `corr` that relates it to a Mathlib concept (an
equivalence, an order isomorphism, a homomorphism...), and theorems about that Mathlib concept.
For each theorem, state its counterpart for the structure and prove it *through `corr`*: rewrite
along `corr`, apply the Mathlib theorem on the other side, and come back. A counterpart already
among the given declarations is not worth stating again.
Name each `transported_<n>`. Theorems only: no imports, no namespace, no `#` commands, no axioms, no
`sorry`. Reply with one ```lean block."""

TRANSPORTABLE = {"isomorphism", "equivalence", "duality", "representation"}


def through_corr(lean: str, name: str, value_of) -> bool:
    """Whether a transported theorem's proof goes through `corr` (or a helper the hypothesis
    proved), rather than reproving the fact from scratch."""
    v = value_of(lean, name) or ""
    return re.search(r"(?<![\w.])corr(?![\w'])", v) is not None


# ---------------------------------------------------------------- scoring and the loop


def score(h: dict) -> float:
    """How much a claim is worth, from what Lean and the checks said: proved over stated, its kind
    shown, not a restatement, not already Mathlib's, and laws carried across or transported."""
    o = h.get("obligation") or {}
    s = {"proved": 1.0, "stated": 0.4}.get(h.get("status"), 0.0)
    if not s:
        return 0.0
    if o.get("earned") is False:
        s *= 0.4
    if o.get("restatement"):
        s *= 0.3
    if o.get("direct") or o.get("mathlib"):
        s *= 0.6
    s += 0.15 * sum(1 for c in h.get("claims", []) if c.get("status") == "proved" and not c.get("restatement"))
    s += 0.1 * sum(1 for t in h.get("transported", []) if t.get("status") == "proved")
    return round(s, 3)


LOOP_BRIEF = """You continue a search for mathematical correspondences. You are given a structure
(Lean 4 declarations, with Mathlib) and what was found so far: each correspondence with its kind,
its score (what Lean proved, whether the kind was shown, whether it was new), and the fields of
mathematics it reached. Propose up to three more that go further: into a field not yet reached, a
deeper form of the best one (the structure-preserving map behind an equation, the converse, the
general setting it is an instance of), or what an analogy that held suggests and nobody stated.
Do not repeat a correspondence already found. Every rule of the first round holds: classify
honestly, a `corr` whose type shows the kind, `claim_` theorems for further results.
Reply with the same JSON object as the first round: {"hypotheses": [...]}"""

# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
LOOP_BRIEF_LOCAL = """You continue a search for mathematical correspondences. You are given a structure
(Lean 4 declarations, with Mathlib) and what was found so far: each correspondence with its kind,
its score (what Lean proved, whether the kind was shown, whether it was new), and the fields of
mathematics it reached. Propose up to three more that go further: into a field not yet reached, a
deeper form of the best one (the structure-preserving map behind an equation, the converse, the
general setting it is an instance of), or what an analogy that held suggests and nobody stated.
Do not repeat a correspondence already found. Every rule of the first round holds: classify
honestly, a `corr` whose type shows the kind, `claim_` theorems for further results.
Reply with the same JSON object as the first round: {"hypotheses": [...]}"""


def found_so_far(hyps: list[dict]) -> str:
    rows = []
    for h in sorted(hyps, key=lambda h: -h.get("score", 0)):
        o = h.get("obligation") or {}
        rows.append("- [%s, score %.2f] %s: %s with %s; %s%s%s" % (
            h.get("status"), h.get("score", 0), h.get("kind"), h.get("title"), h.get("other") or "-",
            "kind shown" if o.get("earned") else "kind not shown",
            ", a restatement" if o.get("restatement") else "",
            ", already in Mathlib" if (o.get("direct") or o.get("mathlib")) else ""))
    return "## Found so far\n\n" + ("\n".join(rows) or "(nothing)") + "\n"


# ------------------------------------------------------------------ closing a half-bridge

CLOSE_BRIEF = """You close correspondences that were only half proved. You are given a structure
(Lean 4 declarations, with Mathlib), and statements Lean has proved about it, each with the question
its shape leaves open: an inequality, when it is an equality and whether it is the best possible; an
implication, its converse; an injective map, what its image is. Answer each question you can as a
correspondence: state the missing half exactly, in Lean, and prove it, so that with the half already
proved it makes an equivalence, an iff or a characterisation. Where the converse is false, state the
extra hypothesis under which it holds and prove that, or give a counterexample as a `claim_`. Never
weaken the statement to make it provable; a proof may be admitted with `sorry` but the statement must
say what was asked. Every rule of the first round holds: classify honestly, a `corr` whose type shows
the kind, `claim_` theorems for further results.
Reply with the same JSON object as the first round: {"hypotheses": [...]}"""

# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
CLOSE_BRIEF_LOCAL = """You close correspondences that were only half proved. You are given a structure
(Lean 4 declarations, with Mathlib), and statements Lean has proved about it, each with the question
its shape leaves open: an inequality, when it is an equality and whether it is the best possible; an
implication, its converse; an injective map, what its image is. Answer each question you can as a
correspondence: state the missing half exactly, in Lean, and prove it, so that with the half already
proved it makes an equivalence, an iff or a characterisation. Where the converse is false, state the
extra hypothesis under which it holds and prove that, or give a counterexample as a `claim_`. Never
weaken the statement to make it provable; a proof may be admitted with `sorry` but the statement must
say what was asked. Every rule of the first round holds: classify honestly, a `corr` whose type shows
the kind, `claim_` theorems for further results.
Reply with the same JSON object as the first round: {"hypotheses": [...]}"""

CLOSED = ("↔", "≃", "Bijective")
MAX_QUESTIONS = 5


def _top(t: str, marks: tuple[str, ...]) -> bool:
    """Whether one of `marks` stands in `t` outside every bracket."""
    depth = 0
    for i, c in enumerate(t):
        if c in "([{⦃⟨":
            depth += 1
        elif c in ")]}⦄⟩":
            depth -= 1
        elif depth == 0 and any(t.startswith(m, i) for m in marks):
            # `=>` (a lambda) and `->` are arrows, not "greater than".
            if c == ">" and i and t[i - 1] in "=-":
                continue
            return True
    return False


def premises_of(t: str, conclusion: str) -> list[str]:
    """The hypotheses a statement assumes before its conclusion, as written: what stands between its
    binders and its conclusion, split at arrows outside brackets. Instance arguments are not
    hypotheses anyone would ask the converse of."""
    t = t.strip()
    at = t.rfind(conclusion)
    head = t[:at] if at > 0 else ""
    while head.startswith("∀"):
        depth, cut = 0, None
        for i, c in enumerate(head):
            if c in "([{⦃⟨":
                depth += 1
            elif c in ")]}⦄⟩":
                depth -= 1
            elif depth == 0 and c == ",":
                cut = i
                break
        if cut is None:
            break
        head = head[cut + 1:].strip()
    parts, depth, start = [], 0, 0
    for i, c in enumerate(head):
        if c in "([{⦃⟨":
            depth += 1
        elif c in ")]}⦄⟩":
            depth -= 1
        elif depth == 0 and c == "→":
            parts.append(head[start:i].strip())
            start = i + 1
    return [x for x in parts if x and not x.startswith("[") and not x.startswith("∀ {")]


def closing_questions(hyps: list[dict], conclusion_text) -> list[dict]:
    """For each statement Lean proved, the half its shape leaves open, asked of that statement:
    an inequality's equality case and sharpness, an implication's converse, an injective map's
    image. What is already an equivalence, an iff or a bijection is closed and asks nothing."""
    out, seen = [], set()
    for h in sorted(hyps, key=lambda h: -h.get("score", 0)):
        if h.get("status") != "proved":
            continue
        o = h.get("obligation") or {}
        if o.get("restatement"):
            continue
        texts = list((o.get("types") or {}).values()) + [c.get("type") or "" for c in h.get("claims", [])
                                                         if c.get("status") == "proved" and not c.get("restatement")]
        for t in texts:
            if not t or t in seen:
                continue
            seen.add(t)
            c = conclusion_text(t)
            if _top(c, CLOSED):
                continue
            prem = premises_of(t, c)
            if c.startswith("Function.Injective"):
                ask = "This map is injective. What is its image? State `Set.range` of it as a set you name (or that it is onto a named set) and prove it, making the map an equivalence onto that set."
            elif _top(c, ("≤", "<", "≥", ">")):
                ask = "This is an inequality. When is it an equality? State the equality case as an iff and prove it; and say whether the bound is the best possible (attained, or approached)."
            elif prem:
                ask = "This is an implication from %s. Does the conclusion give back the hypotheses? State the converse (or the converse under one added hypothesis, named) and prove it, or refute it." % "; ".join("`%s`" % x for x in prem[-3:])
            else:
                continue
            out.append({"of": h.get("title", ""), "statement": t, "ask": ask})
            if len(out) >= MAX_QUESTIONS:
                return out
    return out


def closing_text(questions: list[dict]) -> str:
    return "## Proved, and what each leaves open\n\n" + "\n\n".join(
        "%d. From \"%s\", Lean proved:\n```lean\n%s\n```\n%s" % (i, q["of"], q["statement"], q["ask"]) for i, q in enumerate(questions, 1)) + "\n"


SWITCHES = {"profiles": True, "analogies": True, "transport": True, "loop": 1, "close": True}


def switches(given: dict | None) -> dict:
    """The steps a run takes: each of profiles, analogies and transport on or off, and how many
    further rounds the loop runs."""
    s = dict(SWITCHES)
    for k, v in (given or {}).items():
        if k in s:
            s[k] = int(v) if k == "loop" else bool(v)
    return s


def dumps(x) -> str:
    return json.dumps(x, ensure_ascii=False)
