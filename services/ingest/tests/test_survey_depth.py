"""The survey's two new inputs, and the two ways they silently came back empty.

A codebase survey used to be structural only: the tree, the manifests, the
names. It could say a repository held 245 source files and not which three
mattered, and it read no history at all -- so a stage asked to find the
repository's design decisions had, as evidence, a final tree in which every
question has already been deleted.

Both additions failed quietly the first time, which is why each has a case
here:

  * the history script is bash, and naming `"bash"` on Windows gets the WSL
    launcher out of System32 rather than the Git Bash that is first on PATH,
    because `CreateProcess` searches System32 before PATH and `shutil.which`
    does not;
  * a `--depth 1` clone leaves one commit, so the history summary reports a
    repository with no design history and nothing says the clone is why.
"""

import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "pipeline"))

import codebase  # noqa: E402

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


def git(d, *args):
    return subprocess.run(["git", "-C", str(d), *args],
                          capture_output=True, text=True)


def repo_with_history() -> Path:
    """A tiny repository whose history names a design change."""
    d = Path(tempfile.mkdtemp())
    git(d, "init", "-q")
    git(d, "config", "user.email", "t@example.com")
    git(d, "config", "user.name", "t")
    (d / "app.py").write_text("import core\n", encoding="utf-8")
    (d / "core.py").write_text("VALUE = 1\n", encoding="utf-8")
    git(d, "add", "-A")
    git(d, "commit", "-q", "-m", "first commit")
    (d / "core.py").write_text("VALUE = 2\n", encoding="utf-8")
    git(d, "add", "-A")
    git(d, "commit", "-q", "-m", "refactor: replace polling with a queue")
    return d


print("-- finding a bash that works")

sh = codebase._bash()
check("a bash is found at all", sh is not None, sh)
check("and it is not the WSL launcher in System32",
      sh is None or "system32" not in sh.replace("\\", "/").lower(), sh)
check("it is an absolute path, not a name for the OS to resolve",
      sh is None or Path(sh).is_absolute(), sh)

print("\n-- the history a design decision leaves behind")

R = repo_with_history()
h = codebase.history(R)
check("history is read", h["read"] is True, h.get("why"))
check("and it is not reported as shallow", h.get("shallow") is False, h)
check("the commit naming a design change is found",
      "replace polling with a queue" in h["text"], h["text"][:200])
check("the first commit is found, which is where a system starts",
      "first commit" in h["text"], h["text"][:200])

print("\n-- absence is stated, never blank")

# A directory that is not a repository has no history, and that is a fact
# about it rather than a failure to read one.
plain = Path(tempfile.mkdtemp())
(plain / "a.py").write_text("x = 1\n", encoding="utf-8")
hp = codebase.history(plain)
check("a non-repository says so rather than returning nothing",
      hp["read"] is True and hp.get("not_a_repo") is True, hp)

# The failure modes carry a reason. A caller cannot tell "no history" from
# "could not run the script" if both are the empty string.
missing = codebase.HISTORY_SH
codebase.HISTORY_SH = Path("no-such-script.sh")
try:
    hm = codebase.history(R)
    check("a missing script is reported with a reason",
          hm["read"] is False and "missing" in hm["why"], hm)
finally:
    codebase.HISTORY_SH = missing

print("\n-- the clone must keep the history it is read for")

src = Path(inspect_src := str(ROOT / "pipeline" / "codebase.py"))
text = src.read_text(encoding="utf-8")
check("the clone is no longer shallow",
      not re.search(r'"--depth",\s*"1"', text),
      "--depth 1 is back; the history stage will find one commit")
check("and the flags that actually make it safe are still there",
      '"--recurse-submodules=no"' in text and "core.hooksPath=/dev/null" in text)

print("\n-- the survey carries both")

s = codebase.survey(R, str(R))
check("the survey reports an import graph",
      s["imports"]["edge_count"] == 1, s["imports"])
check("naming the file the other leans on",
      s["imports"]["core"][0]["path"] == "core.py", s["imports"]["core"])
check("and carries the history text for the stage that reads it",
      s["history"]["read"] is True and len(s["history"]["text"]) > 0)

import shutil as _sh  # noqa: E402
for d in (R, plain):
    _sh.rmtree(d, ignore_errors=True)

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
