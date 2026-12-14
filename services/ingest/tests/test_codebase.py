"""The codebase stage, without a model and without a network.

Everything here is the part that would still be wrong if the extractor
were perfect: what gets read, what order it is read in, and whether the
stitched file collides with the partitioner that has to cut it.

Most of these exist because the thing they check was wrong once. Each
such case says so, because a check whose reason is lost gets deleted by
the next person who finds it inconvenient.
"""
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "pipeline"))

from pipeline.codebase import (GITHUB, LANG, MAX_FILE_BYTES,  # noqa: E402
                               SKIP_DIRS, _demote, _file_rank, _rank,
                               resolve, stitch, survey, walk)

n = 0


def test(name, fn):
    global n
    fn()
    n += 1
    print("  ok   %s" % name)


def repo(files: dict[str, str]) -> Path:
    """A throwaway repository. Keys are relative paths."""
    d = Path(tempfile.mkdtemp(prefix="ke-cb-"))
    for rel, text in files.items():
        p = d / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8")
    return d


# ------------------------------------------------------------ what is read

def t_skips_the_environment():
    """The reason this module has an exclusion list at all.

    The repository it was first run against is 123 MB on disk and 396 KB
    of source; the difference is a virtualenv, a mypy cache and 1,742
    `.pyc` files. A walker that reads everything reads the standard
    library.
    """
    d = repo({
        "app.py": "print(1)\n",
        ".venv/lib/site-packages/numpy/core.py": "x = 1\n",
        "node_modules/left-pad/index.js": "module.exports = 1\n",
        "__pycache__/app.cpython-311.pyc": "\x00binary",
        ".mypy_cache/3.11/app.data.json": "{}",
        "build/out.js": "1",
        ".git/config": "[core]",
    })
    got = {f["path"] for f in walk(d)}
    assert got == {"app.py"}, got


def t_skips_binaries_and_lockfiles():
    d = repo({
        "main.py": "x = 1\n",
        "logo.png": "\x89PNG",
        "package-lock.json": "{}",
        "bundle.min.js": "!function(){}()",
        "notes.md": "# hi\n",
    })
    got = {f["path"] for f in walk(d)}
    assert got == {"main.py", "notes.md"}, got


def t_classifies_prose_code_and_data():
    d = repo({
        "README.md": "# r\n",
        "main.py": "x = 1\n",
        "fixtures/map01.txt": "1 2 3\n",
    })
    kinds = {f["path"]: f["kind"] for f in walk(d)}
    assert kinds["README.md"] == "prose"
    assert kinds["main.py"] == "code"
    # Data is counted and named, never reproduced: twenty-five fixture
    # maps say nothing a reader needs and would be a quarter of the text.
    assert kinds["fixtures/map01.txt"] == "data"


def t_oversized_is_flagged_not_read():
    d = repo({"generated.py": "x = 1\n" * (MAX_FILE_BYTES // 3)})
    f = walk(d)[0]
    assert f["oversized"] is True
    out = d / "book.md"
    stitch(d, "s", "s", str(d), out)
    body = out.read_text(encoding="utf-8")
    assert "Not reproduced" in body, "held files are named"
    assert "x = 1\nx = 1" not in body, "and not pasted in"


# -------------------------------------------------------------- the order

def t_docs_first_tests_last():
    """Documentation is the system summary somebody already wrote; tests
    are the evidence a claim is checked against and mean more once the
    claim exists."""
    order = [_rank(a, [{"kind": "code"}]) for a in ("docs", "flyin", "tests", "tools")]
    assert order == sorted(order), order
    assert _rank("docs", [{"kind": "code"}]) < _rank("src", [{"kind": "code"}])
    assert _rank("src", [{"kind": "code"}]) < _rank("tests", [{"kind": "code"}])


def t_files_group_by_subpackage():
    """Sorting on the filename alone interleaved subpackages: `gui.py`,
    `layout.py` and `maxflow.py` sorted together across `visual/` and
    `solvers/`, and the partitioner cut a unit holding both. A unit about
    two unrelated subsystems is a unit about nothing.
    """
    files = [
        {"path": "flyin/visual/gui.py", "name": "gui.py", "kind": "code"},
        {"path": "flyin/solvers/maxflow.py", "name": "maxflow.py", "kind": "code"},
        {"path": "flyin/visual/layout.py", "name": "layout.py", "kind": "code"},
        {"path": "flyin/solvers/base.py", "name": "base.py", "kind": "code"},
    ]
    got = [f["path"] for f in sorted(files, key=_file_rank)]
    folders = [p.rsplit("/", 1)[0] for p in got]
    assert folders == sorted(folders, key=folders.index), got
    assert len(set(folders[:2])) == 1, "a subpackage stays whole: %s" % got


def t_package_init_is_read_before_its_modules():
    files = [
        {"path": "pkg/zebra.py", "name": "zebra.py", "kind": "code"},
        {"path": "pkg/__init__.py", "name": "__init__.py", "kind": "code"},
        {"path": "README.md", "name": "README.md", "kind": "prose"},
    ]
    got = [f["path"] for f in sorted(files, key=_file_rank)]
    assert got[0] == "README.md", got
    assert got.index("pkg/__init__.py") < got.index("pkg/zebra.py"), got


# ------------------------------------------------------- the stitched file

def t_prose_headings_are_demoted():
    """A README carries `# Title`, and included verbatim that is a
    level-one heading -- which the partitioner reads as a chapter.
    Stitching the first repository produced ten chapters out of six areas
    for exactly that reason.
    """
    assert _demote("# Title\n## Sub\n") == "### Title\n#### Sub\n"
    # Fence-aware, because a README full of shell listings is full of
    # `#` comments.
    kept = _demote("```sh\n# not a heading\n```\n# yes\n")
    assert "\n# not a heading\n" in kept, kept
    assert "### yes" in kept, kept
    # Nothing is pushed past the deepest level markdown has.
    assert _demote("###### deep\n").startswith("######")


def t_one_chapter_per_area_after_demotion():
    d = repo({
        "README.md": "# Project\n\nsome prose\n\n## Install\n\nmore\n",
        "src/a.py": "x = 1\n",
        "src/b.py": "y = 2\n",
        "tests/test_a.py": "assert True\n",
    })
    out = d / "book.md"
    stitch(d, "s", "s", str(d), out)
    lines = out.read_text(encoding="utf-8").split("\n")
    # Level-one headings outside fences are the chapters. There are three
    # areas, so there are three -- the README's own title is not a fourth.
    tops = [ln for ln in lines if ln.startswith("# ") and not ln.startswith("##")]
    assert len(tops) == 3, tops


def t_code_is_fenced_and_language_tagged():
    d = repo({"src/a.py": "def f():\n    # a comment that looks like a heading\n    return 1\n"})
    out = d / "book.md"
    stitch(d, "s", "s", str(d), out)
    body = out.read_text(encoding="utf-8")
    assert "```python" in body
    # The partitioner skips fences, which is the only reason a file full
    # of `#` comments does not become a file full of chapters.
    assert "# a comment that looks like a heading" in body


def t_frontmatter_says_what_it_is():
    d = repo({"a.py": "x = 1\n"})
    out = d / "book.md"
    stitch(d, "slug-here", "Title Here", "https://github.com/o/r", out)
    head = out.read_text(encoding="utf-8")[:400]
    for want in ('book: "slug-here"', 'kind: "codebase"', "chapters:", "words:"):
        assert want in head, (want, head)
    assert "github.com/o/r" in head, head


# ------------------------------------------------------------- the survey

def t_survey_finds_stack_entries_and_commands():
    d = repo({
        "requirements.txt": "pytest\n",
        "Makefile": "run:\n\tpython app.py\nlint:\n\truff .\n",
        "app.py": "if __name__ == '__main__':\n    pass\n",
        "tests/test_app.py": "assert True\n",
    })
    s = survey(d, str(d))
    assert "python" in s["stacks"] and "make" in s["stacks"], s["stacks"]
    assert "app.py" in s["entry_points"], s["entry_points"]
    # Recorded as text so a human can run them. This module never does.
    assert "make run" in s["commands"] and "make lint" in s["commands"], s["commands"]
    assert s["tests"]["files"] == 1
    assert s["counts"]["code"] == 2


def t_survey_counts_what_it_held_back():
    d = repo({"a.py": "x = 1\n", "data/one.csv": "1,2\n", "data/two.csv": "3,4\n"})
    s = survey(d, str(d))
    assert s["counts"]["data"] == 2, s["counts"]
    assert s["counts"]["code"] == 1


# -------------------------------------------------------------- the origin

def t_a_local_path_resolves_to_itself():
    d = repo({"a.py": "x = 1\n"})
    assert resolve(str(d), d / "nowhere") == d.resolve()


def t_a_missing_path_is_refused_not_cloned():
    try:
        resolve(str(Path(tempfile.gettempdir()) / "ke-does-not-exist-9x"), Path("."))
    except FileNotFoundError:
        return
    raise AssertionError("a missing directory should be refused")


def t_github_urls_are_recognised_both_ways():
    for url in ("https://github.com/owner/repo",
                "https://github.com/owner/repo.git",
                "https://github.com/owner/repo/",
                "git@github.com:owner/repo.git"):
        m = GITHUB.match(url)
        assert m, url
        assert m.group(1) == "owner" and m.group(2) == "repo", (url, m.groups())
    # Anything else is treated as a path, so a hostname that merely
    # contains the string cannot smuggle a clone past the check.
    for other in ("https://githubXcom/o/r", "https://evil.com/github.com/o/r", "./local"):
        assert not GITHUB.match(other), other


def t_known_languages_are_fenceable():
    for ext in (".py", ".ts", ".rs", ".go", ".java", ".sql"):
        assert LANG[ext], ext
    assert ".venv" in SKIP_DIRS and "node_modules" in SKIP_DIRS


for fn_name, fn in sorted(((k, v) for k, v in list(globals().items())
                           if k.startswith("t_") and callable(v)),
                          key=lambda kv: kv[0]):
    test(fn_name[2:].replace("_", " "), fn)

print("\n%d ok, 0 failed\n" % n)
