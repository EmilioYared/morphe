"""The big picture of a source: what code checks in a map, and the documents it writes. No model."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))

import overview as O  # noqa: E402

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


ROOT_TEXT = ("The goal is to constrain dialogues between generative agents with a formal protocol. "
             "Acts that do not conform are sent back to their speaker with the reason for the refusal. "
             "The solver is exposed as an MCP tool for any agent framework.")
CRUXES = [{"id": "001-01", "title": "The offer", "words": 900, "crux": "Constrain agent dialogue.", "quote": "x" * 20,
           "kind": "core", "quote_found": True},
          {"id": "002-01", "title": "Debate", "words": 3000, "crux": "Debate helps factuality.",
           "quote": "Debate improves factual accuracy across tasks.", "kind": "core", "quote_found": True},
          {"id": "003-01", "title": "References", "words": 800, "crux": "A bibliography.", "quote": "", "kind": "reference",
           "quote_found": False}]
GOOD = {
    "anchors": [{"id": "A1", "label": "a formal protocol for dialogue", "quote": "The goal is to constrain dialogues between generative agents with a formal protocol."},
                {"id": "A2", "label": "refusals that can be repaired", "quote": "Acts that do not conform are sent back to their speaker with the reason for the refusal."},
                {"id": "A3", "label": "the solver as an MCP tool", "quote": "The solver is exposed as an MCP tool for any agent framework."}],
    "ideas": [{"id": "I%d" % k, "label": "idea %d" % k, "summary": "s", "units": u} for k, u in
              enumerate([["001-01"], ["002-01"], ["002-01", "003-01"], ["001-01"], ["002-01"], ["001-01"]], 1)],
    "links": [{"from": "I2", "to": "A1", "relation": "motivates", "why": "Debate is unconstrained."},
              {"from": "I1", "to": "I2", "relation": "builds on", "why": "w"}],
    "order": ["I2", "I1", "I3", "I4", "I5", "I6"],
}

print("\n-- a map that holds")
check("no problems", O.check_map(GOOD, CRUXES, ROOT_TEXT) == [], O.check_map(GOOD, CRUXES, ROOT_TEXT))

print("\n-- what code refuses")
bad = {**GOOD, "ideas": GOOD["ideas"][:5] + [{"id": "I6", "label": "x", "summary": "s", "units": ["009-09"]}]}
p = O.check_map(bad, CRUXES, ROOT_TEXT)
check("a unit id that does not exist", any("do not exist: 009-09" in x for x in p), p)
p = O.check_map({**GOOD, "ideas": [dict(i, units=["001-01"]) for i in GOOD["ideas"]]}, CRUXES, ROOT_TEXT)
check("a unit in no idea", any("in no idea" in x and "002-01" in x and "003-01" in x for x in p), p)
p = O.check_map({**GOOD, "anchors": GOOD["anchors"][:2] + [dict(GOOD["anchors"][2], quote="A sentence the offer never wrote at all.")]}, CRUXES, ROOT_TEXT)
check("an anchor whose quote is not in the root", any("A3's quote is not in the root" in x for x in p), p)
p = O.check_map({**GOOD, "links": GOOD["links"] + [{"from": "I9", "to": "A1"}]}, CRUXES, ROOT_TEXT)
check("a link to something that does not exist", any("link 3's from (I9)" in x for x in p), p)
p = O.check_map({**GOOD, "order": ["I1", "I2"]}, CRUXES, ROOT_TEXT)
check("an order that leaves ideas out", any("order must list every idea" in x for x in p), p)
p = O.check_map({**GOOD, "anchors": GOOD["anchors"][:2], "ideas": GOOD["ideas"][:3], "order": ["I1", "I2", "I3"]}, CRUXES, ROOT_TEXT)
check("too few anchors and ideas", any("3 to 6 anchors" in x for x in p) and any("6 to 12 ideas" in x for x in p), p)

print("\n-- what it writes")
md = O.overview_md(GOOD, CRUXES, "My source", [])
check("the reading copy has a diagram of anchors, ideas and links",
      "```mermaid" in md and 'A1(["a formal protocol for dialogue"])' in md and 'I2 -- "motivates" --> A1' in md, md[:400])
check("and every unit's crux, with whether its quote was found", "| 003-01 References | reference | A bibliography. | no |" in md)
bp = O.big_picture(GOOD, CRUXES, "My source")
check("the big picture quotes the root's own words for what it asks",
      "“The goal is to constrain dialogues between generative agents with a formal protocol.”" in bp)
check("its ideas come in teaching order", bp.index("## Idea 2") < bp.index("## Idea 1") < bp.index("## Idea 3"))
check("each idea carries its sources' sentences, found in them",
      "“Debate improves factual accuracy across tasks.”" in bp)
check("a reference unit, or a quote not found, is not quoted", "A bibliography." not in bp)
check("and says what it connects to", "It motivates a formal protocol for dialogue: Debate is unconstrained." in bp)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
