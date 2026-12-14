"""A codebase, turned into something the rest of the pipeline already reads.

The desk's later stages -- partition, map, tutor -- all take one stitched
`book.md` and a `partition.json`. So the whole of a codebase pipeline is
getting a repository into that shape, and then nothing downstream has to
learn what a repository is.

That is also the answer to the workflow this implements. It names two
third-party plugins: one to "build the map", one to "teach me to
navigate it". Those are this desk's **map** and **tutor** stages, which
already exist, are inspectable, and run on a model you chose. Taking a
dependency on two GitHub plugins to re-implement them would add a supply
chain and lose the thing the desk is for. What the workflow is actually
worth is its *method* -- survey the system, pick one flow, learn it by
prediction rather than summary, record what is documented separately
from what is inferred -- and that method is implemented here and in the
tutor's own config, not imported.

**Nothing in a repository is ever executed.** Not a build, not a test,
not a script. The survey reads manifests and records the test command as
*text* so a human can run it; this module only ever opens files for
reading. A repository is untrusted input, and the one safe thing to do
with untrusted input is read it.

Three stages:

`survey`  what the system is: stack, entry points, areas, tests, deps.
`graph`   what depends on what. See `codegraph.py`.
`plan`    where to start and what to teach, decided later. See `codeplan.py`.

`stitch` below belonged to the older path, which cut one markdown file of the
whole repository. A plan writes that file now, unit by unit.
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import imports

# ---------------------------------------------------------------- what to skip

#: Directories that are never source. `.venv` is why this list exists: the
#: repository this was first run against is 123 MB on disk and 396 KB of
#: source, and the difference is a virtualenv, a mypy cache and 1,742
#: `.pyc` files.
SKIP_DIRS = {
    ".git", ".hg", ".svn",
    ".venv", "venv", "env", ".env", "virtualenv", "site-packages",
    "node_modules", "bower_components", "vendor",
    "__pycache__", ".mypy_cache", ".pytest_cache", ".ruff_cache", ".cache",
    "dist", "build", "out", "target", ".next", ".nuxt", ".svelte-kit",
    ".tox", ".nox", ".gradle", ".m2",
    "coverage", "htmlcov", ".nyc_output",
    ".idea", ".vscode", ".vs", ".DS_Store",
    "migrations/versions",
    # Third-party repositories kept for comparison, not written here and not
    # on any code path. This list is the only filter -- `.gitignore` is not
    # read -- so without this entry, surveying this repository would stitch
    # 75 MB of someone else's source into a book.md and teach it as ours.
    "inspiration",
}

#: Binary, generated, or vendored by extension.
SKIP_EXT = {
    ".pyc", ".pyo", ".pyd", ".so", ".dll", ".dylib", ".exe", ".bin", ".o", ".a",
    ".class", ".jar", ".war", ".zip", ".tar", ".gz", ".bz2", ".xz", ".7z", ".rar",
    ".png", ".jpg", ".jpeg", ".gif", ".bmp", ".ico", ".webp", ".svg", ".pdf",
    ".mp3", ".mp4", ".mov", ".avi", ".wav", ".ogg", ".webm",
    ".woff", ".woff2", ".ttf", ".otf", ".eot",
    ".db", ".sqlite", ".sqlite3", ".pkl", ".npy", ".npz", ".parquet",
    ".lock", ".map", ".min.js", ".min.css",
}

SKIP_FILES = {
    "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "poetry.lock",
    "Cargo.lock", "Gemfile.lock", "composer.lock", "go.sum",
}

#: Past this a file is generated, minified or vendored far more often than
#: it is worth reading. Recorded in the survey, left out of the stitch.
MAX_FILE_BYTES = 400_000

#: Extension to fence language. The key is also what counts as code.
LANG = {
    ".py": "python", ".pyi": "python",
    ".ts": "typescript", ".tsx": "tsx", ".js": "javascript", ".jsx": "jsx",
    ".mjs": "javascript", ".cjs": "javascript",
    ".rs": "rust", ".go": "go", ".rb": "ruby", ".php": "php",
    ".java": "java", ".kt": "kotlin", ".scala": "scala", ".swift": "swift",
    ".c": "c", ".h": "c", ".cc": "cpp", ".cpp": "cpp", ".hpp": "cpp", ".cs": "csharp",
    ".sh": "bash", ".bash": "bash", ".zsh": "bash", ".ps1": "powershell",
    ".sql": "sql", ".graphql": "graphql", ".proto": "proto",
    ".html": "html", ".css": "css", ".scss": "scss",
    ".yml": "yaml", ".yaml": "yaml", ".toml": "toml", ".json": "json",
    ".tf": "hcl", ".dockerfile": "dockerfile",
}

#: Read as prose, not as a listing. A README is the best thing in most
#: repositories and fencing it would hide it from the tutor as writing.
PROSE_EXT = {".md", ".rst", ".adoc", ".markdown"}

#: Manifests, by the stack they imply.
MANIFESTS = {
    "requirements.txt": "python", "pyproject.toml": "python",
    "setup.py": "python", "setup.cfg": "python", "Pipfile": "python",
    "package.json": "node", "deno.json": "deno",
    "Cargo.toml": "rust", "go.mod": "go",
    "pom.xml": "jvm", "build.gradle": "jvm", "build.gradle.kts": "jvm",
    "Gemfile": "ruby", "composer.json": "php",
    "Makefile": "make", "Dockerfile": "docker",
}

#: Files that usually start a program.
ENTRY_HINTS = re.compile(
    r"^(main|__main__|app|server|index|cli|run|manage|wsgi|asgi)\.[a-z]+$", re.I
)


def _skip_dir(name: str) -> bool:
    return name in SKIP_DIRS or (name.startswith(".") and name not in {".github"})


def walk(root: Path) -> list[dict]:
    """Every file worth reading, with what it is.

    `kind` is one of `prose`, `code` or `data`. Data is counted and named
    but never reproduced: twenty-five fixture maps say nothing a reader
    needs and would be a quarter of the stitched file.
    """
    out: list[dict] = []
    for p in sorted(root.rglob("*")):
        if not p.is_file():
            continue
        rel = p.relative_to(root)
        if any(_skip_dir(part) for part in rel.parts[:-1]):
            continue
        if p.name in SKIP_FILES or p.suffix.lower() in SKIP_EXT:
            continue
        if any(p.name.endswith(s) for s in (".min.js", ".min.css")):
            continue
        try:
            size = p.stat().st_size
        except OSError:
            continue
        ext = p.suffix.lower()
        kind = "prose" if ext in PROSE_EXT else "code" if ext in LANG else "data"
        out.append({
            "path": rel.as_posix(),
            "name": p.name,
            "ext": ext,
            "bytes": size,
            "kind": kind,
            "oversized": size > MAX_FILE_BYTES,
        })
    return out


def _read(root: Path, rel: str) -> str:
    try:
        return (root / rel).read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""



def _demote(text: str, by: int = 2) -> str:
    """Push a document's own headings below the ones the stitch owns.

    A README carries `# Title`, and included verbatim that is a level-one
    heading -- which the partitioner reads as a chapter. Stitching this
    repository first produced ten chapters out of six areas for exactly
    that reason. Shifting every heading down two levels keeps the
    document's structure and stops it competing with the file's own.

    Fence-aware, for the same reason the partitioner is: a README full of
    shell listings is full of `#` comments.
    """
    out: list[str] = []
    fence: str | None = None
    for line in text.split("\n"):
        t = line.strip()
        mark = "```" if t.startswith("```") else "~~~" if t.startswith("~~~") else None
        if fence is None and mark:
            fence = mark
        elif fence is not None and mark == fence and len(set(t)) <= 1:
            fence = None
        elif fence is None:
            m = re.match(r"^(#{1,6})(\s)", line)
            if m:
                level = min(6, len(m.group(1)) + by)
                line = "#" * level + line[len(m.group(1)):]
        out.append(line)
    return "\n".join(out)


# -------------------------------------------------------------------- survey

def survey(root: Path, origin: str) -> dict:
    """What the system is, before anything is read line by line.

    Everything here is structural -- read off the tree, the manifests,
    the imports and the history -- so it costs nothing and cannot
    hallucinate. The judgements (what problem a design solves, what the
    trade-offs were) belong to the stage after this, against the text
    this produces.

    Three things are recorded, and for a while only the first was:

    **The shape**: stack, entry points, areas, tests, commands. True, and
    not enough -- it can say a repository holds 245 source files and not
    which three matter.

    **The imports**: which files everything leans on and which pull it
    together. A repository has no reading order, it has a dependency
    order, and this is the only thing that recovers it.

    **The history**: the commits that name a design change. A final tree
    shows what was decided with the question deleted, so without this
    there is no evidence a decision was ever made.
    """
    files = walk(root)
    code = [f for f in files if f["kind"] == "code"]
    prose = [f for f in files if f["kind"] == "prose"]
    data = [f for f in files if f["kind"] == "data"]

    # Stack, from whichever manifests are present.
    manifests = [f["path"] for f in files if f["name"] in MANIFESTS]
    stacks = sorted({MANIFESTS[Path(m).name] for m in manifests})
    langs: dict[str, int] = {}
    for f in code:
        langs[LANG[f["ext"]]] = langs.get(LANG[f["ext"]], 0) + 1

    # Entry points: named like one, or a module that runs itself.
    entries = []
    for f in code:
        rel = f["path"]
        if ENTRY_HINTS.match(f["name"]) and rel.count("/") <= 1:
            entries.append(rel)
        elif f["ext"] == ".py" and rel.count("/") <= 1:
            if '__name__' in _read(root, rel) and "__main__" in _read(root, rel):
                entries.append(rel)
    entries = sorted(set(entries))

    tests = [f["path"] for f in files
             if "test" in f["path"].lower() and f["kind"] == "code"]

    # The command a human would run. Recorded, never executed.
    commands: list[str] = []
    mk = next((f["path"] for f in files if f["name"] == "Makefile"), None)
    if mk:
        for line in _read(root, mk).splitlines():
            m = re.match(r"^([a-zA-Z][\w-]*):(?!=)", line)
            if m:
                commands.append("make " + m.group(1))
    pkg = next((f["path"] for f in files if f["name"] == "package.json"), None)
    if pkg:
        try:
            for k in (json.loads(_read(root, pkg)).get("scripts") or {}):
                commands.append("npm run " + k)
        except json.JSONDecodeError:
            pass

    return {
        "origin": origin,
        "root": str(root),
        "commit": _git(root, "rev-parse", "HEAD")[:12] or None,
        "branch": _git(root, "rev-parse", "--abbrev-ref", "HEAD") or None,
        "stacks": stacks,
        "languages": dict(sorted(langs.items(), key=lambda kv: -kv[1])),
        "manifests": manifests,
        "entry_points": entries,
        "areas": _areas(files),
        "imports": imports.build(root, [f["path"] for f in files]),
        "history": history(root),
        "tests": {"files": len(tests), "paths": tests[:40]},
        "commands": sorted(set(commands)),
        "docs": [f["path"] for f in prose],
        "counts": {
            "files": len(files),
            "code": len(code),
            "prose": len(prose),
            "data": len(data),
            "bytes": sum(f["bytes"] for f in files),
            "oversized": sum(1 for f in files if f["oversized"]),
        },
    }


def _git(root: Path, *args: str) -> str:
    """Read-only git, and only if this is a checkout. Never a fetch, never
    a write; a survey that mutated the thing it surveyed would be a bug."""
    if not (root / ".git").exists():
        return ""
    try:
        r = subprocess.run(["git", "-C", str(root), *args],
                           capture_output=True, text=True, timeout=10)
        return r.stdout.strip() if r.returncode == 0 else ""
    except (OSError, subprocess.SubprocessError):
        return ""


#: rederive's history summariser, run verbatim. See `vendor/README.md`.
HISTORY_SH = Path(__file__).with_name("vendor") / "rederive" / "history.sh"


def _bash() -> str | None:
    """A bash that can actually run a script, by absolute path.

    Naming `"bash"` and letting the OS find it is wrong on Windows, and
    wrong in a way that looks like the script failing rather than the
    shell. `CreateProcess` searches System32 *before* PATH, and Windows
    ships `System32\\bash.exe` as the WSL launcher -- so a machine with
    Git Bash installed and first on PATH still gets WSL, which then dies
    with `execvpe(/bin/bash) failed` if no distribution is installed.
    `shutil.which` searches PATH only, so the two disagree and only one
    of them is the shell that works.

    Resolved here to an absolute path: whatever PATH says, unless that is
    the WSL launcher, and otherwise the bash that ships beside git --
    which we already depend on, so it is there whenever this can work at
    all.
    """
    found = shutil.which("bash")
    if found and "system32" not in found.replace("\\", "/").lower():
        return found
    git = shutil.which("git")
    if git:
        base = Path(git).resolve().parent
        for cand in (base / "bash.exe", base.parent / "bin" / "bash.exe",
                     base.parent.parent / "bin" / "bash.exe"):
            if cand.is_file():
                return str(cand)
    return None


def history(root: Path, timeout: int = 180) -> dict:
    """What the repository's own history says about its design.

    Returns the summary as text, because text is what a model reads when
    it looks for the decisions, and the shape of git output is not worth
    a schema. The absence of history is stated rather than left blank:
    a repository with no `.git`, a shallow clone, or a machine without
    bash all produce something a reader can act on, and none of them can
    be told apart from an empty string.
    """
    if not HISTORY_SH.is_file():
        return {"read": False, "why": "history.sh is missing from vendor/", "text": ""}
    sh = _bash()
    if not sh:
        return {"read": False,
                "why": "no usable bash was found; the history summary needs one",
                "text": ""}
    try:
        r = subprocess.run([sh, str(HISTORY_SH), str(root)],
                           capture_output=True, text=True, timeout=timeout)
    except OSError as e:
        return {"read": False, "why": "could not run %s: %s" % (sh, e), "text": ""}
    except subprocess.TimeoutExpired:
        return {"read": False,
                "why": "the history summary took longer than %d s" % timeout,
                "text": ""}
    text = (r.stdout or "").strip()
    if not text:
        return {"read": False,
                "why": (r.stderr or "").strip()[:300] or "no output",
                "text": ""}
    return {
        "read": True,
        # The script says so itself, and it matters enough to lift out:
        # a shallow clone has no design history to find.
        "shallow": "shallow clone" in text,
        "not_a_repo": text.startswith("NOT_A_GIT_REPO"),
        "text": text,
    }


def _areas(files: list[dict]) -> list[dict]:
    """Top-level areas, with what is in each. The unit of the reading
    order: a chapter is an area, not a file."""
    by: dict[str, list[dict]] = {}
    for f in files:
        top = f["path"].split("/")[0] if "/" in f["path"] else "."
        by.setdefault(top, []).append(f)
    out = []
    for name, group in by.items():
        out.append({
            "area": name,
            "files": len(group),
            "code": sum(1 for f in group if f["kind"] == "code"),
            "bytes": sum(f["bytes"] for f in group),
        })
    return sorted(out, key=lambda a: -a["bytes"])


# -------------------------------------------------------------------- order

def _rank(area: str, files: list[dict]) -> tuple:
    """The reading order.

    Documentation first, because a README is the system summary the
    workflow says to start from and it was written by someone who knew.
    Then whatever starts the program, then the source, then the tests --
    which are read last and deliberately: they are the evidence a claim
    about behaviour is checked against, and they mean more once the claim
    exists.
    """
    low = area.lower()
    if area == ".":
        return (1, area)
    if low in {"docs", "doc", "documentation"}:
        return (0, area)
    if low in {"test", "tests", "spec", "specs", "__tests__"}:
        return (8, area)
    if low in {"tools", "scripts", "bin", "ci", ".github"}:
        return (9, area)
    if all(f["kind"] == "data" for f in files):
        return (7, area)
    return (5, area)


def central(graph: dict | None) -> set:
    """The files the import graph says the area is built on.

    Both ends of it: what everything leans on, and what pulls everything
    together. Either makes a file worth reading before its neighbours.
    """
    if not graph:
        return set()
    return ({c["path"] for c in graph.get("core", [])}
            | {o["path"] for o in graph.get("orchestrators", [])})


def _file_rank(f: dict, load_bearing: set = frozenset()) -> tuple:
    """Inside an area: prose first, then code grouped by subpackage.

    Sorting on the filename alone interleaves subpackages -- `gui.py`,
    `layout.py` and `maxflow.py` sort together across `visual/` and
    `solvers/`, and the partitioner then cut a unit holding both. A unit
    about two unrelated subsystems is a unit about nothing, so the
    directory sorts before the name and a subpackage stays whole.

    Shallow before deep, so a package's `__init__` is read before the
    modules it exports, and `__init__` before its siblings for the same
    reason: it says what the package is for.

    `load_bearing` then orders what is left, from the import graph: a
    file the rest of the folder leans on, or one that pulls the folder
    together, is read before an incidental neighbour. It is deliberately
    the *last* key rather than the first -- sorting the whole area by
    importance would scatter subpackages again, which is the mistake the
    paragraph above exists to prevent. Importance decides order within a
    folder; it never moves a file out of one.
    """
    name = f["name"]
    if f["kind"] == "prose":
        return (0, "", 0, name.lower() != "readme.md", name)
    folder = "/".join(f["path"].split("/")[:-1])
    depth = folder.count("/")
    if name in {"__init__.py", "index.ts", "index.js", "mod.rs", "__main__.py"}:
        within = 0
    elif ENTRY_HINTS.match(name):
        within = 1
    elif f["path"] in load_bearing:
        within = 2
    else:
        within = 3
    return (1, "%02d/%s" % (depth, folder), within, 0, name)


# -------------------------------------------------------------------- stitch

def stitch(root: Path, slug: str, title: str, origin: str, out: Path,
           graph: dict | None = None) -> dict:
    """Every file worth reading, as one markdown file in a reading order.

    The format is the one `assemble.py` writes for a book, marker and
    all, because that is what the partitioner reads. A file becomes a
    `##` section inside its area's `#` chapter; code is fenced, which the
    partitioner's heading scanner already understands -- it learned to
    skip fences because a PyTorch listing's `#` comments were being
    counted as chapters, and a repository is nothing but that problem.
    """
    files = walk(root)
    load_bearing = central(graph)
    by: dict[str, list[dict]] = {}
    for f in files:
        top = f["path"].split("/")[0] if "/" in f["path"] else "."
        by.setdefault(top, []).append(f)

    areas = sorted(by.items(), key=lambda kv: _rank(kv[0], kv[1]))
    parts: list[str] = []
    chapters: list[dict] = []
    words = 0

    for i, (area, group) in enumerate(areas, start=1):
        shown = [f for f in group if f["kind"] in {"prose", "code"} and not f["oversized"]]
        held = [f for f in group if f not in shown]
        head = area if area != "." else "Root"

        body: list[str] = []
        for f in sorted(shown, key=lambda f: _file_rank(f, load_bearing)):
            text = _read(root, f["path"]).replace("\r\n", "\n").rstrip()
            body.append("## %s\n" % f["path"])
            if f["kind"] == "prose":
                body.append(_demote(text) + "\n")
            else:
                body.append("```%s\n%s\n```\n" % (LANG.get(f["ext"], ""), text))
            words += len(text.split())

        if held:
            # Named, never reproduced: a reader needs to know they exist
            # and does not need twenty-five fixture files in the text.
            body.append("## Not reproduced in this area\n")
            body.append(
                "%d file%s held back (%s). Data and oversized files are "
                "listed so the shape of the area is honest, and left out "
                "so the text is readable:\n\n%s\n"
                % (len(held), "" if len(held) == 1 else "s",
                   "data or over %d KB" % (MAX_FILE_BYTES // 1000),
                   "\n".join("- `%s` (%d bytes)" % (f["path"], f["bytes"])
                             for f in sorted(held, key=lambda x: x["path"])[:60]))
            )

        marker = json.dumps({
            "i": i,
            "stem": head,
            "files": len(shown),
            "held": len(held),
        })
        parts.append("# %s\n\n<!-- ke:chapter %s -->\n\n%s"
                     % (head, marker, "\n".join(body).rstrip()))
        chapters.append({"i": i, "area": head, "files": len(shown), "held": len(held)})

    front = "\n".join([
        "---",
        'book: "%s"' % slug,
        'title: "%s"' % title.replace('"', "'"),
        'kind: "codebase"',
        'origin: "%s"' % origin.replace("\\", "/").replace('"', "'"),
        "chapters: %d" % len(chapters),
        "words: %d" % words,
        "---",
        "",
    ])
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(front + "\n\n".join(parts) + "\n", encoding="utf-8")
    return {"chapters": chapters, "words": words, "files": len(files), "path": str(out)}


# --------------------------------------------------------------------- clone

GITHUB = re.compile(
    r"^(?:https://github\.com/|git@github\.com:)([\w.-]+)/([\w.-]+?)(?:\.git)?/?$"
)


def resolve(origin: str, dest: Path) -> Path:
    """A local path, or a GitHub URL cloned to `dest`.

    Read-only, and **not shallow**. Nothing from the repository is ever
    run -- not a hook, not a build, not a test -- and that is what the
    submodule and hook flags below are for. Depth was never part of it:
    a shallow clone is no safer, it just has less history.

    And the history is the point. A repository's final tree records what
    was decided with the question erased; the commit that says "replace
    polling with a queue" is the only evidence that a choice was made at
    all, and what it beat. `--depth 1` throws exactly that away, silently,
    leaving a survey that can describe the code and not one decision in
    it. Found by cloning three reference repositories at depth 1 and
    watching the history stage report a single commit.

    The cost is bandwidth on first clone, paid once and cached.
    """
    m = GITHUB.match(origin.strip())
    if not m:
        p = Path(origin).expanduser()
        if not p.is_dir():
            raise FileNotFoundError("no such directory: %s" % p)
        return p.resolve()

    owner, repo = m.group(1), m.group(2)
    into = dest / repo
    if into.exists():
        return into.resolve()
    into.parent.mkdir(parents=True, exist_ok=True)
    url = "https://github.com/%s/%s.git" % (owner, repo)
    r = subprocess.run(
        ["git", "clone", "--no-tags",
         "--recurse-submodules=no", "--config", "core.hooksPath=/dev/null",
         url, str(into)],
        capture_output=True, text=True, timeout=1800,
    )
    if r.returncode != 0:
        raise RuntimeError("clone failed: %s" % (r.stderr.strip()[:400] or r.stdout.strip()[:400]))
    return into.resolve()


# ----------------------------------------------------------------------- cli

def main() -> None:
    import argparse

    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("origin", help="a local directory, or a github.com URL")
    ap.add_argument("--into", required=True,
                    help="the source folder to write book.md and survey.json into")
    ap.add_argument("--title", default=None)
    ap.add_argument("--slug", default=None)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()

    into = Path(a.into)
    root = resolve(a.origin, into / "checkout")
    title = a.title or root.name
    slug = a.slug or re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:50]

    s = survey(root, a.origin)
    into.mkdir(parents=True, exist_ok=True)
    (into / "survey.json").write_text(json.dumps(s, indent=1), encoding="utf-8")

    # The registration. A codebase has no folder in `library/` -- its
    # source is a path or a URL on the machine, not material copied in --
    # so this file is what tells the desk the source exists at all. It
    # lives beside the derived artefacts because that is what it is.
    (into / "codebase.json").write_text(
        json.dumps({
            "kind": "codebase",
            "title": title,
            "slug": slug,
            "origin": a.origin,
            "root": str(root),
            "commit": s.get("commit"),
            "stacks": s.get("stacks"),
            "files": s["counts"]["files"],
            "bytes": s["counts"]["bytes"],
        }, indent=1),
        encoding="utf-8",
    )

    # Imported here because the graph reads the survey's own file walk.
    import codegraph
    codegraph.write(into, root)

    out = {"slug": slug, "title": title, "survey": s}
    if a.json:
        print(json.dumps(out, indent=1))
        return

    c = s["counts"]
    print("%s  (%s)" % (title, ", ".join(s["stacks"]) or "stack not detected"))
    print("  %d files read, %d code, %d prose, %d data, %.0f KB"
          % (c["files"], c["code"], c["prose"], c["data"], c["bytes"] / 1024))
    if s["entry_points"]:
        print("  entry points: %s" % ", ".join(s["entry_points"][:6]))
    if s["commands"]:
        print("  commands (recorded, never run): %s" % ", ".join(s["commands"][:8]))
    print("  %d areas" % len(s["areas"]))
    print("  -> %s" % into)


if __name__ == "__main__":
    main()
