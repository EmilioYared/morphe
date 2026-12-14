"""Cut one unit into contiguous teachable segments, at sentence boundaries.

The model is given the unit in its original order with every sentence numbered,
and is asked one question: where does the explanation reach a natural stopping
point before another instructional progression begins? It answers with sentence
numbers and nothing else. No concepts, no summaries, no names.

**A segment is a slice of the original text.** The answer becomes character
offsets into the unit, and joining the segments gives back the unit exactly, so
contiguity and completeness cannot be violated by anything the model says.

**A sentence here is what can be cut after.** A display equation, a code fence, a
table or an image counts as one. A heading has no sentence of its own, so a
segment can never end on a heading or split an equation.

Written under `packages/tutor/state/<book>/segments/`, one file per unit. A
refused answer is not written, so a unit keeps what it had.
"""
from __future__ import annotations

import hashlib
import json
import re
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date
from pathlib import Path

import claude_cli
from common import ROOT, STATE, book_lines, book_slug, extract_json, read_partition

BRIEF = """You are given one unit of a book, in its original order, with every sentence numbered. A display equation, code block, table or image counts as one sentence.

Answer one question:

At which points does the current explanation reach a natural stopping point before another instructional progression begins?

Each stopping point ends a teaching segment. A tutor will teach the segments one after another, in this order, using the complete original text of each.

- Do not extract concepts, summarize, or name or describe anything.
- Figure captions, exercises and notes are material for the tutor to teach, like the prose. They sit where the book placed them.
- A heading, figure or exercise is not a stopping point by itself. Headings are evidence, not rules.
- There is no target for how many segments or how long. Let the explanation decide.
- In source code, each numbered entry is one function or the code around it. Stop where one job of the code has been shown.
- CALL LINKS, when given, say which entries use which. Prefer to keep a function with helpers it relies on when together they do one job. A link is evidence and not a rule: a widely used helper can stand on its own.

Reply with one JSON object and nothing else: no prose and no code fence.

{"boundaries": [{"after_sentence": 8}, {"after_sentence": 17}]}

Use sentence numbers in ascending order. The end of the unit is always a stopping point, so do not list it. If the whole unit is one progression, reply with an empty list."""

# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
BRIEF_LOCAL = """You are given one unit of a book, in its original order, with every sentence numbered. A display equation, code block, table or image counts as one sentence.

Answer one question:

At which points does the current explanation reach a natural stopping point before another instructional progression begins?

Each stopping point ends a teaching segment. A tutor will teach the segments one after another, in this order, using the complete original text of each.

- Do not extract concepts, summarize, or name or describe anything.
- Figure captions, exercises and notes are material for the tutor to teach, like the prose. They sit where the book placed them.
- A heading, figure or exercise is not a stopping point by itself. Headings are evidence, not rules.
- There is no target for how many segments or how long. Let the explanation decide.
- In source code, each numbered entry is one function or the code around it. Stop where one job of the code has been shown.
- CALL LINKS, when given, say which entries use which. Prefer to keep a function with helpers it relies on when together they do one job. A link is evidence and not a rule: a widely used helper can stand on its own.

Reply with one JSON object and nothing else: no prose and no code fence.

{"boundaries": [{"after_sentence": 8}, {"after_sentence": 17}]}

Use sentence numbers in ascending order. The end of the unit is always a stopping point, so do not list it. If the whole unit is one progression, reply with an empty list."""

#: Text a sentence can never end inside. Maths and code hold full stops that
#: mean nothing, and a heading ending in "?" still belongs with what follows.
_NO_SPLIT = re.compile(
    r"\$\$.*?\$\$|```.*?```|~~~.*?~~~|<table.*?</table>|<!--.*?-->"
    r"|\\\(.*?\\\)|\$[^$\n]*\$|`[^`\n]*`|!?\[[^\]]*\]\([^)]*\)"
    r"|^#{1,6} [^\n]*$|^\|[^\n]*$",
    re.S | re.M,
)
_END = re.compile(r"[.?!]+[\"'”’)\]]*(?=\s)")
_ABBREVIATIONS = {
    "al", "ca", "cf", "ch", "dr", "e.g", "eg", "eq", "eqs", "etc", "fig", "figs", "i.e",
    "ie", "mr", "mrs", "ms", "no", "nos", "p", "pp", "prof", "sec", "vol", "vs",
}
_COMMENT = re.compile(r"<!--.*?-->", re.S)


class SegmentRefused(Exception):
    """The answer could not be used. Nothing was written; `.problems` says why."""

    def __init__(self, problems: list[str]):
        self.problems = problems
        super().__init__("; ".join(problems[:4]))


def blocks(lines: list[str], first_line: int) -> list[dict]:
    """Paragraphs, displays and fences, each with the book lines it starts and ends on.

    A blank line ends a block unless it falls inside a fence or a `$$` display.
    A heading waits for what follows, and a pipeline marker is never a block.
    """
    out: list[dict] = []
    held: list[str] = []
    start = 0
    fence = ""
    math = heading_only = False

    def flush(end: int) -> None:
        nonlocal held, heading_only
        if held:
            out.append({"start_line": start, "end_line": end, "text": "\n".join(held)})
        held, heading_only = [], False

    for i, line in enumerate(lines):
        at = first_line + i
        bare = line.strip()
        if fence or math:
            held.append(line)
            # Closed only by its own marker, at least as long as the one that opened it.
            if fence and bare.startswith(fence) and not bare.strip(fence[0]):
                fence = ""
            elif math and bare == "$$":
                math = False
            continue
        if not bare or (bare.startswith("<!--") and bare.endswith("-->")):
            # A blank after a heading does not end the block: the heading
            # travels with what follows it.
            if not heading_only:
                flush(at - 1)
            continue
        if not held:
            start = at
        is_heading = bare.startswith("#")
        if is_heading and held and not heading_only:
            flush(at - 1)
            start = at
        held.append(line)
        heading_only = is_heading and (heading_only or len(held) == 1)
        opened = re.match(r"`{3,}|~{3,}", bare)
        if opened:
            fence = opened.group(0)
        elif bare == "$$":
            math = True
    flush(first_line + len(lines) - 1)
    return out


def _ends_sentence(raw: str, at: int, end: int) -> bool:
    """Whether the punctuation at `at` closes a sentence, judged by its neighbours."""
    rest = raw[end:].lstrip()
    if not rest or rest[0].islower():
        return False
    if raw[at] == ".":
        word = re.search(r"[A-Za-z.]+$", raw[:at])
        if word:
            w = word.group(0)
            if w.lower() in _ABBREVIATIONS or (len(w) == 1 and w.isupper()):
                return False
    return True


def _starts_in(raw: str) -> list[int]:
    """Where each sentence of one block begins, as offsets into it."""
    # A block holding a fence is one sentence: code is not prose, and a full stop
    # or a stray fence inside it must not become a place to cut.
    if re.search(r"^\s*(`{3,}|~{3,})", raw, re.M):
        return [len(raw) - len(raw.lstrip())]
    masked = [False] * len(raw)
    for m in _NO_SPLIT.finditer(raw):
        masked[m.start():m.end()] = [True] * (m.end() - m.start())
    starts = [len(raw) - len(raw.lstrip())]
    for m in _END.finditer(raw):
        if masked[m.start()] or not _ends_sentence(raw, m.start(), m.end()):
            continue
        rest = raw[m.end():]
        starts.append(m.end() + len(rest) - len(rest.lstrip()))
    return starts


def sentences(lines: list[str], first_line: int) -> list[dict]:
    """The unit's sentences, numbered, whose spans cover its text with nothing left over."""
    text = "\n".join(lines)
    at_line = [0]
    for line in lines:
        at_line.append(at_line[-1] + len(line) + 1)

    starts: list[int] = []
    for b in blocks(lines, first_line):
        a = at_line[b["start_line"] - first_line]
        z = at_line[b["end_line"] - first_line + 1] - 1
        starts += [a + s for s in _starts_in(text[a:z])]
    if not starts:
        return []
    starts[0] = 0

    out = []
    for i, a in enumerate(starts):
        z = starts[i + 1] if i + 1 < len(starts) else len(text)
        out.append({"n": i + 1, "start": a, "end": z})
    return out


def _shown(raw: str) -> str:
    """A sentence as the model reads it: markers gone, prose on one line."""
    clean = _COMMENT.sub("", raw).strip()
    if "$$" in clean or "```" in clean or "~~~" in clean or clean.startswith("|"):
        return clean
    return " ".join(clean.split())


def message(book_md: Path, unit: dict, text: str, numbered: list[dict]) -> str:
    head = ["BOOK: %s" % book_md.parent.name,
            "CHAPTER %s: %s" % (unit["chapter"], unit["chapter_title"]),
            "UNIT %s: %s, %s words, %d sentences"
            % (unit["id"], unit["title"], unit["words"], len(numbered)),
            "", "TEXT:", ""]
    return "\n".join(head + ["[%d] %s" % (s["n"], _shown(text[s["start"]:s["end"]]))
                             for s in numbered])


def _entries(text: str, numbered: list[dict]) -> dict:
    """Which entry holds each function: `(file, function) -> sentence number`.

    Read from the headings the code plan writes above each fence. A file's top,
    with no function heading, is what the graph calls `<module>`.
    """
    out: dict = {}
    file = None
    for s in numbered:
        raw = text[s["start"]:s["end"]]
        parts = re.split(r"^\s*(?:`{3,}|~{3,})", raw, maxsplit=1, flags=re.M)
        at_file = re.search(r"^## `([^`]+)`", parts[0], re.M)
        file = at_file.group(1) if at_file else file
        named = re.search(r"^### `([^`]+)`", parts[0], re.M)
        if file and len(parts) > 1:
            out[(file, named.group(1) if named else "<module>")] = s["n"]
    return out


def call_links(book_md: Path, text: str, numbered: list[dict]) -> list[str]:
    """Which entries of a code unit use which, from the repository's graph.

    Empty for a book, and for a repository with no graph, which then segments on
    the code alone. Only links inside the unit are given, since the model can only
    cut inside it. The graph can miss a link, so this is never a complete list.
    """
    graph_file = book_md.parent / "codegraph.json"
    if not (book_md.parent / "codebase.json").exists() or not graph_file.exists():
        return []
    entries = _entries(text, numbered)
    uses: dict = {}
    for e in json.loads(graph_file.read_text(encoding="utf-8")).get("symbol_edges") or []:
        a = entries.get(tuple(e["from"].split("::", 1)))
        b = entries.get(tuple(e["to"].split("::", 1)))
        if a and b and a != b:
            uses.setdefault(a, set()).add(b)
    return ["[%d] uses %s" % (n, ", ".join("[%d]" % t for t in sorted(uses[n])))
            for n in sorted(uses)]


def validate(doc: dict, count: int) -> list[str]:
    """Everything wrong with an answer, named. Empty means it can be saved."""
    raw = doc.get("boundaries") if isinstance(doc, dict) else None
    if not isinstance(raw, list):
        return ["there is no `boundaries` list"]
    bad: list[str] = []
    last = 0
    for b in raw:
        at = b.get("after_sentence") if isinstance(b, dict) else None
        if not isinstance(at, int) or isinstance(at, bool):
            bad.append("%r does not give a sentence number as `after_sentence`" % (b,))
            continue
        if at < 1 or at > count:
            bad.append("after_sentence %d is outside sentences 1 to %d" % (at, count))
        if at <= last:
            bad.append("after_sentence %d does not come after %d" % (at, last))
        last = max(last, at)
    return bad


def boundaries_of(doc: dict, count: int) -> list[int]:
    """The answer as sentence numbers. The unit's own end is not a boundary."""
    return [b["after_sentence"] for b in doc["boundaries"] if b["after_sentence"] < count]


def assemble(text: str, numbered: list[dict], cuts: list[int], first_line: int) -> list[dict]:
    """Slices of `text`, one per segment. Joined in order they are `text` exactly."""
    firsts = [1] + [c + 1 for c in cuts]
    lasts = cuts + [len(numbered)]
    out = []
    for f, l in zip(firsts, lasts):
        a, z = numbered[f - 1]["start"], numbered[l - 1]["end"]
        body = text[a:z]
        out.append({
            "first_sentence": f,
            "last_sentence": l,
            "char_start": a,
            "char_end": z,
            "start_line": first_line + text.count("\n", 0, a),
            "end_line": first_line + text.count("\n", 0, a + len(body.rstrip())),
            "words": len(body.split()),
        })
    return out


def ask_cuts(prompt: str, count: int, model: str, workflow_version: str | None = None) -> dict:
    """Where a unit's segments end, as the model answers: `cuts`, or None with `problems`.

    The local model runs segmentation's workflow (`workflows/segment.py`), the active version
    unless one is named, and the answer carries its trace. Claude is asked directly: the brief,
    then one second chance with the complaints attached, as the map stage gives.
    """
    import local_llm
    if local_llm.is_local(model):
        import workflow
        result, trace = workflow.run("segment", {"prompt": prompt, "count": count}, model,
                                     workflow_version)
        return {"cuts": result.get("cuts"),
                "problems": result.get("problems") or ([result["failed"]] if "failed" in result else []),
                "cost_usd": trace["cost_usd"], "model": trace["model"], "retried": trace["calls"] > 1,
                "workflow": trace["workflow"], "trace": trace}

    def ask(asked: str) -> tuple[dict | None, list[str], dict]:
        reply = claude_cli.complete(asked, system=BRIEF, system_local=BRIEF_LOCAL, model=model, cwd=ROOT)
        try:
            doc = extract_json(reply["text"])
        except ValueError as e:
            return None, [str(e)], reply
        return doc, validate(doc, count), reply

    doc, problems, reply = ask(prompt)
    cost = reply.get("cost_usd") or 0
    retried = False
    if problems:
        retried = True
        doc2, problems2, again = ask(
            "%s\n\n## Your previous answer was refused\n\n%s\n\nFix these and reply with "
            "the whole JSON object again." % (prompt, "\n".join("- %s" % p for p in problems)))
        cost += again.get("cost_usd") or 0
        if len(problems2) < len(problems):
            doc, problems = doc2, problems2
    return {"cuts": None if problems else boundaries_of(doc, count), "problems": problems,
            "cost_usd": cost, "model": reply.get("model") or model, "retried": retried,
            "workflow": None, "trace": None}


_FIGURE = re.compile(r"!\[[^\]]*\]\(")
_EXERCISE = re.compile(r"^\W*(exercises?|problems?)\b", re.I)


def sentence_kind(raw: str) -> str:
    """What a sentence is, for a picture of the unit: a figure, an exercise, maths, code, or prose."""
    if _FIGURE.search(raw):
        return "figure"
    if _EXERCISE.match(_shown(raw)):
        return "exercise"
    if "$$" in raw:
        return "math"
    if "```" in raw or "~~~" in raw:
        return "code"
    return "prose"


def sentence_list(book_md, unit_id: str) -> dict:
    """A unit's sentences, numbered exactly as its cuts count them, each with its words and kind.
    Reads only; for drawing a unit's mesh."""
    book_md = Path(book_md)
    unit = next((u for u in read_partition(book_md)["units"] if u["id"] == unit_id), None)
    if unit is None:
        raise KeyError("no unit %s in the partition" % unit_id)
    lines = book_lines(book_md)[unit["start_line"] - 1:unit["end_line"]]
    text = "\n".join(lines)
    out = []
    for s in sentences(lines, unit["start_line"]):
        raw = text[s["start"]:s["end"]]
        shown = _shown(raw)
        out.append({"n": s["n"], "text": shown[:600], "words": len(shown.split()), "kind": sentence_kind(raw)})
    return {"unit": unit_id, "sentences": out}


def segment_unit(book_md, unit_id: str, model: str = "local", out_dir=None, workflow_version: str | None = None) -> dict:
    """Segment one unit, check the answer and write it."""
    book_md = Path(book_md)
    unit = next((u for u in read_partition(book_md)["units"] if u["id"] == unit_id), None)
    if unit is None:
        raise KeyError("no unit %s in the partition" % unit_id)

    book = book_lines(book_md)
    lines = book[unit["start_line"] - 1:unit["end_line"]]
    text = "\n".join(lines)
    numbered = sentences(lines, unit["start_line"])
    if not numbered:
        raise SegmentRefused(["this unit has no text"])
    prompt = message(book_md, unit, text, numbered)
    links = call_links(book_md, text, numbered)
    if links:
        prompt += "\n\nCALL LINKS (from the code, and possibly incomplete):\n" + "\n".join(links)

    asked = ask_cuts(prompt, len(numbered), model, workflow_version)
    if asked["cuts"] is None:
        raise SegmentRefused(asked["problems"])

    cuts = asked["cuts"]
    cost, retried, reply = asked["cost_usd"], asked["retried"], {"model": asked["model"]}
    out = {
        "unit": unit_id,
        "chapter": unit["chapter"],
        "title": unit["title"],
        "start_line": unit["start_line"],
        "end_line": unit["end_line"],
        # What a reader compares against the book, to know these offsets still fit it.
        "text_sha256": hashlib.sha256(text.encode("utf-8")).hexdigest(),
        "words": unit["words"],
        "sentences": len(numbered),
        "call_links": len(links),
        "model": reply.get("model") or model,
        "made": date.today().isoformat(),
        "cost_usd": cost,
        "retried": retried,
        # Which workflow decided, for the local model: its results are measured under that name.
        "workflow": asked.get("workflow"),
        "boundaries": [{"after_sentence": c} for c in cuts],
        "segments": assemble(text, numbered, cuts, unit["start_line"]),
    }
    d = Path(out_dir) if out_dir else STATE / book_slug(book_md) / "segments"
    d.mkdir(parents=True, exist_ok=True)
    (d / ("%s.seg.json" % unit_id)).write_text(
        json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8", newline="")
    return out


def main() -> None:
    import argparse
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("book", help="a stitched book.md")
    ap.add_argument("--unit", help="one unit id, e.g. 006-01")
    ap.add_argument("--all", action="store_true", help="every body unit with no segments yet")
    ap.add_argument("--redo", action="store_true", help="with --all, include units already done")
    ap.add_argument("--model", default="local")
    ap.add_argument("--jobs", type=int, default=4, help="with --all, units to run at once")
    ap.add_argument("--brief", action="store_true", help="print the brief and stop")
    ap.add_argument("--json", action="store_true", help="with --unit: the answer as JSON")
    ap.add_argument("--workflow", help="with --unit: a version of segmentation's workflow (v4, the agent, runs on any model)")
    ap.add_argument("--sentences", action="store_true", help="with --unit: its numbered sentences as JSON, asking no model")
    args = ap.parse_args()

    if args.brief:
        print(BRIEF)
        return

    if args.sentences:
        import sys
        sys.stdout.reconfigure(encoding="utf-8")
        print(json.dumps(sentence_list(args.book, args.unit), ensure_ascii=False))
        return

    if args.all:
        book = Path(args.book)
        d = STATE / book_slug(book) / "segments"
        todo = [u["id"] for u in read_partition(book)["units"] if u["role"] == "body"
                and (args.redo or not (d / ("%s.seg.json" % u["id"])).exists())]
        print("%d unit(s) to segment" % len(todo), flush=True)
        spent = 0.0
        # Each unit is its own call, so they can run side by side. Units finish
        # in any order, and each one is saved the moment it lands.
        with ThreadPoolExecutor(max(1, args.jobs)) as pool:
            running = {pool.submit(segment_unit, book, uid, args.model): uid for uid in todo}
            for i, done in enumerate(as_completed(running), 1):
                uid = running[done]
                try:
                    m = done.result()
                    spent += m["cost_usd"]
                    print("[%2d/%d] %-8s %2d segments of %5d words  $%.4f"
                          % (i, len(todo), uid, len(m["segments"]), m["words"], m["cost_usd"]),
                          flush=True)
                except (SegmentRefused, claude_cli.ClaudeError, ValueError, KeyError, OSError) as e:
                    print("[%2d/%d] %-8s REFUSED  %s" % (i, len(todo), uid, e), flush=True)
        print("$%.4f in all" % spent)
        return

    if not args.unit:
        raise SystemExit("--unit, --all or --brief")

    try:
        m = segment_unit(args.book, args.unit, args.model, workflow_version=args.workflow)
    except SegmentRefused as e:
        if args.json:
            print(json.dumps({"unit": args.unit, "refused": True, "problems": e.problems},
                             indent=1, ensure_ascii=False))
            return
        print("refused:")
        for p in e.problems:
            print("  - %s" % p)
        raise SystemExit(1)

    if args.json:
        print(json.dumps(dict(m, refused=False), indent=1, ensure_ascii=False))
        return
    print("%s: %d segments of %d sentences, $%.4f"
          % (m["unit"], len(m["segments"]), m["sentences"], m["cost_usd"]))
    for s in m["segments"]:
        print("  sentences %3d-%-3d  L%-6d %5dw"
              % (s["first_sentence"], s["last_sentence"], s["start_line"], s["words"]))


if __name__ == "__main__":
    main()
