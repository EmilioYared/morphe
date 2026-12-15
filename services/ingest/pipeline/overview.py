"""The big picture of a source, before its details: every unit's crux, then a map of how they connect.

    python pipeline/overview.py <book.md> [--model sonnet] [--root 001-01] [--parallel 4]

Level 1 of three zoom levels (the map, each part in context, the unit's own tutor):

1. **Cruxes.** Each body unit is read whole and asked for its crux: the one idea the rest of it rests on,
   a sentence of the unit that carries it (looked for in the unit; one that is not there is asked for
   again), its key ideas and its kind (core, support, or reference material such as a bibliography).
2. **The map.** One call reads the cruxes, with the root unit (an offer, a syllabus, an introduction)
   given whole. It answers with the root's anchors (the questions the source is about, each quoted
   from the root), the big ideas (each naming the units it comes from), the labelled links between
   ideas and anchors, and an order to teach them in. Code checks it: every unit is in an idea, every
   link joins two things that exist, every anchor's quote is in the root. What fails goes back once,
   with the reasons.
3. **The big picture**, a document written from the map alone. Each idea is stated with its sources'
   own sentences and what it connects to. It is meant to be taught as one classroom, so the existing
   classroom (and its coverage check) gives a whole-source tour.

Everything goes to `state/<source>/overview/`: `cruxes.json`, `map.json`, `OVERVIEW.md` (for reading,
with a diagram) and `big-picture.md`.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import claude_cli  # noqa: E402
from common import STATE, book_lines, book_slug, extract_json, locate, read_partition  # noqa: E402

CRUX = """You read one unit of a source and find its crux: the single idea the rest of the unit rests on.

Reply with JSON only:
{"crux": "the idea, in one or two plain sentences of your own",
 "quote": "one sentence copied exactly from the unit that carries the crux",
 "ideas": ["the unit's 3 to 5 key ideas, each a short phrase"],
 "terms": ["the technical terms a reader must know, at most 6"],
 "kind": "core | support | reference"}

"kind" is "reference" when the unit is mostly a bibliography, an appendix of examples or raw tables; "support" when
it serves another unit's argument (a setup, a related-work survey); "core" otherwise. The quote must be copied
character for character from the unit, not paraphrased. Write the crux, ideas and terms in English whatever the
unit's language; the quote stays in the unit's own language."""
# The local model's copy; this stage runs on Claude for now, the twin is kept in step.
CRUX_LOCAL = CRUX

MAP = """You are given the cruxes of every unit of a source, and the source's root unit in full (for example a research
internship offer). Draw the map of the source: what its big ideas are and how they connect, anchored on what the
root asks.

Reply with JSON only:
{"anchors": [{"id": "A1", "label": "a question or goal the root states, in a short phrase",
              "quote": "a sentence copied exactly from the root that states it"}],
 "ideas": [{"id": "I1", "label": "a big idea, in a short phrase",
            "summary": "two or three plain sentences: what the idea is and why it matters here",
            "units": ["the ids of the units it comes from"]}],
 "links": [{"from": "I1", "to": "A1", "relation": "answers | builds on | measures | tool for | contrasts with | example of | motivates",
            "why": "one sentence saying how"}],
 "order": ["the ids of the ideas, in the order to teach them so each builds on what came before"]}

Rules: 3 to 6 anchors. 6 to 12 ideas. Every unit id appears in at least one idea (a reference unit may join the idea
it supports). Links join ids that exist; prefer links that say why a part of the source is there for the root.
Anchor quotes are copied character for character from the root."""
MAP_LOCAL = MAP

MODEL = "sonnet"


def units_of(book_md: Path) -> tuple[dict, list[dict]]:
    part = read_partition(book_md)
    lines = book_lines(book_md)
    out = []
    for u in part["units"]:
        if u.get("role", "body") != "body":
            continue
        text = "\n".join(lines[u["start_line"] - 1:u["end_line"]])
        out.append({"id": u["id"], "title": u.get("title") or "", "chapter": u.get("chapterTitle") or u.get("chapter_title") or "",
                    "words": u.get("words") or len(text.split()), "text": text})
    return part, out


def crux_of(unit: dict, source: str, model: str) -> dict:
    msg = "SOURCE: %s\nUNIT %s: %s\n\nTHE UNIT:\n%s" % (source, unit["id"], unit["title"], unit["text"])
    got: dict = {}
    for attempt in range(2):
        r = claude_cli.complete(msg, system=CRUX, model=model, system_local=CRUX_LOCAL)
        try:
            got = extract_json(r["text"])
        except Exception:
            got = {}
        if got.get("quote") and locate(unit["text"], got["quote"]):
            got["quote_found"] = True
            break
        msg += ("\n\nYOUR LAST QUOTE WAS NOT FOUND IN THE UNIT. Copy one sentence of the unit exactly, "
                "character for character.")
    got.setdefault("quote_found", False)
    return {"id": unit["id"], "title": unit["title"], "words": unit["words"], **{k: got.get(k) for k in
            ("crux", "quote", "ideas", "terms", "kind", "quote_found")}}


def check_map(m: dict, cruxes: list[dict], root_text: str) -> list[str]:
    """What is wrong with a map, in sentences a model can act on; nothing when it holds."""
    bad: list[str] = []
    unit_ids = {c["id"] for c in cruxes}
    anchors = {a.get("id") for a in m.get("anchors") or []}
    ideas = {i.get("id") for i in m.get("ideas") or []}
    if not 3 <= len(anchors) <= 6:
        bad.append("give 3 to 6 anchors (got %d)" % len(anchors))
    if not 6 <= len(ideas) <= 12:
        bad.append("give 6 to 12 ideas (got %d)" % len(ideas))
    covered = {u for i in m.get("ideas") or [] for u in i.get("units") or []}
    unknown = covered - unit_ids
    if unknown:
        bad.append("these unit ids do not exist: %s" % ", ".join(sorted(unknown)))
    missing = unit_ids - covered
    if missing:
        bad.append("these units are in no idea: %s" % ", ".join(sorted(missing)))
    for a in m.get("anchors") or []:
        if not (a.get("quote") and locate(root_text, a["quote"])):
            bad.append("anchor %s's quote is not in the root, copy a sentence exactly" % a.get("id"))
    for k, ln in enumerate(m.get("links") or []):
        for end in ("from", "to"):
            if ln.get(end) not in anchors | ideas:
                bad.append("link %d's %s (%s) is not an anchor or idea id" % (k + 1, end, ln.get(end)))
    order = m.get("order") or []
    if set(order) != ideas:
        bad.append("order must list every idea id exactly once")
    return bad


def draw_map(cruxes: list[dict], root: dict, source: str, model: str) -> tuple[dict, list[str]]:
    listed = "\n\n".join("UNIT %s (%s, %s, %d words): %s\n  key ideas: %s" % (
        c["id"], c["title"], c.get("kind") or "?", c["words"], c.get("crux") or "", "; ".join(c.get("ideas") or []))
        for c in cruxes)
    msg = "SOURCE: %s\n\nTHE ROOT UNIT (%s) IN FULL:\n%s\n\nTHE CRUXES OF EVERY UNIT:\n%s" % (
        source, root["id"], root["text"], listed)
    m: dict = {}
    problems: list[str] = []
    for attempt in range(2):
        r = claude_cli.complete(msg, system=MAP, model=model, system_local=MAP_LOCAL)
        try:
            m = extract_json(r["text"])
        except Exception:
            m = {}
        problems = check_map(m, cruxes, root["text"])
        if not problems:
            break
        msg += "\n\nYOUR LAST MAP HAD THESE PROBLEMS; FIX THEM AND REPLY WITH THE WHOLE MAP AGAIN:\n- " + "\n- ".join(problems)
    return m, problems


def _mermaid_id(x: str) -> str:
    return re.sub(r"\W", "_", x)


def overview_md(m: dict, cruxes: list[dict], source: str, problems: list[str]) -> str:
    """The map for reading: a diagram, the anchors, the ideas with their units, the links."""
    by_unit = {c["id"]: c for c in cruxes}
    label = {a["id"]: a["label"] for a in m.get("anchors") or []} | {i["id"]: i["label"] for i in m.get("ideas") or []}
    out = ["# %s: the big picture" % source, "",
           "*Made by `overview.py` on %s. Each unit's crux and quote are the model's, the quote found in the unit.*"
           % datetime.now(timezone.utc).strftime("%Y-%m-%d"), ""]
    if problems:
        out += ["> The map still had problems after one repair: " + "; ".join(problems), ""]
    out += ["```mermaid", "flowchart LR"]
    for a in m.get("anchors") or []:
        out.append('  %s(["%s"])' % (_mermaid_id(a["id"]), a["label"].replace('"', "'")))
    for i in m.get("ideas") or []:
        out.append('  %s["%s"]' % (_mermaid_id(i["id"]), i["label"].replace('"', "'")))
    for ln in m.get("links") or []:
        out.append('  %s -- "%s" --> %s' % (_mermaid_id(ln["from"]), ln.get("relation", ""), _mermaid_id(ln["to"])))
    out += ["```", "", "## What the source asks (anchors)", ""]
    for a in m.get("anchors") or []:
        out.append("- **%s %s.** *“%s”*" % (a["id"], a["label"], a.get("quote", "")))
    out += ["", "## The big ideas, in teaching order", ""]
    ideas = {i["id"]: i for i in m.get("ideas") or []}
    for n, iid in enumerate(m.get("order") or list(ideas), 1):
        i = ideas.get(iid)
        if not i:
            continue
        out += ["### %d. %s (%s)" % (n, i["label"], i["id"]), "", i.get("summary", ""), ""]
        for u in i.get("units") or []:
            c = by_unit.get(u, {})
            out.append("- **%s** %s: %s" % (u, c.get("title", ""), c.get("crux", "")))
        links = [ln for ln in m.get("links") or [] if ln["from"] == iid or ln["to"] == iid]
        if links:
            out.append("")
            for ln in links:
                out.append("  - %s **%s** %s: %s" % (label.get(ln["from"], ln["from"]), ln.get("relation", ""),
                                                      label.get(ln["to"], ln["to"]), ln.get("why", "")))
        out.append("")
    out += ["## Every unit's crux", "", "| Unit | Kind | Crux | Quote found |", "|---|---|---|---|"]
    for c in cruxes:
        out.append("| %s %s | %s | %s | %s |" % (c["id"], c["title"].replace("|", "/"), c.get("kind") or "",
                                                  (c.get("crux") or "").replace("|", "/"), "yes" if c.get("quote_found") else "no"))
    return "\n".join(out) + "\n"


def big_picture(m: dict, cruxes: list[dict], source: str) -> str:
    """The document a whole-source classroom teaches: written from the map alone, each idea with its
    sources' own sentences and what it connects to."""
    by_unit = {c["id"]: c for c in cruxes}
    label = {a["id"]: a["label"] for a in m.get("anchors") or []} | {i["id"]: i["label"] for i in m.get("ideas") or []}
    ideas = {i["id"]: i for i in m.get("ideas") or []}
    out = ["# The big picture: %s" % source, "",
           "This is the whole source at a glance: what it asks, its big ideas in the order they build on each other, "
           "and how they connect. Each part of the source is taught in detail on its own later.", "",
           "## What it asks", ""]
    for a in m.get("anchors") or []:
        out.append("**%s.** The source states it this way: “%s”" % (a["label"][0].upper() + a["label"][1:], a.get("quote", "")))
        out.append("")
    for iid in m.get("order") or list(ideas):
        i = ideas.get(iid)
        if not i:
            continue
        out += ["## %s" % (i["label"][0].upper() + i["label"][1:]), "", i.get("summary", ""), ""]
        for u in i.get("units") or []:
            c = by_unit.get(u)
            if not c or c.get("kind") == "reference" or not c.get("quote_found"):
                continue
            out.append("In *%s*: %s As the source puts it: “%s”" % (c["title"], c.get("crux", ""), c["quote"]))
            out.append("")
        for ln in m.get("links") or []:
            if ln["from"] == iid:
                out.append("It %s %s: %s" % (ln.get("relation", "connects to"), label.get(ln["to"], ln["to"]).lower(), ln.get("why", "")))
        out.append("")
    return "\n".join(out).rstrip() + "\n"


def run(book_md: Path, model: str = MODEL, root_id: str | None = None, parallel: int = 4) -> dict:
    book_md = Path(book_md)
    slug = book_slug(book_md)
    part, units = units_of(book_md)
    if not units:
        raise SystemExit("no body units: partition the source first")
    source = part.get("title") or slug
    root = next((u for u in units if u["id"] == root_id), units[0])
    out = STATE / slug / "overview"
    out.mkdir(parents=True, exist_ok=True)

    print("[overview] %d units; cruxes on %s, %d at a time" % (len(units), model, parallel), flush=True)
    with ThreadPoolExecutor(max_workers=parallel) as pool:
        cruxes = list(pool.map(lambda u: crux_of(u, source, model), units))
    (out / "cruxes.json").write_text(json.dumps(cruxes, indent=1, ensure_ascii=False), encoding="utf-8")
    found = sum(1 for c in cruxes if c["quote_found"])
    print("[overview] cruxes: %d of %d quotes found in their units" % (found, len(cruxes)), flush=True)

    print("[overview] drawing the map from the root %s" % root["id"], flush=True)
    m, problems = draw_map(cruxes, root, source, model)
    m["root"] = root["id"]
    m["problems"] = problems
    (out / "map.json").write_text(json.dumps(m, indent=1, ensure_ascii=False), encoding="utf-8")
    (out / "OVERVIEW.md").write_text(overview_md(m, cruxes, source, problems), encoding="utf-8")
    (out / "big-picture.md").write_text(big_picture(m, cruxes, source), encoding="utf-8")
    print("[overview] map: %d anchors, %d ideas, %d links%s" % (
        len(m.get("anchors") or []), len(m.get("ideas") or []), len(m.get("links") or []),
        "" if not problems else "; still wrong: " + "; ".join(problems)), flush=True)
    return {"dir": str(out), "units": len(units), "quotes_found": found, "anchors": len(m.get("anchors") or []),
            "ideas": len(m.get("ideas") or []), "links": len(m.get("links") or []), "problems": problems}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("book")
    ap.add_argument("--model", default=MODEL)
    ap.add_argument("--root", help="the unit the map is anchored on (default: the first)")
    ap.add_argument("--parallel", type=int, default=4)
    a = ap.parse_args()
    print(json.dumps(run(Path(a.book), a.model, a.root, a.parallel), indent=1))


if __name__ == "__main__":
    main()
