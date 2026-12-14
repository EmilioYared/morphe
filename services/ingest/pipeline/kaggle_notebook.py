"""Build the production Kaggle notebook: one book PDF in, one book.md out.

The engine choice is settled -- MinerU 2.5-Pro under vLLM, measured at 15.4
s/page on a Kaggle T4 against 41.7 s/page for the same model on plain
transformers. This module only encodes that choice; the bake-off that produced
it is in git history (services/ingest/archive/, removed 2026-12-03).

Three things in here are load-bearing and easy to undo by accident:

  * **Everything intermediate goes in /tmp.** `/kaggle/working` *is* the kernel's
    output directory. A previous run built a multi-GB tree there and Kaggle
    saved no output at all -- the whole run was lost. Only the result zip and
    result.json are written there.
  * **A warm-up chapter runs alone before the shards fork.** It downloads the
    model once (two processes writing one HF cache is a corruption race) and it
    fails in five minutes rather than three hours if the engine is broken.
  * **`VLLM_USE_FLASHINFER_SAMPLER=0`.** T4 is Turing/sm75, where FlashInfer's
    JIT cannot link. vLLM uses it for *sampling*, not attention, so setting only
    the attention backend leaves the run to die at model load.

    python pipeline/kaggle_notebook.py -o pipeline/kaggle_convert.ipynb
"""

from __future__ import annotations

import json
from pathlib import Path

# Rewritten in place by kaggle_api.py before each push, so the notebook on disk
# stays a readable, runnable artefact rather than a template full of holes.
CONFIG = r'''# --- config (rewritten by pipeline/kaggle_api.py before each push) -------
SLUG      = "book"
MINERU_VERSION = "3.4.5"   # last 3.x. 4.0.0 (2026-09-16) turned `mineru` into a
                           # client for a hosted service and took the local
                           # converter with it; every number in this repo was
                           # measured on 3.x, so the pin is not housekeeping.
VLLM_VERSION = "0.19.1"    # last vLLM whose default PyPI wheel is CUDA 12.
                           # 0.20.0 switched it to CUDA 13.0 ("CUDA bumped to
                           # 13.0.2 to match PyTorch 2.11.0", its release
                           # notes), and Kaggle's image is CUDA 12.8 -- so the
                           # 0.21.0 pip resolved on its own imported as
                           # `libcudart.so.13: cannot open shared object file`
                           # inside vllm._C. mineru 3.4.5 asks only for
                           # vllm>=0.10.1.1,<0.22.0, so nothing stopped it.
                           # 0.19.1 pins torch==2.10.0, the CUDA 12 torch.
BACKEND   = "vlm-engine"   # vlm-engine | hybrid-engine | pipeline
METHOD    = "ocr"          # only consulted by the pipeline backend; the VLM
                           # backends render the page and ignore the text layer,
                           # which is why a corrupted ClearScan layer -- the
                           # thing that broke every text-layer engine on GEB --
                           # cannot affect this run.
FORMULA   = True
TABLE     = True
SHARDS    = 0              # 0 = one MinerU process per visible GPU
BATCH_PAGES = 25           # pages per part. Nothing semantic: big enough that
                           # per-part overhead is noise, small enough that a
                           # failure costs minutes and the balancer has units.
ONLY      = []             # part indices to convert; [] = the whole book
'''

PROBE = r'''# --- probe ---------------------------------------------------------------
import os, subprocess, time, json, pathlib, shutil, sys
T0 = time.time()
import torch
print(subprocess.run(["nvidia-smi", "--query-gpu=name,memory.total,compute_cap",
                      "--format=csv"], capture_output=True, text=True).stdout)
NGPU = torch.cuda.device_count()
print("torch", torch.__version__, "| cuda", torch.version.cuda, "| devices", NGPU)
assert NGPU >= 1, "no GPU -- check enable_gpu in kernel-metadata.json"
'''

SPLIT = r'''# --- stage 2: cut the book into flat page batches -----------------------
# Splitting here rather than locally keeps the upload to one 14MB PDF instead of
# ~40MB of parts, which matters on a flaky link.
#
# Batches, not chapters. The VLM backend renders one page at a time and has no
# context beyond it, so a part boundary tells the model nothing -- while a
# chapter-shaped one cost two real things: `page_idx` came back relative to its
# part, so absolute pages had to be rebuilt from an outline that was therefore
# needed *here*, and any page the outline did not list was never converted at
# all. Four pages of cover and printed contents went missing that way.
#
# A batch is a page range and nothing else. It still does the two jobs parts
# were actually for: units for the shard balancer, and something small to retry.
# The outline now runs locally, after this, where being wrong is free.
root = pathlib.Path("/kaggle/input")
code_dir = next((p.parent for p in root.rglob("pagesplit.py")), None)
book = next(iter(sorted(root.rglob("*.pdf"))), None)
assert code_dir and book, "dataset must hold the stage modules and the book PDF"
print("code:", code_dir)
print("book:", book.name, "%.1f MB" % (book.stat().st_size / 1e6))

subprocess.run([sys.executable, "-m", "pip", "install", "-q", "pymupdf"], check=False)
sys.path.insert(0, str(code_dir))
import pagesplit
# Only for `find_markdown`, which answers "did this part produce anything" for
# the retry pass. No importing or assembling happens in this kernel.
import mineru_import

WORK = pathlib.Path("/tmp/book")
CHAPTERS = WORK / "parts"
man = pagesplit.split(book, CHAPTERS, BATCH_PAGES)
# The cells below speak of "chapters" because they shard, warm up and retry over
# whatever the parts happen to be. The parts are page ranges now.
MAN = dict(man, chapters=man["parts"])
WORK.mkdir(parents=True, exist_ok=True)
(WORK / "part_manifest.json").write_text(json.dumps(MAN, indent=2), encoding="utf-8")
print("\n" + pagesplit.report(man))
assert MAN["chapters"], "split produced no parts"
'''

INSTALL = r'''# --- install MinerU + vLLM ----------------------------------------------
def sh(cmd):
    print("$", cmd, flush=True)
    r = subprocess.run(cmd, shell=True, capture_output=True, text=True)
    print((r.stdout or "")[-1200:]); print((r.stderr or "")[-600:])
    return r.returncode

# The extras must match the backend. "vllm" brings the 1.2B vision-language
# model; the pipeline backend instead needs the chain of specialist CV models
# -- DocLayout-YOLO for regions, UniMERNet for formulas, PP-OCR for text --
# which live in "core". Installing the wrong set leaves the backend advertised
# but unable to load a single model.
#
# PINNED, and the pin is load-bearing. MinerU 4.0.0 (2026-09-16) is a rewrite:
# the `mineru` command became a client for a hosted service -- `mineru parse
# [OPTIONS] PATH`, with a `--tier` whose default is "server decides" -- and the
# local converter this pipeline is built on is not behind it. An unpinned -U
# silently replaced the tool between one run and the next. 3.4.5 is the last
# 3.x and the version every measurement in this repo was taken on.
# vLLM goes in the same pip invocation, not a second one: resolved together
# the solver has to satisfy both at once, where two installs let the first
# pick a vllm the second then quietly replaces.
sh('pip install -q "mineru[%s]==%s" %s 2>&1 | tail -3'
   % ("core" if BACKEND == "pipeline" else "vllm", MINERU_VERSION,
      "" if BACKEND == "pipeline" else '"vllm==%s"' % VLLM_VERSION))
print("mineru", subprocess.run(["mineru", "--version"], capture_output=True,
                               text=True).stdout.strip()[:60])
# Kaggle mounts the CUDA driver but ships no libcuda.so link stub -- the
# toolkit's stubs/ directory is empty -- so any runtime CUDA compilation fails
# at link with "cannot find -lcuda". This is what broke FlashInfer's JIT and,
# separately, a llama.cpp build. Point the linker at the real driver.
sh("mkdir -p /tmp/cudalink && ln -sf $(find /usr -name 'libcuda.so.1' | head -1) "
   "/tmp/cudalink/libcuda.so && ls -la /tmp/cudalink/")

import importlib.metadata as md
for p in ("mineru", "vllm", "torch", "transformers"):
    try:    print("%-14s %s" % (p, md.version(p)))
    except Exception: print("%-14s -" % p)
'''

RUN = r'''# --- convert ------------------------------------------------------------
MINERU_OUT = pathlib.Path("/tmp/mineru_out"); MINERU_OUT.mkdir(parents=True, exist_ok=True)
LOGS = pathlib.Path("/tmp/logs"); LOGS.mkdir(exist_ok=True)

chapters = sorted(MAN["chapters"], key=lambda c: c["index"])
if ONLY:
    chapters = [c for c in chapters if c["index"] in ONLY]
PAGES = sum(c["pages"] for c in chapters)
print("%d chapters, %d pages" % (len(chapters), PAGES))

_TOP = subprocess.run(["mineru", "--help"], capture_output=True, text=True).stdout
# A pinned 3.x must not have grown a subcommand; if it has, the pin did not
# take and every flag below is about to mean something else. Stop here rather
# than convert a book with a tool this was never measured on.
assert "COMMAND" not in _TOP, (
    "mineru is not the 3.x CLI this pipeline expects -- the %s pin did not take:\n%s"
    % (MINERU_VERSION, _TOP[:600]))

BACKEND_NAME = BACKEND
if BACKEND == "vlm-engine":
    if "vlm-vllm-engine" in _TOP:   # older CLIs spell the vLLM path separately
        BACKEND_NAME = "vlm-vllm-engine"
print("backend ->", BACKEND_NAME)

BASE_ENV = dict(os.environ)
# Model and torch caches must NOT live in /kaggle/working: that directory is the
# kernel's output, and a multi-GB cache there means Kaggle saves nothing.
BASE_ENV.update(
    HF_HOME="/tmp/.hf", TORCH_HOME="/tmp/.torch", MODEL_CACHE_DIR="/tmp/.models",
    MINERU_MODEL_SOURCE="huggingface",
    VLLM_ATTENTION_BACKEND="TORCH_SDPA",   # FLASH_ATTN needs sm80+; T4 is sm75
    VLLM_USE_V1="1",
    VLLM_USE_FLASHINFER_SAMPLER="0",       # the one that actually matters on T4
    VLLM_WORKER_MULTIPROC_METHOD="spawn",
    LIBRARY_PATH="/tmp/cudalink:" + os.environ.get("LIBRARY_PATH", ""),
    LD_LIBRARY_PATH="/tmp/cudalink:" + os.environ.get("LD_LIBRARY_PATH", ""),
)

# Why the engine failed is not in the error the engine gives. mineru wraps
# the vllm-async-engine imports in a bare `except ImportError` and replaces
# the message with "Please install vllm to use the vllm-async-engine
# backend" -- so a torch/vllm ABI mismatch, a missing CUDA library and an
# absent package all arrive worded as the one cause that is easy to rule
# out. vllm 0.21.0 defines all three names it imports, so when that message
# appeared with vllm installed the real traceback had already been thrown
# away. This runs the same three imports in the same environment the
# converter gets and prints what actually happens. It only prints: a
# healthy session is unaffected, and nothing below reads the result.
_IMPORTS = (
    "from vllm.engine.arg_utils import AsyncEngineArgs;"
    "from vllm.v1.engine.async_llm import AsyncLLM;"
    "from vllm.config import CompilationConfig;"
    "import torch, vllm;"
    "print('ok  vllm', vllm.__version__, '| torch', torch.__version__)"
)
_p = subprocess.run([sys.executable, "-c", _IMPORTS],
                    env=dict(BASE_ENV, CUDA_VISIBLE_DEVICES="0"),
                    capture_output=True, text=True)
print()
print("== vllm import probe: rc=%d ==" % _p.returncode, flush=True)
print((_p.stdout or "").strip()[-1500:])
print((_p.stderr or "").strip()[-3000:], flush=True)

def mineru_cmd(src_dir):
    return ["mineru", "-p", str(src_dir), "-o", str(MINERU_OUT),
            "-b", BACKEND_NAME, "-m", METHOD,
            "-f", str(FORMULA).lower(), "-t", str(TABLE).lower()]

def stage_dir(name, chs):
    d = pathlib.Path("/tmp") / name
    shutil.rmtree(d, ignore_errors=True); d.mkdir(parents=True)
    for ch in chs:
        shutil.copy(CHAPTERS / ch["file"], d / ch["file"])
    return d

def run_sync(src_dir, gpu, tag):
    env = dict(BASE_ENV, CUDA_VISIBLE_DEVICES=str(gpu))
    log = LOGS / (tag + ".log")
    with log.open("w") as fh:
        p = subprocess.run(mineru_cmd(src_dir), env=env, stdout=fh,
                           stderr=subprocess.STDOUT)
    return p.returncode, log

# Warm-up: one chapter, alone, before anything forks. It populates the model
# cache exactly once (two vLLM processes writing one HF cache is a corruption
# race) and it turns a broken engine into a 5-minute failure instead of a
# 3-hour one.
warm = min(chapters, key=lambda c: c["pages"])
# Timed separately from install and model download: those are a fixed ~8 min
# whatever the book, so folding them into s/page makes a short run look ten
# times slower than it is and hides the number that actually scales.
T_CONV = time.time()
print("\n== warm-up: %d. %s (%d pp) ==" % (warm["index"], warm["title"][:44], warm["pages"]),
      flush=True)
t = time.time()
rc, log = run_sync(stage_dir("warm", [warm]), 0, "warmup")
print("warm-up rc=%d in %.1f min" % (rc, (time.time() - t) / 60))
print(log.read_text(errors="replace")[-2500:])
assert rc == 0, "warm-up chapter failed -- engine is broken, not converting the rest"

rest = [c for c in chapters if c["index"] != warm["index"]]
NSHARD = min(SHARDS or NGPU, max(len(rest), 1))
# Balance by page count, not chapter count: chapters run 4 to 40 pages, so a
# round-robin by index leaves one GPU idle for the last half hour.
shards, load = [[] for _ in range(NSHARD)], [0] * NSHARD
for ch in sorted(rest, key=lambda c: -c["pages"]):
    i = load.index(min(load)); shards[i].append(ch); load[i] += ch["pages"]
print("\n== %d shards: %s pages ==" % (NSHARD, load), flush=True)

procs = []
for i, chs in enumerate(shards):
    if not chs:
        continue
    env = dict(BASE_ENV, CUDA_VISIBLE_DEVICES=str(i))
    fh = (LOGS / ("shard%d.log" % i)).open("w")
    procs.append((i, subprocess.Popen(mineru_cmd(stage_dir("shard%d" % i, chs)),
                                      env=env, stdout=fh, stderr=subprocess.STDOUT), fh))

t = time.time()
for i, p, fh in procs:
    rc = p.wait(); fh.close()
    print("shard %d rc=%d after %.1f min" % (i, rc, (time.time() - t) / 60), flush=True)
    if rc != 0:
        print((LOGS / ("shard%d.log" % i)).read_text(errors="replace")[-2000:])

# Retry pass. Both failure modes seen on a real book are transient and have
# nothing to do with the chapter itself: MinerU rejecting a submission while its
# own inference server is still starting ("Timed out submitting parsing task"),
# and a vLLM EngineCore death that takes every still-queued task in that shard
# down with it. A full GEB run lost 9 of 48 chapters that way and a plain re-run
# recovered 9 of 9 -- so the second attempt belongs here, not in a second
# Kaggle session.
import mineru_import

def pending(chs):
    return [c for c in chs
            if mineru_import.find_markdown(MINERU_OUT / pathlib.Path(c["file"]).stem) is None]

todo = pending(chapters)
if todo:
    print("\n== retry: %d chapter(s) produced no output ==" % len(todo), flush=True)
    t = time.time()
    rc, _ = run_sync(stage_dir("retry", todo), 0, "retry")
    print("batched retry rc=%d in %.1f min" % (rc, (time.time() - t) / 60), flush=True)
    # Anything still missing goes alone, one engine per chapter: a second crash
    # can then cost one chapter instead of the whole queue again.
    for ch in pending(todo):
        rc, _ = run_sync(stage_dir("solo%d" % ch["index"], [ch]), 0, "solo%d" % ch["index"])
        print("  solo %2d. %-44s rc=%d" % (ch["index"], ch["title"][:44], rc), flush=True)
    print("after retry: %d still missing" % len(pending(chapters)), flush=True)

CONVERT_S = time.time() - T_CONV
SETUP_S = T_CONV - T0
ELAPSED = time.time() - T0
print("\nsetup %.1f min | convert %.1f min | %d pages = %.2f s/page over %d shards"
      % (SETUP_S / 60, CONVERT_S / 60, PAGES, CONVERT_S / max(PAGES, 1), NSHARD))
'''

COLLECT = r'''# --- collect: MinerU's own output, untouched -----------------------------
# Nothing is imported, stitched or classified here, and that is the point.
# Every one of those steps is cheap, and doing them in the kernel meant paying
# for a GPU to change a stitching rule. Worse, importing discarded the block
# lists -- and their `page_idx` is the only record of which page a line came
# from, so a converted book could never be put back beside its pages.
#
# What goes home is what MinerU wrote: the markdown, the `_content_list.json`
# and `_middle.json` block lists, and the extracted figures. A few tens of MB,
# once, and no later idea about this book ever needs a GPU again.
OUT = pathlib.Path("/tmp/out")
OUT.mkdir(parents=True, exist_ok=True)
shutil.copytree(MINERU_OUT, OUT / "mineru", dirs_exist_ok=True)
shutil.copytree(LOGS, OUT / "logs", dirs_exist_ok=True)
shutil.copy(WORK / "part_manifest.json", OUT / "part_manifest.json")

produced = sorted(p.name for p in (OUT / "mineru").iterdir() if p.is_dir())
blocks = list((OUT / "mineru").rglob("*_content_list.json"))
n_images = sum(1 for p in (OUT / "mineru").rglob("images/*") if p.is_file())
still = [c for c in chapters
         if mineru_import.find_markdown(MINERU_OUT / pathlib.Path(c["file"]).stem) is None]
print("%d of %d part(s) converted, %d block list(s), %d figures"
      % (len(chapters) - len(still), len(chapters), len(blocks), n_images))
for c in still:
    print("  MISSING %s (%s)" % (c["title"], c["file"]))
'''

PACKAGE = r'''# --- package: the only things written to /kaggle/working ----------------
result = {
    "slug": SLUG, "backend": BACKEND_NAME,
    "pages": PAGES, "seconds": round(ELAPSED, 1),
    "setup_seconds": round(SETUP_S, 1), "convert_seconds": round(CONVERT_S, 1),
    "s_per_page": round(CONVERT_S / max(PAGES, 1), 2),
    "gpus": NGPU, "shards": NSHARD,
    "parts_total": len(chapters),
    "parts_converted": len(chapters) - len(still),
    "parts_missing": [{"index": c["index"], "title": c["title"], "file": c["file"]}
                      for c in still],
    "block_lists": len(blocks), "images": n_images,
}
zip_path = shutil.make_archive("/kaggle/working/" + SLUG, "zip", OUT)
result["zip_mb"] = round(pathlib.Path(zip_path).stat().st_size / 1e6, 2)
pathlib.Path("/kaggle/working/result.json").write_text(
    json.dumps(result, indent=1), encoding="utf-8")
print(json.dumps(result, indent=1))
print("\n/kaggle/working now holds:")
for p in sorted(pathlib.Path("/kaggle/working").iterdir()):
    print("  %8.2f MB  %s" % (p.stat().st_size / 1e6, p.name))
'''

HEADER = """# Book -> markdown, MinerU 2.5-Pro on vLLM

Driven by `pipeline/kaggle_api.py`; the config cell below is rewritten before
each push.

This kernel does one thing: it turns pages into markdown. It cuts the PDF into
flat page batches, renders each page through the VLM, and sends MinerU's output
home untouched -- markdown, block lists and figures. Outlining, stitching and
every later decision about how to divide the book happen locally, against that
output, for free.
"""

CELLS = [("markdown", HEADER), ("code", CONFIG), ("code", PROBE), ("code", SPLIT),
         ("code", INSTALL), ("code", RUN), ("code", COLLECT), ("code", PACKAGE)]


def build() -> dict:
    cells = []
    for kind, src in CELLS:
        lines = src.rstrip("\n").splitlines(keepends=True)
        cell = {"cell_type": kind, "metadata": {}, "source": lines}
        if kind == "code":
            cell.update(execution_count=None, outputs=[])
        cells.append(cell)
    return {"cells": cells, "nbformat": 4, "nbformat_minor": 5,
            "metadata": {"kernelspec": {"name": "python3", "language": "python",
                                        "display_name": "Python 3"},
                         "language_info": {"name": "python"}}}


if __name__ == "__main__":
    import argparse

    ap = argparse.ArgumentParser(description="Emit the production Kaggle notebook.")
    ap.add_argument("-o", "--out",
                    default=str(Path(__file__).with_name("kaggle_convert.ipynb")))
    a = ap.parse_args()
    Path(a.out).write_text(json.dumps(build(), indent=1), encoding="utf-8")
    print("wrote %s (%d cells)" % (a.out, len(CELLS)))
