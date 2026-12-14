"""Structural validation of the maths in converted markdown.

    python pipeline/mathcheck.py work/<book>/

Every check here is structural: it asks whether a formula is *well formed*, never
whether it is *true*. That distinction is what keeps this usable on any book --
knowing that `\\left(` needs a `\\right)` requires no subject knowledge, while
knowing that an axiom should read `((a-b)+a)` requires reading the source page.

The checks catch a real class of converter error. A vision model transcribing a
formula drops or invents a delimiter far more often than it garbles a word,
because a paren is a few dozen pixels; on one book a converter turned
`((a-b)+a)` into `(a-b)+a` while getting every character around it right. That
is invisible to prose-level quality signals and obvious to a bracket counter.

Nothing is rewritten. A formula that fails a check is recorded with its location
so a human, or a second pass, can look at the page.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from pipeline.refine import segments  # noqa: E402

# Characters that belong in mathematics. Anything outside this repertoire inside
# a formula is more likely a misread glyph than notation -- '¥' for '∀' is a
# real example. Latin-1 is admitted only for its letters and its handful of
# genuine maths symbols, so the currency signs stay suspect.
LATIN1_OK = set("±°µ·×÷¬¹²³¼½¾")
ALLOWED_RANGES = (
    (0x20, 0x7E),      # ASCII printable
    (0xC0, 0xFF),      # accented letters
    (0x0370, 0x03FF),  # Greek
    (0x2000, 0x206F),  # general punctuation: dashes, primes, thin spaces
    (0x2070, 0x209F),  # super/subscripts
    (0x20D0, 0x20FF),  # combining marks for symbols
    (0x2100, 0x214F),  # letterlike: ℝ ℕ ℵ
    (0x2150, 0x218F),  # number forms
    (0x2190, 0x21FF),  # arrows
    (0x2200, 0x22FF),  # mathematical operators
    (0x2300, 0x23FF),  # misc technical
    (0x25A0, 0x25FF),  # geometric shapes
    (0x2600, 0x26FF),  # misc symbols (♭ ♯ appear in music theory)
    (0x27C0, 0x27EF),  # misc mathematical symbols A
    (0x2900, 0x297F),  # supplemental arrows
    (0x2A00, 0x2AFF),  # supplemental mathematical operators
    (0x1D400, 0x1D7FF),  # mathematical alphanumeric symbols
)

PAIRS = (("{", "}", "unbalanced-braces"),
         ("(", ")", "unbalanced-parens"),
         ("[", "]", "unbalanced-brackets"))

# A formula that stops on a binary operator is usually one that got cut off.
# '<' and '>' are deliberately absent: they close angle-bracket notation at
# least as often as they compare, and including them made this rule 87% false
# positives on the first book it met.
TRAILING_OP_RE = re.compile(r"(?:[+\-*/=^_,]|\\(?:cdot|times|div|leq|geq|neq|"
                            r"land|lor|to|rightarrow|supset|equiv|approx|pm))\s*$")
# A formula that is nothing but one symbol is a book naming that symbol, not a
# truncated expression.
LONE_TOKEN_RE = re.compile(r"^\s*(?:\\[a-zA-Z]+|.)\s*$")
LEFT_RE = re.compile(r"\\left(?![a-zA-Z])")
RIGHT_RE = re.compile(r"\\right(?![a-zA-Z])")
BEGIN_RE = re.compile(r"\\begin\s*\{([^}]*)\}")
END_RE = re.compile(r"\\end\s*\{([^}]*)\}")
# \{ and \} are literal braces, not grouping; the same for the other pairs.
ESCAPED_RE = re.compile(r"\\[{}()\[\]$]")
CMD_RE = re.compile(r"\\[a-zA-Z]+")
DOUBLE_SCRIPT_RE = re.compile(r"(?<![\^_])([\^_])(?:\{[^{}]*\}|\\?[A-Za-z0-9])\s*\1")


def allowed_char(ch: str) -> bool:
    if ch in LATIN1_OK or ch in "\n\t":
        return True
    o = ord(ch)
    return any(lo <= o <= hi for lo, hi in ALLOWED_RANGES)


def strip_delimiters(raw: str) -> str:
    """'$$x$$' and '$x$' -> 'x'."""
    s = raw.strip()
    for d in ("$$", "$"):
        if s.startswith(d) and s.endswith(d) and len(s) > 2 * len(d):
            return s[len(d):-len(d)]
    return s


def validate(latex: str) -> list[str]:
    """Issue codes for one formula body. Empty list means structurally sound."""
    issues = []
    body = ESCAPED_RE.sub("", latex)

    if not latex.strip():
        return ["empty"]
    for open_c, close_c, code in PAIRS:
        if body.count(open_c) != body.count(close_c):
            issues.append(code)
    if len(LEFT_RE.findall(body)) != len(RIGHT_RE.findall(body)):
        issues.append("left-right-mismatch")
    if sorted(BEGIN_RE.findall(body)) != sorted(END_RE.findall(body)):
        issues.append("begin-end-mismatch")
    if "$" in body:
        issues.append("stray-dollar")
    if TRAILING_OP_RE.search(latex.strip()) and not LONE_TOKEN_RE.match(latex):
        issues.append("trailing-operator")
    if DOUBLE_SCRIPT_RE.search(body):
        issues.append("double-script")
    bad = sorted({c for c in latex if not allowed_char(c)})
    if bad:
        issues.append("suspect-character:" + "".join(bad))
    return issues


def find_formulas(text: str) -> list[dict]:
    """Every maths span in a chapter, with where it is. Code blocks are skipped:
    a '$' in a program listing is a shell variable, not a delimiter."""
    out, offset = [], 0
    for kind, chunk in segments(text):
        if kind == "math":
            latex = strip_delimiters(chunk)
            out.append({
                "kind": "display" if chunk.strip().startswith("$$") else "inline",
                "latex": latex,
                "line": text.count("\n", 0, offset) + 1,
                "issues": validate(latex),
            })
        offset += len(chunk)
    return out


def check_text(text: str) -> tuple[list[dict], dict]:
    formulas = find_formulas(text)
    counts: dict[str, int] = {}
    for f in formulas:
        for i in f["issues"]:
            key = i.split(":")[0]
            counts[key] = counts.get(key, 0) + 1
    return formulas, counts


def write_reports(out_dir, per_chapter: list[dict],
                  all_formulas: dict[str, list[dict]]) -> dict:
    """Shared by the standalone command and by stage 5, so the two can never
    disagree about what the numbers mean."""
    out_dir = Path(out_dir)
    totals: dict[str, int] = {}
    for c in per_chapter:
        for k, v in c["issues"].items():
            totals[k] = totals.get(k, 0) + v
    summary = {
        "book": out_dir.name,
        "formulas": sum(c["formulas"] for c in per_chapter),
        "flagged": sum(c["flagged"] for c in per_chapter),
        "issue_counts": dict(sorted(totals.items(), key=lambda kv: -kv[1])),
        "chapters": per_chapter,
    }
    (out_dir / "formulas.json").write_text(
        json.dumps(all_formulas, indent=1, ensure_ascii=False), encoding="utf-8")
    (out_dir / "math_report.json").write_text(
        json.dumps(summary, indent=1, ensure_ascii=False), encoding="utf-8")
    return summary


def chapter_record(ch: dict, stem: str, formulas: list[dict],
                   counts: dict) -> dict:
    return {"index": ch["index"], "title": ch["title"], "stem": stem,
            "formulas": len(formulas),
            "flagged": sum(1 for f in formulas if f["issues"]),
            "issues": counts}


def check_book(out_dir) -> dict:
    """Validate every chapter of a converted book; write formulas.json."""
    out_dir = Path(out_dir)
    md_dir = out_dir / "markdown"
    man = json.loads((md_dir / "convert_manifest.json").read_text(encoding="utf-8"))

    per_chapter, all_formulas = [], {}
    for ch in sorted(man["chapters"], key=lambda c: c["index"]):
        stem = Path(ch["file"]).stem
        p = md_dir / (stem + ".md")
        if not p.is_file():
            continue
        formulas, counts = check_text(p.read_text(encoding="utf-8"))
        if formulas:
            all_formulas[stem] = formulas
        per_chapter.append(chapter_record(ch, stem, formulas, counts))
    return write_reports(out_dir, per_chapter, all_formulas)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("out_dir")
    ap.add_argument("--show", type=int, default=12,
                    help="print this many flagged formulas")
    a = ap.parse_args()
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass

    s = check_book(a.out_dir)
    pct = 100 * s["flagged"] / s["formulas"] if s["formulas"] else 0
    print("%s: %d formulas, %d flagged (%.1f%%)"
          % (s["book"], s["formulas"], s["flagged"], pct))
    for k, v in s["issue_counts"].items():
        print("  %-24s %d" % (k, v))

    shown = 0
    formulas = json.loads((Path(a.out_dir) / "formulas.json").read_text(encoding="utf-8"))
    print()
    for stem, fs in formulas.items():
        for f in fs:
            if f["issues"] and shown < a.show:
                print("  %s:%d  %s" % (stem[:34], f["line"], ",".join(f["issues"])))
                print("      %s" % f["latex"][:130])
                shown += 1


if __name__ == "__main__":
    main()
