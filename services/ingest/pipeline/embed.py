"""Vectors for a source's concepts and notes, embedded in batches on Kaggle.

**Why a vector is needed at all, when every concept already has an id.**

A concept id is unit-local. `c1` is "Chain-of-thought prompting" in unit
001-01 of the self-consistency paper, "Self-consistency method" in 002-01
and "Self-consistency: sample reasoning paths, majority vote" in 003-01.
Nothing in the pipeline assigns one identity to a concept across units,
because each map is produced from its own unit and numbered from one.

So an exact lookup finds re-teaching only *within* a unit, which never
happens, and misses it between units, which is where all of it lives. Unit
003-01 of that paper re-taught five of its eleven concepts in full --
analogy, worked example and all -- including "Self-ensemble versus model
ensemble", which unit 002-01 had taught as "Self-ensemble versus a typical
model ensemble". Same idea, different id, different wording, 1,713 words
spent saying it again.

Matching those is a similarity question, and this is the module that makes
it answerable.

**What is embedded, and at what size.** One vector per *concept claim*, not
per note. A note covers several concepts, and embedding the note whole
gives a centroid that matches none of them well; a note's rubric
scaffolding -- "where the analogy breaks", the two out-of-domain examples a
structure note must name -- is noise against the claim being matched. So a
note contributes one vector per concept it is tagged with, and the text
embedded is the claim, not the file.

**Why the work is remote.** The embedding runs on a Kaggle kernel, in
batches, because that is where this project's compute lives. Two
consequences are designed for rather than discovered:

  * It is a **CPU** kernel. Embedding a few hundred short strings needs no
    GPU, and the GPU quota is the scarce thing -- it is what converts
    500-page books. The two must not draw from one pool.
  * A kernel costs minutes of setup, so vectors are **eventually
    consistent**. Nothing in teaching may block on an embedding run: a
    concept is addressable by key the moment its map exists, and gains its
    vector later. `nearest` returning nothing is a normal answer.

**One vector space.** Concept vectors and note vectors are compared
directly, so they must come from one model. The model id is written into
the store and `load` refuses a store written by a different one rather than
silently returning cosines between two unrelated spaces.
"""

from __future__ import annotations

import json
import math
import shutil
import time
from pathlib import Path

from common import STATE, book_slug  # noqa: F401  (book_slug re-exported)


def _kaggle():
    """The Kaggle client, imported only when a batch is actually run.

    `kaggle_api` reaches for its notebook builder with a package-relative
    import, so it loads only as `pipeline.kaggle_api`. Importing it at
    module scope would therefore make the whole of this file unimportable
    flat -- including `nearest` and `cosine`, which never touch the network
    and are what the teaching path calls on every unit.
    """
    try:
        from pipeline import kaggle_api
    except ImportError:
        import kaggle_api                      # already on sys.path, flat
    return kaggle_api

# Small, fast, and standard. 384 dimensions is plenty for matching a
# one-line claim against another, and the whole model is well under a
# gigabyte, which matters because the kernel downloads it every run.
MODEL = "sentence-transformers/all-MiniLM-L6-v2"

NOTEBOOK = "kaggle_embed.ipynb"

# Below this, two claims are unrelated however the scores happen to rank.
# A relative cut alone cannot say "nothing here": with one weak candidate
# the best score is also the top score, and top-k would return it.
#
# Calibrated, not guessed. Scoring all eleven concepts of unit 003-01 of the
# self-consistency paper against everything taught in 001-01 and 002-01 gave
# two populations with a clear gap between them:
#
#   0.97 0.83 0.78 0.74 0.65 | 0.53 0.45 0.35 0.34 0.27 0.17
#
# The five on the left are exactly the five that unit had re-taught in full,
# found by reading the transcript before any of this existed. The widest gap
# in the lower half is 0.655 -> 0.532, so the cut sits in the middle of it.
#
# Deliberately on the cautious side of that gap. Under-suppressing costs a
# paragraph of repetition; over-suppressing silently skips something never
# taught. The miss this already accepts is real: "Consistency as an
# uncertainty estimate" and "Agreement across paths as a confidence signal"
# are the same idea and score 0.410, because the wording shares almost
# nothing. Re-check this number against a second source before trusting it
# as general.
FLOOR = 0.60
# And of what remains, keep only the cluster near the best. This is what
# stops a long tail of plausible-but-weaker matches arriving as though they
# were evidence.
ALPHA = 0.88


def store_path(slug: str) -> Path:
    return STATE / slug / "vectors.json"


def key(slug: str, unit: str, cid: str) -> str:
    """The address of one concept. Unit-qualified, because `c3` alone is not
    an identity -- see this module's docstring."""
    return "%s:%s:%s" % (slug, unit, cid)


def source_of(k: str) -> str:
    """Which source a key belongs to.

    Read off the key rather than stored beside it, so a store written
    before this existed still answers. The key is `slug:unit:id` and the
    slug is the one part of it that was never ambiguous.
    """
    return k.split(":", 1)[0]


def decision_items(slug: str) -> list[dict]:
    """Every decision of a codebase, ready to embed.

    **The mechanism is what is embedded, not the title.** A decision's
    title says what it does in this repository -- "one shared turn-by-turn
    schedule as the contract between solvers, simulator and renderers" --
    and is therefore about this repository and matches nothing outside it.
    The mechanism and its definition are the part written to transfer:
    `shared intermediate representation -- a single neutral data form that
    every producer writes and every consumer reads`. Two codebases that
    reached the same mechanism should match on that and will not match on
    their titles.

    This is the whole reason decisions are embedded at all. Within one
    repository they are distinct by construction and a lookup is pointless.
    Across repositories they repeat constantly, and re-deriving a mechanism
    someone has already derived is the codebase flow's version of the
    repetition the paper flow was taught to stop.
    """
    path = STATE / slug / "decisions.json"
    if not path.exists():
        return []
    doc = json.loads(path.read_text(encoding="utf-8"))
    out: list[dict] = []
    for d in doc.get("decisions", []):
        mech = (d.get("decision") or {})
        name = str(mech.get("name") or "").strip()
        if not name:
            continue
        definition = str(mech.get("definition") or "").strip()
        out.append({
            "key": key(slug, "decisions", d["id"]),
            "text": "%s -- %s" % (name, definition) if definition else name,
            "kind": "decision",
            "unit": "decisions",
            "layer": d.get("layer", ""),
            "label": name,
        })
    return out


def load_many(slugs) -> dict:
    """Several sources' vectors in one store, for matching across them.

    Each source keeps its own file -- they are written at different times
    and a codebase's are rewritten whenever it is re-derived -- so a
    cross-source lookup has to merge. The model guard is the same one
    `save` applies and for the same reason: a cosine between two models'
    spaces returns a number rather than an error.
    """
    merged: dict = {"model": None, "dim": 0, "vectors": {}, "meta": {}}
    for slug in slugs:
        store = load(slug, strict=False)
        if not store.get("vectors"):
            continue
        if merged["model"] and store.get("model") != merged["model"]:
            raise ValueError(
                "%s was embedded by %s and another source by %s. Cosine "
                "between two models' spaces is meaningless, so re-embed "
                "rather than compare them."
                % (slug, store.get("model"), merged["model"]))
        merged["model"] = store.get("model")
        merged["dim"] = store.get("dim") or merged["dim"]
        merged["vectors"].update(store["vectors"])
        merged["meta"].update(store.get("meta") or {})
    return merged




# ------------------------------------------------------------ the remote run

def _notebook(items: list[dict], model: str) -> dict:
    """The kernel, as a notebook, carrying its own input.

    The batch travels *inside* the notebook rather than as an attached
    dataset. A dataset is the right shape for a 60 MB PDF and the wrong one
    for a few kilobytes of short strings: it costs an upload, a processing
    wait, and a mount -- and the mount is the part that failed. The first
    run of this stage uploaded 37 concepts successfully, polled the dataset
    until Kaggle answered `ready`, pushed a kernel naming it in
    `dataset_sources`, and then died on an empty `/kaggle/input` glob with
    the data sitting in a dataset that was never attached.

    Inlining removes the upload, the wait and that whole failure mode. At
    thousands of claims this is still only a few hundred kilobytes of
    notebook, so there is no size at which the dataset wins.
    """
    payload = json.dumps([{"key": i["key"], "text": i["text"]} for i in items],
                         ensure_ascii=False)
    code = [
        "import json\n",
        "from sentence_transformers import SentenceTransformer\n",
        "\n",
        "items = json.loads(%r)\n" % payload,
        "print('items:', len(items))\n",
        "\n",
        "m = SentenceTransformer(%r)\n" % model,
        "# Normalised, so a later cosine is a dot product and nothing\n",
        "# downstream has to remember to divide by the norms.\n",
        "v = m.encode([i['text'] for i in items], batch_size=64,\n",
        "              normalize_embeddings=True, show_progress_bar=False)\n",
        "\n",
        "out = {'model': %r, 'dim': int(v.shape[1]),\n" % model,
        "       'vectors': {i['key']: [round(float(x), 6) for x in row]\n",
        "                   for i, row in zip(items, v)}}\n",
        "json.dump(out, open('/kaggle/working/vectors.json', 'w'))\n",
        "print('wrote', len(out['vectors']), 'vectors of', out['dim'])\n",
    ]
    return {
        "cells": [{"cell_type": "code", "metadata": {}, "source": code,
                   "execution_count": None, "outputs": []}],
        "metadata": {"kernelspec": {"name": "python3", "language": "python",
                                    "display_name": "Python 3"}},
        "nbformat": 4, "nbformat_minor": 4,
    }


def run(items: list[dict], slug: str, *, model: str = MODEL,
        timeout: int = 1800, poll: int = 30) -> dict:
    """Embed a batch on Kaggle and merge the vectors into the source's store.

    Blocks. Returns the merged store.
    """
    if not items:
        return load(slug)

    kaggle = _kaggle()
    user = kaggle.check_auth()
    ref = ("embed-%s" % slug)[:36].rstrip("-")
    kn_ref = "%s/%s-run" % (user, ref)
    stage_dir = kaggle.CACHE / slug / "embed"
    kaggle._log("embedding %d items on %s (cpu)" % (len(items), kn_ref))

    kstage = stage_dir / "kernel"
    shutil.rmtree(kstage, ignore_errors=True)
    kstage.mkdir(parents=True)
    (kstage / NOTEBOOK).write_text(json.dumps(_notebook(items, model), indent=1),
                                   encoding="utf-8")
    (kstage / "kernel-metadata.json").write_text(json.dumps({
        "id": kn_ref, "title": kn_ref.split("/", 1)[1][:50],
        "code_file": NOTEBOOK, "language": "python", "kernel_type": "notebook",
        # No GPU. This is the whole reason the job is separate from convert:
        # the weekly accelerator quota belongs to MinerU.
        "is_private": True, "enable_gpu": False, "enable_tpu": False,
        # Internet, because the kernel downloads the model. No data sources:
        # the batch is in the notebook.
        "enable_internet": True, "dataset_sources": [],
        "competition_sources": [], "kernel_sources": [], "model_sources": [],
    }, indent=2), encoding="utf-8")

    kaggle._log("pushing %s (cpu)" % kn_ref)
    push = kaggle.kg("kernels", "push", "-p", ".", "-t", str(timeout), cwd=kstage)
    if "error" in push.lower() and "successfully" not in push.lower():
        raise kaggle.KaggleError("push failed", push)

    status = kaggle.follow(kn_ref, poll=poll, cap=timeout + 900)
    tail = kaggle.logs(kn_ref)
    if status != "COMPLETE":
        raise kaggle.KaggleError("embedding run ended as %s" % status, tail[-3000:])

    dl = stage_dir / "out"
    shutil.rmtree(dl, ignore_errors=True)
    dl.mkdir(parents=True)
    kaggle.kg("kernels", "output", kn_ref, "-p", str(dl))
    got = dl / "vectors.json"
    if not got.exists():
        raise kaggle.KaggleError("the kernel completed but wrote no vectors.json",
                            tail[-3000:])
    fresh = json.loads(got.read_text(encoding="utf-8"))
    return save(slug, fresh, items)


# --------------------------------------------------------------- the store

def save(slug: str, fresh: dict, items: list[dict]) -> dict:
    """Merge a batch's vectors into the source's store, keeping the labels.

    The label is kept beside the vector because every consumer of a match
    wants to print what matched, and re-opening four map files to turn a key
    back into a sentence is a lot of IO for a string that is already here.
    """
    cur = load(slug, strict=False)
    if cur and cur.get("model") != fresh["model"]:
        raise ValueError(
            "%s holds vectors from %s and this batch is from %s. Cosine "
            "between two models' spaces is meaningless, so re-embed "
            "everything rather than mixing them."
            % (store_path(slug), cur["model"], fresh["model"]))

    meta = {i["key"]: {k: i[k] for k in ("kind", "unit", "layer", "label")}
            for i in items}
    out = {
        "model": fresh["model"],
        "dim": fresh["dim"],
        "updated": time.strftime("%Y-%m-%d"),
        "vectors": {**cur.get("vectors", {}), **fresh["vectors"]},
        "meta": {**cur.get("meta", {}), **meta},
    }
    p = store_path(slug)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(out), encoding="utf-8")
    return out


def load(slug: str, strict: bool = True) -> dict:
    """The source's vectors, or an empty store.

    An absent store is not an error. A source that has never been embedded
    teaches exactly as it did before this module existed, which is the
    property that keeps embedding off the critical path.
    """
    p = store_path(slug)
    if not p.exists():
        return {} if not strict else {"model": MODEL, "dim": 0,
                                      "vectors": {}, "meta": {}}
    return json.loads(p.read_text(encoding="utf-8"))


# ------------------------------------------------------------- the lookup

def cosine(a: list[float], b: list[float]) -> float:
    """Both sides are stored normalised, so this is a dot product -- but the
    norms are divided out anyway, because a store written by hand or by an
    older kernel would otherwise score nonsense rather than failing."""
    num = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a)) or 1.0
    nb = math.sqrt(sum(x * x for x in b)) or 1.0
    return num / (na * nb)


def nearest(vec: list[float], store: dict, *, exclude_unit: str = "",
            exclude_source: str = "", among: tuple | None = None,
            kinds: tuple = ("concept",), floor: float = FLOOR,
            alpha: float = ALPHA, cap: int = 3) -> list[dict]:
    """What this vector already matches, or nothing.

    Two cuts rather than a top-k. `floor` is absolute and answers "is
    anything here at all"; `alpha` keeps only the cluster near the best and
    answers "how many of them count". Top-k cannot express the first
    question -- it returns k rows for a unit whose material is entirely new,
    and a reader that trusts them will skip teaching it.

    **`among` is not optional in practice.** The store holds a vector for
    every concept of every *mapped* unit, and mapping happens for a whole
    source at once, long before any of it is taught. Without a restriction
    this answers "what else in this book is similar", which is a different
    question and a dangerous one to act on: unit 003-01's "Consistency as an
    uncertainty estimate" matches unit 004-01's "Uncertainty estimates from
    answer agreement" at 0.673, and 004-01 has never been taught. Suppress
    on that and the learner is told they have covered something that has not
    happened yet.

    So the caller passes the units actually taught. A vector says what is
    alike; only the ledger says what was taught, and this function must not
    be asked to be both.

    Returning `[]` is a normal answer and callers must render it as one.
    """
    rows = []
    for k, v in store.get("vectors", {}).items():
        m = store.get("meta", {}).get(k, {})
        if m.get("kind", "concept") not in kinds:
            continue
        if exclude_unit and m.get("unit") == exclude_unit:
            continue
        # A decision never matches its own repository: within one
        # codebase the decisions are distinct by construction, so a
        # hit there is the same idea restated, not one already met.
        if exclude_source and source_of(k) == exclude_source:
            continue
        if among is not None and m.get("unit") not in among:
            continue
        s = cosine(vec, v)
        if s >= floor:
            rows.append({"key": k, "score": round(s, 4),
                         "source": source_of(k), **m})
    if not rows:
        return []
    rows.sort(key=lambda r: -r["score"])
    best = rows[0]["score"]
    return [r for r in rows if r["score"] >= alpha * best][:cap]
