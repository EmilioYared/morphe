"""A model names the chapters inside a chapter; code refuses what is never one and cuts the rest.

No model is called: `claude_cli.complete` is replaced by a fake that answers as told.
"""
import json
import shutil
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import claude_cli  # noqa: E402
import partition as P  # noqa: E402
import partmodel as M  # noqa: E402

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok  ", label)
    else:
        fails += 1
        print("  FAIL", label, extra)


def para(n):
    return " ".join(["lorem"] * n)


def book(chapters):
    out = ["---", 'book: "t"', "---", ""]
    for i, (title, secs) in enumerate(chapters, 1):
        out += ["# " + title, "", '<!-- ke:chapter {"i": %d, "pages": "1-2"} -->' % i, ""]
        for name, n in secs:
            out += (["## " + name, ""] if name else []) + [para(n), ""]
    return "\n".join(out) + "\n"


PART = ("Part one", [("", 300), ("1 Types", 100), ("1.1 Rules", 1500), ("Exercises", 600),
                     ("2 Functions", 100), ("2.1 Lambda", 1500), ("Definition 2.1.3", 900),
                     ("2.2 Composition", 1500), ("3 Numbers", 100), ("3.1 Induction", 1700)])
SMALL = ("Small chapter", [("", 800), ("A topic", 400)])

answers: list = []
asked: list = []


def fake(message, system=None, model=None, cwd=None, timeout=900, on_text=None, system_local=None, local=None):
    asked.append({"message": message, "system": system, "system_local": system_local, "model": model})
    a = answers.pop(0)
    if isinstance(a, Exception):
        raise a
    return {"text": a, "cost_usd": 0.001, "model": model}


real = claude_cli.complete
claude_cli.complete = fake
tmp = Path(tempfile.mkdtemp())
try:
    md = tmp / "book.md"
    md.write_text(book([PART, SMALL]), encoding="utf-8", newline="")
    lines = md.read_text(encoding="utf-8").split("\n")
    part = M.body_chapters(lines)[0]
    k = {t: n for n, t in enumerate(part["sub_titles"][i] for i in part["subs"])}

    print("-- what the model is asked")
    answers[:] = ['{"divisions": [%d, %d, %d]}' % (k["1 Types"], k["2 Functions"], k["3 Numbers"])]
    found, record = M.find(md, "haiku")
    check("only a chapter over the limit is asked about", len(asked) == 1 and record["asked"] == 1, record)
    check("it is shown that chapter's headings, numbered", "  %d 2 Functions" % k["2 Functions"] in asked[0]["message"])
    check("and given both prompts, Claude's and the local one", asked[0]["system"] == M.BRIEF
          and asked[0]["system_local"] == M.BRIEF_LOCAL)
    check("the chapters it names come back as their lines",
          found == {1: sorted(part["subs"][k[t]] for t in ("1 Types", "2 Functions", "3 Numbers"))}, found)
    check("and the record says what it named", record["chapters"]["1"]["divisions"] == ["1 Types", "2 Functions", "3 Numbers"])

    print("\n-- what code refuses")
    asked.clear()
    answers[:] = ['{"divisions": [%d, %d, %d, 99, "x"]}' % (k["2 Functions"], k["Exercises"], k["Definition 2.1.3"])]
    found, record = M.find(md, "local")
    got = record["chapters"]["1"]
    check("a heading that names a kind of text is never a chapter",
          any(r.get("title") == "Exercises" for r in got["refused"]), got)
    check("nor a numbered statement", any(r.get("title") == "Definition 2.1.3" for r in got["refused"]), got)
    check("nor a number that is not a sub-heading", sum(1 for r in got["refused"] if r["why"] == "not a sub-heading") == 2, got)
    check("what is left is kept", found == {1: [part["subs"][k["2 Functions"]]]}, found)

    print("\n-- a model that fails costs nothing but itself")
    for bad in ("no json here", '{"divisions": "all of them"}', claude_cli.ClaudeError("offline")):
        asked.clear()
        answers[:] = [bad]
        found, record = M.find(md, "haiku")
        check("an unusable answer (%s) leaves the chapter as it was" % str(bad)[:20],
              found == {} and record["chapters"]["1"].get("error"), record["chapters"]["1"])
    plain = P.partition(md, tmp / "plain.json", cuts={})
    same = P.partition(md, tmp / "same.json", cuts={}, divisions=found, model_record=record)
    check("and the cut is the one made without a model",
          [(u["start_line"], u["end_line"]) for u in same["units"]] == [(u["start_line"], u["end_line"]) for u in plain["units"]])

    print("\n-- the whole way through")
    answers[:] = ['{"divisions": [%d, %d, %d]}' % (k["1 Types"], k["2 Functions"], k["3 Numbers"])]
    found, record = M.find(md, "haiku")
    cut = P.partition(md, tmp / "cut.json", cuts={}, divisions=found, model_record=record)
    body = [u for u in cut["units"] if u["role"] == "body"]
    titles = [u["title"] for u in body]
    check("units follow the chapters", titles[:4] == ["Part one", "1 Types", "2 Functions", "3 Numbers"]
          or titles[1:4] == ["1 Types", "2 Functions", "3 Numbers"], titles)
    check("the record is saved with the cut",
          json.loads((tmp / "cut.json").read_text(encoding="utf-8"))["chapters_inside"]["model"] == "haiku")
    check("a chapter that fits was left whole", "Small chapter" in titles)
finally:
    claude_cli.complete = real
    shutil.rmtree(tmp, ignore_errors=True)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
