"""Has the code moved on, and does it matter?

A codebase is the only source this desk holds that changes after it has
been learned. A book does not acquire a new chapter while you are reading
it; a repository acquires three before lunch. Everything else in the system
is built on the opposite assumption -- the partition indexes a file by line
number, the maps are keyed to a stitched text, the whole tail treats its
source as immutable -- and for a codebase that assumption quietly expires.

`codebase.py` has recorded the repository's HEAD since the day it was
written, and until now **nothing ever read it back**. A derivation could
teach a mechanism from code deleted a month earlier and no stage would
notice.

**Structure, not text.** A file reformatted, re-ordered, or re-commented
has not changed in any way a decision rests on; a file whose function
signatures or exported names changed has. Fingerprinting the structure and
not the bytes is what separates the two, and it is the design borrowed from
Understand-Anything, whose `fingerprint.ts` does the same over signatures,
class members and exports. Hashing file contents would mark a repository
stale every time somebody ran a formatter.

**The classification is theirs; the targeting is ours.** SKIP /
PARTIAL / ARCHITECTURE / FULL, on their thresholds. But they must re-run
whole analyses, because a node in their graph does not say which files it
came from. Ours does: `derive.py` refuses a decision whose evidence does
not resolve, so every decision carries the files it was read from, and a
changed file names the decisions that rest on it exactly. The expensive
question -- *what do I have to learn again* -- is a lookup rather than a
re-derivation.

Nothing here writes unless asked. Looking at whether the code moved should
not itself move anything.
"""

from __future__ import annotations

import json
import re
import subprocess
from datetime import date
from pathlib import Path

from common import STATE

#: What counts as structure, by language. Signatures and declared names --
#: the things another file can depend on. A body change that leaves every
#: signature alone is cosmetic *to a decision*, which is the only kind of
#: cosmetic this module has an opinion about.
SIGNATURES = {
    ".py": [r"^\s*(?:async\s+)?def\s+(\w+)\s*\(([^)]*)\)",
            r"^\s*class\s+(\w+)\s*(\([^)]*\))?"],
    ".ts": [r"^\s*export\s+(?:async\s+)?function\s+(\w+)\s*\(([^)]*)\)",
            r"^\s*(?:export\s+)?(?:abstract\s+)?class\s+(\w+)",
            r"^\s*export\s+(?:interface|type|enum)\s+(\w+)",
            r"^\s*export\s+(?:const|let|var)\s+(\w+)"],
    ".rs": [r"^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+(\w+)\s*(\([^)]*\))?",
            r"^\s*(?:pub(?:\([^)]*\))?\s+)?(?:struct|enum|trait|impl)\s+(\w+)"],
    ".go": [r"^\s*func\s+(?:\([^)]*\)\s*)?(\w+)\s*\(([^)]*)\)",
            r"^\s*type\s+(\w+)\s+"],
}
SIGNATURES[".tsx"] = SIGNATURES[".ts"]
SIGNATURES[".js"] = SIGNATURES[".jsx"] = SIGNATURES[".mjs"] = SIGNATURES[".ts"]

#: Understand-Anything's thresholds, kept as they are. They were chosen
#: against real repositories and this port has no evidence for better ones.
FULL_FILES, FULL_SHARE, ARCH_FILES = 30, 0.5, 10


def print_path(slug: str) -> Path:
    return STATE / slug / "fingerprint.json"


def signature(rel: str, text: str) -> list[str]:
    """One file's structure, as a sorted set of declarations.

    Sorted, so moving a function does not read as a change: a reader who
    reorders a file has changed nothing another file can depend on.
    """
    pats = SIGNATURES.get(Path(rel).suffix.lower())
    if not pats:
        return []
    out = set()
    for pat in pats:
        for m in re.finditer(pat, text, re.M):
            parts = [g for g in m.groups() if g]
            name = parts[0]
            args = re.sub(r"\s+", "", parts[1]) if len(parts) > 1 else ""
            out.add("%s(%s)" % (name, args) if args else name)
    return sorted(out)


def fingerprint(root, files) -> dict:
    """The structural fingerprint of a repository."""
    root = Path(root)
    out = {}
    for rel in files:
        if Path(rel).suffix.lower() not in SIGNATURES:
            continue
        try:
            text = (root / rel).read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        out[rel] = {"sig": signature(rel, text), "lines": text.count("\n") + 1}
    return out


def compare(old: dict, new: dict) -> dict:
    """What changed, split into what a decision could rest on and what it could not."""
    added = sorted(set(new) - set(old))
    removed = sorted(set(old) - set(new))
    structural, cosmetic = [], []
    for rel in sorted(set(old) & set(new)):
        if old[rel]["sig"] != new[rel]["sig"]:
            structural.append(rel)
        elif old[rel]["lines"] != new[rel]["lines"]:
            cosmetic.append(rel)
    return {"added": added, "removed": removed,
            "structural": structural, "cosmetic": cosmetic}


def classify(changes: dict, total: int) -> dict:
    """How much has to be learned again.

    Understand-Anything's matrix, on its thresholds. The one change is what
    comes out of it: they return which analyses to re-run, and this returns
    the same verdict for a caller that can then ask which *decisions* were
    touched.
    """
    n = len(changes["structural"]) + len(changes["added"]) + len(changes["removed"])
    files = changes["structural"] + changes["added"]

    if n == 0:
        c = len(changes["cosmetic"])
        return {"action": "SKIP", "files": [], "n": 0,
                "why": ("%d file(s) changed without touching a signature; "
                        "nothing a decision rests on moved" % c) if c
                else "nothing changed"}

    by_count = n > FULL_FILES
    by_share = total > 0 and n / total > FULL_SHARE
    if by_count or by_share:
        which = (">%d files and >%d%% of the repository" % (FULL_FILES, FULL_SHARE * 100)
                 if by_count and by_share else
                 ">%d files" % FULL_FILES if by_count else
                 ">%d%% of the repository" % (FULL_SHARE * 100))
        return {"action": "FULL", "files": files, "n": n,
                "why": "%d files changed structurally (%s) -- derive again from scratch" % (n, which)}

    dirs_old = {str(Path(p).parent) for p in changes["removed"]}
    dirs_new = {str(Path(p).parent) for p in changes["added"]}
    moved = bool(dirs_new - dirs_old) and bool(changes["added"])
    if moved or n > ARCH_FILES:
        return {"action": "ARCHITECTURE", "files": files, "n": n,
                "why": ("the directory layout changed (%d added, %d removed)"
                        % (len(changes["added"]), len(changes["removed"])) if moved
                        else "%d files changed structurally" % n)}

    return {"action": "PARTIAL", "files": files, "n": n,
            "why": "%d file(s) changed structurally, in place" % n}


def touched(decisions: list[dict], files: list[str]) -> list[dict]:
    """Which decisions rest on a file that changed.

    The thing a generic staleness check cannot answer. `derive.py` refuses
    a decision whose evidence does not resolve, so every decision names the
    files it was read from -- and a changed file therefore names the
    decisions that have to be looked at again, rather than condemning the
    whole map.
    """
    changed = set(files)
    out = []
    for d in decisions:
        cited = set((d.get("evidence") or {}).get("files") or [])
        hit = sorted(cited & changed)
        if hit:
            out.append({"id": d.get("id"),
                        "mechanism": (d.get("decision") or {}).get("name", ""),
                        "because": hit})
    return out


def freshness(root, recorded: str | None) -> dict:
    """Where the recorded commit sits relative to the code now."""
    if not recorded:
        return {"state": "unknown", "why": "no commit was recorded for this source"}

    def git(*args):
        return subprocess.run(["git", "-C", str(root), *args],
                              capture_output=True, text=True)

    head = git("rev-parse", "HEAD")
    if head.returncode != 0:
        return {"state": "unknown", "why": "not a git repository any more", "head": None}
    head = head.stdout.strip()
    if head.startswith(recorded) or recorded.startswith(head[:len(recorded)]):
        return {"state": "fresh", "head": head[:12], "recorded": recorded}
    if git("cat-file", "-t", recorded).stdout.strip() != "commit":
        return {"state": "unknown", "head": head[:12], "recorded": recorded,
                "why": "the recorded commit is not in this repository any more"}
    behind = git("merge-base", "--is-ancestor", recorded, head).returncode == 0
    ahead = git("merge-base", "--is-ancestor", head, recorded).returncode == 0
    state = "behind" if behind else "ahead" if ahead else "diverged"
    return {"state": state, "head": head[:12], "recorded": recorded}


def refresh(slug: str, accept: bool = False) -> dict:
    """Whether what was learned still describes the code, and what to re-derive."""
    import codebase

    state = STATE / slug
    survey = json.loads((state / "survey.json").read_text(encoding="utf-8"))
    root = Path(survey["root"])
    files = [f["path"] for f in codebase.walk(root)]
    now = fingerprint(root, files)

    fp = print_path(slug)
    before = json.loads(fp.read_text(encoding="utf-8")) if fp.exists() else None

    decisions = []
    dp = state / "decisions.json"
    if dp.exists():
        decisions = json.loads(dp.read_text(encoding="utf-8")).get("decisions", [])

    if before is None:
        out = {"slug": slug, "baseline": True,
               "action": "BASELINE", "files": [], "n": 0,
               "why": "no fingerprint was recorded; this run is the baseline",
               "freshness": freshness(root, survey.get("commit")),
               "touched": [], "fingerprinted": len(now)}
    else:
        changes = compare(before.get("files") or {}, now)
        out = {"slug": slug, "baseline": False, **classify(changes, len(now)),
               "changes": {k: v[:40] for k, v in changes.items()},
               "freshness": freshness(root, survey.get("commit")),
               "touched": touched(decisions, changes["structural"] + changes["removed"]),
               "fingerprinted": len(now)}

    if accept:
        fp.parent.mkdir(parents=True, exist_ok=True)
        fp.write_text(json.dumps(
            {"slug": slug, "taken": date.today().isoformat(),
             "commit": survey.get("commit"), "files": now},
            indent=1), encoding="utf-8", newline="")
        out["recorded"] = str(fp)
    return out


def main() -> None:
    import argparse

    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("slug")
    ap.add_argument("--accept", action="store_true",
                    help="record the current structure as the new baseline")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()

    out = refresh(a.slug, a.accept)
    if a.json:
        print(json.dumps(out, indent=1, ensure_ascii=False))
        return

    f = out["freshness"]
    print("%s  %s" % (a.slug, out["action"]))
    print("  %s" % out["why"])
    print("  commit: %s%s" % (f["state"],
                              "" if f["state"] in {"fresh", "unknown"}
                              else " (recorded %s, now %s)" % (f.get("recorded"), f.get("head"))))
    if f.get("why"):
        print("          %s" % f["why"])
    if out["touched"]:
        print("  decisions resting on a file that changed:")
        for t in out["touched"]:
            print("    %-4s %-40s %s" % (t["id"], t["mechanism"][:40], ", ".join(t["because"][:3])))
    elif not out["baseline"] and out["n"]:
        print("  no decision cites any of the changed files")
    if out.get("recorded"):
        print("  baseline recorded at %s" % out["recorded"])


if __name__ == "__main__":
    main()
