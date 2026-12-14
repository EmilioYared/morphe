"""The pipeline as blocks: what each stage takes and gives, declared and checked.

    blocks.py list                               # the connectors and the blocks
    blocks.py sources                            # every source the blocks can run on
    blocks.py check <source> [--unit U] [--json] # which connectors exist and pass, unit by unit

A **connector** is a named artifact: where it lives for a source (and a unit), and a checker that
says what is wrong with it, in the terms its stage promises. Files stay where the stages write them,
so the app reads them unchanged. A **block** is a stage: the connectors it takes and gives, and the
implementations that can fill it (code, a local-model workflow, a Claude model, later an agent).
A replacement fits a block only when it takes and gives the same connectors.

This is step 1 of drafts/blocks/PLAN.md: declarations and checks only. Running flows, caching and
benchmarking them are later steps.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable

from common import ROOT, STATE, book_lines, book_slug, read_partition

LIBRARY = ROOT / "library"
FORMAL_TAUGHT = ROOT / "services" / "formal" / "Formal" / "Taught"
AGDA_TAUGHT = ROOT / "services" / "agda" / "Taught"
TAUGHT = ROOT / "knowledge" / "taught"
GRAPH = ROOT / "knowledge" / "graph"
DISCOVERIES = ROOT / "discoveries"


# ------------------------------------------------------------------ sources

@dataclass(frozen=True)
class Source:
    """A source as the pipeline knows it: its slug (`book_slug`, which every state path uses) and
    its stitched text."""
    slug: str
    book_md: Path


def sources() -> dict[str, Source]:
    """Every source with a stitched text: the library's (`<kind>/<name>/book.md` or
    `markdown/book.md`) and those registered under the tutor's state (a playlist, a codebase)."""
    found: list[Path] = []
    if LIBRARY.is_dir():
        for d in sorted(LIBRARY.glob("*/*")):
            if d.is_dir() and not d.name.startswith("_"):
                found += [p for p in (d / "book.md", d / "markdown" / "book.md") if p.is_file()][:1]
    if STATE.is_dir():
        for d in sorted(STATE.iterdir()):
            if d.is_dir() and (d / "book.md").is_file() and any((d / f).is_file() for f in ("playlist.json", "codebase.json", "lesson.json")):
                found.append(d / "book.md")
    out: dict[str, Source] = {}
    for p in found:
        try:
            slug = book_slug(p)
        except OSError:
            continue
        out.setdefault(slug, Source(slug, p))
    return out


def units(src: Source) -> list[dict]:
    """The units a sitting teaches: the partition's body, in order."""
    return [u for u in read_partition(src.book_md).get("units", []) if (u.get("role") or "body") == "body"]


def unit_text(src: Source, unit: dict) -> str:
    """A unit's text exactly as Segment reads it."""
    return "\n".join(book_lines(src.book_md)[unit["start_line"] - 1:unit["end_line"]])


# ------------------------------------------------------------------ connectors

def _json(p: Path) -> tuple[dict | None, list[str]]:
    try:
        d = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        return None, ["not readable JSON: %s" % e]
    return (d, []) if isinstance(d, dict) else (None, ["not a JSON object"])


def check_partition(paths: list[Path], src: Source, unit: dict | None) -> list[str]:
    try:
        part = read_partition(src.book_md)
    except (OSError, ValueError) as e:
        return [str(e)]
    us = part.get("units") or []
    if not us:
        return ["no units"]
    problems = []
    prev = 0
    for u in us:
        if not all(k in u for k in ("id", "start_line", "end_line")):
            problems.append("unit %s lacks id or lines" % u.get("id"))
        elif u["start_line"] <= prev or u["end_line"] < u["start_line"]:
            problems.append("unit %s overlaps or runs backwards" % u["id"])
        else:
            prev = u["end_line"]
    return problems


def check_segments(paths: list[Path], src: Source, unit: dict | None) -> list[str]:
    d, problems = _json(paths[0])
    if d is None:
        return problems
    segs = d.get("segments") or []
    if not segs:
        return ["no segments"]
    if unit is not None and d.get("text_sha256") != hashlib.sha256(unit_text(src, unit).encode("utf-8")).hexdigest():
        problems.append("stale: the unit's text changed since it was cut")
    want = 1
    for s in segs:
        if s.get("first_sentence") != want:
            problems.append("a gap or overlap before sentence %s" % s.get("first_sentence"))
            break
        want = (s.get("last_sentence") or 0) + 1
    if d.get("sentences") and want != d["sentences"] + 1:
        problems.append("the segments end at sentence %d of %d" % (want - 1, d["sentences"]))
    return problems


def check_ideas(paths: list[Path], src: Source, unit: dict | None) -> list[str]:
    d, problems = _json(paths[0])
    if d is None:
        return problems
    ideas, groups = d.get("ideas") or [], d.get("groups") or []
    if not ideas:
        return ["no ideas"]
    if not groups:
        problems.append("ideas not grouped into sittings")
    flat = [k for g in groups for k in g]
    if sorted(flat) != list(range(len(ideas))):
        problems.append("the sittings' groups do not hold every idea once")
    return problems


def check_story(paths: list[Path], src: Source, unit: dict | None) -> list[str]:
    d, problems = _json(paths[0])
    if d is None:
        return problems
    if not d.get("scenes"):
        problems.append("no scenes")
    if d.get("problems"):
        problems.append("%d problem(s) recorded" % len(d["problems"]))
    return problems


def check_sitting(paths: list[Path], src: Source, unit: dict | None) -> list[str]:
    problems = []
    for p in paths:
        d, pr = _json(p)
        if d is None:
            problems += ["%s: %s" % (p.name, x) for x in pr]
            continue
        if unit is not None and d.get("unit") != unit["id"]:
            problems.append("%s: is unit %s" % (p.name, d.get("unit")))
        if not isinstance(d.get("turns"), list) or not d["turns"]:
            problems.append("%s: no turns" % p.name)
    return problems


def check_taught(paths: list[Path], src: Source, unit: dict | None) -> list[str]:
    d, problems = _json(paths[0])
    if d is None:
        return problems
    sits = d.get("sittings")
    if not isinstance(sits, dict) or not sits:
        return ["no sittings recorded"]
    for seq, s in sits.items():
        for n in s.get("nodes") or []:
            if not n.get("title") or not (n.get("node") or n.get("id")):
                problems.append("sitting %s: a node without its id or title" % seq)
    return problems


def startable(slug: str, unit: str) -> list[dict]:
    """A unit's kept nodes a correspondence run can start from, as the app offers them
    (lib/discover.ts): their Lean checked or admitted."""
    p = TAUGHT / slug / ("%s.json" % unit)
    d, _ = _json(p) if p.is_file() else (None, [])
    out = []
    for seq, s in sorted(((d or {}).get("sittings") or {}).items(), key=lambda kv: int(kv[0]) if str(kv[0]).isdigit() else 0):
        for n in s.get("nodes") or []:
            c = n.get("check") or ({**n["lean"], "checker": "lean", "code": n["lean"].get("lean")} if isinstance(n.get("lean"), dict) else {})
            if c.get("checker") != "lean" or not c.get("code") or c.get("status") not in ("checked", "admitted"):
                continue
            nid = n.get("id") or n.get("node")
            out.append({"node": nid, "seq": seq, "title": n.get("title", ""), "lean": c["code"],
                        "from": "node:%s/%s/%s/%s" % (slug, unit, seq, nid)})
    return out


def run_from(slug: str, unit: str) -> set[str]:
    """The nodes (by their `from`) that a run was started from: its input written, finished or not."""
    out = set()
    if DISCOVERIES.is_dir():
        for p in DISCOVERIES.glob("*.input.json"):
            d, _ = _json(p)
            f = str((d or {}).get("from") or "")
            if f.startswith("node:%s/%s/" % (slug, unit)):
                out.add(f)
    return out


def check_discovery(paths: list[Path], src: Source, unit: dict | None) -> list[str]:
    problems = []
    if unit is not None:
        ran = {str((_json(p)[0] or {}).get("from") or "") for p in paths}
        missing = [n["node"] for n in startable(src.slug, unit["id"]) if n["from"] not in ran]
        if missing:
            problems.append("%d kept node(s) with checked Lean and no run: %s" % (len(missing), ", ".join(missing)))
    for p in paths:
        d, pr = _json(p)
        if d is None:
            problems += ["%s: %s" % (p.name, x) for x in pr]
        elif not isinstance(d.get("hypotheses"), list):
            problems.append("%s: no hypotheses" % p.name)
    return problems


def check_graph(paths: list[Path], src: Source | None, unit: dict | None) -> list[str]:
    d, problems = _json(paths[0])
    if d is None:
        return problems
    missing = [k for k in ("nodes", "edges", "ideas", "structures") if k not in d]
    if missing:
        return ["lacks %s" % ", ".join(missing)]
    # Stale when something it is built from changed since (as the Diagrams page says): a kept
    # record, a decision, a correspondence run.
    built = paths[0].stat().st_mtime
    inputs = list(TAUGHT.glob("*/*.json")) + [GRAPH / "identity.json", GRAPH / "compositions.json"]
    inputs += [q for q in DISCOVERIES.glob("*.json") if not q.name.endswith(".input.json")] if DISCOVERIES.is_dir() else []
    newer = [q for q in inputs if q.is_file() and q.stat().st_mtime > built]
    return ["stale: %d input(s) changed since it was built" % len(newer)] if newer else []


def _sittings(src: Source, u: str) -> list[Path]:
    d = STATE / src.slug / "sittings"
    first = d / ("%s.json" % u)
    more = sorted(d.glob("%s-*.json" % u), key=lambda p: int(p.stem.rsplit("-", 1)[1]) if p.stem.rsplit("-", 1)[1].isdigit() else 0)
    return ([first] if first.is_file() else []) + [p for p in more if p.stem.rsplit("-", 1)[1].isdigit()]


def _discoveries(src: Source, u: str) -> list[Path]:
    out = []
    if DISCOVERIES.is_dir():
        for p in sorted(DISCOVERIES.glob("*.json")):
            if p.name.endswith(".input.json") or ".explain-" in p.name:
                continue
            d, _ = _json(p)
            if d and str(d.get("from") or "").startswith("node:%s/%s/" % (src.slug, u)):
                out.append(p)
    return out


@dataclass(frozen=True)
class Connector:
    name: str
    about: str
    #: "source" (one for the whole source), "unit", or "global" (one for everything).
    scope: str
    #: Where it lives: the paths that make it up (empty: it does not exist yet).
    where: Callable[[Source, str | None], list[Path]]
    check: Callable[[list[Path], Source, dict | None], list[str]]


def _one(f: Callable[[Source, str | None], Path]) -> Callable[[Source, str | None], list[Path]]:
    return lambda s, u: [p for p in [f(s, u)] if p.is_file()]


CONNECTORS: dict[str, Connector] = {c.name: c for c in [
    Connector("partition", "the source cut into units: partition.json beside book.md", "source",
              _one(lambda s, u: s.book_md.parent / "partition.json"), check_partition),
    Connector("segments", "a unit cut where its explanation stops; joined, the unit exactly", "unit",
              _one(lambda s, u: STATE / s.slug / "segments" / ("%s.seg.json" % u)), check_segments),
    Connector("ideas", "a unit planned into its ideas, grouped into sittings", "unit",
              _one(lambda s, u: STATE / s.slug / "plans" / ("%s.json" % u)), check_ideas),
    Connector("story", "the unit's story: scenes, narrated and animated", "unit",
              _one(lambda s, u: STATE / s.slug / "story" / ("%s.json" % u)), check_story),
    Connector("sitting", "a unit's sittings with the tutor, each its turns", "unit",
              lambda s, u: _sittings(s, u), check_sitting),
    Connector("taught", "what the unit's sittings taught, kept as nodes, each checked", "unit",
              _one(lambda s, u: TAUGHT / s.slug / ("%s.json" % u)), check_taught),
    Connector("discovery", "correspondence runs started from the unit's kept nodes", "unit",
              lambda s, u: _discoveries(s, u), check_discovery),
    Connector("graph", "every kept node in one graph, and its index", "global",
              lambda s, u: [p for p in [GRAPH / "graph.json"] if p.is_file()], check_graph),
]}


# ------------------------------------------------------------------ blocks

#: How an implementation is run: its script's arguments for a source, a unit and the flow's
#: settings for the block (`model`, and what else the block reads), as the app's buttons pass them.
Argv = Callable[[Source, str, dict], list[str]]


def _model(settings: dict) -> list[str]:
    """`--model` only when the flow names one: otherwise the script's own default, as when the
    learner presses the button without choosing."""
    return ["--model", settings["model"]] if settings.get("model") else []


@dataclass(frozen=True)
class Impl:
    """One way to fill a block."""
    id: str
    #: "code", "workflow" (a versioned local-model workflow, measured in the Sandbox), "model" (a
    #: Claude model asked directly), or "agent" (a model with tools and a harness).
    kind: str
    about: str
    #: The Sandbox task that measures it, when there is one.
    measured_by: str | None = None
    #: How to run it on one unit; None when the runner cannot yet (`not_runnable` says why).
    argv: Argv | None = None
    not_runnable: str = ""
    #: What this way of filling the block cannot run without, and what it reads when there, when it
    #: differs from the block's own (2026-12-05: the one-shot tutor needs the partition only, the
    #: ideas tutor the plan of ideas, the segment tutors the segments). None: the block's.
    takes: tuple[str, ...] | None = None
    uses: tuple[str, ...] | None = None


@dataclass(frozen=True)
class Block:
    name: str
    about: str
    #: What it cannot run without.
    takes: tuple[str, ...]
    gives: tuple[str, ...]
    script: str
    impls: tuple[Impl, ...] = field(default_factory=tuple)
    #: What it reads when it is there (a story, a plan of ideas), and runs without.
    uses: tuple[str, ...] = ()
    #: "unit", or "global": run once for everything (the graph).
    scope: str = "unit"
    #: Whether its output may be remembered and restored (flow.py's cache): what it gives, and the
    #: files it writes beside them (`also`), so a restore brings back all of it.
    cache: bool = True
    #: The files it writes beside its connectors, for a source and unit: a story's media, a kept
    #: node's Lean and Agda, the graph's index. Remembered and restored with them.
    also: Callable[["Source | None", "str | None"], list[Path]] | None = None


BLOCKS: list[Block] = [
    Block("segment", "cut a unit where its explanation stops", ("partition",), ("segments",), "teachable.py", (
        Impl("segment@active", "workflow", "the local model through workflows/segment.py, the version active.json names", "segment",
             argv=lambda s, u, x: [str(s.book_md), "--unit", u, *_model(x), "--json"]),
        Impl("claude", "model", "a Claude model asked directly (the flow names it: haiku, sonnet...)", "segment",
             argv=lambda s, u, x: [str(s.book_md), "--unit", u, *_model(x), "--json"]),
    )),
    Block("ideas", "plan a unit into its ideas ahead of a sitting", ("partition",), ("ideas",), "planideas.py", (
        Impl("unit@v3", "workflow", "unit@v3's steps: plan, check, repair twice, settle, group", "unit",
             argv=lambda s, u, x: [str(s.book_md), "--unit", u, *_model(x)]),
    )),
    Block("story", "tell a unit as a story before the tutor", ("partition",), ("story",), "story.py", (
        Impl("video", "model", "story first, then Manim: a spine, the script in order, an editor, voiced scenes and a narrated map (the app's default)",
             argv=lambda s, u, x: [str(s.book_md), "--unit", u, *_model(x), "--mode", "video"]),
        Impl("crux", "model", "the whole unit crux first, from its plan of ideas (made when there is none), every idea given a scene, in Manim and voiced",
             argv=lambda s, u, x: [str(s.book_md), "--unit", u, *_model(x), "--mode", "crux"], uses=("ideas",)),
        Impl("manim-voice", "model", "the earlier beats, animated in Manim and narrated by Kokoro",
             argv=lambda s, u, x: [str(s.book_md), "--unit", u, *_model(x), "--mode", "manim"]),
        Impl("scenes", "model", "the earlier scenes the app draws, unchecked (the app's other style)",
             argv=lambda s, u, x: [str(s.book_md), "--unit", u, *_model(x), "--mode", "scenes"]),
    ), also=lambda s, u: story_media(s, u)),
    # Which tutor teaches is the flow's choice (2026-12-05), each with what it needs: the source room
    # opens the Tutor tab when the chosen one's inputs exist, and its Start runs it.
    Block("tutor", "teach a unit: the sitting's opening turn (the learner drives the rest)", ("segments",), ("sitting",), "sitting.py", (
        Impl("classroom", "workflow", "the unit as a classroom: slides narrated as their parts are revealed and lit, quizzes between "
             "ideas, taught the model's own way and checked to cover every sentence (unit@v5, after OpenMAIC)", "unit",
             argv=lambda s, u, x: [str(s.book_md), "--unit", u, "--start", "--way", "classroom", *_model(x), "--json"],
             takes=("partition",)),
        Impl("one-shot", "workflow", "the whole unit in one reply, crux first, cut into turns; one coverage check (unit@v4)", "unit",
             argv=lambda s, u, x: [str(s.book_md), "--unit", u, "--start", "--way", "whole", *_model(x), "--json"],
             takes=("partition",), uses=("story",)),
        Impl("ideas", "workflow", "the unit's plan of ideas, an idea a turn, each checked against its sentences (unit@v3)", "unit",
             argv=lambda s, u, x: [str(s.book_md), "--unit", u, "--start", "--way", "ideas", *_model(x), "--json"],
             takes=("ideas",), uses=("story",)),
        Impl("crux", "workflow", "crux first over the unit's segments, a layer a turn (tutor.crux in workflows/active.json)", "tutor",
             argv=lambda s, u, x: [str(s.book_md), "--unit", u, "--start", "--way", "crux", *_model(x),
                                   *(["--knob", "questions=%s" % x["questions"]] if x.get("questions") else []), "--json"],
             takes=("segments",), uses=("story",)),
        Impl("tutor@active", "workflow", "the opening through workflows/tutor.py, the version active.json names, segment by segment", "tutor",
             argv=lambda s, u, x: [str(s.book_md), "--unit", u, "--start", *_model(x),
                                   *(["--teach", x["teach"]] if x.get("teach") else []), "--json"]),
    ), uses=("ideas", "story")),
    Block("keep", "keep what a sitting taught as checked nodes", ("sitting", "partition"), ("taught",), "taught.py", (
        Impl("form@active", "workflow", "the form step through workflows/form.py; Lean or Agda checks", "form",
             argv=lambda s, u, x: [str(s.book_md), "--unit", u,
                                   *(["--whole-unit"] if x.get("whole") else ["--seq", str(x.get("seq", 1))]), *_model(x),
                                   *(["--lean-model", x["model"]] if x.get("model") else [])]),
    ), also=lambda s, u: kept_proofs(s, u)),
    Block("correspond", "find what a kept node also is", ("taught",), ("discovery",), "correspond.py", (
        Impl("discover", "model", "hypotheses from each kept node's Lean, decided by Lean with Mathlib, a node at a time", "discover",
             argv=lambda s, u, x: [str(s.book_md), "--unit", u, *_model(x)]),
    ), cache=False),
    Block("graph", "build one graph of everything kept", ("taught",), ("graph",), "graph.py", (
        Impl("build", "code", "graph.py build: ideas, needs, structures, compositions, correspondences, the index",
             argv=lambda s, u, x: ["build", "--json"]),
    ), uses=("discovery",), scope="global", also=lambda s, u: graph_index(s, u)),
]


def _ident(slug: str) -> str:
    import autoformal
    return autoformal.source_ident(slug)


def story_media(s: "Source | None", u: str | None) -> list[Path]:
    d = STATE / s.slug / "story" / "media" / u if s and u else None
    return sorted(p for p in d.rglob("*") if p.is_file()) if d and d.is_dir() else []


def kept_proofs(s: "Source | None", u: str | None) -> list[Path]:
    """A unit's kept nodes' Lean and Agda, each named after its unit (taught.py's names)."""
    if not s or not u:
        return []
    ident = _ident(s.slug)
    lean = FORMAL_TAUGHT / ident
    agda = AGDA_TAUGHT / ident
    out = list(lean.glob("U%s_S*_N*.lean" % re.sub(r"\W", "_", u))) if lean.is_dir() else []
    out += list(agda.glob("U%s-S*-N*.agda" % u)) if agda.is_dir() else []
    return sorted(out)


def graph_index(s: "Source | None", u: str | None) -> list[Path]:
    return [p for p in [GRAPH / "graph.db"] if p.is_file()]


def block(name: str) -> Block:
    b = next((b for b in BLOCKS if b.name == name), None)
    if b is None:
        raise KeyError("no block %s; the blocks are %s" % (name, ", ".join(b.name for b in BLOCKS)))
    return b


def impl(b: Block, impl_id: str) -> Impl:
    i = next((i for i in b.impls if i.id == impl_id), None)
    if i is None:
        raise KeyError("block %s has no implementation %s; it has %s" % (b.name, impl_id, ", ".join(i.id for i in b.impls)))
    return i


def takes(b: Block, i: Impl) -> tuple[str, ...]:
    """What a block filled this way cannot run without: the implementation's own, else the block's."""
    return i.takes if i.takes is not None else b.takes


def uses(b: Block, i: Impl) -> tuple[str, ...]:
    """What a block filled this way reads when it is there: the implementation's own, else the block's."""
    return i.uses if i.uses is not None else b.uses


#: Connectors no block gives: what the source's intake (Convert, Clean, Partition) writes.
def intake() -> set[str]:
    given = {c for b in BLOCKS for c in b.gives}
    return {c for c in CONNECTORS if c not in given}


def check_unit(src: Source, unit: dict | None, names: list[str]) -> dict[str, dict]:
    """Each named connector for one unit (or the source): whether it exists, and its problems."""
    out = {}
    for n in names:
        c = CONNECTORS[n]
        paths = c.where(src, unit["id"] if unit else None)
        out[n] = {"exists": bool(paths), "paths": [p.relative_to(ROOT).as_posix() if p.is_relative_to(ROOT) else str(p) for p in paths],
                  "problems": c.check(paths, src, unit) if paths else []}
    return out


def check_source(src: Source, only_unit: str | None = None) -> dict:
    """The whole source: its partition, then every body unit's connectors."""
    report = {"source": src.slug, "book_md": str(src.book_md), "partition": check_unit(src, None, ["partition"])["partition"], "units": []}
    if not report["partition"]["exists"] or report["partition"]["problems"]:
        return report
    per_unit = [n for n, c in CONNECTORS.items() if c.scope == "unit"]
    for u in units(src):
        if only_unit and u["id"] != only_unit:
            continue
        report["units"].append({"unit": u["id"], "title": u.get("title", ""), "connectors": check_unit(src, u, per_unit)})
    return report


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list")
    sub.add_parser("sources")
    c = sub.add_parser("check")
    c.add_argument("source")
    c.add_argument("--unit")
    c.add_argument("--json", action="store_true")
    a = ap.parse_args()
    if a.cmd == "list":
        for c_ in CONNECTORS.values():
            print("connector %-10s %-7s %s" % (c_.name, c_.scope, c_.about))
        for b in BLOCKS:
            print("block %-11s %s%s -> %s  (%s; %s)" % (b.name, "+".join(b.takes), (" (uses %s)" % "+".join(b.uses)) if b.uses else "",
                                                     "+".join(b.gives), b.script, ", ".join(i.id for i in b.impls)))
        return
    if a.cmd == "sources":
        for s in sources().values():
            print("%-45s %s" % (s.slug, s.book_md))
        return
    srcs = sources()
    if a.source not in srcs:
        raise SystemExit("no source %s; `blocks.py sources` lists them" % a.source)
    r = check_source(srcs[a.source], a.unit)
    if a.json:
        print(json.dumps(r, ensure_ascii=False))
        return
    p = r["partition"]
    print("%s  partition: %s" % (r["source"], "missing" if not p["exists"] else ("ok" if not p["problems"] else "; ".join(p["problems"]))))
    for u in r["units"]:
        cells = []
        for n, v in u["connectors"].items():
            cells.append("%s %s" % (n, "-" if not v["exists"] else ("ok" if not v["problems"] else "BAD")))
        print("  %s  %s" % (u["unit"], "  ".join(cells)))
        for n, v in u["connectors"].items():
            for pr in v["problems"]:
                print("        %s: %s" % (n, pr))


if __name__ == "__main__":
    main()
