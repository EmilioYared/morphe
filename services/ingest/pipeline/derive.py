"""The decision graph: what a codebase was built by, rather than what it is.

This is the codebase's answer to `conceptmap.py`, and it exists because a
repository cannot satisfy the thing a book's partition guarantees. A book
unit is an *interval* -- a contiguous run of lines, every line in exactly
one unit -- which is what makes "every boundary is one the author wrote"
mean something. A decision in a codebase is a *subgraph*: how state is
stored touches twelve files, how failures propagate touches eight of the
same twelve, and no ordering of the files makes either contiguous. There is
no cut that makes a repository into chapters without lying about it.

So the unit here is a **decision**: a mechanism a reader could have
invented from the problem, with the constraints that forced it. That shape
is not invented here either -- three systems arrived at it independently,
which is most of why it is worth trusting:

  * rederive poses constraints that each break a naive design until one
    mechanism is left;
  * LearnHarness stores "propositions and reasoning chains: individual
    claims and the premises that lead to them";
  * our own `globalmap.py` already stores a conclusion resting on premises
    *used together* as a chain rather than as separate edges.

Those are one object. The constraints are the premises, the mechanism is
the conclusion, and no single constraint forces it -- which is exactly the
chain rule `globalmap` states. The codebase intake had been treating a
repository as a book while the global map already believed understanding
was premises and conclusions.

**The save is the check**, as in `conceptmap.py`. A decision map is written
only if every commit it cites resolves, every file it names exists, its
presupposition graph has no cycle, and -- the one that matters most -- no
decision is named after something in the repository. A map that says the
decision is `schedule.py` has described the code and taught nothing; the
name has to be the one engineers outside the project would use, because
that is the name under which the idea transfers. A refusal is not a retry.
"""

from __future__ import annotations

import json
import re
import subprocess
from datetime import date
from pathlib import Path

import claude_cli
from common import LADDER, ROOT, STATE, extract_json, load_rungs

#: The layers a decision sits on, kept here since the vault and its ontology were retired.
LAYERS = [
 {
  "id": "instance",
  "rung": 3,
  "focus": "The Particular"
 },
 {
  "id": "model",
  "rung": 4,
  "focus": "The Representation"
 },
 {
  "id": "structure",
  "rung": 5,
  "focus": "The Pattern"
 },
 {
  "id": "meta",
  "rung": 7,
  "focus": "The Relationship"
 }
]


def load_layers() -> list[dict]:
    return LAYERS

#: How many decisions a repository is worth. rederive picks 5 to 10 by
#: hand; the ceiling here is looser because a monorepo genuinely holds
#: more, and the floor exists because a system with three decisions in it
#: has not been read, it has been skimmed.
FEW, MANY = 4, 18

#: Markers of a name taken from the code rather than from the field. A
#: path separator, a source extension, a call, or snake_case: a technique
#: that engineers share has none of these. Deliberately not camelCase --
#: `gRPC` is a real name and would trip it.
CODEISH = re.compile(
    r"[/\\]"
    r"|\.(py|ts|tsx|js|jsx|rs|go|java|rb|c|h|cpp|cs|kt|swift|php)\b"
    r"|\w\(\)"
    r"|[A-Za-z]_[A-Za-z]")


class DeriveRefused(Exception):
    """A decision map that failed its checks. `.map` holds the draft."""

    def __init__(self, doc: dict):
        self.map = doc
        super().__init__("; ".join(doc["problems"][:4]))


def brief() -> str:
    """The system prompt, built from the config rather than copied into it.

    Same rule as the map stage: a brief with the ontology pasted in is one
    that quietly stops matching the system it claims to describe.
    """
    layers = load_layers()
    rungs = load_rungs()
    out = [
        "You read a codebase and recover the decisions it was built by.",
        "",
        "A DECISION is a mechanism someone could have invented from the",
        "problem: how data moves, how state is kept, how failure is handled,",
        "why a part is separate and what crosses its boundary. It is not a",
        "description of what the code contains.",
        "",
        "## What is not a decision",
        "",
        "- Picking a language, framework or library for its known strengths.",
        "- Naming, formatting, configuration, directory layout.",
        "- Anything you could only state by reading the code -- if it cannot",
        "  be posed as a problem before the code exists, it is not one.",
        "",
        "## Name the mechanism, never the code",
        "",
        "The `name` is what an engineer who has never seen this repository",
        "would call the technique: `write-ahead log`, `middleware chain`,",
        "`content-addressed store`. Never a file, function, class or variable",
        "from the repository. A name carrying a path, a file extension, a",
        "call or snake_case is rejected -- it means the code was described",
        "instead of the idea, and an idea named after one repository cannot",
        "transfer to the next.",
        "",
        "## Constraints are the teaching",
        "",
        "Each decision carries the constraints that forced it, and each",
        "constraint names the naive design it BREAKS. Two or more: one",
        "constraint that forces a mechanism on its own is not a decision,",
        "it is a requirement. The constraints are premises that are only",
        "sufficient together, which is why they are stored with their",
        "conclusion rather than as separate facts.",
        "",
        "## Options are not optional",
        "",
        "Every decision names at least TWO approaches, including the one",
        "actually taken, each with its trade-off. A decision with no",
        "alternative is not a decision -- it is the only thing that could",
        "have happened, and there is nothing to derive. The alternatives are",
        "what make the problem posable: a learner is asked to choose, and",
        "cannot choose between one thing.",
        "",
        "## Order",
        "",
        "Order the decisions the way the system would be built from nothing.",
        "The first is the one the root problem forces before anything else.",
        "`presupposes` names the earlier decisions a decision stands on.",
        "",
        "## Evidence",
        "",
        "Cite the commits and files that show the decision was made. A commit",
        "whose message names a change -- replace, refactor, introduce, move,",
        "instead of -- is the strongest evidence there is, because a final",
        "tree records what was decided with the question deleted. Where there",
        "is no commit, cite files and say `code only`. Every sha and every",
        "path is checked against the repository; an invented one is refused.",
        "",
        "You are given the source of the load-bearing files. Use it. A",
        "mechanism must be one you can see in the code, not one the filename",
        "suggests -- a file called `maxflow.py` is evidence that somebody",
        "chose that name, and the decision is whatever the body of it does.",
        "Where the code you were given does not settle a decision, say so in",
        "`notes` and name the file you would have needed.",
        "",
        "## Layer and rung",
        "",
        "Each decision takes a layer and a rung from the vocabulary below.",
        "Most decisions are `structure`: a shape that survives stripping the",
        "domain words. A rung may never exceed its layer's ceiling.",
        "",
    ]
    for l in layers:
        out.append("- **%s** (rung ceiling %s) -- %s" % (l["id"], l.get("rung"), l.get("focus", "")))
    out += ["", "Rungs:"]
    for r in rungs:
        out.append("- %s: %s" % (r.get("id"), r.get("name", "")))
    out += [
        "",
        "## Answer",
        "",
        "JSON only:",
        '{"root_problem": "why this project exists, before any code",',
        ' "decisions": [{"id": "D1", "title": "...",',
        '   "problem": "what must work, in no solution terms",',
        '   "given": "what exists at this point",',
        '   "constraints": [{"constraint": "...", "breaks": "the naive design this rules out"}],',
        '   "decision": {"name": "the technique", "definition": "one line",',
        '                "in_this_code": "what this repository does with it"},',
        '   "options": [{"approach": "...", "tradeoff": "..."}],',
        '   "evidence": {"commits": ["sha"], "files": ["path"], "note": "code only"},',
        '   "presupposes": ["D1"], "layer": "structure", "rung": 4}],',
        ' "notes": "anything the evidence would not support"}',
    ]
    return "\n".join(out)


# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
def brief_local() -> str:
    """The system prompt, built from the config rather than copied into it.

    Same rule as the map stage: a brief with the ontology pasted in is one
    that quietly stops matching the system it claims to describe.
    """
    layers = load_layers()
    rungs = load_rungs()
    out = [
        "You read a codebase and recover the decisions it was built by.",
        "",
        "A DECISION is a mechanism someone could have invented from the",
        "problem: how data moves, how state is kept, how failure is handled,",
        "why a part is separate and what crosses its boundary. It is not a",
        "description of what the code contains.",
        "",
        "## What is not a decision",
        "",
        "- Picking a language, framework or library for its known strengths.",
        "- Naming, formatting, configuration, directory layout.",
        "- Anything you could only state by reading the code -- if it cannot",
        "  be posed as a problem before the code exists, it is not one.",
        "",
        "## Name the mechanism, never the code",
        "",
        "The `name` is what an engineer who has never seen this repository",
        "would call the technique: `write-ahead log`, `middleware chain`,",
        "`content-addressed store`. Never a file, function, class or variable",
        "from the repository. A name carrying a path, a file extension, a",
        "call or snake_case is rejected -- it means the code was described",
        "instead of the idea, and an idea named after one repository cannot",
        "transfer to the next.",
        "",
        "## Constraints are the teaching",
        "",
        "Each decision carries the constraints that forced it, and each",
        "constraint names the naive design it BREAKS. Two or more: one",
        "constraint that forces a mechanism on its own is not a decision,",
        "it is a requirement. The constraints are premises that are only",
        "sufficient together, which is why they are stored with their",
        "conclusion rather than as separate facts.",
        "",
        "## Options are not optional",
        "",
        "Every decision names at least TWO approaches, including the one",
        "actually taken, each with its trade-off. A decision with no",
        "alternative is not a decision -- it is the only thing that could",
        "have happened, and there is nothing to derive. The alternatives are",
        "what make the problem posable: a learner is asked to choose, and",
        "cannot choose between one thing.",
        "",
        "## Order",
        "",
        "Order the decisions the way the system would be built from nothing.",
        "The first is the one the root problem forces before anything else.",
        "`presupposes` names the earlier decisions a decision stands on.",
        "",
        "## Evidence",
        "",
        "Cite the commits and files that show the decision was made. A commit",
        "whose message names a change -- replace, refactor, introduce, move,",
        "instead of -- is the strongest evidence there is, because a final",
        "tree records what was decided with the question deleted. Where there",
        "is no commit, cite files and say `code only`. Every sha and every",
        "path is checked against the repository; an invented one is refused.",
        "",
        "You are given the source of the load-bearing files. Use it. A",
        "mechanism must be one you can see in the code, not one the filename",
        "suggests -- a file called `maxflow.py` is evidence that somebody",
        "chose that name, and the decision is whatever the body of it does.",
        "Where the code you were given does not settle a decision, say so in",
        "`notes` and name the file you would have needed.",
        "",
        "## Layer and rung",
        "",
        "Each decision takes a layer and a rung from the vocabulary below.",
        "Most decisions are `structure`: a shape that survives stripping the",
        "domain words. A rung may never exceed its layer's ceiling.",
        "",
    ]
    for l in layers:
        out.append("- **%s** (rung ceiling %s) -- %s" % (l["id"], l.get("rung"), l.get("focus", "")))
    out += ["", "Rungs:"]
    for r in rungs:
        out.append("- %s: %s" % (r.get("id"), r.get("name", "")))
    out += [
        "",
        "## Answer",
        "",
        "JSON only:",
        '{"root_problem": "why this project exists, before any code",',
        ' "decisions": [{"id": "D1", "title": "...",',
        '   "problem": "what must work, in no solution terms",',
        '   "given": "what exists at this point",',
        '   "constraints": [{"constraint": "...", "breaks": "the naive design this rules out"}],',
        '   "decision": {"name": "the technique", "definition": "one line",',
        '                "in_this_code": "what this repository does with it"},',
        '   "options": [{"approach": "...", "tradeoff": "..."}],',
        '   "evidence": {"commits": ["sha"], "files": ["path"], "note": "code only"},',
        '   "presupposes": ["D1"], "layer": "structure", "rung": 4}],',
        ' "notes": "anything the evidence would not support"}',
    ]
    return "\n".join(out)


#: How much source the derivation reads. Generous, because this is one
#: call for a whole repository rather than one per unit, and a decision
#: inferred from a filename is worth less than the call it saved.
#:
#: Set so a small repository is read **whole**: fly-in is 197 KB of source
#: across 48 files, and at 120 KB the derivation asked, by name, for four
#: files it had not been given -- including the one holding the
#: augmenting-path body it had just named a decision after. A repository
#: that fits should not be rationed. A large one still is: Understand-
#: Anything is 4.6 MB, so this reads the ranked 5% and the manifest says
#: which files it did not open.
CODE_BUDGET = 220_000
#: Documentation is read first and capped separately, so a long README
#: cannot crowd out the code it describes.
DOC_BUDGET = 24_000


def load_bearing(survey: dict, root: Path, budget: int = CODE_BUDGET) -> tuple[str, dict]:
    """The files a reader would open, with their source.

    The first derivation run read no code at all. It said so in its own
    notes -- "everything above comes from the module listing and the import
    graph you gave" -- and produced four decisions that were, on inspection,
    right. That is a worse outcome than being wrong: it means the stage was
    inferring mechanisms from filenames and getting away with it, and the
    next repository would be where it did not.

    Which files, and in this order, is rederive's reading advice followed
    literally: the documentation and the entry points, then outward along
    the imports -- *the files that import the most hold the main flow, and
    the most imported hold the shared state*. Orchestrators before core, so
    the flow is read before the pieces it leans on.

    What does not fit is **named rather than dropped**. A model that knows
    it saw nine of twenty files can say so; one handed a silent truncation
    will fill the gap with a guess.
    """
    picked: list[str] = []
    seen: set[str] = set()

    def take(paths, limit: int) -> None:
        for p in paths:
            if p and p not in seen and (root / p).is_file():
                seen.add(p)
                picked.append(p)
                if len(picked) >= limit:
                    return

    g = survey.get("imports") or {}
    docs = [d for d in (survey.get("docs") or []) if Path(d).suffix.lower() in {".md", ".rst", ".txt"}]
    take(sorted(docs, key=lambda d: (Path(d).name.lower() != "readme.md", d))[:6], 6)
    doc_count = len(picked)
    take(survey.get("entry_points") or [], doc_count + 6)
    take([o["path"] for o in g.get("orchestrators", [])], doc_count + 18)
    take([c["path"] for c in g.get("core", [])], doc_count + 34)

    # Then one hop outward along the imports, which is the half of
    # rederive's advice that degree alone does not implement: *follow the
    # import links outward*. Import degree is not importance. A file
    # holding the central algorithm is often imported by exactly one
    # orchestrator and imports almost nothing, so it is invisible to both
    # rankings above -- on the first run with code, `maxflow.py` was never
    # selected and the derivation said so itself, asking for the file that
    # holds "the FlowNetwork and augmenting-path body". It is one hop from
    # `flow_solver.py`, which was selected.
    edges = g.get("edges") or {}
    hop = [t for src in list(picked) for t in edges.get(src, []) if t not in seen]
    take(hop, doc_count + 60)

    # Tests last, and only on whatever room is left. `codebase.py` already
    # argues the order and the reason: they are *the evidence a claim about
    # behaviour is checked against, and they mean more once the claim
    # exists*. They are kept out of the import graph because a test names
    # everything it exercises and would rank as the system's core -- that
    # is a reason to exclude them from the ranking, not from the reading.
    # The first full-source run asked for exactly this, naming the
    # brute-force oracle it wanted to check the lower bound against.
    take((survey.get("tests") or {}).get("paths") or [], doc_count + 72)

    out: list[str] = []
    used = 0
    read: list[str] = []
    skipped: list[str] = []
    for i, rel in enumerate(picked):
        cap = DOC_BUDGET if i < doc_count else budget
        if used >= cap:
            skipped.append(rel)
            continue
        try:
            text = (root / rel).read_text(encoding="utf-8", errors="replace")
        except OSError:
            skipped.append(rel)
            continue
        room = cap - used
        clipped = len(text) > room
        if clipped:
            text = text[:room] + "\n... (file continues; cut to fit)\n"
        out.append("### %s\n```\n%s\n```" % (rel, text.rstrip()))
        used += len(text)
        read.append(rel)

    total_source = (survey.get("counts") or {}).get("code", 0)
    # Everything not read, not merely everything the budget cut. A file no
    # ranking ever reached is unseen in exactly the same way as one that
    # ran out of room, and lumping only the second into the manifest is
    # what made a derivation report "40 of 44 source files" and then say,
    # correctly, that it could not tell which four it had missed.
    import codebase
    every = {f["path"] for f in codebase.walk(root) if f["kind"] in {"code", "prose"}}
    unseen = sorted(set(skipped) | {p for p in every if p not in seen})
    return "\n\n".join(out), {
        "read": read,
        "skipped": skipped,
        "unseen": unseen,
        "chars": used,
        "of_source_files": total_source,
    }


def message(survey: dict, name: str, root: Path | None = None) -> tuple[str, dict]:
    """What the model reads: the shape, the graph, the history and the code."""
    g = survey.get("imports") or {}
    h = survey.get("history") or {}
    out = [
        "REPOSITORY: %s" % name,
        "stacks: %s" % (", ".join(survey.get("stacks") or []) or "not detected"),
        "entry points: %s" % (", ".join(survey.get("entry_points") or [])[:400] or "none named"),
        "",
        "## What everything leans on (most imported)",
    ]
    for c in g.get("core", [])[:12]:
        out.append("- %s (imported by %d, %d lines)" % (c["path"], c["imported_by"], c["lines"]))
    out += ["", "## What pulls it together (imports the most)"]
    for o in g.get("orchestrators", [])[:8]:
        out.append("- %s (imports %d, %d lines)" % (o["path"], o["imports"], o["lines"]))
    out += ["", "## Who imports whom"]
    for src, targets in list((g.get("edges") or {}).items())[:25]:
        out.append("- %s -> %s" % (src, ", ".join(targets[:6])))

    out += ["", "## Design documents", ", ".join(survey.get("docs") or [])[:600] or "none"]

    if h.get("read") and h.get("text"):
        out += ["", "## History", "", h["text"][:12000]]
    else:
        out += ["", "## History", "",
                "None available (%s). Derive from the code and its structure, "
                "and say in `notes` that no commit evidence was available."
                % (h.get("why") or ("not a git repository" if h.get("not_a_repo") else "unknown"))]

    manifest: dict = {"read": [], "skipped": [], "chars": 0, "of_source_files": 0}
    if root is not None:
        code, manifest = load_bearing(survey, root)
        if code:
            out += ["", "## The code", "",
                    "The documentation, the entry points, the orchestrators and the "
                    "shared core, in that order -- %d of %d source files. Read them. "
                    "Say in `notes` what you could not see."
                    % (len(manifest["read"]), manifest["of_source_files"] or len(manifest["read"])),
                    ""]
            if manifest["unseen"]:
                out += ["Not given to you, so say nothing about them: %s"
                        % ", ".join(manifest["unseen"][:30]), ""]
            out.append(code)
    return "\n".join(out), manifest


# ----------------------------------------------------------------- checking

def _shas(root: Path, shas: list[str]) -> list[str]:
    """The cited commits that do not resolve in this repository."""
    bad = []
    for sha in shas:
        sha = str(sha).strip()
        if not sha or sha.lower() in {"code only", "none", "n/a"}:
            continue
        if not re.fullmatch(r"[0-9a-fA-F]{6,40}", sha):
            bad.append(sha)
            continue
        r = subprocess.run(["git", "-C", str(root), "cat-file", "-t", sha],
                           capture_output=True, text=True)
        if r.returncode != 0 or r.stdout.strip() != "commit":
            bad.append(sha)
    return bad


def _cycle(decisions: list[dict]) -> list[str]:
    """Ids on a presupposition cycle, if there is one.

    A cycle means the order is not a construction order: each of them would
    have to exist before the other.
    """
    graph = {d["id"]: [p for p in (d.get("presupposes") or [])] for d in decisions}
    state: dict[str, int] = {}
    stack: list[str] = []

    def walk(n: str) -> list[str]:
        if state.get(n) == 1:
            return stack[stack.index(n):] + [n]
        if state.get(n) == 2:
            return []
        state[n] = 1
        stack.append(n)
        for m in graph.get(n, []):
            if m in graph:
                hit = walk(m)
                if hit:
                    return hit
        stack.pop()
        state[n] = 2
        return []

    for n in graph:
        hit = walk(n)
        if hit:
            return hit
    return []


def validate(doc: dict, root: Path, files: set, layers: list[dict]) -> list[str]:
    """Everything wrong with a decision map, named. Empty means it can be saved."""
    bad: list[str] = []
    by_id = {l["id"]: l for l in layers}
    stems = {Path(f).stem.lower() for f in files} | {Path(f).name.lower() for f in files}

    decisions = doc.get("decisions")
    if not isinstance(decisions, list) or not decisions:
        return ["no decisions"]
    if len(decisions) < FEW:
        bad.append("%d decisions is a skim, not a reading" % len(decisions))
    if len(decisions) > MANY:
        bad.append("%d decisions is a file listing, not a decision map" % len(decisions))
    if not str(doc.get("root_problem") or "").strip():
        bad.append("no root problem: the reason the project exists is the first thing to pose")

    seen: set[str] = set()
    for d in decisions:
        did = str(d.get("id") or "")
        if not did:
            bad.append("a decision with no id")
            continue
        if did in seen:
            bad.append("two decisions share the id %s" % did)
        seen.add(did)

        for field in ("problem", "given", "title"):
            if not str(d.get(field) or "").strip():
                bad.append("%s has no %s" % (did, field))

        cons = d.get("constraints") or []
        if len(cons) < 2:
            # The chain rule: premises that are only sufficient together.
            # One premise is an edge, and an edge is not a decision.
            bad.append("%s has %d constraint(s); a decision needs at least two"
                       % (did, len(cons)))
        for c in cons:
            if not str((c or {}).get("constraint") or "").strip():
                bad.append("%s: a constraint with no text" % did)
            elif not str((c or {}).get("breaks") or "").strip():
                bad.append("%s: constraint %r does not say what it breaks"
                           % (did, str(c.get("constraint"))[:40]))

        if len(d.get("options") or []) < 2:
            bad.append("%s offers no alternative, so nothing was decided" % did)

        dec = d.get("decision") or {}
        name = str(dec.get("name") or "").strip()
        if not name:
            bad.append("%s names no mechanism" % did)
        else:
            if CODEISH.search(name):
                bad.append("%s: %r is a name from the code, not the technique" % (did, name))
            # A name that is *exactly* a file's stem is that file. A domain
            # word appearing inside a longer name is not: fly-in holds
            # `network.py`, `state.py` and `parser.py`, and `network flow`,
            # `state machine` and `recursive descent parser` are the correct
            # names for precisely those mechanisms. Matching word by word
            # rejected all three, which is the opposite of the intent.
            elif name.strip().lower() in stems:
                bad.append("%s: %r is a file in this repository, not the name of the idea"
                           % (did, name))
        if not str(dec.get("definition") or "").strip():
            bad.append("%s: the mechanism has no definition" % did)

        ev = d.get("evidence") or {}
        for p in (ev.get("files") or []):
            if str(p).strip() and str(p).strip() not in files:
                bad.append("%s cites %s, which is not in the repository" % (did, p))
        ghosts = _shas(root, ev.get("commits") or [])
        if ghosts:
            bad.append("%s cites commit(s) that do not resolve: %s" % (did, ", ".join(ghosts[:3])))

        for p in (d.get("presupposes") or []):
            if p not in {str(x.get("id")) for x in decisions}:
                bad.append("%s presupposes %s, which is not a decision here" % (did, p))

        layer = d.get("layer")
        if layer not in by_id:
            bad.append("%s: %r is not a layer" % (did, layer))
        else:
            ceiling = by_id[layer].get("rung")
            rung = d.get("rung")
            if not isinstance(rung, int):
                bad.append("%s has no rung" % did)
            elif isinstance(ceiling, int) and rung > ceiling:
                bad.append("%s is rung %s at layer %s, whose ceiling is %s"
                           % (did, rung, layer, ceiling))

    loop = _cycle([d for d in decisions if d.get("id")])
    if loop:
        bad.append("presupposition cycle: %s" % " -> ".join(loop))
    return bad


# ------------------------------------------------------------------- stage

def derive(slug: str, model: str = "local", out_dir=None) -> dict:
    """Recover one repository's decisions, check them, and write them."""
    state = Path(out_dir) if out_dir else STATE / slug
    survey = json.loads((state / "survey.json").read_text(encoding="utf-8"))
    root = Path(survey["root"])
    name = survey.get("origin") or slug

    import codebase
    files = {f["path"] for f in codebase.walk(root)}
    layers = load_layers()

    text, manifest = message(survey, name, root)
    reply = claude_cli.complete(text, system=brief(), system_local=brief_local(), model=model, cwd=ROOT)
    doc = extract_json(reply["text"])
    problems = validate(doc, root, files, layers)

    out = {
        "slug": slug,
        "origin": name,
        "root": str(root),
        "commit": survey.get("commit"),
        "model": reply.get("model") or model,
        "derived": date.today().isoformat(),
        "cost_usd": reply.get("cost_usd"),
        "tokens": {"input": reply["input_tokens"], "cached": reply["cached_tokens"],
                   "output": reply["output_tokens"]},
        "history_read": bool((survey.get("history") or {}).get("read")),
        "code_read": manifest,
        "root_problem": str(doc.get("root_problem") or ""),
        "decisions": doc.get("decisions") or [],
        "notes": str(doc.get("notes") or ""),
        "problems": problems,
    }
    if problems:
        raise DeriveRefused(out)

    state.mkdir(parents=True, exist_ok=True)
    path = state / "decisions.json"
    path.write_text(json.dumps(out, indent=1, ensure_ascii=False),
                    encoding="utf-8", newline="")
    out["file"] = str(path)
    return out


def taught_sources(exclude: str = "") -> list[str]:
    """Sources with something on record as having been taught.

    The interim ledger, the same one the paper flow uses: a sitting file is
    written when a unit is taught, so its presence is the durable record
    this system already keeps. When `ConceptRecord` lands this should read
    that instead -- a sitting says a unit was opened and a record says what
    came of it -- but a sitting is evidence of teaching, which is what
    suppression needs, and none of it is inferred.
    """
    out = []
    for d in sorted(STATE.glob("*/sittings")):
        slug = d.parent.name
        if slug != exclude and any(d.glob("*.json")):
            out.append(slug)
    return out


def measure(slug: str, among: list[str] | None = None) -> dict:
    """Which of a repository's decisions the learner has already derived.

    LearnHarness's first step -- *find where understanding ends before
    teaching* -- applied to a decision graph. It asks one question: has
    this mechanism been met somewhere else?

    **Across repositories, not within one.** A repository's own decisions
    are distinct by construction, so matching inside it finds nothing worth
    finding. Between repositories they repeat constantly: an idempotency
    key is an idempotency key in any codebase, and deriving one twice is
    the codebase flow's version of the repetition the paper flow had to be
    taught out of. That is why the mechanism is what gets embedded and the
    title is not -- a title is about its own repository and matches nothing.

    Silent when there are no vectors, for the same reason the paper flow is:
    embedding happens in batches on a remote kernel, and nothing in
    teaching may wait on it. An empty result reads exactly as this did
    before any of it existed.
    """
    import embed

    path = STATE / slug / "decisions.json"
    if not path.exists():
        return {"slug": slug, "known": [], "new": [], "among": [], "why": "no decisions"}
    doc = json.loads(path.read_text(encoding="utf-8"))

    others = among if among is not None else taught_sources(exclude=slug)
    # A source that has been taught but never embedded contributes nothing
    # to the comparison, and naming it anyway claims a coverage that did
    # not happen -- the first run reported itself "measured against" a book
    # with no vectors at all.
    others = [s for s in others if embed.load(s, strict=False).get("vectors")]
    store = embed.load_many([slug, *others])
    mine = embed.load(slug, strict=False)
    if not mine.get("vectors"):
        return {"slug": slug, "known": [], "new": [d["id"] for d in doc.get("decisions", [])],
                "among": others, "why": "not embedded yet"}

    known, fresh = [], []
    for d in doc.get("decisions", []):
        vec = store["vectors"].get(embed.key(slug, "decisions", d["id"]))
        if not vec:
            fresh.append(d["id"])
            continue
        hit = embed.nearest(vec, store, exclude_source=slug,
                            kinds=("decision", "concept"))
        if hit:
            known.append({
                "id": d["id"],
                "mechanism": (d.get("decision") or {}).get("name", ""),
                "met_as": hit[0]["label"],
                "in": hit[0]["source"],
                "score": hit[0]["score"],
            })
        else:
            fresh.append(d["id"])
    return {"slug": slug, "known": known, "new": fresh, "among": others, "why": ""}


def main() -> None:
    import argparse

    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("slug", help="a source slug under packages/tutor/state/")
    ap.add_argument("--model", default="local")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--measure", action="store_true",
                    help="report which decisions are already met elsewhere, and derive nothing")
    a = ap.parse_args()

    if a.measure:
        m = measure(a.slug)
        if a.json:
            print(json.dumps(m, indent=1, ensure_ascii=False))
            return
        if m["why"]:
            print("%s: %s" % (a.slug, m["why"]))
            return
        print("%s measured against %s" % (a.slug, ", ".join(m["among"]) or "nothing taught yet"))
        for k in m["known"]:
            print("  met   %-4s %-42s <- %.2f %s (%s)"
                  % (k["id"], k["mechanism"][:42], k["score"], k["met_as"][:34], k["in"]))
        print("  %d already met, %d new" % (len(m["known"]), len(m["new"])))
        return

    try:
        out = derive(a.slug, a.model)
    except DeriveRefused as e:
        # The draft is kept. A refusal is a finding about the brief as often
        # as about the model -- the first run here failed every decision for
        # want of alternatives, which was a section the brief never wrote --
        # and that is unreadable if the only thing saved is the complaint.
        draft = STATE / a.slug / "decisions.refused.json"
        draft.parent.mkdir(parents=True, exist_ok=True)
        draft.write_text(json.dumps(e.map, indent=1, ensure_ascii=False),
                         encoding="utf-8", newline="")
        print("refused: the map was not written")
        for p in e.map["problems"]:
            print("  - %s" % p)
        print("  draft kept at %s" % draft)
        raise SystemExit(1)

    if a.json:
        print(json.dumps(out, indent=1, ensure_ascii=False))
        return
    print("%s  %d decisions  $%.4f" % (a.slug, len(out["decisions"]), out["cost_usd"] or 0))
    print("  root problem: %s" % out["root_problem"][:100])
    for d in out["decisions"]:
        print("  %-4s %-44s %s r%s" % (d["id"], d["title"][:44], d["layer"], d["rung"]))
        print("       %s" % d["decision"]["name"])


if __name__ == "__main__":
    main()
