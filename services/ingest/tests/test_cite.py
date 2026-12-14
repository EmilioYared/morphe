"""The citation stage, run from a paper's stitched text: where it looks, and what it says when it
cannot look."""

import json
import os
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "pipeline"))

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


with tempfile.TemporaryDirectory() as tmp:
    lib = Path(tmp) / "library"
    paper = lib / "Papers" / "A paper"
    paper.mkdir(parents=True)
    (paper / "book.md").write_text("# A paper\n\nText.\n", encoding="utf-8")
    (paper / "source.json").write_text(json.dumps({"kind": "paper", "title": "A paper"}), encoding="utf-8")
    other = lib / "Books" / "A book"
    other.mkdir(parents=True)
    (other / "book.md").write_text("As Smith et al. showed in their study of graph structure, ...", encoding="utf-8")
    (other / "source.json").write_text(json.dumps({"kind": "book", "title": "A book"}), encoding="utf-8")
    os.environ["KE_LIBRARY"] = str(lib)

    import importlib
    import cite
    importlib.reload(cite)

    print("\n-- it finds the library the app was pointed at")
    check("KE_LIBRARY is the library", cite.LIBRARY == lib)
    titles = {t["title"] for t in cite.library_titles()}
    check("and every source in it with a title", titles == {"A paper", "A book"}, titles)

    print("\n-- with no outline, it says so and does not fail")
    r = cite.for_book(paper / "book.md")
    check("no references", r["references"] == [] and r["references_found"] == 0)
    check("and why", "outline" in r.get("why", ""), r)

    print("\n-- with an outline but no PDF, it still searches who cites it")
    (paper / "outline.json").write_text(json.dumps({"pdf": "", "meta": {"title": "Graph structure", "first_author": "Jane Smith"}, "chapters": []}), encoding="utf-8")
    r = cite.for_book(paper / "book.md")
    check("no references", r["references"] == [])
    check("why: the PDF", "PDF" in r.get("why", ""), r)
    check("cited-by is a list", isinstance(r["cited_by"], list))

    print("\n-- the command line prints JSON")
    import io
    from contextlib import redirect_stdout
    buf = io.StringIO()
    with redirect_stdout(buf):
        code = cite.main([str(paper / "book.md"), "--json"])
    out = json.loads(buf.getvalue())
    check("exit 0 and the record's keys", code == 0 and {"references", "links_out", "cited_by"} <= set(out), out)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
