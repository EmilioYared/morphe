"""Structural maths validation, on invented formulas.

Both directions matter: a check that fires on everything is as useless as one
that never fires, so every rule is tested against a formula it must flag and a
formula it must leave alone.
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from pipeline.mathcheck import (check_text, find_formulas,  # noqa: E402
                                strip_delimiters, validate)

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


def has(latex, code):
    return any(i.split(":")[0] == code for i in validate(latex))


print("\n-- clean formulas raise nothing")
for good in [r"a + b = c",
             r"\forall a: \forall b: (a + Sb) = S(a + b)",
             r"\frac{x^2}{y_1}",
             r"\left( \frac{a}{b} \right)",
             r"\begin{cases} x & y \\ z & w \end{cases}",
             r"\{ x \mid x \in \mathbb{N} \}",
             r"x \in \mathbb{R}, \; \alpha \leq \beta",
             r"P(A \cap B) = P(A)P(B)",
             r"a_1^2 + a_2^2",
             r"\sqrt{x} \cdot 2^{n+1}"]:
    check("clean: %s" % good[:38], validate(good) == [], validate(good))

print("\n-- each rule fires on its own defect")
cases = [
    (r"(a-b)+a)", "unbalanced-parens"),
    (r"\frac{x}{y", "unbalanced-braces"),
    (r"[0, 1", "unbalanced-brackets"),
    (r"\left( x", "left-right-mismatch"),
    (r"\begin{cases} x", "begin-end-mismatch"),
    (r"a + b $ c", "stray-dollar"),
    (r"x + y =", "trailing-operator"),
    (r"x^2^3", "double-script"),
    ("¥a: Sa = 0", "suspect-character"),
    ("", "empty"),
]
for latex, code in cases:
    check("%-22s -> %s" % (latex[:22], code), has(latex, code), validate(latex))

print("\n-- rules do not fire where they should not")
check("escaped braces are literals, not grouping",
      validate(r"\{ a \} \cup \{ b \}") == [], validate(r"\{ a \} \cup \{ b \}"))
check("escaped parens are literals",
      validate(r"\left\( a \right\)") == [], validate(r"\left\( a \right\)"))
check("a trailing variable is not a trailing operator",
      not has(r"x + y", "trailing-operator"))
check("angle-bracket notation is not a trailing operator",
      not has(r"<P \land Q>", "trailing-operator"), validate(r"<P \land Q>"))
check("an inequality closing a formula is not flagged",
      not has(r"\langle x, y \rangle", "trailing-operator"))
check("a lone symbol is a book naming it, not a truncation",
      not has(r"\supset", "trailing-operator"), validate(r"\supset"))
check("a lone character is not a truncation", not has("=", "trailing-operator"))
check("but a real truncation still fires", has(r"x \land y \lor", "trailing-operator"))
check("subscript then superscript is legal",
      not has(r"x_i^2", "double-script"), validate(r"x_i^2"))
check("greek is not suspect", validate(r"\alpha + β") == [], validate(r"\alpha + β"))
check("blackboard and arrows are not suspect",
      validate(r"f: \mathbb{N} → ℝ") == [], validate(r"f: \mathbb{N} → ℝ"))
check("degrees and plus-minus are not suspect",
      validate(r"90° \pm 2 · x") == [], validate(r"90° \pm 2 · x"))
check("currency inside maths is suspect", has(r"¥ + £", "suspect-character"))
check("prime marks are not suspect", validate("x′ + y″") == [], validate("x′ + y″"))

print("\n-- delimiters")
check("display stripped", strip_delimiters("$$x+y$$") == "x+y")
check("inline stripped", strip_delimiters("$x+y$") == "x+y")
check("bare left alone", strip_delimiters("x+y") == "x+y")
check("lone dollar not eaten", strip_delimiters("$") == "$")

print("\n-- extraction from a document")
doc = ("Prose with $a + b$ inline.\n\n"
       "$$\\frac{x}{y}$$\n\n"
       "```bash\necho $PATH and $HOME\n```\n\n"
       "More prose with $c^2$ and a broken $(d + e$ here.\n")
fs = find_formulas(doc)
check("found the real formulas", len(fs) >= 3, [f["latex"] for f in fs])
check("shell variables in code are not formulas",
      not any("PATH" in f["latex"] for f in fs), [f["latex"] for f in fs])
check("display kind detected", any(f["kind"] == "display" for f in fs),
      [f["kind"] for f in fs])
check("inline kind detected", any(f["kind"] == "inline" for f in fs))
check("line numbers are plausible",
      all(1 <= f["line"] <= doc.count("\n") + 1 for f in fs), [f["line"] for f in fs])

fs, counts = check_text("$x+y$ and $$a}$$")
check("counts aggregate by issue code", counts.get("unbalanced-braces") == 1, counts)
check("clean formula stays clean", fs[0]["issues"] == [], fs[0])

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
