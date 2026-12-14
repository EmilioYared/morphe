"""Retrieval over a small index written here. No Lean."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))

import mathindex as R  # noqa: E402

sys.stdout.reconfigure(encoding="utf-8")
ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


check("names split as Mathlib builds them", R.tokens("Real.exp_log_le") == ["real", "exp", "log", "le"], R.tokens("Real.exp_log_le"))
check("camel case splits too, stop words dropped", R.tokens("tendstoAtTop") == ["tendsto", "top"], R.tokens("tendstoAtTop"))
rows = [
    {"name": "Real.exp_pos", "kind": "theorem", "type": "∀ (x : ℝ), 0 < Real.exp x", "doc": "The exponential is positive."},
    {"name": "Real.log_le_sub_one_of_pos", "kind": "theorem", "type": "0 < x → Real.log x ≤ x - 1", "doc": ""},
    {"name": "Finset.sum_div", "kind": "theorem", "type": "(∑ i ∈ s, f i) / a = ∑ i ∈ s, f i / a", "doc": "Division distributes over a sum."},
    {"name": "Real.instLE", "kind": "instance", "type": "LE ℝ", "doc": ""},
    {"name": "Matrix.det", "kind": "def", "type": "Matrix n n R → R", "doc": "The determinant of a matrix."},
]
ix = R.Index(rows)
hit = ix.search("the exponential of each score is positive, and we divide by the sum")
names = [h["name"] for h in hit]
check("what the text is about ranks first", names[0] in ("Real.exp_pos", "Finset.sum_div"), names)
check("both relevant declarations are found", {"Real.exp_pos", "Finset.sum_div"} <= set(names), names)
check("an unrelated one is not", "Matrix.det" not in names, names)
check("instances are never retrieved", not any(h["kind"] == "instance" for h in ix.search("LE real")), ix.search("LE real"))
check("the rendering names the declaration and its signature", "`Real.exp_pos` : ∀ (x : ℝ), 0 < Real.exp x" in R.render(hit[:1]), R.render(hit[:1]))

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
