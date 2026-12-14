"""Studying a repository as a tutorial of its core abstractions: a sandbox experiment.

    codestudy.py <frozen piece.json> --variant grounded|pocketflow [--model sonnet] [--out answer.json]

After PocketFlow-Tutorial-Codebase-Knowledge (Zachary Huang, MIT licence,
github.com/The-Pocket/PocketFlow-Tutorial-Codebase-Knowledge): a repository is taught as its 5 to 10
core abstractions, each an idea that may span files, in an order made for understanding, one
chapter each: a use case first, short code, a step-by-step walk through a call, analogies. Their
prompts are the starting point, ported to this repo's model layer (`claude_cli.complete`, with a
local twin) and asked for JSON rather than YAML.

Two variants, so they can be compared in the sandbox before anything reaches the app:

- `pocketflow`: their pipeline as they built it: abstractions, relationships between them as the
  model sees them, an order, chapters whose code may be "aggressively simplified".
- `grounded`: the same shape with this repo's rules. Every file is placed in an abstraction or
  skipped with a reason. Each relationship is checked against the dependency graph
  (`codegraph.py`): grounded when the graph finds an import or a call between the two abstractions'
  files, asserted when it does not. Chapters quote code exactly; a block not found in the repository
  is labelled as simplified, never passed off as the repository's.

Both draw their diagrams as the story stage's boxes-and-arrows JSON (a ```diagram block), which the
app renders; PocketFlow used Mermaid, which the app does not have. Nothing is written but the answer.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import claude_cli
from common import ROOT, extract_json, locate

VARIANTS = ("grounded", "pocketflow")
MAX_ABSTRACTIONS = 10
CODE_BLOCK = re.compile(r"```([\w+-]*)\n(.*?)```", re.S)

# ------------------------------------------------------------------ prompts

ABSTRACTIONS = {
    "pocketflow": """You read a codebase and find what a newcomer must understand to work in it.
Identify the top 5 to {n} core most important abstractions to help those new to the codebase.
For each: a concise name; a beginner-friendly description explaining what it is with a simple analogy,
in around 100 words; and the indices of the files it lives in (from the listing).
Reply with JSON only: {{"abstractions": [{{"name": "...", "description": "...", "files": [0, 3]}}]}}""",
    "grounded": """You read a codebase and find what a newcomer must understand to work in it.
Identify the top 5 to {n} core most important abstractions to help those new to the codebase: ideas,
not folders; one may span several files. For each: a concise name; a beginner-friendly description
explaining what it is with a simple analogy, in around 100 words; and the indices of the files it
lives in (from the listing).
Every file in the listing must be placed: in exactly one abstraction, or in "skipped" with a reason
(a test, generated code, configuration that teaches nothing).
Reply with JSON only: {{"abstractions": [{{"name": "...", "description": "...", "files": [0, 3]}}],
"skipped": [{{"file": 7, "why": "..."}}]}}""",
}

RELATIONSHIPS = {
    "pocketflow": """Given a codebase's core abstractions and their code, provide:
1. a summary of the project's main purpose and functionality, in a few beginner-friendly sentences;
2. the key interactions between the abstractions: for each, the source abstraction's index, the
   target's index, and a label of a few words ("Manages", "Uses", "Provides config"). Ideally a
   relationship is backed by one abstraction calling or passing parameters to another. Leave out
   unimportant ones. Every abstraction must be in at least one relationship.
Reply with JSON only: {"summary": "...", "relationships": [{"from": 0, "to": 1, "label": "..."}]}""",
    "grounded": """Given a codebase's core abstractions, their code, and THE GRAPH (the imports and calls
found between the abstractions' files by reading the code), provide:
1. a summary of the project's main purpose and functionality, in a few beginner-friendly sentences;
2. the key interactions between the abstractions: for each, the source abstraction's index, the
   target's index, and a label of a few words. Prefer interactions THE GRAPH shows; one it does not
   show may be named only when the code makes it plain, and will be marked as not found by the graph.
   Every abstraction must be in at least one relationship.
Reply with JSON only: {"summary": "...", "relationships": [{"from": 0, "to": 1, "label": "..."}]}""",
}

ORDER = """Given a codebase's core abstractions and how they relate, give the best order to explain
them to a newcomer: foundational or user-facing ones first (often the entry point), then what they
rely on, then lower-level details. Reply with JSON only: {"order": [2, 0, 1]} listing every index once."""

CHAPTER_COMMON = """Write a very beginner-friendly tutorial chapter, in Markdown, about one abstraction
of a codebase. You are given the whole tutorial's chapter list, the chapters before this one (in
brief), and the abstraction's own files.
- Start with a heading "# Chapter <n>: <name>".
- If there is a previous chapter, begin with a short transition from it.
- Begin with a high-level motivation: what problem this abstraction solves, starting from one
  central, concrete use case; the whole chapter should guide the reader to understand how to solve
  that use case. Keep it minimal and friendly to beginners.
- If the abstraction is complex, break it into key concepts and explain each, one at a time.
- Explain how to use it for the use case: example inputs and outputs.
- Walk through what happens step by step when it is called, first with little or no code. Draw that
  walk-through as a diagram: a fenced block marked ```diagram holding JSON
  {"nodes": [{"id": "a", "label": "..."}], "edges": [{"from": "a", "to": "b", "label": "..."}],
  "direction": "right" | "down"}, at most 6 boxes.
- Then go into the code of the implementation, with references to its files.
- Use analogies and examples throughout. Link to other chapters as [Chapter n: name](#) when you
  refer to them.
- End with a short conclusion and a transition to the next chapter, if there is one.
"""

CHAPTER_CODE = {
    "pocketflow": """- Each code block should be BELOW 10 lines. If longer code is needed, break it into
  smaller pieces and walk through them one by one. Aggressively simplify the code to make it
  minimal; use comments to skip unimportant implementation details. Each code block has a
  beginner-friendly explanation right after it.""",
    "grounded": """- Code shown must be the repository's own: copy each code block exactly, character for
  character, as contiguous lines of one of the given files, BELOW 10 lines, and put the file's path
  on the line before the block (`path/to/file.py`). To skip detail, show fewer lines rather than
  editing them; never rename, shorten or invent code. Each code block has a beginner-friendly
  explanation right after it.""",
}

# The local model's copies. They start the same and are tuned on their own: edit these, not the ones
# above, to change what a model on this machine is told.
ABSTRACTIONS_LOCAL = dict(ABSTRACTIONS)
RELATIONSHIPS_LOCAL = dict(RELATIONSHIPS)
ORDER_LOCAL = ORDER
CHAPTER_COMMON_LOCAL = CHAPTER_COMMON
CHAPTER_CODE_LOCAL = dict(CHAPTER_CODE)


# ------------------------------------------------------------------ checks, without a model


def listing(files: list[dict]) -> str:
    return "\n".join("%d # %s" % (i, f["path"]) for i, f in enumerate(files))


def context(files: list[dict], only: list[int] | None = None) -> str:
    keep = range(len(files)) if only is None else only
    return "\n\n".join("--- File Index %d: %s ---\n%s" % (i, files[i]["path"], files[i]["text"]) for i in keep)


def abstractions_of(raw: dict, files: list[dict], problems: list[str]) -> tuple[list[dict], list[dict]]:
    """Abstractions whose file indices are real (an unknown index is dropped and said), and the files
    skipped with a reason."""
    out = []
    for a in (raw.get("abstractions") or [])[:MAX_ABSTRACTIONS]:
        if not isinstance(a, dict) or not str(a.get("name", "")).strip():
            continue
        idx = []
        for x in a.get("files") or []:
            try:
                i = int(str(x).split("#")[0].strip())
            except ValueError:
                problems.append("%s: a file index that is not a number (%r)" % (a.get("name"), x))
                continue
            if 0 <= i < len(files):
                idx.append(i)
            else:
                problems.append("%s: file index %d is not in the repository" % (a.get("name"), i))
        out.append({"name": str(a["name"]).strip()[:120], "description": str(a.get("description", "")).strip()[:1200],
                    "files": sorted(set(idx))})
    skipped = []
    for s in raw.get("skipped") or []:
        try:
            i = int(str(s.get("file")).split("#")[0].strip())
        except (ValueError, AttributeError):
            continue
        if 0 <= i < len(files):
            skipped.append({"file": i, "why": str(s.get("why", "")).strip()[:200]})
    return out, skipped


def coverage(abstractions: list[dict], skipped: list[dict], n: int) -> dict:
    """How many files an abstraction holds or a reason skips, and how many are in more than one."""
    placed = [i for a in abstractions for i in a["files"]]
    seen = set(placed) | {s["file"] for s in skipped}
    return {"placed": len(set(placed)), "skipped": len({s["file"] for s in skipped}), "missing": n - len(seen),
            "twice": len(placed) - len(set(placed)), "share": len(seen) / n if n else 1.0}


def graph_links(abstractions: list[dict], files: list[dict], graph: dict) -> dict[tuple[int, int], list[str]]:
    """For each pair of abstractions, the graph's file links between their files, as evidence."""
    at = {f["path"]: i for i, f in enumerate(files)}
    owner: dict[int, set[int]] = {}
    for k, a in enumerate(abstractions):
        for i in a["files"]:
            owner.setdefault(i, set()).add(k)
    out: dict[tuple[int, int], list[str]] = {}
    for e in graph.get("file_edges") or []:
        a, b = at.get(e["from"]), at.get(e["to"])
        if a is None or b is None:
            continue
        for x in owner.get(a, ()):
            for y in owner.get(b, ()):
                if x != y:
                    why = "%s uses %s%s" % (e["from"], e["to"], " (%s)" % ", ".join(e.get("names") or [])[:80] if e.get("names") else "")
                    out.setdefault((x, y), []).append(why)
    return out


def relationships_of(raw: dict, abstractions: list[dict], links: dict, problems: list[str]) -> list[dict]:
    """Relationships between real abstractions, each grounded (the graph links their files, either
    way) or asserted, with the graph's evidence."""
    out = []
    for r in raw.get("relationships") or []:
        try:
            a, b = int(str(r.get("from")).split("#")[0]), int(str(r.get("to")).split("#")[0])
        except (ValueError, AttributeError):
            problems.append("a relationship whose ends are not indices: %r" % (r,))
            continue
        if not (0 <= a < len(abstractions) and 0 <= b < len(abstractions)) or a == b:
            problems.append("a relationship between abstractions that do not exist (%s, %s)" % (a, b))
            continue
        ev = links.get((a, b), []) + links.get((b, a), [])
        out.append({"from": a, "to": b, "label": str(r.get("label", "")).strip()[:60], "grounded": bool(ev), "evidence": ev[:3]})
    return out


def order_of(raw: dict, n: int, problems: list[str]) -> list[int]:
    """Every abstraction once: indices kept in the order given, duplicates and strangers dropped,
    any left out added at the end (and said)."""
    seen: list[int] = []
    for x in raw.get("order") or []:
        try:
            i = int(str(x).split("#")[0])
        except ValueError:
            continue
        if 0 <= i < n and i not in seen:
            seen.append(i)
    missing = [i for i in range(n) if i not in seen]
    if missing:
        problems.append("the order left out %d abstraction%s; put at the end" % (len(missing), "" if len(missing) == 1 else "s"))
    return seen + missing


def code_blocks(markdown: str) -> list[tuple[str, str]]:
    """A chapter's fenced blocks that are code: (language, text). Diagrams are not code."""
    return [(lang, body) for lang, body in CODE_BLOCK.findall(markdown) if lang != "diagram"]


def verbatim(markdown: str, files: list[dict]) -> tuple[int, int]:
    """How many of a chapter's code blocks are found in the repository as they are (whitespace
    flattened, as `common.locate` finds a quote), and how many there are."""
    blocks = [b for _, b in code_blocks(markdown) if b.strip()]
    found = sum(1 for b in blocks if any(locate(f["text"], b.strip()) for f in files))
    return found, len(blocks)


def mark_simplified(markdown: str, files: list[dict]) -> str:
    """Under a code block not found in the repository, a line saying so."""
    def note(m: re.Match) -> str:
        lang, body = m.group(1), m.group(2)
        if lang == "diagram" or not body.strip() or any(locate(f["text"], body.strip()) for f in files):
            return m.group(0)
        return m.group(0) + "\n\n> *Simplified: this code is not the repository's as written.*\n"
    return CODE_BLOCK.sub(note, markdown)


# ------------------------------------------------------------------ a run


def ask(message: str, system: str, system_local: str, model: str, spent: list[float]) -> dict:
    r = claude_cli.complete(message, system=system, system_local=system_local, model=model, cwd=ROOT, timeout=1200)
    spent.append(r.get("cost_usd") or 0)
    try:
        out = extract_json(r["text"])
        return out if isinstance(out, dict) else {}
    except ValueError:
        return {}


def run(piece: dict, variant: str = "grounded", model: str = "local", log=print) -> dict:
    if variant not in VARIANTS:
        raise SystemExit("no variant %s (there are %s)" % (variant, ", ".join(VARIANTS)))
    files, graph, name = piece["files"], piece.get("graph") or {}, piece.get("title", "the project")
    problems: list[str] = []
    spent: list[float] = []

    log("Finding the core abstractions")
    raw = ask("PROJECT: %s\n\nFILES:\n%s\n\nCODEBASE:\n%s" % (name, listing(files), context(files)),
              ABSTRACTIONS[variant].format(n=MAX_ABSTRACTIONS), ABSTRACTIONS_LOCAL[variant].format(n=MAX_ABSTRACTIONS), model, spent)
    abstractions, skipped = abstractions_of(raw, files, problems)
    if not abstractions:
        return {"variant": variant, "abstractions": [], "problems": problems + ["no abstractions could be read"], "cost_usd": sum(spent)}

    log("Relating %d abstractions" % len(abstractions))
    links = graph_links(abstractions, files, graph)
    absl = "\n".join("%d # %s: %s" % (k, a["name"], a["description"][:300]) for k, a in enumerate(abstractions))
    used = sorted({i for a in abstractions for i in a["files"]})
    msg = "PROJECT: %s\n\nABSTRACTIONS:\n%s\n\nCODE:\n%s" % (name, absl, context(files, used))
    if variant == "grounded":
        ev = "\n".join("%d -> %d: %s" % (a, b, "; ".join(w[:2])) for (a, b), w in sorted(links.items())) or "(none found)"
        msg += "\n\nTHE GRAPH:\n" + ev
    rel = ask(msg, RELATIONSHIPS[variant], RELATIONSHIPS_LOCAL[variant], model, spent)
    relationships = relationships_of(rel, abstractions, links, problems)

    log("Ordering the chapters")
    rels = "\n".join("%d -> %d: %s" % (r["from"], r["to"], r["label"]) for r in relationships)
    order = order_of(ask("ABSTRACTIONS:\n%s\n\nRELATIONSHIPS:\n%s" % (absl, rels), ORDER, ORDER_LOCAL, model, spent),
                     len(abstractions), problems)

    chapters = []
    toc = "\n".join("%d. %s" % (n + 1, abstractions[k]["name"]) for n, k in enumerate(order))
    for n, k in enumerate(order):
        a = abstractions[k]
        log("Writing chapter %d of %d: %s" % (n + 1, len(order), a["name"]))
        before = "\n".join("Chapter %d, %s: %s" % (m + 1, c["name"], c["markdown"].split("\n\n")[1][:300] if "\n\n" in c["markdown"] else "")
                           for m, c in enumerate(chapters)) or "(this is the first chapter)"
        r = claude_cli.complete(
            "PROJECT: %s\n\nTHE CHAPTERS:\n%s\n\nTHE CHAPTERS BEFORE THIS ONE, IN BRIEF:\n%s\n\nTHIS CHAPTER: %d, %s\n%s\n\nITS FILES:\n%s"
            % (name, toc, before, n + 1, a["name"], a["description"], context(files, a["files"] or used[:3])),
            system=CHAPTER_COMMON + CHAPTER_CODE[variant], system_local=CHAPTER_COMMON_LOCAL + CHAPTER_CODE_LOCAL[variant],
            model=model, cwd=ROOT, timeout=1200)
        spent.append(r.get("cost_usd") or 0)
        md = (r.get("text") or "").strip()
        found, blocks = verbatim(md, files)
        if variant == "grounded":
            md = mark_simplified(md, files)
        chapters.append({"abstraction": k, "name": a["name"], "markdown": md, "code_blocks": blocks, "verbatim": found})

    return {"variant": variant, "summary": str(rel.get("summary", "")).strip()[:2000], "abstractions": abstractions,
            "skipped": skipped, "coverage": coverage(abstractions, skipped, len(files)), "relationships": relationships,
            "order": order, "chapters": chapters, "problems": problems, "cost_usd": round(sum(spent), 4)}


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("piece", help="a frozen piece: {title, files: [{path, text}], graph}")
    ap.add_argument("--variant", default="grounded", choices=VARIANTS)
    ap.add_argument("--model", default="local")
    ap.add_argument("--out")
    a = ap.parse_args(argv)
    out = run(json.loads(Path(a.piece).read_text(encoding="utf-8")), a.variant, a.model, log=lambda s: print(s, flush=True))
    text = json.dumps(out, indent=1, ensure_ascii=False)
    Path(a.out).write_text(text, encoding="utf-8") if a.out else print(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
