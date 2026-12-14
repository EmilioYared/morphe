# vendor/

Third-party source, copied in **byte for byte** and not edited. Our own code
wraps it; it does not wrap ours.

Keeping each file identical to upstream is the whole discipline here. It means
the copy can be diffed against a newer release, a bug can be reported to the
people who wrote it, and the licence boundary is a directory rather than a
judgement call. **If a file here needs changing, wrap it instead** — and if it
truly cannot be wrapped, record the diff in this file.

Nothing in here is executed against untrusted input without the usual care:
these are run with `python3 -I` on paths we pass as arguments, never from
inside a repository being surveyed.

## rederive/

- **Source:** https://github.com/EricJujianZou/rederive
- **Commit:** `7f43edc0ee0e098e98f77b01187027238aba77c8`
- **Licence:** MIT — see `rederive/NOTICE`
- **Files:** `history.sh`

What it does, and why we did not write our own:

`history.sh` summarises git history into the parts that carry design
decisions: the first commits, commits whose message names a design change,
the largest commits by files touched, the churn hotspots, and which design
documents exist. Our survey read none of it -- a repository's final tree
shows what was decided with the question erased, and the commit that says
"replace polling with a queue" is the only record that a choice was made at
all.

It is run verbatim and works as written. Note it warns about a shallow
clone and means it: `--depth 1` leaves no history to read, which is how the
first run here came back with one commit.

## Not here: structure.py

rederive's `structure.py` was vendored and then removed. It returned an
empty import graph on both repositories it was tried against, for three
reasons that are properties of real codebases rather than bugs in one run,
and fixing them meant changing its behaviour rather than wrapping it. It is
now the acknowledged basis of `../imports.py`, which states the three in
its own header. The copy is gone because nothing calls it, and vendored
code nothing calls is only a thing to keep in step.

### How we call them

`codebase.py` runs `history.sh` as a subprocess and keeps its text, which is
what a model reads when deriving the repository's decisions. The import graph
is `imports.py`, which returns data rather than text and is pinned by
`tests/test_imports.py`.
