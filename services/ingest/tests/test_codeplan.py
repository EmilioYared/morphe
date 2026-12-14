"""The code plan, on a small repository, with no model.

What is checked is what the plan promises: no file is lost or invented, the text
holds the code exactly, and segments can end at a function. The later stages are
run for real over what it writes, because fitting them is the point of it.
"""
import json
import shutil
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "pipeline"))

import codegraph as G  # noqa: E402
import codeplan as P  # noqa: E402
import common as C  # noqa: E402
import sitting as S  # noqa: E402
import teach as T  # noqa: E402
import teachable as TB  # noqa: E402

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


tmp = Path(tempfile.mkdtemp())
repo = tmp / "repo"
SRC = {
    "app.py": 'import core\n\n\ndef main():\n    return core.fetch("a")\n\n\nmain()\n',
    "core.py": '"""The core."""\nfrom store import load\n\n# Finds a thing.\n'
               '@cached\ndef fetch(key):\n    # A comment.\n    return load(key)\n\n\n'
               'class Box:\n    size = 1\n\n    def open(self):\n        return self.size\n',
    "store.py": 'def load(key):\n    """```\n    a fence in a docstring. With stops.\n    ```"""\n'
                '    return {"key": key}\n',
    "gen.py": "VALUE = 1\n",
}
for rel, text in SRC.items():
    (repo / rel).parent.mkdir(parents=True, exist_ok=True)
    (repo / rel).write_text(text, encoding="utf-8")
(repo / "README.md").write_text("A tiny fetcher.\n", encoding="utf-8")

graph = G.build(repo, sorted([*SRC, "README.md"]))
GOOD = {
    "start": {"file": "app.py", "why": "It is what runs."},
    "units": [{"title": "What it does", "why": "Start at the top.", "files": ["app.py"]},
              {"title": "Fetching", "why": "What app needs.", "files": ["core.py", "store.py"]}],
    "skip": [{"file": "gen.py", "why": "Generated."}],
}

print("\n-- what the model is given")
order = P.dependency_order(graph)
check("a file follows what it depends on",
      order.index("store.py") < order.index("core.py") < order.index("app.py"), order)
d = P.digest(graph, ["app.py"], "A tiny fetcher.\n")
check("it holds every file", all(p in d for p in SRC), d)
check("with its functions and links",
      "defines: fetch, Box" in d and "depends on: store.py" in d and "used by 1: app.py" in d, d)
check("the entry point and the README", "Entry points found: app.py" in d and "tiny fetcher" in d)
check("and no code", 'return load(key)' not in d)
cyc = {"files": [{"path": "a", "lines": 1, "symbols": []}, {"path": "b", "lines": 1, "symbols": []}],
       "file_edges": [{"from": "a", "to": "b"}, {"from": "b", "to": "a"}]}
check("a cycle still orders everything", sorted(P.dependency_order(cyc)) == ["a", "b"])

print("\n-- what is refused")
check("a good plan has no problems", P.validate(GOOD, graph) == [], P.validate(GOOD, graph))


def broken(**over):
    return dict(json.loads(json.dumps(GOOD)), **over)


check("no units", P.validate({"start": GOOD["start"]}, graph))
check("a lost file", any("no unit" in p for p in P.validate(broken(skip=[]), graph)))
check("an invented file", any("not a file" in p for p in P.validate(broken(
    units=[{"title": "x", "files": ["app.py", "core.py", "store.py", "ghost.py"]}]), graph)))
check("a file taught twice", any("in both" in p for p in P.validate(broken(
    units=[{"title": "x", "files": ["app.py", "core.py"]}, {"title": "y", "files": ["core.py", "store.py"]}]), graph)))
check("a file both taught and skipped", any("in both" in p for p in P.validate(broken(
    skip=[{"file": "gen.py"}, {"file": "app.py"}]), graph)))
check("a unit with no title", P.validate(broken(units=[{"files": ["app.py"]}]), graph))
check("a unit with no files", P.validate(broken(units=[{"title": "x", "files": []}]), graph))
check("a start outside the first unit",
      any("first unit" in p for p in P.validate(broken(start={"file": "store.py"}), graph)))
check("no start", any("no `start`" in p for p in P.validate(broken(start=None), graph)))
big = dict(graph, files=[dict(f, lines=800) for f in graph["files"]])
check("a unit too large to learn in one go", any("split it" in p for p in P.validate(GOOD, big)))
one = broken(units=[{"title": "x", "files": ["app.py"]}, {"title": "y", "files": ["core.py"]},
                    {"title": "z", "files": ["store.py"]}])
check("but one large file can be its own unit", not any("split" in p for p in P.validate(one, big)))

early = P.taught_early(GOOD, graph)
check("teaching before a dependency is counted, not refused",
      {"file": "app.py", "before": "core.py"} in early, early)

print("\n-- the text")
core = next(f for f in graph["files"] if f["path"] == "core.py")
pieces = P.blocks_of(core, SRC["core.py"])
names = [n for n, _ in pieces]
check("each function, class and method is its own block",
      names == [None, "fetch", "Box", "Box.open"], names)
check("they rejoin to the exact file",
      "\n".join(c for _, c in pieces) == SRC["core.py"], pieces)
check("a comment and decorator stay with their function",
      next(c for n, c in pieces if n == "fetch").startswith("# Finds a thing.\n@cached"), pieces)

print("\n-- the whole path, with a stand-in model")
calls = []


def model(message, system=None, model=None, cwd=None, system_local=None, local=None):
    calls.append(system)
    return {"text": json.dumps(GOOD), "cost_usd": 0.001, "model": "m"}


keep = C.STATE, T.STATE, S.STATE, TB.STATE
state = tmp / "state"
C.STATE = T.STATE = S.STATE = TB.STATE = state
try:
    into = state / "my-repo"
    into.mkdir(parents=True)
    (into / "codebase.json").write_text(json.dumps({"root": str(repo)}), encoding="utf-8")
    try:
        P.make_plan(into, complete=model)
        check("planning needs a graph", False)
    except FileNotFoundError as e:
        check("planning needs a graph", "graph first" in str(e), e)
        check("and does not pay for a model to learn that", not calls)
    (into / "codegraph.json").write_text(json.dumps(graph), encoding="utf-8")

    plan = P.make_plan(into, complete=model)
    check("the plan is saved", json.loads((into / "codeplan.json").read_text("utf-8"))["start"]["file"] == "app.py")
    check("units carry their size", plan["units"][1]["lines"] > 0, plan["units"])

    book = into / "book.md"
    part = C.read_partition(book)
    check("every unit can be read like any other", [u["id"] for u in part["units"]] == ["001-01", "002-01"])
    check("its book id is the source's", C.book_slug(book) == "my-repo")
    text = book.read_text(encoding="utf-8")
    check("the size recorded matches the file, or the app calls it stale",
          part["book_lines"] == text.count("\n") and part["book_bytes"] == len(text.encode("utf-8")))
    check("a skipped file is not taught", "VALUE = 1" not in text)
    check("every line of a taught file is there",
          all(line in text for f in ("app.py", "core.py", "store.py") for line in SRC[f].split("\n")))
    check("files are in the plan's order", text.index("`app.py`") < text.index("`core.py`"))

    u = part["units"][1]
    lines = text.split("\n")[u["start_line"] - 1:u["end_line"]]
    sents = TB.sentences(lines, u["start_line"])
    said = ["\n".join(lines)[s["start"]:s["end"]] for s in sents]
    check("the segmenter can cut at a function",
          any("`fetch`" in x and "return load(key)" in x and "`Box`" not in x for x in said), said)
    check("and never inside one, even with a fence or a full stop in it",
          any("a fence in a docstring. With stops." in x and 'return {"key": key}' in x for x in said), said)
    check("the pieces rejoin to the unit", "".join(said) == "\n".join(lines))

    links = TB.call_links(book, "\n".join(lines), sents)
    entry = TB._entries("\n".join(lines), sents)
    check("each function is found in its entry",
          ("core.py", "fetch") in entry and ("store.py", "load") in entry, entry)
    check("a call between entries is given by number",
          "[%d] uses [%d]" % (entry[("core.py", "fetch")], entry[("store.py", "load")]) in links, links)
    check("a link to another unit is left out, since no cut can reach it",
          not any("app.py" in x for x in links) and len(entry) >= 2, links)

    calls.clear()
    asked = []
    def seg(message, system=None, model=None, cwd=None, system_local=None, local=None):
        asked.append(message)
        return {"text": '{"boundaries": [{"after_sentence": 2}]}', "cost_usd": 0, "model": "m"}
    original = TB.claude_cli.complete
    TB.claude_cli.complete = seg
    try:
        TB.segment_unit(book, "002-01", model="haiku")  # the Claude path, which the stand-in answers
    finally:
        TB.claude_cli.complete = original
    check("the segmenter is given the links", "CALL LINKS" in asked[0] and links[0] in asked[0], asked[0][-300:])
    saved = json.loads((into / "segments" / "002-01.seg.json").read_text("utf-8"))
    check("and the result records how many it had", saved["call_links"] == len(links), saved["call_links"])
    plain = tmp / "a-book"
    plain.mkdir()
    (plain / "book.md").write_text(book.read_text("utf-8"), encoding="utf-8", newline="")
    (plain / "codegraph.json").write_text("{}", encoding="utf-8")
    check("a book gets none", TB.call_links(plain / "book.md", "\n".join(lines), sents) == [])
    lesson = T.prompt(book, "002-01", None, "web-desk")["lesson"]
    check("the tutor can teach it", "===== Segment 1 of 2" in lesson and "return load(key)" in lesson)
    check("and is told it is teaching code", "source code" in lesson)
    check("with no page numbers", "Pages" not in lesson.split("## The learner")[0])

    sits = into / "sittings"
    sits.mkdir()
    (sits / "002-01.json").write_text("{}", encoding="utf-8")
    again = P.make_plan(into, complete=model)
    check("a new plan drops segments, whose ids now name other code",
          not (into / "segments").exists() and again["cleared"]["segments_dropped"] == 1, again["cleared"])
    moved = again["cleared"]["sittings_moved_to"]
    check("but moves sittings aside and keeps them", (into / moved / "002-01.json").exists(), moved)
    check("so none is opened against the wrong unit", not sits.exists())

    calls.clear()
    bad = {"n": 0}

    def twice(message, system=None, model=None, cwd=None, system_local=None, local=None):
        bad["n"] += 1
        return {"text": json.dumps(GOOD if bad["n"] > 1 else broken(skip=[])), "cost_usd": 0.001, "model": "m"}

    check("a refused plan gets one retry", P.make_plan(into, complete=twice)["cost_usd"] == 0.002)
    before = (into / "codeplan.json").read_text("utf-8")

    def never(message, system=None, model=None, cwd=None, system_local=None, local=None):
        return {"text": json.dumps(broken(skip=[])), "cost_usd": 0, "model": "m"}

    try:
        P.make_plan(into, complete=never)
        check("a plan that stays wrong is refused", False)
    except ValueError as e:
        check("a plan that stays wrong is refused", "no unit" in str(e), e)
    check("and leaves the last good one in place", (into / "codeplan.json").read_text("utf-8") == before)

    (into / "codebase.json").write_text(json.dumps({"root": str(tmp / "gone")}), encoding="utf-8")
    try:
        P.make_plan(into, complete=model)
        check("a repository that moved is named", False)
    except FileNotFoundError as e:
        check("a repository that moved is named", "no longer at" in str(e), e)
finally:
    C.STATE, T.STATE, S.STATE, TB.STATE = keep
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
