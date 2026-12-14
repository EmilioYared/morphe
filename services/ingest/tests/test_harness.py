"""A task's harness is files: every one is listed, every one is read, and its text does not depend on how it was saved."""

import re
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))

import harness  # noqa: E402

ok = fails = 0


def check(name, cond, detail=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % name)
    else:
        fails += 1
        print("  FAIL %s%s" % (name, ("\n       " + str(detail)[:400]) if detail else ""))


print("-- the tutor's harness")
idx = harness.index("tutor")
listed = {c["file"] for c in idx["components"]}
on_disk = {p.name for p in (harness.HARNESS / "tutor").glob("*.md")}
check("every prompt file is listed in harness.json", on_disk <= listed, on_disk - listed)
check("every listed file exists", listed <= on_disk, listed - on_disk)
check("every entry says what it is and which component it plays",
      all(c.get("component") and c.get("line") and c.get("constant") for c in idx["components"]))

code = "\n".join(p.read_text(encoding="utf-8") for p in harness.HARNESS.parents[3].joinpath("services", "ingest", "pipeline").glob("*.py"))
read = set(re.findall(r'harness\.text\("tutor", "([a-z0-9-]+)"', code))
check("every file is read by the pipeline", {f[:-3] for f in listed} <= read, {f[:-3] for f in listed} - read)

print("\n-- reading a file")
with tempfile.TemporaryDirectory() as d:
    old = harness.HARNESS
    harness.HARNESS = Path(d)
    (Path(d) / "t").mkdir()
    (Path(d) / "t" / "a.md").write_bytes(b"line one\r\nline two\r\n")
    (Path(d) / "t" / "b.md").write_bytes(b"ends without a newline")
    (Path(d) / "t" / "c.md").write_bytes(b"ends with a blank line\n\n")
    (Path(d) / "t" / "c.local.md").write_bytes(b"the local model's own\n")
    harness.text.cache_clear()
    check("Windows line endings are read as \\n, the last newline dropped", harness.text("t", "a") == "line one\nline two")
    check("a file with no final newline is read as it is", harness.text("t", "b") == "ends without a newline")
    check("only one final newline is dropped", harness.text("t", "c") == "ends with a blank line\n")
    check("the local model's twin is its own file when there is one", harness.text("t", "c", local=True) == "the local model's own")
    check("and the same text when there is none", harness.text("t", "a", local=True) == "line one\nline two")
    harness.HARNESS = old
    harness.text.cache_clear()

# A candidate's prompts: KE_HARNESS names another folder, read instead, in a process of its own.
import subprocess  # noqa: E402

with tempfile.TemporaryDirectory() as d:
    (Path(d) / "tutor").mkdir()
    (Path(d) / "tutor" / "crux.md").write_text("the candidate's crux\n", encoding="utf-8")
    env = {**os.environ, "KE_HARNESS": d}
    got = subprocess.run([sys.executable, "-c", "import harness; print(harness.text('tutor', 'crux'))"],
                         cwd=str(Path(__file__).resolve().parents[1] / "pipeline"), env=env,
                         capture_output=True, text=True, encoding="utf-8").stdout.strip()
    check("KE_HARNESS reads a candidate's prompts instead", got == "the candidate's crux")

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
