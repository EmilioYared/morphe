"""A unit taught by its ideas: the plan must account for every sentence, and nothing is ever dropped."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))

import unitplan  # noqa: E402
from sandbox_tasks import unit as task  # noqa: E402

ok = fails = 0


def check(name, cond, detail=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % name)
    else:
        fails += 1
        print("  FAIL %s%s" % (name, ("\n       " + str(detail)[:400]) if detail else ""))


print("-- sentence numbers")
check("numbers and runs are read", unitplan.refs([1, "3-5", "[7]", "9 – 10"]) == [1, 3, 4, 5, 7, 9, 10])
check("anything else is skipped", unitplan.refs(["x", True, None]) == [])
check("runs are written back short", unitplan._runs([5, 1, 2, 3, 7]) == "1-3, 5, 7")

print("\n-- the plan check")
good = unitplan.read_plan('{"ideas": [{"title": "A", "crux": "a", "sentences": ["1-3"]}, '
                          '{"title": "B", "crux": "b", "sentences": [5, 6]}], '
                          '"furniture": [{"sentences": [4], "why": "the course code"}]}')
check("a plan placing every sentence once passes", unitplan.check_plan(good, 6) == [], unitplan.check_plan(good, 6))
gap = unitplan.read_plan('{"ideas": [{"title": "A", "crux": "a", "sentences": [1, 2]}, {"title": "B", "crux": "", "sentences": [2, 9]}]}')
problems = unitplan.check_plan(gap, 4)
check("a sentence in two ideas is named", any("sentence 2 is in both" in p for p in problems), problems)
check("a sentence placed nowhere is named", any("not placed anywhere: 3-4" in p for p in problems), problems)
check("a sentence that does not exist is named", any("sentence 9 does not exist" in p for p in problems), problems)
check("an idea with no crux is named", any("no crux" in p for p in problems), problems)
reasonless = unitplan.read_plan('{"ideas": [{"title": "A", "crux": "a", "sentences": [1]}], "furniture": [{"sentences": [2]}]}')
check("furniture with no reason is named", any("no reason" in p for p in unitplan.check_plan(reasonless, 2)))
check("an unreadable reply is a plan with no ideas", unitplan.check_plan(unitplan.read_plan("no json"), 3) == ["the plan has no ideas"])

print("\n-- settling: nothing is dropped")
plan, attached = unitplan.settle(gap, 4)
placed = sorted(n for i in plan["ideas"] for n in i["sentences"]) + sorted(n for f in plan["furniture"] for n in f["sentences"])
check("every sentence ends in exactly one place", sorted(placed) == [1, 2, 3, 4], plan)
check("a sentence in two ideas keeps its first, and an idea left empty goes",
      2 in plan["ideas"][0]["sentences"] and len(plan["ideas"]) == 1, plan)
check("an unplaced sentence joins the idea of its nearest neighbour", attached == [3, 4] and 3 in plan["ideas"][0]["sentences"], plan)
empty, att = unitplan.settle({"ideas": [], "furniture": []}, 3)
check("a plan with no ideas still holds every sentence", empty["ideas"][0]["sentences"] == [1, 2, 3] and att == [1, 2, 3], empty)

print("\n-- sittings")
sents = [{"n": n, "text": "x", "words": w} for n, w in enumerate([1000, 1000, 1000, 100], 1)]
p = {"ideas": [{"sentences": [1]}, {"sentences": [2]}, {"sentences": [3, 4]}]}
check("ideas fill a sitting up to its words, never split", unitplan.sittings(p, sents, 2500) == [[0, 1], [2]], unitplan.sittings(p, sents, 2500))
check("an idea larger than a sitting is a sitting of its own", unitplan.sittings(p, sents, 500) == [[0], [1], [2]])
check("a turn's words follow the idea's", unitplan.budget({"sentences": [1]}, sents) == unitplan.MAX_BUDGET
      and unitplan.budget({"sentences": [4]}, sents) == unitplan.MIN_BUDGET)

print("\n-- what a turn is given")
plan2 = {"ideas": [{"title": "Tokens", "crux": "Text is split into tokens.", "sentences": [1, 2]},
                   {"title": "Stems", "crux": "A stem drops endings.", "sentences": [3]}], "furniture": []}
s2 = [{"n": 1, "text": "Tokenization splits text.", "words": 3}, {"n": 2, "text": "![](<a/fig.png>)", "words": 1},
      {"n": 3, "text": "Stemming cuts endings.", "words": 3}]
msg = unitplan.message("Preprocessing", plan2, 0, s2, [{"label": "Figure 1", "path": "a/fig.png"}, {"label": "F2", "path": "b.png"}], "", "")
check("the idea's own sentences are given, and no other's", "[1] Tokenization" in msg and "[3] Stemming" not in msg, msg)
check("only the figures its sentences hold are offered", "a/fig.png" in msg.split("## THE FIGURES")[1] and "b.png" not in msg, msg)
check("the plan says what is taught and what is later", "(THIS IDEA)" in msg and "(later)" in msg, msg)
check("the last idea is told to close the unit", "unit is taught" in unitplan.rules(plan2["ideas"][1], s2, True, ""))

print("\n-- the judge's marks")
item = {"key": {"points": [{"point": "a"}, {"point": "b"}, {"point": "c"}]}}
turns = [{"text": "Tokenization splits running text into words and punctuation marks."}]
m = task.marks(item, turns, {"points": [
    {"p": 1, "taught": "yes", "turn": 1, "quote": "splits running text into words and punctuation"},
    {"p": "P2", "taught": "yes", "turn": "T1", "quote": "a quote that is nowhere in the turn"},
    {"p": 3, "taught": "maybe"}]})
check("a yes whose quote is in its turn stands", m[0]["taught"] == "yes" and m[0]["found"], m[0])
check("a yes whose quote is not found counts as partly", m[1]["taught"] == "partly" and not m[1]["found"], m[1])
check("an unreadable mark counts as not taught", m[2]["taught"] == "no", m[2])
m2 = task.marks(item, [{"text": "It splits **running text** into `words` and punctuation marks, one by one."}], {"points": [
    {"p": 1, "taught": "yes", "turn": 1, "quote": "splits running text into words and punctuation marks"}]})
check("a quote is found through the turn's markdown", m2[0]["taught"] == "yes" and m2[0]["said"] == "yes", m2[0])
check("the judge's own verdict is kept beside the checked one", m[1]["said"] == "yes" and m[1]["taught"] == "partly", m[1])
check("v3 asks for larger ideas and forbids the filler", "150 to 700 words" in unitplan.PLAN_V3
      and "let's" in unitplan.rules(plan2["ideas"][0], s2, False, "", version="v3")
      and "let's" not in unitplan.rules(plan2["ideas"][0], s2, False, ""))
check("the key check finds sentences in no point", task.check_key({"points": [{"sentences": [1]}], "furniture": []}, 3)
      == ["sentences in no point and not set aside: 2-3"])

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
