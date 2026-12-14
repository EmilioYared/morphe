"""Tutoring: a sitting's opening turn, and the tools it reaches for.

A piece is a unit's lesson as a sitting opens it (`teach.prompt`): the plan, the figures, and the
segments this sitting teaches. The workflow writes the opening turn. Teaching has no exact answer,
so a turn is measured three ways, each from 0 to 1:

  checks   the sitting's own audit (`sitting.audit`): the pass/fail checks that apply to an
           opening turn, as the app runs them
  tools    the tools a tutor has. A ```viz block (a live figure) is checked by the app's own
           check (`apps/web/scripts/vizcheck.ts`), so "drawable" means the learner would see it;
           an embedded figure must be one the lesson lists. The key says whether a live figure is
           expected here, optional, or not wanted.
  judge    a second model (Claude Sonnet unless `KE_SANDBOX_JUDGE` names another) reads the turn
           against the segments and answers four questions: is it faithful to them, does it
           teach what this sitting owes, does it ask without giving its answer away, is it
           pitched at someone new to it

`overall` is their mean. The judge costs a little per piece and is counted in the run's cost.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess

import claude_cli
import sitting
import teach
from common import ROOT, extract_json

TASK, LABEL = "tutor", "Tutoring"
METRICS = [{"key": "overall", "label": "Overall"}, {"key": "judge", "label": "Judge"},
           {"key": "checks", "label": "Checks"}, {"key": "tools", "label": "Tools"},
           {"key": "direct", "label": "Gets to the point"}]
FACTS = [{"key": "figures", "label": "Live figures", "unit": "drawn"}, {"key": "words", "label": "Words", "unit": "words"}]
BOOKS = ROOT / "library" / "Books"
WEB = ROOT / "apps" / "web"
JUDGE = os.environ.get("KE_SANDBOX_JUDGE", "sonnet")

VIZ = re.compile(r"```viz\s*\n(.*?)```", re.S)
EMBED = re.compile(r"!\[[^\]]*\]\(<?([^)>]+)>?\)")

JUDGE_BRIEF = """You judge one turn a tutor wrote to open a sitting, against the book segments the sitting teaches. Answer four questions about the turn, each true or false with one sentence of reason:

- faithful: everything it states about the subject is supported by the segments, or is plainly general knowledge they rely on; nothing contradicts them.
- teaches_due: it starts teaching the first segment this sitting owes, from its beginning, rather than skipping ahead, summarising the whole unit, or only greeting.
- withholds: it asks the learner at least one question and does not give that question's answer in the same turn.
- pitched: it is written for someone meeting this material for the first time: terms are explained when first used, and it is not padded.
- direct: its first sentence already teaches (no greeting, plan or preamble before it), it shows the idea once rather than several ways, and it says nothing twice.

Reply with JSON only: {"faithful": {"ok": true, "why": "..."}, "teaches_due": {...}, "withholds": {...}, "pitched": {...}, "direct": {...}}"""
JUDGE_KEYS = ("faithful", "teaches_due", "withholds", "pitched")
#: Asked beside the four and kept out of the judge's score, so runs from before it stay comparable.
EXTRA_KEYS = ("direct",)


CHAPTER, chapter_of = teach.CHAPTER, teach.chapter_of


def freeze(ref: str, old: dict | None) -> dict:
    """`<book>/<unit>`, a library book's unit; `state:<repo>/<unit>`, a repository's (its text from the
    plan); `+chapter` after either of a repository's, the lesson with the grounded study's chapter
    on that unit's abstraction added as its teaching plan. The piece keeps the plain id, so the two
    sets compare piece by piece."""
    with_chapter = ref.endswith("+chapter")
    ref = ref[:-len("+chapter")] if with_chapter else ref
    book, unit_id = ref.rsplit("/", 1)
    if book.startswith("state:"):
        from common import STATE
        r = teach.prompt(STATE / book[len("state:"):] / "book.md", unit_id)
    else:
        r = teach.prompt(BOOKS / book / "book.md", unit_id)
    # teach.prompt adds the chapter itself now; a plain piece is the lesson without it.
    if with_chapter and not r.get("chapter"):
        raise KeyError("no chapter for %s: the repository was not planned the grounded way" % ref)
    if r.get("chapter") and not with_chapter:
        r["lesson"] = r["lesson"].split(CHAPTER, 1)[0]
    sha = hashlib.sha256(r["lesson"].encode("utf-8")).hexdigest()
    old = old or {}
    return {"id": "%s/%s" % (book, unit_id), "book": book, "unit": unit_id, "title": r["plan"]["title"],
            "plan": r["plan"], "lesson": r["lesson"], "lesson_sha256": sha,
            "key": old.get("key") if old.get("lesson_sha256") == sha else None}


def _seen(item: dict) -> str:
    """What the learner has watched of the piece's source, read when the piece runs (it grows as they study)."""
    import hybrid
    return hybrid.seen_brief(item.get("book") or item["id"].rsplit("/", 1)[0])


def _earlier(item: dict) -> str:
    """The titles of the source's units before this piece's, read when the piece runs."""
    import hybrid
    return hybrid.earlier_units(item["id"])


def _briefs(item: dict) -> tuple[str, str]:
    inter, ladder = teach.load_interaction(), teach.load_ladder()
    # A piece keeps the knobs it was frozen with; a knob added since takes today's default.
    knobs = {**teach.settings(), **item["plan"]["knobs"]}
    return teach.brief(knobs, inter, ladder, None), teach.brief_local(knobs, inter, ladder, None)


def run(item: dict, model: str, version: str | None) -> dict:
    import local_llm
    brief, brief_local = _briefs(item)
    if local_llm.is_local(model):
        import workflow
        result, trace = workflow.run("tutor", {"message": item["lesson"], "system": brief_local, "twin": "local",
                                               "seen": _seen(item), "earlier": _earlier(item)}, model, version)
        if "failed" in result:
            return {"answer": None, "problems": [result["failed"]], "cost_usd": 0, "trace": trace}
        return {"answer": result["text"], "problems": [], "cost_usd": 0, "model": trace["model"], "trace": trace}
    if version and version != "v1":
        # A later workflow on Claude: the same steps, with Claude's twin of what it adds.
        import workflow
        result, trace = workflow.run("tutor", {"message": item["lesson"], "system": brief,
                                               "twin": "claude", "seen": _seen(item), "earlier": _earlier(item)},
                                     model, version)
        if "failed" in result:
            return {"answer": None, "problems": [result["failed"]], "cost_usd": 0, "trace": trace}
        reply = result.get("reply") or {}
        return {"answer": result["text"], "problems": [], "cost_usd": reply.get("cost_usd") or 0, "model": reply.get("model"),
                "trace": trace}
    r = claude_cli.complete(item["lesson"], system=brief, system_local=brief_local, model=model, cwd=ROOT)
    return {"answer": r["text"], "problems": [], "cost_usd": r.get("cost_usd") or 0, "model": r.get("model"),
            "trace": None}


def drawable(specs: list[str]) -> list[dict]:
    """Whether the app would draw each ```viz spec, and why not, by the app's own check."""
    if not specs:
        return []
    node = shutil.which("node")
    if not node:
        return [{"ok": False, "reason": "node is not installed, so the figure could not be checked"}] * len(specs)
    p = subprocess.run([node, "--experimental-strip-types", "--no-warnings", "scripts/vizcheck.ts"],
                       input=json.dumps(specs), capture_output=True, text=True, encoding="utf-8",
                       cwd=WEB, timeout=60)
    try:
        return json.loads(p.stdout)
    except ValueError:
        return [{"ok": False, "reason": "the check failed: %s" % (p.stderr or "")[:200]}] * len(specs)


def _due(item: dict) -> str:
    """The segments this sitting teaches, as the lesson names them."""
    p = item["plan"]
    m = re.search(r"teaches segments (\d+) to (\d+)", item["lesson"])
    a, b = (int(m.group(1)), int(m.group(2))) if m else (1, len(p["segments"]))
    return "\n\n".join("===== Segment %d =====\n%s" % (s["n"], s["text"]) for s in p["segments"] if a <= s["n"] <= b)


def judge(item: dict, text: str) -> dict:
    asked = "## The segments this sitting teaches\n\n%s\n\n## The tutor's opening turn\n\n%s" % (_due(item), text)
    try:
        r = claude_cli.complete(asked, system=JUDGE_BRIEF, system_local=JUDGE_BRIEF, model=JUDGE, cwd=ROOT, timeout=600)
        doc = extract_json(r["text"])
    except Exception as e:  # noqa: BLE001 -- a judge that cannot answer leaves the piece unjudged
        return {"error": str(e)[:300]}
    verdicts = {k: {"ok": bool((doc.get(k) or {}).get("ok")), "why": str((doc.get(k) or {}).get("why", ""))[:300]}
                for k in JUDGE_KEYS + EXTRA_KEYS}
    return {"model": r.get("model") or JUDGE, "cost_usd": r.get("cost_usd") or 0, "verdicts": verdicts}


def score(item: dict, text: str | None) -> dict:
    if not text:
        return {"usable": False, "overall": 0.0, "judge": 0.0, "checks": 0.0, "tools": 0.0}
    p = item["plan"]
    inter, ladder = teach.load_interaction(), teach.load_ladder()
    audit = sitting.audit(text, p, inter, ladder, None, sitting.due_labels(p))
    applicable = {k: v for k, v in audit["checks"].items() if v is not None}
    checks = sum(1 for v in applicable.values() if v) / len(applicable) if applicable else 1.0

    specs = VIZ.findall(text)
    viz = drawable(specs)
    drawn = sum(1 for v in viz if v.get("ok"))
    listed = set(EMBED.findall(item["lesson"]))
    embeds = EMBED.findall(text)
    bad_embeds = [e for e in embeds if e not in listed]
    want = (item.get("key") or {}).get("figure", "optional")
    if want == "expected":
        figure_ok = 1.0 if drawn else 0.0
    elif want == "none":
        figure_ok = 1.0 if not specs else 0.0
    else:
        figure_ok = 1.0 if drawn == len(specs) else drawn / len(specs)
    tools = figure_ok if not embeds else (figure_ok + (len(embeds) - len(bad_embeds)) / len(embeds)) / 2

    j = judge(item, text)
    jscore = (sum(1 for k in JUDGE_KEYS if (j["verdicts"].get(k) or {}).get("ok")) / len(JUDGE_KEYS)) if "verdicts" in j else None
    extra = {k: 1.0 if j["verdicts"][k].get("ok") else 0.0 for k in EXTRA_KEYS if "verdicts" in j and isinstance(j["verdicts"].get(k), dict)}
    parts = [x for x in (checks, tools, jscore) if x is not None]
    return {"usable": True, "overall": round(sum(parts) / len(parts), 3), "checks": round(checks, 3),
            "tools": round(tools, 3), **({"judge": round(jscore, 3)} if jscore is not None else {}), **extra,
            "audit": {k: v for k, v in audit["checks"].items()}, "words": audit["words"],
            "questions": audit["questions"], "figures": drawn, "figure_specs": len(specs),
            "figure_checks": viz, "figure_wanted": want, "embeds": len(embeds), "bad_embeds": bad_embeds,
            "verdicts": j.get("verdicts"), "judge_error": j.get("error"), "judge_model": j.get("model"),
            "judge_cost_usd": j.get("cost_usd") or 0}


def summarize(rows: list[dict]) -> dict:
    return {"figures": sum(r["score"].get("figures", 0) for r in rows),
            "judge_cost_usd": round(sum(r["score"].get("judge_cost_usd", 0) for r in rows), 4)}


def line(item: dict, text, sc: dict) -> str:
    return "overall %.2f (judge %s, checks %.2f, tools %.2f), %d words, %d live figure(s)" % (
        sc.get("overall", 0), sc.get("judge", "—"), sc.get("checks", 0), sc.get("tools", 0),
        sc.get("words", 0), sc.get("figures", 0))
