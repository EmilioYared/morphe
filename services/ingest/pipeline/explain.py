"""A finding explained: one claim of a discovery run told as a short story in scenes.

    explain.py <discoveries/<id>.json> --claim <n> [--model sonnet]
    explain.py <discoveries/<id>.json> --claim <n> --show

A correspondence arrives as a Lean statement and a verdict; this tells it the way a story tells a
unit (`story.py`, whose checks it reuses): two things that look unrelated, the map between them, a
case worked by hand, what the map keeps, and what Lean decided. The player is the story's own.

It answers only from the run's record. The model is given the record as numbered material (the
structure's Lean, the claim, its Lean, what `corr`'s type showed, further claims, what carried
across) and every sentence it quotes is found in that material by code or dropped. What it may not
decide, it is not asked: the last scene, what Lean decided, is written by code from the record, and
a sentence elsewhere that calls the claim proved when Lean did not prove it is taken out and said.
A table of numbers is a worked illustration, marked as not checked by Lean. Background (what a
monotone map is) is allowed and flagged, as a story's is.

Writes `<id>.explain-<n>.json` beside the record, where `n` is the claim's place in the record's
own list of hypotheses. An explanation is never replaced by an empty one.
"""

import argparse
import json
import re
import sys
from datetime import date
from pathlib import Path

import claude_cli
from common import ROOT
from story import build, story_of

KIND_WORDS = {
    "isomorphism": "an isomorphism", "equivalence": "an equivalence", "duality": "a duality",
    "adjunction": "an adjunction", "shared structure": "shared structure",
    "representation": "a representation", "analogy": "an analogy",
}

BRIEF = """You explain one finding of a discovery engine to a newcomer: a claim that a structure
someone wrote in Lean corresponds to another structure (often one in Mathlib), as an isomorphism,
an equivalence, a duality, an adjunction, shared structure, a representation or an analogy. Explain
it the way the best explainers do (Grant Sanderson, Steve Brunton): not a summary of the record but a
short story in scenes, each a picture that changes while a few sentences are said.

What the story must make clear, in this order:
- hook: the two things, concretely, and why it is surprising or useful that they are related.
- attempt: how one would naively compare them, and why that misses the connection.
- insight: the map between them: what goes to what. Draw it as a diagram.
- mechanism: a small case worked by hand: real values sent through the map, so the learner sees
  it work. A table of numbers or a live plot. Compute the values yourself, carefully.
- payoff: what the map keeps (the preserved structure), and what the correspondence buys: the
  further claims and the theorems that carried across, when the record has them.
- recap: the whole picture in a few sentences.

Rules:
- Answer only from THE RECORD. Each idea quotes the exact lines of the record it rests on, copied
  character for character, one line each, so they can be found.
- What the kind means (what a duality or an adjunction is, what a monotone map is) may be explained
  from general knowledge; mark that scene "background": true.
- Never say whether Lean proved the claim, admitted it or refused it, and never call it proved,
  shown or established: the last scene, written separately, says what Lean decided. Explain what
  the claim says and why it would hold.
- If the kind is an analogy, say plainly that it is a likeness, not an identity, and where it breaks.
- Make the learner predict before you tell them at least once.
- Write symbols and formulas as inline LaTeX between dollar signs, never as plain text.
- Speak plainly, in short spoken sentences; never mention the record or that you were given one.

Each scene has 2 to 5 narration sentences and one visual that changes as they are said; its i-th
step goes with the i-th sentence. Visuals:
- {"kind": "equation", "steps": [{"tex": "<LaTeX>", "note": "<a few words>"}, ...]}
- {"kind": "diagram", "nodes": [{"id": "a", "label": "...", "group": "<optional>"}], "edges":
  [{"from": "a", "to": "b", "label": "<optional>"}], "direction": "right" | "down"}
- {"kind": "numbers", "columns": ["...", "..."], "rows": [["...", "..."], ...]} (at most 8 rows)
- {"kind": "statement", "text": "<one sentence held large>"}
- {"kind": "plot", "x": [a, b], "curves": [{"f": "<expr>", "label": "..."}], "params": [{"name":
  "k", "from": 0, "to": 5, "value": 1, "label": "..."}], "caption": "..."}: expressions are
  arithmetic only, in x and declared parameters: + - * / ^, brackets, abs sign sqrt exp log log2
  log10 sin cos tan atan tanh floor ceil round min max pow relu sigmoid step, pi, e.
A scene may add "predict": {"question": "...", "answer": "..."}, asked before its narration.

At most eight scenes. Reply with one JSON object and nothing else:
{"title": "<the story's title>", "question": "<the one question the story answers>",
 "ideas": [{"id": "i1", "idea": "...", "answers": "...", "quotes": ["<exact line of the record>", ...],
            "needs": [], "confusion": "..."}],
 "scenes": [{"id": "s1", "beat": "hook", "title": "...", "narration": ["...", "..."],
             "visual": {...}, "predict": {...}, "ideas": ["i1"], "background": false}]}"""

# The local model's copy. It starts the same and is tuned on its own: edit it, not the one above, to change what a model on this machine is told.
BRIEF_LOCAL = BRIEF

MAX_SCENES = 8


# ---------------------------------------------------------------- the record as material


def material(run: dict, h: dict) -> str:
    """The record of one claim as the text the model reads and quotes from: labelled sections, one
    fact a line, so a quoted line can be found."""
    out = ["THE STRUCTURE: %s" % run.get("title", ""), "Its Lean:", run.get("input", "").strip(), ""]
    if run.get("question"):
        out += ["The question asked of the run: %s" % run["question"], ""]
    out += [
        "THE CLAIM: %s" % h.get("title", ""),
        "Kind: %s" % h.get("kind", ""),
        "The other structure: %s" % h.get("other", ""),
        "The map: %s" % h.get("mapping", ""),
    ]
    out += ["Assumes: %s" % a for a in h.get("assumptions") or []]
    out += ["Preserves: %s" % p for p in h.get("preserves") or []]
    out += ["Why it holds: %s" % h.get("why", ""), "", "The claim's Lean:", (h.get("lean") or "").strip(), ""]
    o = h.get("obligation") or {}
    for name, typ in (o.get("types") or {}).items():
        out.append("Lean's type of %s: %s" % (name, typ))
    for c in h.get("claims") or []:
        out.append("A further claim, %s: %s" % (c.get("name", ""), c.get("type", "")))
    for t in h.get("transported") or []:
        if t.get("status") == "proved":
            out.append("Carried across, %s: %s" % (t.get("name", ""), t.get("statement", "")))
    return "\n".join(out).strip() + "\n"


def verdict(h: dict) -> list[str]:
    """What Lean decided, in sentences, from the record alone: the last scene's narration."""
    kind = KIND_WORDS.get(h.get("kind", ""), "a correspondence")
    status = h.get("status")
    o = h.get("obligation") or {}
    earned = o.get("earned") if o else None
    if status == "analogy" or h.get("kind") == "analogy":
        return ["This is a likeness only: nothing was stated in Lean and nothing was checked.",
                "Read it as a hint of where to look, not as a result."]
    if status == "refused":
        return ["Lean refused this claim: as written, it does not check.",
                "So it stays a conjecture: the picture shows what it would mean, not what is known."]
    said = {"proved": "Lean proves this claim: the proof checks, with nothing admitted.",
            "stated": "Lean accepts the statement, but its proof is admitted (a `sorry`): it is stated, not proved."}
    out = [said.get(status, "Lean's verdict on this claim was not recorded.")]
    if earned is True:
        out.append("And Lean's type of the correspondence shows it as %s, as claimed." % kind)
    elif earned is False:
        out.append("But what Lean checked is not %s as claimed: %s" % (kind, (o.get("why") or "its type shows something weaker.").rstrip(".") + "."))
    if o.get("restatement"):
        out.append("It only repacks what it was given, so it is true and earned, but nothing new.")
    if o.get("direct"):
        out.append("It is one Mathlib lemma as it stands, %s: found, not made." % o["direct"])
    proved_more = [c for c in h.get("claims") or [] if c.get("status") == "proved"]
    if proved_more:
        out.append("Lean also proves %d further claim%s beside it." % (len(proved_more), "" if len(proved_more) == 1 else "s"))
    return out[:5]


def shown(h: dict) -> str:
    """What the verdict scene holds large: the type Lean gave the correspondence, when the record
    has it; else the claim's own statement, without its proof; else the verdict."""
    corr = ((h.get("obligation") or {}).get("types") or {}).get("corr")
    if corr:
        return ("corr : %s" % corr)[:240]
    # The statement alone: everything before its proof, on one line.
    lean = " ".join((h.get("lean") or "").split(":=")[0].split())
    return lean[:240] if lean else verdict(h)[0]


PROVED = re.compile(r"\b(proved|proven|proves|established|Lean (?:shows|checks|confirms))\b", re.I)


def honest(scenes: list[dict], status: str | None, problems: list[str]) -> None:
    """Take out a sentence that calls the claim proved when Lean did not prove it, and mark every
    table as a worked illustration Lean did not check."""
    for s in scenes:
        if status != "proved":
            kept = [x for x in s["narration"] if not PROVED.search(x)]
            if len(kept) < len(s["narration"]):
                problems.append("scene %s: %d sentence%s calling it proved taken out; Lean did not prove it"
                                % (s["id"], len(s["narration"]) - len(kept), "" if len(s["narration"]) - len(kept) == 1 else "s"))
                s["narration"] = kept or ["(What this scene said went beyond what Lean decided.)"]
        if s["visual"].get("kind") == "numbers":
            s["visual"]["illustration"] = True


def explain_path(record: Path, n: int) -> Path:
    return record.with_name("%s.explain-%d.json" % (record.stem, n))


def make(record: Path, n: int, model: str = "local", log=print) -> dict:
    run = json.loads(record.read_text(encoding="utf-8"))
    hs = run.get("hypotheses") or []
    if not 0 <= n < len(hs):
        raise SystemExit("the run has no claim %d (it has %d)" % (n, len(hs)))
    h = hs[n]
    text = material(run, h)
    log("Explaining %s: %s" % (KIND_WORDS.get(h.get("kind"), "a claim"), h.get("title", "")[:90]))
    r = claude_cli.complete("THE RECORD\n\n" + text, system=BRIEF, system_local=BRIEF_LOCAL, model=model, cwd=ROOT, timeout=1200)
    out = explain_path(record, n)
    raw = story_of(r["text"])
    told = build(raw, text, []) if raw else None
    if not told or not told["scenes"]:
        kept = out.with_suffix(".failed.txt")
        kept.write_text(r.get("text") or "", encoding="utf-8")
        raise SystemExit("the reply held no explanation that could be read; it is kept in %s" % kept)
    log("Checking every scene")
    told["scenes"] = told["scenes"][:MAX_SCENES]
    honest(told["scenes"], h.get("status"), told["problems"])
    told["scenes"].append({
        "id": "verdict", "beat": "recap", "title": "What Lean decided", "narration": verdict(h),
        "visual": {"kind": "statement", "text": shown(h)},
        "predict": None, "ideas": [], "background": False, "ungrounded": False, "by_code": True,
    })
    told.update({"run": record.stem, "claim": n, "claim_title": h.get("title", ""), "kind": h.get("kind"),
                 "status": h.get("status"), "made": date.today().isoformat(), "model": model,
                 "cost_usd": round(r.get("cost_usd") or 0, 4), "assumes": []})
    out.with_suffix(".failed.txt").unlink(missing_ok=True)
    out.write_text(json.dumps(told, indent=1, ensure_ascii=False), encoding="utf-8")
    log("%d scenes, %d problem%s; $%.3f" % (len(told["scenes"]), len(told["problems"]),
                                           "" if len(told["problems"]) == 1 else "s", told["cost_usd"]))
    return told


def make_manim(record: Path, n: int, model: str = "local", log=print) -> dict:
    """The claim told in Manim, as a unit's story is (`story.make_manim`, the sandbox's `manim-voice`):
    a storyboard from the record, each beat a Manim scene paced to its narration spoken by Kokoro,
    each last frame looked at for layout, its beats made three at a time. What Lean decided is the
    record's, so it is given to the storyboard to end on, and kept beside the beats as `verdict`,
    written by code. Media under `<id>.explain-<n>-media/`."""
    import explainlab
    run = json.loads(record.read_text(encoding="utf-8"))
    hs = run.get("hypotheses") or []
    if not 0 <= n < len(hs):
        raise SystemExit("the run has no claim %d (it has %d)" % (n, len(hs)))
    h = hs[n]
    said = verdict(h)
    text = material(run, h) + "\n\nWHAT LEAN DECIDED (end on this, as it is)\n" + "\n".join(said)
    log("Explaining %s in Manim: %s" % (KIND_WORDS.get(h.get("kind"), "a claim"), h.get("title", "")[:90]))
    out = explain_path(record, n)
    media = out.with_name("%s-media" % out.stem)
    media.mkdir(parents=True, exist_ok=True)
    told = explainlab.explain({"id": "%s#%d" % (record.stem, n), "unit": "claim-%d" % n, "title": h.get("title", ""), "text": text},
                              "manim-voice", model, log=log, media=media)
    if not told.get("scenes"):
        raise SystemExit("no explanation could be made: %s" % "; ".join(told.get("problems") or ["nothing was planned"]))
    kept = {"medium": "manim", "media": media.name, "title": told.get("title", ""), "question": told.get("question", ""),
            "scenes": told["scenes"], "problems": told.get("problems", []), "ideas": [], "assumes": [],
            "verdict": said, "shown": shown(h),
            "run": record.stem, "claim": n, "claim_title": h.get("title", ""), "kind": h.get("kind"),
            "status": h.get("status"), "made": date.today().isoformat(), "model": model,
            "cost_usd": round(told.get("cost_usd") or 0, 4)}
    out.write_text(json.dumps(kept, indent=1, ensure_ascii=False), encoding="utf-8")
    log("%d beats, %d drawn; $%.3f" % (len(kept["scenes"]), sum(1 for x in kept["scenes"] if x.get("video")), kept["cost_usd"]))
    return kept


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("record", help="a discovery run's record, discoveries/<id>.json")
    ap.add_argument("--claim", type=int, required=True, help="the claim's place in the record's hypotheses")
    ap.add_argument("--model", default="local")
    ap.add_argument("--mode", default="manim", choices=("manim", "scenes"),
                    help="manim: animated in Manim, voiced and paced (the default); scenes: scenes the app draws")
    ap.add_argument("--show", action="store_true", help="print the explanation kept for this claim")
    a = ap.parse_args(argv)
    record = Path(a.record)
    if a.show:
        f = explain_path(record, a.claim)
        print(f.read_text(encoding="utf-8") if f.exists() else "no explanation for claim %d yet" % a.claim)
        return 0
    (make_manim if a.mode == "manim" else make)(record, a.claim, a.model, log=lambda s: print(s, flush=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
