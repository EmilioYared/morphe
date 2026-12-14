"""What the kernel imports must be what the kernel is sent.

A module the notebook imports but that `STAGE_MODULES` does not upload fails
on Kaggle, after the queue, the install and the model download -- so the
cheapest possible check belongs here instead. The same applies in reverse:
a module uploaded that nothing imports is weight on a flaky link.

This also pins the division of labour. The kernel turns pages into markdown
and sends MinerU's output home. Outlining, stitching and every later
decision are local, because each of them is seconds of CPU and putting them
behind a GPU meant paying hours to change a stitching rule -- and meant the
block lists, whose page index is the only record of which page a line came
from, were read and discarded in the same session.
"""
import ast
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "pipeline"))

import kaggle_notebook as nb  # noqa: E402

from pipeline.kaggle_api import STAGE_MODULES  # noqa: E402

PIPELINE = ROOT / "pipeline"

# Present on Kaggle without being uploaded: the image ships torch, and the
# install cell adds the rest.
PROVIDED = {"torch", "pymupdf", "fitz", "mineru", "vllm", "numpy", "PIL"}

# Moved local, and must stay there. Each one is CPU work that was costing
# GPU time to iterate on.
LOCAL_ONLY = {"outline", "split", "assemble", "refine", "mathcheck",
              "pageassemble", "pagebook"}

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


def code_cells() -> list[tuple[str, str]]:
    return [(name, getattr(nb, name)) for name in dir(nb)
            if name.isupper() and isinstance(getattr(nb, name), str)
            and any(k == "code" and v is getattr(nb, name) for k, v in nb.CELLS)]


def imported(source: str) -> set[str]:
    """Top-level module names a cell imports, including inside functions."""
    names: set[str] = set()
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Import):
            names |= {a.name.split(".")[0] for a in node.names}
        elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
            names.add(node.module.split(".")[0])
    return names


cells = code_cells()
print("\n-- every code cell is valid python")
check("there are code cells to check", len(cells) >= 5, len(cells))
for name, src in cells:
    try:
        ast.parse(src)
        check("%s parses" % name, True)
    except SyntaxError as e:
        check("%s parses" % name, False, "%s line %s" % (e.msg, e.lineno))

all_imports: set[str] = set()
for _, src in cells:
    all_imports |= imported(src)

local = {n for n in all_imports
         if n not in sys.stdlib_module_names and n not in PROVIDED}
uploaded = {Path(m).stem for m in STAGE_MODULES}

print("\n-- what it imports is what it gets")
check("every module the kernel imports is uploaded",
      local <= uploaded, "not uploaded: %s" % sorted(local - uploaded))
check("and nothing is uploaded that it does not import",
      uploaded <= local, "unused upload: %s" % sorted(uploaded - local))
check("every uploaded module exists",
      all((PIPELINE / m).exists() for m in STAGE_MODULES),
      [m for m in STAGE_MODULES if not (PIPELINE / m).exists()])

print("\n-- the uploaded modules carry nothing heavy")
for module in STAGE_MODULES:
    deps = imported((PIPELINE / module).read_text(encoding="utf-8"))
    heavy = {d for d in deps
             if d not in sys.stdlib_module_names and d not in PROVIDED
             and d not in uploaded and d != "pipeline"}
    check("%s needs only stdlib and pymupdf" % module, not heavy, sorted(heavy))

print("\n-- the kernel does pages to markdown, and stops")
check("it cuts the book into page batches", "pagesplit" in all_imports, sorted(all_imports))
for name in sorted(LOCAL_ONLY):
    check("it does not %s" % name, name not in all_imports)

source = "\n".join(src for _, src in cells)
check("nothing is stitched up there", "book.md" not in source)
check("mineru's own output is what comes home", "MINERU_OUT" in source and "mineru" in source)
check("the block lists come home too, not just the markdown",
      "_content_list.json" in source, "nothing counts the block lists")

print("\n-- the kernel's result and the client agree on key names")
# Renaming `chapters_converted` to `parts_converted` in the kernel without
# touching the client threw a KeyError *after* a finished 541-page
# conversion. The zip was already extracted so nothing was lost, but the
# run reported as a crash. These two halves talk across a network and a
# JSON file, so nothing else checks that they still speak the same language.
package = next(src for name, src in cells if name == "PACKAGE")
written: set[str] = set()
for node in ast.walk(ast.parse(package)):
    if (isinstance(node, ast.Assign) and isinstance(node.value, ast.Dict)
            and any(getattr(t, "id", None) == "result" for t in node.targets)):
        written = {k.value for k in node.value.keys
                   if isinstance(k, ast.Constant) and isinstance(k.value, str)}

check("the kernel writes a result dict", len(written) >= 8, sorted(written))
needed = {"parts_converted", "parts_total", "parts_missing",
          "s_per_page", "seconds", "shards", "pages"}
check("and it carries everything the client reports on",
      needed <= written, "missing: %s" % sorted(needed - written))

api_src = (PIPELINE / "kaggle_api.py").read_text(encoding="utf-8")
read_plain: set[str] = set()
for node in ast.walk(ast.parse(api_src)):
    # `result["x"]` with no fallback is the shape that crashed.
    if (isinstance(node, ast.Subscript) and getattr(node.value, "id", None) == "result"
            and isinstance(node.slice, ast.Constant) and isinstance(node.slice.value, str)):
        read_plain.add(node.slice.value)
check("the client reads no result key without a fallback",
      read_plain <= written,
      "read but never written: %s" % sorted(read_plain - written))

print("\n-- the config cell survives being rewritten")
# `_apply_config` replaces the value on any `KEY = value` line whose key it
# was given. A constant it was not given must come through untouched, or the
# kernel dies on a NameError after the queue and the install.
from pipeline.kaggle_api import _apply_config  # noqa: E402

sent = {"SLUG": "x", "BACKEND": "vlm-engine", "METHOD": "ocr",
        "SHARDS": 0, "ONLY": []}
rewritten = "".join(_apply_config(line + "\n", sent) for line in nb.CONFIG.split("\n"))
check("BATCH_PAGES comes through the rewrite intact",
      "BATCH_PAGES = 25" in rewritten,
      [l for l in rewritten.split("\n") if "BATCH_PAGES" in l])
import re as _re  # noqa: E402

for key, value in sent.items():
    check("%s was substituted" % key,
          _re.search(r"^%s\s*= %s(\s|#|$)" % (key, _re.escape(repr(value))),
                     rewritten, _re.M) is not None,
          [l for l in rewritten.split("\n") if l.startswith(key)])
check("the trailing comments were kept",
      "# 0 = one MinerU process per visible GPU" in rewritten)

print("\n-- a book with no parseable contents still converts")
# This gate used to raise. It was right when the kernel split by chapter: an
# unparseable contents list meant an hour of GPU on one undivided blob. With
# flat page batches the outline is applied locally afterwards, so refusing
# would only turn a readable book away.
import tempfile  # noqa: E402

import pymupdf  # noqa: E402

from pipeline.kaggle_api import preflight  # noqa: E402

with tempfile.TemporaryDirectory() as tmp:
    blank = Path(tmp) / "no-contents.pdf"
    doc = pymupdf.open()
    for i in range(4):
        doc.new_page().insert_text((72, 120), "body text %d, no contents page" % i)
    doc.save(blank)
    doc.close()
    try:
        res = preflight(blank, Path(tmp))
        check("preflight reports instead of refusing", True,
              "%s chapters" % len(res.get("chapters", [])))
        check("and still writes the outline local assembly needs",
              (Path(tmp) / "outline.json").exists())
    except Exception as e:
        check("preflight reports instead of refusing", False, "%s: %s" % (type(e).__name__, e))

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
