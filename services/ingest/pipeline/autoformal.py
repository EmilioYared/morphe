"""Autoformalization: a model drafts Lean for one unit, and Lean decides what stays.

The model reads a unit of a source and writes Lean 4 for what in it can be stated
exactly: its definitions and its theorems. Lean checks the draft. Its errors go back
to the model for a few rounds; if proofs still fail, the model may admit them with
`sorry`, but the statements must check. If even that fails, nothing is kept.

**Every declaration quotes its source.** Its docstring ends with a line `> <quote>`,
a sentence copied from the unit, and the quote is located in the unit's text the way
`common.locate` locates a concept's quote. A quote that cannot be found is
refused and sent back. What the model judges cannot be formalized comes back as an
informal list, also quoted, so what is left out is said and not silently dropped.

**Lean checks well-formedness, not faithfulness.** A statement that compiles may
still say something other than the book; the quote beside it is what lets a reader
judge that.

**A draft cannot run code or assume what it proves.** Lean can execute programs
while it compiles (`#eval`, `elab`, `run_tac`, `initialize`), and an `axiom` would
prove anything. The model writes declarations only; this stage writes the imports
and the namespace, and refuses any draft that holds a command that runs code or adds
an axiom. `formalgraph.py` independently treats any axiom outside Lean's standard
three as a gap.

**Only mathematics.** What a unit teaches that is not mathematics is not drafted here.

A kept draft goes to `services/formal/Formal/Auto/<Source>/U<unit>.lean`, with a
sidecar `.json` holding its quotes, its informal list and how it was made. Drafting a whole
unit is run from this file's command line only; what the app keeps is what a sitting taught
(`taught.py`), which checks its Lean through this file's lint, check and repair.
"""
from __future__ import annotations

import json
import re
import subprocess
from datetime import date
from pathlib import Path

import claude_cli
import formalgraph
from common import ROOT, book_lines, book_slug, extract_json, locate, read_partition

FORMAL = formalgraph.FORMAL
AUTO = FORMAL / "Formal" / "Auto"
DRAFTS = FORMAL / ".drafts"
ROUNDS = 3
CHECK_TIMEOUT = 900

# Commands that run code at compile time, change what Lean trusts, or reach outside
# the declarations a unit should hold. Matched as whole words anywhere in the draft.
FORBIDDEN = [
    r"#\w+", r"\bimport\b", r"\baxiom\b", r"\baxioms\b", r"\bunsafe\b", r"\bopaque\b",
    r"\binitialize\b", r"\bbuiltin_initialize\b", r"\bextern\b", r"\bimplemented_by\b",
    r"\belab\b", r"\belab_rules\b", r"\bmacro\b", r"\bmacro_rules\b", r"\bsyntax\b",
    r"\bdeclare_syntax_cat\b", r"\brun_cmd\b", r"\brun_elab\b", r"\brun_meta\b", r"\brun_tac\b",
    r"\bby_elab\b", r"\bnative_decide\b", r"\bofReduceBool\b", r"\bIO\b", r"\bSystem\.",
    r"\bLean\.", r"\bdebug\.", r"@\[\s*(extern|implemented_by|init|csimp|export)",
]
SET_OPTION_OK = {"maxHeartbeats", "maxRecDepth", "linter.unusedVariables"}

BRIEF = """You formalize what a textbook unit states exactly, in Lean 4 with Mathlib.

You are given one unit of a source, and the declarations already in the project's Lean
library. Write Lean for what in the unit can be stated exactly: its definitions, and the
claims the text states or proves as mathematical facts, as `def`, `theorem`, `structure`.
State theorems with the hypotheses they need to be true; a false statement is worse than a
missing one. If a proof is beyond reach write `sorry`; the statement must still be right.
Use Mathlib's notions (`Real.exp`, `Real.log`, `Finset.sum`, `deriv`, `gradient`, ...), and
build on the library's declarations by their full names where they fit rather than
redefining them.

Only mathematics. What the unit teaches that is not mathematics, its concepts, practices and
claims about the world, is recorded separately, in the knowledge base, not here.

Rules for the Lean you write:
- Declarations only. No `import`, no `namespace`, no `#` commands, no `axiom`, no
  `elab`/`macro`/`syntax`, no `run_tac`, no `native_decide`, no `unsafe`, no `IO`, no `opaque`.
  The imports (all of Mathlib, and the library) and the namespace are written for you.
  `open`, `variable`, `section`, `noncomputable` and `set_option maxHeartbeats` are fine.
- Every `def`, `theorem`, `lemma`, `structure`, `class` and `abbrev` has a docstring
  `/-- ... -/` whose LAST line is `> ` followed by one sentence copied exactly, character for
  character, from the unit: the sentence it formalizes. At least twelve characters, carrying
  the meaning, not only the name.
- If the unit has no mathematics that can be stated exactly, reply with an empty Lean block.

Reply with exactly two fenced blocks and nothing else:

```lean
<the declarations>
```

```json
{"informal": [{"quote": "<a sentence copied from the unit>", "why": "<why it is not formalized here>"}]}
```

Under informal, list the unit's mathematical-looking statements you did not formalize."""

# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
BRIEF_LOCAL = """You formalize what a textbook unit states exactly, in Lean 4 with Mathlib.

You are given one unit of a source, and the declarations already in the project's Lean
library. Write Lean for what in the unit can be stated exactly: its definitions, and the
claims the text states or proves as mathematical facts, as `def`, `theorem`, `structure`.
State theorems with the hypotheses they need to be true; a false statement is worse than a
missing one. If a proof is beyond reach write `sorry`; the statement must still be right.
Use Mathlib's notions (`Real.exp`, `Real.log`, `Finset.sum`, `deriv`, `gradient`, ...), and
build on the library's declarations by their full names where they fit rather than
redefining them.

Only mathematics. What the unit teaches that is not mathematics, its concepts, practices and
claims about the world, is recorded separately, in the knowledge base, not here.

Rules for the Lean you write:
- Declarations only. No `import`, no `namespace`, no `#` commands, no `axiom`, no
  `elab`/`macro`/`syntax`, no `run_tac`, no `native_decide`, no `unsafe`, no `IO`, no `opaque`.
  The imports (all of Mathlib, and the library) and the namespace are written for you.
  `open`, `variable`, `section`, `noncomputable` and `set_option maxHeartbeats` are fine.
- Every `def`, `theorem`, `lemma`, `structure`, `class` and `abbrev` has a docstring
  `/-- ... -/` whose LAST line is `> ` followed by one sentence copied exactly, character for
  character, from the unit: the sentence it formalizes. At least twelve characters, carrying
  the meaning, not only the name.
- If the unit has no mathematics that can be stated exactly, reply with an empty Lean block.

Reply with exactly two fenced blocks and nothing else:

```lean
<the declarations>
```

```json
{"informal": [{"quote": "<a sentence copied from the unit>", "why": "<why it is not formalized here>"}]}
```

Under informal, list the unit's mathematical-looking statements you did not formalize."""


class AutoformalRefused(Exception):
    def __init__(self, problems: list[str]):
        super().__init__("; ".join(problems[:4]))
        self.problems = problems


# ---------------------------------------------------------------- naming


def source_ident(slug: str) -> str:
    """A Lean identifier for a source: its slug's words, capitalized and joined."""
    words = [w for w in re.split(r"[^A-Za-z0-9]+", slug) if w]
    ident = "".join(w[:1].upper() + w[1:] for w in words) or "Source"
    return ident if ident[0].isalpha() else "S" + ident


def unit_ident(unit_id: str) -> str:
    return "U" + re.sub(r"[^A-Za-z0-9]", "_", unit_id)


def module_of(slug: str, unit_id: str) -> str:
    return "Formal.Auto.%s.%s" % (source_ident(slug), unit_ident(unit_id))


# ---------------------------------------------------------------- reading the reply


_FENCE = re.compile(r"```(\w*)\s*\n(.*?)```", re.S)


def split_reply(text: str) -> tuple[str | None, list[dict]]:
    """The Lean block and the informal list from a reply. Either may be missing."""
    lean, informal = None, []
    for lang, body in _FENCE.findall(text or ""):
        if lang == "lean" and lean is None:
            lean = body.strip("\n")
        elif lang == "json":
            try:
                doc = json.loads(body)
                informal = [x for x in doc.get("informal", []) if isinstance(x, dict)]
            except (json.JSONDecodeError, AttributeError):
                pass
    return lean, informal


_DECL = re.compile(
    # A docstring ends at its own `-/`; it never runs on into the next one.
    r"/--(?P<doc>(?:(?!-/).)*?)-/\s*(?:@\[[^\]]*\]\s*)?(?:(?:noncomputable|private|protected|partial)\s+)*"
    r"(?P<kind>def|theorem|lemma|structure|class|abbrev|instance|inductive)\s+(?P<name>[^\s:({\[]+)?",
    re.S)
_FIELD = re.compile(r"/--(?P<doc>(?:(?!-/).)*?)-/\s*\n\s+(?P<name>[A-Za-z_][\w']*)\s*:", re.S)
_BARE = re.compile(
    r"^(?:(?:noncomputable|private|protected)\s+)*(def|theorem|lemma|structure|class|abbrev|inductive)\s+(\S+)",
    re.M)


def _quote(doc: str) -> str | None:
    lines = [x.strip() for x in doc.strip().splitlines() if x.strip()]
    return lines[-1][1:].strip() if lines and lines[-1].startswith(">") else None


def declarations(lean: str) -> list[dict]:
    """Each documented declaration, and each documented field of a structure, with its
    kind, name and quote, in file order."""
    out = []
    for m in _DECL.finditer(lean):
        doc = m["doc"]
        out.append({"kind": m["kind"], "name": (m["name"] or "").strip(), "quote": _quote(doc),
                    "at": m.start("kind")})
    taken = {m.start() for m in _DECL.finditer(lean)}
    for m in _FIELD.finditer(lean):
        if m.start() in taken:
            continue
        out.append({"kind": "field", "name": m["name"], "quote": _quote(m["doc"]), "at": m.start("name")})
    return sorted(out, key=lambda d: d["at"])


# ---------------------------------------------------------------- checking


def lint(lean: str) -> list[str]:
    """What in a draft is refused before Lean sees it."""
    problems = []
    code = re.sub(r"/-.*?-/", " ", lean, flags=re.S)  # comments may mention anything
    code = re.sub(r"--[^\n]*", " ", code)
    for pat in FORBIDDEN:
        m = re.search(pat, code)
        if m:
            problems.append("`%s` is not allowed in a draft" % m.group(0).strip())
    for m in re.finditer(r"\bset_option\s+([\w.]+)", code):
        if m[1] not in SET_OPTION_OK:
            problems.append("`set_option %s` is not allowed; only %s" % (m[1], ", ".join(sorted(SET_OPTION_OK))))
    if re.search(r"^\s*(namespace|end\s+Formal)\b", code, re.M):
        problems.append("do not open or close namespaces; the file's namespace is written for you")
    return problems


def check_quotes(lean: str, text: str) -> tuple[list[dict], list[str]]:
    """Every declaration's quote, located in the unit; problems for each one missing."""
    decls = declarations(lean)
    problems = []
    documented = {d["at"] for d in decls}
    for m in _BARE.finditer(lean):
        if not any(abs(m.start(1) - a) < 3 for a in documented):
            problems.append("`%s %s` has no docstring with a `> quote` line" % (m[1], m[2]))
    for d in decls:
        if d["kind"] == "instance":
            d["placed"] = None
            continue
        if not d["quote"]:
            problems.append("`%s`'s docstring does not end with a `> quote` line" % d["name"])
            d["placed"] = None
            continue
        at = locate(text, d["quote"])
        d["placed"] = list(at) if at else None
        if not at:
            problems.append("`%s` quotes %r, which is not in the unit (copy a sentence exactly, "
                            "at least twelve characters)" % (d["name"], d["quote"][:120]))
    if not decls:
        problems.append("the draft has no documented declarations")
    return decls, problems


def wrap(lean: str, slug: str, unit: dict, model: str) -> tuple[str, int]:
    """The whole file around a draft, and how many lines come before the draft."""
    mod = module_of(slug, unit["id"])
    ns = mod
    head = [
        "-- source: %s" % slug,
        "-- reads: unit %s, %s" % (unit["id"], unit["title"]),
        "-- drafted: autoformal.py, %s, %s" % (model, date.today().isoformat()),
        "import Mathlib",
        "import Formal.Learn",
        "import Formal.GAN",
        "",
        "/-!",
        "# %s" % unit["title"].replace("-/", "- /"),
        "",
        "Drafted by a model from unit %s of the source, and checked by Lean. Lean checked" % unit["id"],
        "that it is well formed and that its proofs hold; each declaration quotes the",
        "sentence it formalizes, which is how to judge whether it says what the book says.",
        "-/",
        "",
        "namespace %s" % ns,
        "",
    ]
    tail = ["", "end %s" % ns, ""]
    return "\n".join(head + [lean] + tail), len(head)


def lake_env() -> tuple[str, dict]:
    exe = formalgraph.lake()
    if not exe:
        raise AutoformalRefused(["Lean is not installed (see services/formal/README.md)"])
    return exe, formalgraph._env()


def lean_check(source: str, offset: int, name: str) -> list[str]:
    """Lean's errors for a whole file, with line numbers counted in the draft."""
    exe, env = lake_env()
    DRAFTS.mkdir(parents=True, exist_ok=True)
    f = DRAFTS / ("%s.lean" % name)
    f.write_text(source, encoding="utf-8", newline="\n")
    r = subprocess.run([exe, "env", "lean", str(f.relative_to(FORMAL))], cwd=FORMAL, env=env,
                       capture_output=True, text=True, encoding="utf-8", errors="replace",
                       timeout=CHECK_TIMEOUT)
    if r.returncode == 0:
        return []
    errors = formalgraph.build_errors(r.stdout + r.stderr)
    lines = source.split("\n")
    out = []
    for e in errors:
        at = e["line"] - offset
        shown = lines[e["line"] - 1].strip() if 0 < e["line"] <= len(lines) else ""
        out.append("line %d of your draft (`%s`): %s" % (at, shown[:100], e["message"]))
    return out or ["Lean failed without a message it could place:\n" + (r.stdout + r.stderr)[-800:]]


# ---------------------------------------------------------------- the library, as context


def library_context(exclude_module: str | None = None) -> str:
    """The library's declarations, one line each, for the model to build on."""
    if not formalgraph.OUT.exists():
        return "(the library has not been built)"
    g = json.loads(formalgraph.OUT.read_text(encoding="utf-8"))
    rows = []
    for n in g.get("nodes", []):
        if n["module"] == exclude_module:
            continue
        goal = (n.get("goal") or n.get("type") or "").replace("\n", " ")
        hyps = ", ".join(n.get("hyps") or [])
        rows.append("- %s `%s`%s : %s" % (n["kind"], n["id"], " (%s)" % hyps if hyps else "", goal[:240]))
    return "\n".join(rows) or "(empty)"


# ---------------------------------------------------------------- one unit


def unit_text(book_md: Path, unit_id: str) -> tuple[dict, str]:
    unit = next((u for u in read_partition(book_md)["units"] if u["id"] == unit_id), None)
    if unit is None:
        raise KeyError("no unit %s in the partition" % unit_id)
    book = book_lines(book_md)
    return unit, "\n".join(book[unit["start_line"] - 1:unit["end_line"]])


RETRIEVED = 30
_index = None


QUERY_MODEL = "local"
QUERY_BRIEF = """You help search Mathlib, the Lean 4 mathematics library, before a unit of a textbook is
formalized. Read the unit and write up to twelve short search queries for what its mathematics
will need, in Mathlib's own vocabulary: names of objects and the words Mathlib's lemma names are
built from (e.g. "Real.exp pos", "Finset.sum div", "Real.log le sub one", "softmax",
"Real.logb", "tendsto atTop"). Not the book's words for practice ("model", "network", "output").
Reply with one JSON object: {"queries": ["...", "..."]}"""

# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
QUERY_BRIEF_LOCAL = """You help search Mathlib, the Lean 4 mathematics library, before a unit of a textbook is
formalized. Read the unit and write up to twelve short search queries for what its mathematics
will need, in Mathlib's own vocabulary: names of objects and the words Mathlib's lemma names are
built from (e.g. "Real.exp pos", "Finset.sum div", "Real.log le sub one", "softmax",
"Real.logb", "tendsto atTop"). Not the book's words for practice ("model", "network", "output").
Reply with one JSON object: {"queries": ["...", "..."]}"""


def index():
    global _index
    import mathindex
    if _index is None:
        _index = mathindex.Index.load() or False
    return _index or None


def retrieved(text: str, k: int = RETRIEVED) -> tuple[list[dict], list[str]]:
    """The Mathlib declarations a unit is likely to need, and the queries that found them.

    The book's words are the wrong words to search Mathlib with: "model" or "output" mean other
    things there. So a small model first turns the unit into queries in Mathlib's vocabulary, and
    each is searched on its own. With no index yet, drafting goes on without retrieval."""
    ix = index()
    if not ix:
        return [], []
    r = claude_cli.complete(text[:12000], system=QUERY_BRIEF, system_local=QUERY_BRIEF_LOCAL, model=QUERY_MODEL, cwd=ROOT, timeout=600)
    try:
        queries = [str(q) for q in extract_json(r["text"]).get("queries", [])][:12]
    except (ValueError, AttributeError):
        queries = []
    return ix.search_many(queries, per=3, k=k) if queries else [], queries


_UNKNOWN = re.compile(r"[Uu]nknown (?:identifier|constant) [`'«]?([\w.'₀-₉]+)")


def with_suggestions(problems: list[str]) -> list[str]:
    """Lean's errors, each unknown name followed by the real Mathlib names closest to it:
    retrieval from feedback, which the papers find complements retrieval before drafting."""
    ix = index()
    if not ix:
        return problems
    out = []
    for p in problems:
        m = _UNKNOWN.search(p)
        near = ix.near(m[1]) if m else []
        out.append(p + ("\n  Mathlib names close to `%s`: %s" % (m[1], ", ".join("`%s`" % n for n in near)) if near else ""))
    return out


def message(unit: dict, text: str, slug: str, found: list[dict] | None = None) -> str:
    out = "## The library\n\n%s\n\n" % library_context(module_of(slug, unit["id"]))
    if found:
        import mathindex
        out += ("## Mathlib declarations that may help\n\nRetrieved by name, signature and docstring; "
                "use them where they fit, and prefer them to defining the same thing again.\n\n%s\n\n"
                % mathindex.render(found))
    return out + "## The unit: %s, %s\n\n%s" % (unit["id"], unit["title"], text)


def formalize_unit(book_md, unit_id: str, model: str = "local", rounds: int = ROUNDS,
                   log=print) -> dict:
    """Draft, check and repair one unit's Lean; write it when Lean accepts it."""
    book_md = Path(book_md)
    slug = book_slug(book_md)
    unit, text = unit_text(book_md, unit_id)
    found, queries = retrieved(text)
    base = message(unit, text, slug, found)
    name = "%s-%s" % (source_ident(slug), unit_ident(unit_id))
    cost = 0.0
    history: list[dict] = []
    lean = informal = None
    asked = base
    stage = "draft"

    for attempt in range(rounds + 2):
        log("%s: asking %s (%s)" % (unit_id, model, stage))
        reply = claude_cli.complete(asked, system=BRIEF, system_local=BRIEF_LOCAL, model=model, cwd=ROOT, timeout=1800)
        cost += reply.get("cost_usd") or 0
        got, got_informal = split_reply(reply["text"])
        if got is not None and not got.strip():
            # Nothing in the unit can be stated exactly: an honest answer, not a failure.
            log("%s: no mathematics to formalize" % unit_id)
            return {"unit": unit_id, "title": unit["title"], "empty": True, "model": model,
                    "cost_usd": cost, "rounds": attempt + 1, "declarations": [], "informal": got_informal}
        if got is None:
            problems = ["the reply has no ```lean block"]
        else:
            lean, informal = got, got_informal
            problems = lint(lean)
            decls, quote_problems = check_quotes(lean, text)
            problems += quote_problems
            if not problems:
                log("%s: Lean is checking the draft" % unit_id)
                source, offset = wrap(lean, slug, unit, model)
                problems = with_suggestions(lean_check(source, offset, name))
        history.append({"stage": stage, "problems": problems[:20]})
        log("%s: %s" % (unit_id, "accepted" if not problems else "%d problem(s)" % len(problems)))
        if not problems:
            break
        if attempt >= rounds + 1:
            raise AutoformalRefused(problems)
        # Attempt 0 drafts, 1..rounds repair, and one last chance may admit proofs, never statements.
        stage = "repair" if attempt + 1 <= rounds else "admit"
        last = ("Lean still rejects proofs. Replace every proof that does not check with "
                "`sorry`. Keep the statements, and fix any statement Lean rejects."
                if stage == "admit" else "Fix them and reply with both blocks again, the whole draft.")
        asked = "%s\n\n## Your previous draft\n\n```lean\n%s\n```\n\n## It was refused\n\n%s\n\n%s" % (
            base, lean or "(none)", "\n".join("- %s" % p for p in problems[:20]), last)

    source, _ = wrap(lean, slug, unit, model)
    mod = module_of(slug, unit_id)
    path = FORMAL / (mod.replace(".", "/") + ".lean")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(source, encoding="utf-8", newline="\n")
    decls, _ = check_quotes(lean, text)
    for x in informal or []:
        at = locate(text, x.get("quote") or "")
        x["placed"] = list(at) if at else None
    side = {
        "module": mod,
        "source": slug,
        "unit": unit_id,
        "title": unit["title"],
        "model": model,
        "made": date.today().isoformat(),
        "cost_usd": cost,
        "rounds": len(history),
        "history": history,
        "declarations": [{k: d[k] for k in ("kind", "name", "quote", "placed")} for d in decls],
        "informal": informal or [],
        "retrieved": [r["name"] for r in found],
        "queries": queries,
    }
    path.with_suffix(".json").write_text(json.dumps(side, indent=1, ensure_ascii=False), encoding="utf-8")
    write_index()
    return side


def write_index() -> Path:
    """`Formal/Auto.lean`, importing every drafted module, so the library holds them."""
    mods = sorted(".".join(p.relative_to(FORMAL).with_suffix("").parts) for p in AUTO.rglob("*.lean"))
    index = FORMAL / "Formal" / "Auto.lean"
    body = "-- Written by autoformal.py: every drafted module, so the library imports them.\n"
    body += "".join("import %s\n" % m for m in mods)
    index.write_text(body, encoding="utf-8", newline="\n")
    return index


def main() -> None:
    import argparse
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("book", help="a stitched book.md")
    ap.add_argument("--unit", required=True, help="one unit id, e.g. 008-01")
    ap.add_argument("--model", default="local")
    ap.add_argument("--rounds", type=int, default=ROUNDS, help="repair rounds before admitting proofs")
    ap.add_argument("--graph", action="store_true", help="rebuild the formal graph afterwards")
    ap.add_argument("--json", action="store_true", help="print the result as JSON")
    a = ap.parse_args()
    log = (lambda *_: None) if a.json else print
    try:
        side = formalize_unit(a.book, a.unit, a.model, a.rounds, log=log)
    except AutoformalRefused as e:
        out = {"error": "Lean did not accept a draft.", "problems": e.problems}
        print(json.dumps(out) if a.json else "\n".join(["refused:"] + e.problems))
        # A job's runner reads the exit code: a refused draft is a failed run.
        if not a.json:
            raise SystemExit(1)
        return
    if side.get("empty"):
        print(json.dumps(side) if a.json else "nothing to formalize: the unit states no mathematics exactly")
        return
    if a.graph:
        log("rebuilding the formal graph")
        g = formalgraph.run()
        side["graph"] = g.get("summary") or g.get("error")
    if a.json:
        print(json.dumps({k: side[k] for k in side if k != "history"}))
    else:
        print("kept %d declarations, %d informal, in %d round(s), $%.2f" % (
            len(side["declarations"]), len(side["informal"]), side["rounds"], side["cost_usd"]))


if __name__ == "__main__":
    main()
