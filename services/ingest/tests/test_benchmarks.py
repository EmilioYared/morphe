"""How the Sandbox measures (2026-12-05): pictures said in words for a judge that reads text, and a quote
found in them; a judge that failed asked once more; a run repeated and its spread; two runs compared
against their noise; the judge's measures against the learner's Taste votes; a video judged against
the same point-by-point key as the tutor; any text numbered into sentences for that key."""

import json
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "pipeline"))

import explainlab  # noqa: E402
import sandbox  # noqa: E402
import unitplan  # noqa: E402
import viztext  # noqa: E402
from sandbox_tasks import unit as U  # noqa: E402

ok = 0
fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok  ", label)
    else:
        fails += 1
        print("  FAIL", label, extra)


turn = ('Multiplexing shares one pool.\n```viz\n{"kind": "diagram", "nodes": [{"id": "a", "label": "resource multiplexing"}, '
        '{"id": "b", "label": "lower cost"}], "edges": [{"from": "a", "to": "b", "label": "leads to"}]}\n```\n'
        '```viz\n{"kind": "numbers", "columns": ["users", "cost"], "rows": [["1", "100"], ["10", "12"]]}\n```')
r = viztext.readable(turn)
check("a diagram is said as its boxes and arrows, a table as its rows",
      "Boxes: resource multiplexing; lower cost" in r and "resource multiplexing -> lower cost (leads to)" in r
      and "users 10; cost 12" in r and "```" not in r, r)
check("an equation is said step by step, a kind not listed by its words",
      "Ax = b (the system)" in viztext.said({"kind": "equation", "steps": [{"tex": "Ax = b", "note": "the system"}]})
      and "slope 2" in viztext.said({"kind": "plot", "title": "slope 2"}))
check("a picture that cannot be read is said so, not dropped", "could not be read" in viztext.readable("```viz\n{bad\n```"))

item = {"key": {"points": [{"point": "p1"}, {"point": "p2"}]}}
turns = [{"text": turn}]
m = U.marks(item, turns, {"points": [{"p": 1, "taught": "yes", "turn": 1, "quote": "resource multiplexing -> lower cost"},
                                     {"p": 2, "taught": "yes", "turn": 1, "quote": "a sentence nowhere"}]})
check("a quote from a picture, as the judge read it, is found; one from nowhere is lowered to partly",
      m[0]["taught"] == "yes" and m[0]["found"] and m[1]["taught"] == "partly", m)
check("the judge reads the turns with their pictures in words", "[Picture] A diagram" in U.transcript(turns))

calls = []
real_judge = U.judge
U.judge = lambda it, ts: (calls.append(1) or ({"doc": {"points": [{"p": 1, "taught": "yes", "turn": 1, "quote": "Multiplexing shares one pool."}]},
                                                "cost_usd": 0.1} if len(calls) == 1 else
                                                {"doc": {"points": [{"p": 1, "taught": "yes", "turn": 1, "quote": "Multiplexing shares one pool."},
                                                                    {"p": 2, "taught": "no"}, {"p": 3, "taught": "no"}]}, "cost_usd": 0.1}))
try:
    sc = U.score({"key": {"points": [{"point": "a"}, {"point": "b"}, {"point": "c"}]}}, {"turns": turns})
finally:
    U.judge = real_judge
check("a judge that answered for under half the key is asked once more, and both are paid for",
      len(calls) == 2 and sc.get("judged_again") and sc["points"] == 3 and abs(sc["judge_cost_usd"] - 0.2) < 1e-9, sc)


class Task:
    METRICS = [{"key": "q", "label": "Quality"}]

    @staticmethod
    def summarize(rows):
        return {}


rows = [{"ms": 1000, "cost_usd": 0.1, "rep": rep, "score": {"usable": True, "q": q}} for rep, q in ((1, 0.8), (1, 0.6), (2, 0.9), (2, 0.9))]
s = sandbox.summary(Task, rows)
check("a repeated run has each measure's spread, and the time and cost of a piece",
      s["repeat"] == 2 and s["q"] == 0.8 and s["q_spread"] == round(((0.7 - 0.8) ** 2 + (0.9 - 0.8) ** 2) ** 0.5, 3)
      and s["seconds_a_piece"] == 1.0 and s["cost_a_piece"] == 0.1, s)
check("a run not repeated has no spread", "q_spread" not in sandbox.summary(Task, rows[:2]))

with tempfile.TemporaryDirectory() as d:
    real_runs, real_get = sandbox.RUNS, sandbox.sandbox_tasks.get
    sandbox.RUNS = Path(d)
    sandbox.sandbox_tasks.get = lambda name: Task
    try:
        def put(rid, q, sd=None, items=None):
            summ = {"q": q, **({"q_spread": sd} if sd is not None else {})}
            (Path(d) / ("%s.json" % rid)).write_text(json.dumps({"id": rid, "task": "x", "summary": summ, "items": items or []}), encoding="utf-8")
        put("a", 0.80, 0.02)
        put("b", 0.83, 0.02)
        put("c", 0.90, 0.02)
        put("n", 0.95)
        check("a difference no bigger than the noise is not called", sandbox.compare("a", "b")[0]["verdict"] == "within the noise")
        check("one bigger than the noise is", sandbox.compare("a", "c")[0]["verdict"] == "B is better")
        check("a run not repeated is never called", sandbox.compare("a", "n")[0]["verdict"].startswith("not repeated"))
        put("va", 0, items=[{"id": "p1", "score": {"q": 0.5}}, {"id": "p2", "score": {"q": 0.9}}])
        put("vb", 0, items=[{"id": "p1", "score": {"q": 0.7}}, {"id": "p2", "score": {"q": 0.4}}])
        (Path(d) / "votes").mkdir()
        (Path(d) / "votes" / "va__vb.json").write_text(json.dumps({"a": "va", "b": "vb", "votes": [
            {"piece": "p1", "choice": "b"}, {"piece": "p2", "choice": "b"}, {"piece": "p1", "choice": "even"}]}), encoding="utf-8")
        ag = sandbox.agreement()
        check("the judge's measure agrees with a vote when it scores the voted run higher; an even vote is left out",
              ag["votes"] == 2 and ag["measures"]["Quality"] == {"agree": 1, "of": 2, "share": 0.5}, ag)
    finally:
        sandbox.RUNS, sandbox.sandbox_tasks.get = real_runs, real_get

real_look = explainlab.claude_cli.look
explainlab.claude_cli.look = lambda msg, frames, **kw: {"text": '{"points": [{"p": 1, "taught": "picture"}, {"p": 2, "taught": "voice"}, '
                                                                '{"p": 3, "taught": "partly"}, {"p": 4, "taught": "both"}]}', "cost_usd": 0.05}
try:
    pj = explainlab.point_judge({"scenes": [{"frame": "f.png", "title": "t", "narration": ["One."]}]},
                                [{"point": "a"}, {"point": "b"}, {"point": "c"}, {"point": "d"}])
finally:
    explainlab.claude_cli.look = real_look
check("a video is judged point by point: taught by picture, voice or both counts, partly half; the pictures' share apart",
      pj["points"] == round(3.5 / 4, 3) and pj["by_picture"] == 0.5 and pj["marks"] == ["picture", "voice", "partly", "both"], pj)

sents = unitplan.text_sentences("A matrix moves space. Its columns are where the basis lands.\n\n$$Ax = b$$\n")
check("any text is numbered into sentences, for a video piece's key", [s["n"] for s in sents] == [1, 2, 3] and sents[2]["text"] == "$$Ax = b$$", sents)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
