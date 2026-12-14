"""Stage 5: make converted markdown safe to teach from.

    python pipeline/refine.py work/<book>/

Runs locally on the output of any book, needs no GPU, and is idempotent.
Three passes, none of which guess at meaning:

  1. **Quarantine generated content.** MinerU writes model-authored readings of
     every figure -- prose descriptions, mermaid flowcharts, even numeric tables
     read off plots -- into <details> blocks in the markdown. They are often
     useful and sometimes wrong (a flowchart in one book asserted a data path
     the figure did not contain and its own caption contradicted), and nothing
     in the text marks them as inference rather than transcription. They move to
     a sidecar file, so nothing is lost and nothing masquerades as the book.

  2. **Normalize notation encoding.** The same operator arrives as a LaTeX
     command, a Unicode character, or both within one paragraph. This maps
     between *encodings of one symbol*, which is mechanical: inside math spans
     the LaTeX form wins, outside them the Unicode form does -- a bare \\forall
     in prose renders as the literal text "\\forall" in most markdown
     viewers. ASCII lookalikes ('^' for and, 'v' for or) are NOT touched: '^'
     is exponentiation and 'v' is a variable at least as often, so rewriting
     them would be semantic guesswork. They are counted and reported instead.

  3. **Record what is doubtful.** Each chapter gets YAML frontmatter with its
     identity and a `quality` block of measured signals -- unbalanced math
     delimiters, OCR letter/digit intrusions, paragraphs that stop without
     terminal punctuation, text volume against the book's own median. These are
     signals, not proof of damage. Their purpose is to let a downstream reader
     say "the source is unreliable here" instead of silently inventing a repair,
     which is what a language model does with a truncated sentence.

The frontmatter also carries book/chapter/pages and prev/next links, so a
reader can walk the chapters in order without an index.
"""

from __future__ import annotations

import argparse
import json
import re
import statistics
import sys
from pathlib import Path

# Importable as pipeline.refine and runnable as a script; the latter otherwise
# has no project root on sys.path to find its sibling modules through.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

# Encodings of one symbol. First LaTeX alias is the canonical one; every alias
# and the Unicode character are treated as the same operator. Nothing here is
# specific to a subject -- these are equivalences in the notation itself.
SYMBOLS: list[tuple[str, tuple[str, ...]]] = [
    ("∧", ("land", "wedge")),
    ("∨", ("lor", "vee")),
    ("¬", ("neg", "lnot")),
    ("⊃", ("supset",)),
    ("⊂", ("subset",)),
    ("⊆", ("subseteq",)),
    ("⊇", ("supseteq",)),
    ("→", ("to", "rightarrow")),
    ("↔", ("leftrightarrow",)),
    ("⇒", ("Rightarrow",)),
    ("⇔", ("Leftrightarrow",)),
    ("∀", ("forall",)),
    ("∃", ("exists",)),
    ("∈", ("in",)),
    ("∉", ("notin",)),
    ("∪", ("cup",)),
    ("∩", ("cap",)),
    ("∅", ("emptyset",)),
    ("×", ("times",)),
    ("÷", ("div",)),
    ("·", ("cdot",)),
    ("±", ("pm",)),
    ("≤", ("leq", "le")),
    ("≥", ("geq", "ge")),
    ("≠", ("neq", "ne")),
    ("≈", ("approx",)),
    ("≡", ("equiv",)),
    ("∞", ("infty",)),
    ("∑", ("sum",)),
    ("∏", ("prod",)),
    ("√", ("surd",)),
    ("∂", ("partial",)),
    ("∇", ("nabla",)),
    ("α", ("alpha",)), ("β", ("beta",)), ("γ", ("gamma",)),
    ("δ", ("delta",)), ("ε", ("epsilon",)), ("θ", ("theta",)),
    ("λ", ("lambda",)), ("μ", ("mu",)), ("π", ("pi",)),
    ("σ", ("sigma",)), ("φ", ("phi",)), ("ω", ("omega",)),
    ("Γ", ("Gamma",)), ("Δ", ("Delta",)), ("Θ", ("Theta",)),
    ("Λ", ("Lambda",)), ("Σ", ("Sigma",)), ("Φ", ("Phi",)),
    ("Ω", ("Omega",)),
]

UNI_TO_TEX = {u: names[0] for u, names in SYMBOLS}
TEX_TO_UNI = {n: u for u, names in SYMBOLS for n in names}
# A command name must not run into the next letter: \to is not \top, \in not \inf.
TEX_RE = re.compile(r"\\(" + "|".join(sorted(TEX_TO_UNI, key=len, reverse=True))
                    + r")(?![a-zA-Z])")
UNI_RE = re.compile("[" + "".join(re.escape(u) for u in UNI_TO_TEX) + "]")

# Opening '$' is not followed by a space and the closing one is not preceded by
# one: that is what separates '$x+y$' from a sentence about $5 and $10.
MATH_RE = re.compile(r"\$\$.+?\$\$|\$(?!\s)[^$\n]+?(?<!\s)\$", re.S)
FENCE_RE = re.compile(r"^\s*(```|~~~)")
DETAILS_RE = re.compile(r"[ \t]*<details>\s*<summary>(?P<kind>[^<]*)</summary>"
                        r"(?P<body>.*?)</details>[ \t]*\n?", re.S)

# ASCII stand-ins a converter reaches for when it loses a symbol. Reported, never
# rewritten -- in most books '^' really is exponentiation.
LOOKALIKE_RE = re.compile(r"<\s*\w+\s*[\^v]\s*\w+\s*>")
# A digit inside a word is the classic OCR substitution (G6del for Gödel).
OCR_RE = re.compile(r"\b[A-Za-z]{2,}\d[A-Za-z]{2,}\b|\b[A-Za-z]+\d[A-Za-z]+\b")
RUN_RE = re.compile(r"(.)\1{5,}")
FRONTMATTER_RE = re.compile(r"\A---\n.*?\n---\n+", re.S)


def segments(text: str):
    """Yield (kind, chunk) over the document: 'code', 'math' or 'text'.

    Fenced blocks are opened and closed by the same character only -- a '~~~~x'
    line inside a ``` block is content, not a fence.
    """
    out, fence = [], None
    buf: list[str] = []
    # keepends, and join with "": concatenating every chunk must reproduce the
    # input byte for byte. Splitting on "\n" and rejoining per chunk drops the
    # newline at each boundary, which welds a fence onto the line above it.
    for line in text.splitlines(keepends=True):
        stripped = line.lstrip()
        marker = ("```" if stripped.startswith("```")
                  else "~~~" if stripped.startswith("~~~") else None)
        if fence is None and marker:
            if buf:
                out.append(("text", "".join(buf))); buf = []
            fence, buf = marker, [line]
        elif fence is not None:
            buf.append(line)
            if marker == fence and set(stripped.rstrip()) <= set(marker):
                out.append(("code", "".join(buf))); buf, fence = [], None
        else:
            buf.append(line)
    if buf:
        out.append(("code" if fence else "text", "".join(buf)))

    for kind, chunk in out:
        if kind == "code":
            yield kind, chunk
            continue
        pos = 0
        for m in MATH_RE.finditer(chunk):
            if m.start() > pos:
                yield "text", chunk[pos:m.start()]
            yield "math", m.group(0)
            pos = m.end()
        yield "text", chunk[pos:]


def normalize_notation(text: str) -> tuple[str, int]:
    """One encoding per symbol: LaTeX inside math, Unicode outside. Code is
    never touched -- a '\\lambda' in a program listing is source, not notation."""
    parts, changes = [], 0
    for kind, chunk in segments(text):
        if kind == "code":
            parts.append(chunk)
        elif kind == "math":
            new, n = UNI_RE.subn(lambda m: "\\" + UNI_TO_TEX[m.group(0)] + " ", chunk)
            # Aliases too: \wedge and \land are one operator, and leaving both
            # in place would preserve the very split this pass exists to remove.
            new, n2 = TEX_RE.subn(
                lambda m: "\\" + UNI_TO_TEX[TEX_TO_UNI[m.group(1)]], new)
            n2 = sum(1 for m in TEX_RE.finditer(chunk)
                     if m.group(1) != UNI_TO_TEX[TEX_TO_UNI[m.group(1)]])
            # \land x, not \landx -- but do not leave a doubled space behind.
            new = re.sub(r"(\\[a-zA-Z]+) +(?=[\s})\]$])", r"\1", new)
            parts.append(new)
            changes += n + n2
        else:
            new, n = TEX_RE.subn(lambda m: TEX_TO_UNI[m.group(1)], chunk)
            parts.append(new)
            changes += n
    return "".join(parts), changes


def strip_generated(text: str) -> tuple[str, list[dict]]:
    """Lift model-authored figure readings out of the prose into a sidecar."""
    found: list[dict] = []

    def take(m: re.Match) -> str:
        body = m.group("body").strip()
        found.append({"kind": m.group("kind").strip(), "content": body})
        return ""

    return DETAILS_RE.sub(take, text), found


def prose_of(text: str) -> str:
    """The chapter with code, math and HTML removed -- what a reader reads."""
    keep = [c for k, c in segments(text) if k == "text"]
    plain = "".join(keep)
    plain = re.sub(r"<table>.*?</table>", " ", plain, flags=re.S)
    return re.sub(r"!\[[^\]]*\]\([^)]*\)", " ", plain)


def scan_quality(text: str, pages: int) -> dict:
    """Measured signals, not verdicts. Every one is computable on any book."""
    prose = prose_of(text)
    paras = [p.strip() for p in re.split(r"\n\s*\n", prose) if len(p.strip()) > 80]
    unterminated = sum(1 for p in paras if not p.rstrip().endswith((".", "?", "!", '"', ":", ")", "”")))
    body_lines = [c for k, c in segments(text) if k == "text"]
    odd_math = sum(1 for line in "".join(body_lines).split("\n")
                   if line.count("$") % 2)
    math_chunks = [c for k, c in segments(text) if k == "math"]
    unbalanced = sum(1 for c in math_chunks
                     if c.count("(") != c.count(")") or c.count("{") != c.count("}"))

    # Split *within one context*. Unicode in prose and LaTeX in math is the
    # normalized state, not a defect, so comparing across the two would report
    # correct output as broken. What matters is two spellings in one place.
    math_txt = "".join(c for k, c in segments(text) if k == "math")
    prose_txt = "".join(c for k, c in segments(text) if k == "text")
    splits: dict[str, dict] = {}
    for uni, names in SYMBOLS:
        for ctx_name, ctx in (("math", math_txt), ("prose", prose_txt)):
            seen = {}
            if uni in ctx:
                seen[uni] = ctx.count(uni)
            for n in names:
                c = len(re.findall(r"\\" + n + r"(?![a-zA-Z])", ctx))
                if c:
                    seen["\\" + n] = c
            if len(seen) > 1:
                splits.setdefault(uni, {})[ctx_name] = seen

    return {
        "chars": len(text),
        "pages": pages,
        "chars_per_page": round(len(text) / max(pages, 1)),
        "paragraphs": len(paras),
        "unterminated_paragraphs": unterminated,
        "unterminated_ratio": round(unterminated / len(paras), 3) if paras else 0.0,
        "odd_dollar_lines": odd_math,
        "unbalanced_math_spans": unbalanced,
        "ocr_digit_in_word": len(set(OCR_RE.findall(prose))),
        "char_runs": len(RUN_RE.findall(prose)),
        "ascii_operator_suspects": len(LOOKALIKE_RE.findall(text)),
        "notation_splits": splits,
        "html_tables": text.count("<table>"),
    }


def flags_for(q: dict, median_cpp: float) -> list[str]:
    """Turn signals into named concerns. Thresholds are deliberately loose --
    a flag means 'look here', not 'this is broken'."""
    f = []
    if median_cpp and q["chars_per_page"] < 0.55 * median_cpp:
        f.append("sparse-text")
    if q["unterminated_ratio"] > 0.25:
        f.append("truncated-paragraphs")
    if q["odd_dollar_lines"]:
        f.append("unbalanced-math-delimiters")
    if q["unbalanced_math_spans"]:
        f.append("unbalanced-brackets-in-math")
    if q["ocr_digit_in_word"] > 3:
        f.append("ocr-substitutions")
    if q["ascii_operator_suspects"]:
        f.append("ascii-operator-substitutes")
    if q["char_runs"]:
        f.append("repeated-character-runs")
    return f


def yaml_escape(s: str) -> str:
    return '"' + s.replace("\\", "\\\\").replace('"', '\\"') + '"'


def yaml_scalar(v) -> str:
    """Python's True/False are valid YAML 1.1 but read as odd in a vault."""
    return {True: "true", False: "false"}.get(v, v) if isinstance(v, bool) else v


def frontmatter(meta: dict) -> str:
    lines = ["---"]
    for k, v in meta.items():
        if isinstance(v, dict):
            lines.append("%s:" % k)
            for k2, v2 in v.items():
                if isinstance(v2, dict):
                    lines.append("  %s:" % k2)
                    for k3, v3 in v2.items():
                        lines.append("    %s: %s" % (yaml_escape(str(k3)), v3))
                elif isinstance(v2, list):
                    lines.append("  %s: [%s]" % (k2, ", ".join(yaml_escape(x) for x in v2)))
                else:
                    lines.append("  %s: %s" % (k2, yaml_scalar(v2)))
        elif isinstance(v, list):
            lines.append("%s: [%s]" % (k, ", ".join(yaml_escape(x) for x in v)))
        elif isinstance(v, str):
            lines.append("%s: %s" % (k, yaml_escape(v)))
        else:
            lines.append("%s: %s" % (k, yaml_scalar(v)))
    return "\n".join(lines) + "\n---\n\n"


def refine_book(out_dir, *, keep_generated: bool = False,
                normalize: bool = True) -> dict:
    """Refine every chapter of one converted book, in place and idempotently."""
    out_dir = Path(out_dir)
    md_dir = out_dir / "markdown"
    man_path = md_dir / "convert_manifest.json"
    if not man_path.is_file():
        raise FileNotFoundError(man_path)
    man = json.loads(man_path.read_text(encoding="utf-8"))
    chapters = sorted(man["chapters"], key=lambda c: c["index"])

    book = out_dir.name
    stems = {c["index"]: Path(c["file"]).stem for c in chapters}
    present = [c for c in chapters if (md_dir / (stems[c["index"]] + ".md")).is_file()]

    # Carried forward, not rebuilt: a second pass finds no <details> to lift
    # (the first one took them), and the frontmatter must still report how many
    # this chapter has. Frontmatter describes the chapter; the report describes
    # the run.
    side_path = out_dir / "figure_descriptions.json"
    sidecar: dict[str, list[dict]] = {}
    if side_path.is_file():
        try:
            sidecar = json.loads(side_path.read_text(encoding="utf-8"))
        except ValueError:
            sidecar = {}

    # Refine everything first, then measure. Judging a chapter against the
    # book's median only works if both sides are in the same state -- measuring
    # raw text on the first run and refined text on the second made the
    # frontmatter differ between two passes over identical input.
    done: dict[int, tuple[Path, str, list[dict], int]] = {}
    for ch in present:
        p = md_dir / (stems[ch["index"]] + ".md")
        text = FRONTMATTER_RE.sub("", p.read_text(encoding="utf-8"))
        gen: list[dict] = []
        if not keep_generated:
            text, gen = strip_generated(text)
            text = re.sub(r"\n{3,}", "\n\n", text)
        changes = 0
        if normalize:
            text, changes = normalize_notation(text)
        done[ch["index"]] = (p, text, gen, changes)

    median_cpp = statistics.median(
        [len(t) / max(ch.get("pages") or 1, 1)
         for ch in present for _, t, _, _ in [done[ch["index"]]]]) if present else 0

    # Imported here, not at module scope: mathcheck needs segments() from this
    # module, and a top-level import in both directions is a cycle.
    from pipeline import mathcheck

    report, order = [], [c["index"] for c in present]
    math_chapters, math_formulas = [], {}
    for pos, ch in enumerate(present):
        idx = ch["index"]
        p, text, gen, changes = done[idx]
        q = scan_quality(text, ch.get("pages") or 1)
        formulas, fcounts = mathcheck.check_text(text)
        if formulas:
            math_formulas[stems[idx]] = formulas
        math_chapters.append(mathcheck.chapter_record(ch, stems[idx], formulas, fcounts))
        flagged_formulas = sum(1 for f in formulas if f["issues"])
        fl = flags_for(q, median_cpp)
        meta = {
            "book": book,
            "chapter": idx,
            "title": ch["title"],
            "source_pages": "%s-%s" % (ch.get("start_page"), ch.get("end_page")),
            "pages": ch.get("pages"),
            "prev": "[[%s]]" % stems[order[pos - 1]] if pos else "",
            "next": "[[%s]]" % stems[order[pos + 1]] if pos + 1 < len(order) else "",
            "quality": {
                "flags": fl,
                "chars_per_page": q["chars_per_page"],
                "book_median_chars_per_page": round(median_cpp),
                "unterminated_paragraph_ratio": q["unterminated_ratio"],
                "ocr_digit_in_word": q["ocr_digit_in_word"],
                "unbalanced_math_spans": q["unbalanced_math_spans"],
                "ascii_operator_suspects": q["ascii_operator_suspects"],
                "figures_quarantined": len(gen) or len(sidecar.get(stems[idx], [])),
                "notation_normalized": bool(normalize),
                "math_formulas": len(formulas),
                "math_flagged": flagged_formulas,
            },
        }
        if flagged_formulas:
            meta["quality"]["flags"] = fl + ["math-structure-errors"]
        if gen:
            sidecar[stems[idx]] = gen
        p.write_text(frontmatter(meta) + text.strip() + "\n", encoding="utf-8")
        report.append({"index": idx, "title": ch["title"], "file": p.name,
                       "flags": fl, "generated_removed": len(gen),
                       "normalized": changes, **{k: q[k] for k in
                       ("chars_per_page", "unterminated_ratio",
                        "ocr_digit_in_word", "ascii_operator_suspects",
                        "notation_splits")}})

    if sidecar:
        (out_dir / "figure_descriptions.json").write_text(
            json.dumps(sidecar, indent=1, ensure_ascii=False), encoding="utf-8")
    math = mathcheck.write_reports(out_dir, math_chapters, math_formulas)

    summary = {
        "book": book,
        "chapters": len(report),
        "median_chars_per_page": round(median_cpp),
        "generated_blocks_removed": sum(r["generated_removed"] for r in report),
        "symbols_normalized": sum(r["normalized"] for r in report),
        "chapters_flagged": sum(1 for r in report if r["flags"]),
        "math_formulas": math["formulas"],
        "math_flagged": math["flagged"],
        "math_issue_counts": math["issue_counts"],
        "flag_counts": {f: sum(1 for r in report if f in r["flags"])
                        for f in sorted({f for r in report for f in r["flags"]})},
        "chapters_detail": report,
    }
    (out_dir / "quality_report.json").write_text(
        json.dumps(summary, indent=1, ensure_ascii=False), encoding="utf-8")
    return summary


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("out_dir", help="a converted book directory (holds markdown/)")
    ap.add_argument("--keep-generated", action="store_true",
                    help="leave the model's figure readings in the prose")
    ap.add_argument("--no-normalize", action="store_true",
                    help="do not unify notation encodings")
    ap.add_argument("--assemble", action="store_true",
                    help="restitch book.md afterwards")
    a = ap.parse_args()

    s = refine_book(a.out_dir, keep_generated=a.keep_generated,
                    normalize=not a.no_normalize)
    print("%s: %d chapters | %d generated blocks quarantined | %d symbols normalized"
          % (s["book"], s["chapters"], s["generated_blocks_removed"],
             s["symbols_normalized"]))
    print("flagged %d chapter(s): %s" % (s["chapters_flagged"],
          ", ".join("%s=%d" % kv for kv in s["flag_counts"].items()) or "none"))
    print("maths: %d formulas, %d structurally flagged%s"
          % (s["math_formulas"], s["math_flagged"],
             (" (" + ", ".join("%s=%d" % kv for kv in s["math_issue_counts"].items()) + ")")
             if s["math_issue_counts"] else ""))
    for r in s["chapters_detail"]:
        if r["flags"]:
            print("  %2d. %-44s %s" % (r["index"], r["title"][:44], ",".join(r["flags"])))

    if a.assemble:
        import sys
        sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
        from pipeline.assemble import assemble
        out = Path(a.out_dir)
        info = assemble(out / "markdown", out / "book.md")
        print("%s (%d chapters, %d chars)"
              % (info["file"], info["chapters"], info["chars"]))


if __name__ == "__main__":
    main()
