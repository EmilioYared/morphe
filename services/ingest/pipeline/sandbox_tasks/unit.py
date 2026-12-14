"""Teaching a whole unit: did every turn, together, teach everything the unit says?

A piece is a unit, frozen with its plan and segments as `teach.prompt` plans it (questions off), its
sentences numbered as Segments numbers them, and what the learner had seen when it was frozen. A run
writes every turn of the unit as a learner who only presses Next receives it (`workflows/unit.py`:
v1 by segments, as the app does today, v2 by a plan of ideas).

The key is written once, when the piece is frozen, by a stronger model than either way of teaching
(Claude Opus): every point a learner must come away with, finer than an idea, each tied to the
sentences it rests on, and code checks that every sentence is a point's or set aside with a reason.
It is not either workflow's plan, so neither is marked against its own grouping.

A judge (Claude Sonnet unless `KE_SANDBOX_JUDGE` names another) reads the key and every turn and
marks each point taught, partly taught or not taught, quoting where. A quote code cannot find in the
turn it names counts the point as partly taught at best: a mark without evidence is not a mark.

  coverage    points taught, a partly taught one counting half
  faithful    turns without an error the judge found
  unrepeated  turns that do not teach in substance what another turn already did
"""
from __future__ import annotations

import os

import claude_cli
import teach
from common import ROOT, STATE, extract_json, locate

TASK, LABEL = "unit", "Teaching a whole unit"
METRICS = [{"key": "coverage", "label": "Coverage"}, {"key": "faithful", "label": "Faithful"},
           {"key": "unrepeated", "label": "Said once"}]
FACTS = [{"key": "turns", "label": "Turns", "unit": "turns"}, {"key": "missing", "label": "Points missed", "unit": "points"},
         {"key": "words", "label": "Words", "unit": "words"}]
JUDGE = os.environ.get("KE_SANDBOX_JUDGE", "sonnet")
KEY_MODEL = os.environ.get("KE_SANDBOX_KEY", "opus")
LIBRARY = ROOT / "library"
SHELVES = ("Books", "Courses", "Papers")

KEY = """You write the answer key for teaching one unit of a source: every point a learner must come away with once the unit is taught in full. You are given the unit's sentences, numbered.

A point is one thing to know: a definition, a claim, a reason, a step of a method, what an example shows, a number or result that matters, a caveat or limit. Write each as one plain sentence true to the source. Be fine-grained: a sentence holding a definition and its reason gives two points; a list of named items is one point when they are only names, and one point each when each is explained. Do not invent points the sentences do not make, and do not merge two points into one.

Every sentence goes to the points it supports (a sentence may support several), or to "furniture" with a reason when it teaches nothing (a title block or course code repeated on every slide, a credit, a navigation line, a bare heading).

Reply with JSON only: {"points": [{"point": "...", "sentences": [3, 4]}], "furniture": [{"sentences": [1], "why": "..."}]}"""
KEY_LOCAL = KEY

JUDGE_BRIEF = """You judge whether a tutor's whole teaching of one unit covered it. You are given the answer key, every point the unit teaches, numbered P1 to Pn, and every turn the tutor wrote, numbered T1 to Tm.

For each point decide:
- "yes": a learner reading the turns would come away with it, in any words.
- "partly": it is touched, but something the point says is missing or left vague.
- "no": it is not taught.
For "yes" or "partly", name the turn and copy a short quote from it, exactly as written (10 to 30 words), where the point is taught.

Then list:
- "repeats": an idea taught in substance in two or more turns, with the turns. A phrase pointing back at an earlier idea is not a repeat.
- "errors": anything a turn states about the subject that the key or plain fact contradicts, with the turn.

Reply with JSON only: {"points": [{"p": 1, "taught": "yes", "turn": 3, "quote": "..."}], "repeats": [{"what": "...", "turns": [2, 5]}], "errors": [{"turn": 4, "claim": "...", "why": "..."}]}"""
JUDGE_LOCAL = JUDGE_BRIEF


# ---------------------------------------------------------------------------------- freezing


def book_of(ref: str):
    """`<folder>/<unit>` on a library shelf, or `state:<slug>/<unit>` (a playlist or repository)."""
    src, unit_id = ref.rsplit("/", 1)
    if src.startswith("state:"):
        return STATE / src[len("state:"):] / "book.md", src, unit_id
    for shelf in SHELVES:
        p = LIBRARY / shelf / src / "book.md"
        if p.exists():
            return p, src, unit_id
    raise FileNotFoundError("no source %s on %s or in state" % (src, ", ".join(SHELVES)))


def freeze(ref: str, old: dict | None) -> dict:
    import hashlib

    import hybrid
    import unitplan
    book_md, src, unit_id = book_of(ref)
    p = teach.prompt(book_md, unit_id, {"questions": "off"})["plan"]
    sents = unitplan.unit_sentences(book_md, unit_id)
    sha = hashlib.sha256("\n".join(s["text"] for s in sents).encode("utf-8")).hexdigest()
    old = old or {}
    item = {"id": "%s/%s" % (src, unit_id), "book": src, "unit": unit_id, "title": p["title"], "plan": p,
            "sentences": sents, "text_sha256": sha, "seen": hybrid.seen_brief(src.replace("state:", "")),
            "earlier": hybrid.earlier_units_of(book_md, unit_id)}
    # A key is written by `key <set>`, not here: the sandbox freezes a piece twice when it freezes it
    # again, and a key is paid for.
    item["key"] = old.get("key") if old.get("text_sha256") == sha else None
    return item


def check_key(doc: dict, count: int) -> list[str]:
    import unitplan
    placed = {n for x in (doc.get("points") or []) + (doc.get("furniture") or []) for n in unitplan.refs(x.get("sentences"))}
    problems = []
    if not doc.get("points"):
        problems.append("the key has no points")
    missing = [n for n in range(1, count + 1) if n not in placed]
    if missing:
        problems.append("sentences in no point and not set aside: %s" % unitplan._runs(missing))
    return problems


def make_key(item: dict) -> dict:
    """Every point the unit teaches, by the key's model; a sentence it left out is asked about once."""
    import json

    import unitplan
    count = len(item["sentences"])
    asked = "# UNIT: %s (%d sentences)\n\n%s" % (item["title"], count, unitplan.numbered(item["sentences"]))
    r = claude_cli.complete(asked, system=KEY, system_local=KEY_LOCAL, model=KEY_MODEL, cwd=ROOT, timeout=1200)
    doc = extract_json(r["text"])
    cost = r.get("cost_usd") or 0
    problems = check_key(doc, count)
    if problems:
        again = "%s\n\n## YOUR KEY\n\n%s\n\n## ITS PROBLEMS\n\n- %s\n\nAnswer again with the whole key, fixing each." % (
            asked, json.dumps(doc, ensure_ascii=False), "\n- ".join(problems))
        r = claude_cli.complete(again, system=KEY, system_local=KEY_LOCAL, model=KEY_MODEL, cwd=ROOT, timeout=1200)
        cost += r.get("cost_usd") or 0
        doc2 = extract_json(r["text"])
        if len(check_key(doc2, count)) <= len(problems):
            doc = doc2
    points = [{"point": str(x.get("point") or "").strip(), "sentences": unitplan.refs(x.get("sentences"))}
              for x in doc.get("points") or [] if str(x.get("point") or "").strip()]
    furniture = [{"sentences": unitplan.refs(x.get("sentences")), "why": str(x.get("why") or "")}
                 for x in doc.get("furniture") or []]
    return {"points": points, "furniture": furniture, "model": r.get("model") or KEY_MODEL,
            "problems": check_key({"points": points, "furniture": furniture}, count), "cost_usd": round(cost, 4)}


# ---------------------------------------------------------------------------------- running


def run(item: dict, model: str, version: str | None) -> dict:
    import local_llm
    import workflow
    from sandbox_tasks.tutor import _briefs
    brief, brief_local = _briefs(item)
    local = local_llm.is_local(model)
    inputs = {"plan": item["plan"], "sentences": item["sentences"], "system": brief_local if local else brief,
              "twin": "local" if local else "claude", "seen": item.get("seen") or "", "earlier": item.get("earlier") or ""}
    result, trace = workflow.run("unit", inputs, model, version or "v1")
    if "failed" in result:
        return {"answer": None, "problems": [result["failed"]], "cost_usd": trace["cost_usd"], "trace": trace}
    answer = {"turns": result["turns"], "plan": result.get("plan"), "attached": result.get("attached")}
    if result.get("scenes"):  # unit@v5, the classroom: what its player plays
        answer.update(scenes=result["scenes"], outline=result.get("outline"))
    return {"answer": answer, "problems": [], "cost_usd": trace["cost_usd"], "model": trace["model"], "trace": trace}


# ---------------------------------------------------------------------------------- scoring


def transcript(turns: list[dict]) -> str:
    """The turns as the judge reads them, each picture said in words (`viztext.py`)."""
    import viztext
    return "\n\n".join("===== T%d (sitting %d) =====\n%s" % (k, t.get("sitting", 1), viztext.readable(t["text"]))
                       for k, t in enumerate(turns, 1))


def judge(item: dict, turns: list[dict]) -> dict:
    key = item.get("key") or {}
    points = "\n".join("P%d. %s" % (k, p["point"]) for k, p in enumerate(key.get("points") or [], 1))
    asked = "## THE ANSWER KEY: %s\n\n%s\n\n## THE TURNS\n\n%s" % (item["title"], points, transcript(turns))
    try:
        r = claude_cli.complete(asked, system=JUDGE_BRIEF, system_local=JUDGE_LOCAL, model=JUDGE, cwd=ROOT, timeout=1200)
        doc = extract_json(r["text"])
    except Exception as e:  # noqa: BLE001 -- a judge that cannot answer leaves the piece unjudged
        return {"error": str(e)[:300]}
    if not isinstance(doc, dict) or "points" not in doc:
        doc = salvage(r["text"])
    return {"doc": doc, "model": r.get("model") or JUDGE, "cost_usd": r.get("cost_usd") or 0}


def salvage(text: str) -> dict:
    """A judge's reply whose whole JSON does not parse (one unescaped quote in 176 points), read object by
    object: each point, repeat and error that parses on its own is kept. Before this (2026-12-05) the
    reader fell back to the first object, point 1, and a unit taught in full scored 0."""
    import json
    import re
    dec = json.JSONDecoder()
    out: dict = {"points": [], "repeats": [], "errors": [], "salvaged": True}
    for m in re.finditer(r'\{\s*"(p|what|turn)"\s*:', text or ""):
        try:
            obj, _ = dec.raw_decode(text, m.start())
        except ValueError:
            continue
        if not isinstance(obj, dict):
            continue
        if "p" in obj and "taught" in obj:
            out["points"].append(obj)
        elif "what" in obj and "turns" in obj:
            out["repeats"].append(obj)
        elif "claim" in obj:
            out["errors"].append(obj)
    return out


def plain(text: str) -> str:
    """Text without markdown's marks: a judge quotes what it read, bold and backticks dropped."""
    import re
    return re.sub(r"[*_`#>|]", "", text or "")


def marks(item: dict, turns: list[dict], doc: dict) -> list[dict]:
    """Each key point's mark, a yes whose quote is not in the turn it names lowered to partly. The quote
    may be from the turn's words or from one of its pictures said in words, as the judge read it."""
    import viztext
    n = len((item.get("key") or {}).get("points") or [])
    given = {}
    for x in doc.get("points") or []:
        try:
            given[int(str(x.get("p")).lstrip("Pp"))] = x
        except (TypeError, ValueError):
            continue
    out = []
    for k in range(1, n + 1):
        x = given.get(k) or {}
        taught = str(x.get("taught") or "no").lower()
        taught = taught if taught in ("yes", "partly", "no") else "no"
        try:
            turn = int(str(x.get("turn")).lstrip("Tt"))
        except (TypeError, ValueError):
            turn = None
        quote = str(x.get("quote") or "")
        found = bool(turn and 1 <= turn <= len(turns) and (locate(plain(turns[turn - 1]["text"]), plain(quote))
                                                           or locate(plain(viztext.readable(turns[turn - 1]["text"])), plain(quote))))
        said = taught
        if taught == "yes" and not found:
            taught = "partly"
        out.append({"p": k, "taught": taught, "said": said, "turn": turn, "quote": quote[:200], "found": found})
    return out


def score(item: dict, answer) -> dict:
    import hybrid
    turns = (answer or {}).get("turns") or []
    if not turns or not (item.get("key") or {}).get("points"):
        return {"usable": False, "coverage": 0.0, "faithful": 0.0, "unrepeated": 0.0}
    j = judge(item, turns)
    # A judge that failed, or answered for under half the key, is asked once more: twice a full unit
    # scored 0 from one bad reply (2026-12-05).
    n_points = len((item.get("key") or {}).get("points") or [])
    if "doc" not in j or len(j["doc"].get("points") or []) < n_points / 2:
        again = judge(item, turns)
        if "doc" in again and len(again["doc"].get("points") or []) > len((j.get("doc") or {}).get("points") or []):
            again["cost_usd"] = (again.get("cost_usd") or 0) + (j.get("cost_usd") or 0)
            j = dict(again, judged_again=True)
    words = sum(len(hybrid.prose(t["text"]).split()) for t in turns)
    base = {"turns": len(turns), "sittings": max(t.get("sitting", 1) for t in turns), "words": words,
            "judge_cost_usd": j.get("cost_usd") or 0, "judge_model": j.get("model"),
            **({"judged_again": True} if j.get("judged_again") else {})}
    if "doc" not in j:
        return {"usable": True, "judge_error": j.get("error"), **base}
    m = marks(item, turns, j["doc"])
    yes = sum(1 for x in m if x["taught"] == "yes")
    partly = sum(1 for x in m if x["taught"] == "partly")
    repeats = [r for r in j["doc"].get("repeats") or [] if isinstance(r, dict)]
    errors = [e for e in j["doc"].get("errors") or [] if isinstance(e, dict)]
    bad_turns = {int(str(e.get("turn")).lstrip("Tt")) for e in errors if str(e.get("turn") or "").lstrip("Tt").isdigit()}
    return {"usable": True, **base,
            "coverage": round((yes + 0.5 * partly) / len(m), 3),
            "faithful": round(1 - len(bad_turns) / len(turns), 3),
            "unrepeated": round(max(0.0, 1 - len(repeats) / len(turns)), 3),
            "points": len(m), "taught": yes, "partly": partly, "missing": len(m) - yes - partly,
            "unverified": sum(1 for x in m if x["taught"] != "no" and not x["found"]),
            "marks": m, "repeats": repeats, "errors": errors}


def summarize(rows: list[dict]) -> dict:
    s = [r["score"] for r in rows]
    return {"turns": sum(x.get("turns", 0) for x in s), "missing": sum(x.get("missing", 0) for x in s),
            "words": sum(x.get("words", 0) for x in s),
            "judge_cost_usd": round(sum(x.get("judge_cost_usd", 0) for x in s), 4)}


def line(item: dict, answer, sc: dict) -> str:
    return "coverage %.2f (%s missed, %s partly of %s), %s turns in %s sittings, %s words, faithful %.2f, said once %.2f" % (
        sc.get("coverage", 0), sc.get("missing", "?"), sc.get("partly", "?"), sc.get("points", "?"), sc.get("turns", 0),
        sc.get("sittings", 0), "{:,}".format(sc.get("words", 0)), sc.get("faithful", 0), sc.get("unrepeated", 0))


def main() -> None:
    """`python pipeline/sandbox_tasks/unit.py key <set>`: write the key of every piece that has none."""
    import argparse
    import json
    import sys
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=main.__doc__)
    ap.add_argument("cmd", choices=["key"])
    ap.add_argument("set")
    a = ap.parse_args()
    from sandbox import SETS
    path = SETS / ("%s.json" % a.set)
    doc = json.loads(path.read_text(encoding="utf-8"))
    for item in doc["items"]:
        if item.get("key"):
            continue
        item["key"] = make_key(item)
        k = item["key"]
        print("%s: %d points, %d sentences set aside, $%.2f%s" % (
            item["id"], len(k["points"]), sum(len(f["sentences"]) for f in k["furniture"]), k["cost_usd"],
            ("; " + "; ".join(k["problems"])) if k["problems"] else ""), flush=True)
        path.write_text(json.dumps(doc, indent=1, ensure_ascii=False), encoding="utf-8", newline="")


if __name__ == "__main__":
    import sys
    from pathlib import Path as _P
    sys.path.insert(0, str(_P(__file__).resolve().parents[1]))
    main()
