"""One call in, one book.md out.

    from pipeline import convert_book
    r = convert_book(r"D:\\books\\some book.pdf")
    print(r["book_md"])          # D:\\book pipeline\\work\\some-book\\book.md

Everything between those two lines happens on Kaggle: the PDF is uploaded as a
private Dataset, a GPU kernel splits it by chapter, converts each chapter with
MinerU 2.5-Pro on vLLM across both T4s, stitches the result, and the finished
markdown is downloaded to D:.

Two project rules are enforced here rather than left to the caller:

  * output always lands on **D:**, under work/<slug>/ -- never only on Kaggle.
  * the session is never left running. Kaggle CLI 2.2.4 has no cancel command,
    so every push carries `--timeout`; that server-side cap is the only
    programmatic guard against a hung run eating the weekly GPU quota. This
    waits for a terminal status before reporting done, and says so.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import time
import zipfile
from datetime import datetime
from pathlib import Path

from . import kaggle_notebook
from .assemble import book_slug

ROOT = Path(__file__).resolve().parent.parent


def _find_kaggle() -> Path | None:
    """The kaggle CLI, wherever this is being run from.

    Beside the running interpreter first. A venv installs its console
    scripts next to its own python, so if this module was imported by
    <venv>/Scripts/python.exe then <venv>/Scripts/kaggle.exe is the client
    that matches it -- whatever directory the project happens to live in.

    This used to look only at ROOT/.venv, which assumed the venv was a
    child of the project. Running the same code from a checkout without
    one -- which is what a fresh clone is -- resolved to the bare string
    "kaggle" and failed deep inside the run with "[WinError 2] The system
    cannot find the file specified", hours after the audio had downloaded.
    """
    here = Path(sys.executable).parent
    for name in ("kaggle.exe", "kaggle"):
        for d in (here, here / "Scripts", here / "bin"):
            p = d / name
            if p.is_file():
                return p

    # A project-local venv, for the case where the script is run with a
    # different interpreter than the one holding the dependencies.
    for rel in ("Scripts/kaggle.exe", "bin/kaggle"):
        p = ROOT / ".venv" / rel
        if p.is_file():
            return p

    found = shutil.which("kaggle")
    return Path(found) if found else None


KAGGLE = _find_kaggle()

CACHE = ROOT / ".cache" / "bookpipe"
WORK = ROOT / "work"
NOTEBOOK = "kaggle_convert.ipynb"

# The stage modules the kernel imports. Deliberately not the whole package:
# Stdlib-and-pymupdf only, so the notebook can drop them flat onto sys.path
# without dragging this module (and the kaggle client) along. Two now, not
# four: the kernel cuts page batches and converts them, and `mineru_import`
# rides along only for `find_markdown`, which the retry pass uses to ask
# whether a part produced anything. Outlining and assembling are local.
STAGE_MODULES = ("pagesplit.py", "mineru_import.py")

TERMINAL = ("COMPLETE", "ERROR", "CANCEL")
ACCELERATOR = "NvidiaTeslaT4"      # grants 2x T4; both count as one quota hour


class KaggleError(RuntimeError):
    """A remote run failed. `.log` holds the tail of the kernel's own output."""

    def __init__(self, message: str, log: str = ""):
        super().__init__(message + (("\n\n--- kernel log tail ---\n" + log) if log else ""))
        self.log = log


def _log(msg: str) -> None:
    print("[%s] %s" % (datetime.now().strftime("%H:%M:%S"), msg), flush=True)


def _denag(out: str) -> str:
    """Strip the client's version nag, which is chatter rather than an answer.

    `kg` hands back stdout and stderr together, so once the client began
    warning "Looks like you're using an outdated `kaggle` version" it put that
    line in front of every reply. Nothing in this module reads a whole reply:
    it tests the *first word* of `datasets status`, and treats each line of
    `datasets files` as a file name. So a dataset that was ready read as
    not-ready until the cap expired, and the warning counted as a file.

    That is the shape of break worth naming -- nothing here changed, and the
    remote service was fine. A new client release moved one line of chatter and
    cost a 535-page run fifteen minutes before the GPU was ever reached.
    """
    return "\n".join(line for line in out.splitlines()
                     if not line.startswith(
                         "Warning: Looks like you're using an outdated"))


def kg(*args: str, cwd: Path | None = None, check: bool = False) -> str:
    """Run the kaggle CLI and return stdout+stderr.

    Always invoked from inside `cwd`: `datasets create -p some/rel/path` crashes
    because the client bakes the path into a temp filename, where the '/' becomes
    a directory separator that does not exist.

    PYTHONIOENCODING matters -- the client itself dies with a charmap
    UnicodeEncodeError when its output is piped on a cp1252 console, which turns
    a successful call into an unreadable failure.
    """
    if KAGGLE is None:
        raise KaggleError(
            "the kaggle CLI was not found.\n"
            "Looked beside %s, in %s, and on PATH.\n"
            "Install it into the environment running this: pip install kaggle"
            % (Path(sys.executable).parent, ROOT / ".venv")
        )
    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUTF8="1")
    r = subprocess.run([str(KAGGLE), *args], cwd=str(cwd or ROOT), env=env,
                       capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    out = _denag((r.stdout or "") + (r.stderr or ""))
    if check and r.returncode != 0:
        raise KaggleError("kaggle %s failed:\n%s" % (" ".join(args), out.strip()))
    return out


def crashed(out: str) -> str | None:
    """The last line of a Python traceback in the CLI's output, when the CLI itself died
    before doing anything: a broken install, not a missing login."""
    if "Traceback (most recent call last)" not in out:
        return None
    lines = [x for x in out.strip().splitlines() if x.strip()]
    return lines[-1] if lines else "an unreadable traceback"


def whoami() -> str:
    out = kg("config", "view")
    for line in out.splitlines():
        if line.strip().startswith("- username:"):
            return line.split(":", 1)[1].strip()
    died = crashed(out)
    if died:
        raise KaggleError(
            "the kaggle CLI crashed before it could read your login, so this is not a login\n"
            "problem: %s\nReinstall the pipeline's requirements: %s -m pip install -r %s"
            % (died, sys.executable, ROOT / "requirements.txt"))
    raise KaggleError(
        "could not read your Kaggle username -- log in with:\n"
        '    "%s" auth login' % KAGGLE)


def check_auth() -> str:
    """Fail early and actionably: an expired OAuth session otherwise surfaces
    much later as 'Permission kernels.get was denied', which reads like a wrong
    kernel slug rather than an auth problem."""
    out = kg("kernels", "list", "--mine", "-p", "1")
    if "Authentication required" in out or "401" in out:
        raise KaggleError(
            "Kaggle session expired. Re-authenticate with:\n"
            '    "%s" auth login' % KAGGLE)
    return whoami()


def page_count(pdf: Path) -> int | None:
    try:
        try:
            import pymupdf as fitz
        except ImportError:
            import fitz
    except ImportError:
        return None
    with fitz.open(pdf) as doc:
        return doc.page_count


def preflight(pdf: Path, work: Path, kind: str = "book") -> dict:
    """Write the outline that local assembly will need.

    It used to gate the conversion, and raised when it found no chapters: the
    kernel split the PDF by chapter back then, so a contents list that did not
    parse meant an hour of the weekly GPU allowance spent on one undivided
    blob.

    That is no longer how the conversion works. The kernel cuts flat page
    batches and knows nothing about chapters, so an outline that comes back
    empty costs nothing -- every page still converts, and the outline is
    applied afterwards, locally, by `pageassemble`. Fixing it and restitching
    is seconds of CPU and `run.py --assemble`.

    So this reports and does not block. Refusing to convert a perfectly
    readable book because its printed contents is unusual would throw away
    the point of the rearrangement.
    """
    sys.path.insert(0, str(Path(__file__).parent))
    try:
        if kind == "paper":
            # A paper's bookmarks cover the numbered body and nothing else,
            # so its outline is built by a stage that knows to look for the
            # back matter the bookmarks do not mention. See `paper.py`.
            import paper as outline_stage
        else:
            import outline as outline_stage
    except ImportError as e:                 # pymupdf missing locally
        _log("preflight skipped (%s); the outline can be built later with "
             "run.py --outline" % e)
        return {}
    res = (outline_stage.build(pdf, work / "outline.json") if kind == "paper"
           else outline_stage.build(pdf, work / "outline.json", False))
    usable = [c for c in res["chapters"] if c.get("status") != "missing"]
    _log("preflight: %d chapters via %s" % (len(usable), res["outline_source"]))
    if not usable:
        _log("no usable chapters in %s -- converting anyway, since page batches "
             "do not depend on the outline. Fix %s and re-run with --assemble."
             % (pdf.name, work / "outline.json"))
    return res


def sized_timeout(pages: int | None, shards: int = 2) -> int:
    """Server-side cap, sized from the measured 15.4 s/page.

    Doubled for headroom and with a half-hour for install and model download,
    then clamped: this is a quota guard, not a schedule.
    """
    if not pages:
        return 6 * 3600
    return max(1800, min(6 * 3600, int(1800 + pages * 25 / max(shards, 1))))


def upload_dataset(pdf: Path, ref: str, stage: Path, attempts: int = 3) -> str:
    shutil.rmtree(stage, ignore_errors=True)
    stage.mkdir(parents=True)
    shutil.copy(pdf, stage / pdf.name)
    for name in STAGE_MODULES:
        shutil.copy(Path(__file__).with_name(name), stage / name)
    (stage / "dataset-metadata.json").write_text(json.dumps({
        "title": ref.split("/", 1)[1][:50],
        "id": ref,
        "licenses": [{"name": "CC0-1.0"}],
    }, indent=2), encoding="utf-8")

    # A dataset that does not exist answers `status` with 403, not 404, so test
    # for the positive case rather than enumerating error codes.
    exists = kg("datasets", "status", ref).strip().lower().startswith("ready")
    verb = ["version", "-m", "book pipeline upload", "-d"] if exists else ["create"]
    mb = sum(p.stat().st_size for p in stage.iterdir()) / 1e6
    for i in range(1, attempts + 1):
        _log("uploading %.1f MB to %s (%s, attempt %d/%d)"
             % (mb, ref, verb[0], i, attempts))
        out = kg("datasets", *verb, "-p", ".", "-r", "skip", cwd=stage)
        if "error" not in out.lower() or "successfully" in out.lower():
            return out
        _log("upload attempt %d failed: %s" % (i, out.strip()[-300:]))
        time.sleep(10 * i)
    raise KaggleError("dataset upload failed after %d attempts" % attempts, out)


def parse_dataset_files(out: str) -> tuple[set[str], str | None]:
    """Names from one page of `datasets files -v`, plus the next page token."""
    names, token = set(), None
    for line in out.splitlines():
        line = line.strip()
        if not line or line.startswith("name,"):
            continue
        if line.startswith("Next Page Token"):
            _, _, token = line.partition("=")
            token = token.strip() or None
            continue
        names.add(line.split(",")[0])
    return names, token


def dataset_file_names(ref: str, page_size: int = 200) -> set[str]:
    """Every file name in a dataset, following pagination to the end.

    The CLI pages at 20 by default. A 21-file dataset therefore answers with 20
    names and a token, which read as "one file is missing" and re-sent a 412 MB
    upload that had completed. Asking for a full page and then following the
    token is the difference between checking and guessing.
    """
    names: set[str] = set()
    token = None
    for _ in range(50):          # a bound, not a condition
        args = ["datasets", "files", ref, "-v", "--page-size", str(page_size)]
        if token:
            args += ["--page-token", token]
        page, token = parse_dataset_files(kg(*args))
        names |= page
        if not token:
            break
    return names


def wait_dataset_ready(ref: str, poll: int = 15, cap: int = 2400,
                       say_every: int = 60) -> None:
    """Block until Kaggle has finished ingesting the upload.

    `datasets create` returns as soon as the bytes are transferred, but the
    dataset is not mountable until processing finishes. Pushing a kernel against
    a dataset that is still processing gives a run that starts, finds no input,
    and fails an assert minutes later.

    The cap is deliberately generous, because the two outcomes are not
    symmetric. Waiting costs nothing -- the kernel has not been pushed, so no
    GPU quota is running -- while giving up discards an upload that has already
    landed and a preflight that already succeeded.

    It reports every `say_every` seconds. Without that the loop is silent for
    its entire length, so a stall reaches the log -- and the run card reading
    that log -- as a gap followed by one error, indistinguishable from a run
    that did nothing at all.
    """
    t0 = time.time()
    said = 0.0
    while (waited := time.time() - t0) < cap:
        s = kg("datasets", "status", ref).strip().lower()
        if s.startswith("ready"):
            if waited >= say_every:
                _log("%s finished processing after %d s" % (ref, waited))
            return
        if s.startswith("error") or "failed" in s:
            raise KaggleError("dataset %s failed to process: %s" % (ref, s))
        # An expired session answers every poll with a refusal that is neither
        # "ready" nor "failed", so without this the loop waits out the whole cap
        # and then blames the dataset for being slow. It cost 15 minutes and a
        # misdiagnosis once.
        if "authentication required" in s or "401" in s or "forbidden" in s:
            raise KaggleError(
                "Kaggle session expired while waiting for %s. The upload may "
                "well have completed; re-authenticate and run again:\n"
                '    "%s" auth login' % (ref, KAGGLE))
        if waited - said >= say_every:
            said = waited
            _log("%s still processing -- %d s of %d" % (ref, waited, cap))
        time.sleep(poll)
    raise KaggleError(
        "dataset %s was still processing after %d s.\n"
        "The bytes have almost certainly landed -- this is Kaggle's ingest "
        "queue rather than the transfer -- and no GPU quota was spent, because "
        "the kernel is pushed only after this returns. Check with:\n"
        '    "%s" datasets status %s\n'
        "and if it answers `ready`, convert again; the upload is reused."
        % (ref, cap, KAGGLE, ref))


def stage_kernel(ref: str, dataset_ref: str, stage: Path, config: dict) -> None:
    shutil.rmtree(stage, ignore_errors=True)
    stage.mkdir(parents=True)
    nb = kaggle_notebook.build()
    for cell in nb["cells"]:
        # Only the config cell. Rewriting by name prefix across the whole
        # notebook would eventually clobber a line of real code that happens to
        # start with one of these names.
        if cell["source"] and cell["source"][0].startswith("# --- config"):
            cell["source"] = [_apply_config(line, config) for line in cell["source"]]
    (stage / NOTEBOOK).write_text(json.dumps(nb, indent=1), encoding="utf-8")
    (stage / "kernel-metadata.json").write_text(json.dumps({
        "id": ref, "title": ref.split("/", 1)[1][:50],
        "code_file": NOTEBOOK, "language": "python", "kernel_type": "notebook",
        "is_private": True, "enable_gpu": True, "enable_tpu": False,
        "enable_internet": True, "dataset_sources": [dataset_ref],
        "competition_sources": [], "kernel_sources": [], "model_sources": [],
    }, indent=2), encoding="utf-8")


def _apply_config(line: str, config: dict) -> str:
    """Replace the value on a `KEY = value` line, keeping its trailing comment.

    Continuation lines of a multi-line comment begin with whitespace and so
    never match a key, which is what leaves them intact.
    """
    for key, value in config.items():
        if line.startswith(key + " ") and "=" in line:
            head, _, tail = line.partition("=")
            comment = tail.split("#", 1)
            trailer = "  #" + comment[1] if len(comment) > 1 else "\n"
            return "%s= %r%s" % (head, value, trailer)
    return line


def follow(ref: str, poll: int = 60, cap: int = 7 * 3600) -> str:
    t0, last = time.time(), ""
    while time.time() - t0 < cap:
        s = kg("kernels", "status", ref).strip()
        if s != last:
            _log(s)
            last = s
        for k in TERMINAL:
            if k in s:
                _log("session closed after %.1f min" % ((time.time() - t0) / 60))
                # The CLI answers with a whole sentence -- 'x/y has status
                # "KernelWorkerStatus.COMPLETE"'. Callers want to compare
                # against "COMPLETE", so hand back the token, not the prose.
                return k
        # A push that never landed returns an access error forever, which is not
        # a terminal state -- without this the loop sits for hours saying nothing.
        if ("Cannot access kernel" in s or "denied" in s) and time.time() - t0 > 180:
            raise KaggleError("kernel %s never appeared after 3 min -- the push "
                              "failed:\n%s" % (ref, s))
        time.sleep(poll)
    raise KaggleError(
        "%s still running after %.1f h. Stop it by hand at "
        "https://www.kaggle.com/code/%s -- this client has no cancel command."
        % (ref, cap / 3600, ref))


def logs(ref: str) -> str:
    raw = kg("kernels", "logs", ref)
    try:
        return "".join(e.get("data", "") for e in json.loads(raw)
                       if isinstance(e, dict))
    except Exception:
        return raw


def _slugs(pdf: Path) -> tuple:
    """The dataset and kernel this PDF's run uses, and the slug behind both.

    Derived rather than recorded, so `collect` can find a finished run from
    nothing but the PDF -- the same arithmetic `convert_book` did when it
    pushed. A kernel and a dataset may not share a slug under one account
    (Kaggle answers the push with a bare 409 Conflict), so the two prefixes
    differ, and both must stay inside Kaggle's 50-character limit.
    """
    slug = book_slug(pdf)[:40].rstrip("-")
    ref = slug[:36].rstrip("-")
    return slug, ref


def collect(kn_ref: str, ds_ref: str, slug: str, out: Path, tail: str,
            status: str, keep_remote: bool) -> dict:
    """Download a finished run's output and extract it next to the book.

    Split out of `convert_book` so a run that converted cleanly but failed
    to transfer can be fetched again without touching the GPU. Three
    lectures of one course were reported as conversion failures on nothing
    but an empty zip, and re-running them would have spent 45 minutes of T4
    redoing work that was already sitting on Kaggle.
    """
    dl = out / "kaggle"
    dl.mkdir(exist_ok=True)
    _log("downloading output to %s" % dl)
    # `check` because a failed download returns its complaint as text that
    # nobody reads. Three lecture conversions were reported as failures on
    # the strength of the result.json check below, which blames the kernel
    # for writing nothing -- while their logs showed the run finishing and
    # saving a 13 MB zip. It was the transfer that broke, and the message
    # sent you to Kaggle to read a log that said the run was fine.
    kg("kernels", "output", kn_ref, "-p", str(dl), check=True)

    zp = dl / (slug + ".zip")
    # An empty file is a failed transfer, not a failed run. Checked before
    # result.json because it is the more accurate diagnosis when both are
    # wrong, and because the alternative is `BadZipFile` from `extractall`.
    if zp.exists() and zp.stat().st_size == 0:
        raise KaggleError(
            "the output download left %s empty. The run itself completed, so "
            "the conversion is still on Kaggle -- fetching the output again "
            "is enough, and costs no GPU." % zp.name, tail[-2000:])

    result_path = dl / "result.json"
    if not result_path.exists():
        raise KaggleError(
            "the kernel completed but wrote no result.json -- most often this "
            "means /kaggle/working held too much data to save", tail[-4000:])
    result = json.loads(result_path.read_text(encoding="utf-8"))

    if not zp.exists():
        raise KaggleError("result zip %s missing from the output" % zp.name, tail[-2000:])
    with zipfile.ZipFile(zp) as z:
        z.extractall(out)
    if not keep_remote:
        # The Dataset is a copy of a PDF that already exists locally; leaving it
        # there just accumulates private datasets run after run.
        kg("datasets", "delete", ds_ref, "--yes")

    # The kernel converts page batches and reports parts; a run downloaded
    # before that change reports chapters. Read either, because a stale key
    # here threw away a finished 541-page conversion once -- the zip was
    # already extracted, so nothing was lost but the summary line.
    done = result.get("parts_converted", result.get("chapters_converted"))
    total = result.get("parts_total", result.get("chapters_total"))
    missing = result.get("parts_missing", result.get("chapters_missing") or [])

    _log("converted %s of %s parts in %.1f min (%.2f s/page over %s shards)"
         % (done, total, result.get("seconds", 0) / 60,
            result.get("s_per_page", 0), result.get("shards", "?")))
    for m in missing:
        _log("  MISSING %s %s" % (m.get("index"), str(m.get("title"))[:60]))
    _log("raw output in %s" % (out / "mineru"))
    _log("kaggle session closed (status %s)" % status)

    return {"raw_dir": str(out / "mineru"),
            # Both are produced locally now, by `pageassemble`. Named here so
            # the caller knows where they will be, not claimed to exist.
            "book_md": str(out / "book.md"),
            "markdown_dir": str(out / "markdown"),
            "out_dir": str(out), "status": status, "kernel": kn_ref,
            "log": str(out / "kernel.log"), "result": result}


def collect_book(pdf, out_dir=None, *, keep_remote: bool = False) -> dict:
    """Fetch a finished conversion's output without converting anything.

    For the case where the GPU work succeeded and the transfer did not: the
    kernel is still COMPLETE on Kaggle and its output still downloadable, so
    there is nothing to pay for a second time. Refuses to guess -- a kernel
    that is still running, or that ended any way but COMPLETE, is reported
    rather than half-collected.
    """
    pdf = Path(pdf).resolve()
    if not pdf.is_file():
        raise FileNotFoundError(pdf)
    slug, ref = _slugs(pdf)
    out = Path(out_dir).resolve() if out_dir else WORK / slug
    out.mkdir(parents=True, exist_ok=True)

    user = check_auth()
    ds_ref = "%s/bookpipe-%s" % (user, ref)
    kn_ref = "%s/bookpipe-run-%s" % (user, ref)
    _log("kaggle user: %s | collecting %s" % (user, kn_ref))

    st = kg("kernels", "status", kn_ref)
    if "COMPLETE" not in st:
        raise KaggleError(
            "nothing to collect: %s is not COMPLETE.\n%s" % (kn_ref, st.strip()))
    status = "COMPLETE"

    tail = logs(kn_ref)
    (out / "kernel.log").write_text(tail, encoding="utf-8")
    # The dataset is deleted on a successful collect exactly as it is after a
    # conversion, so a recovered run leaves no more behind than a clean one.
    return collect(kn_ref, ds_ref, slug, out, tail, status, keep_remote)


def convert_book(pdf, out_dir=None, *, kind: str = "book", only=None, timeout=None, poll=60,
                 backend="vlm-engine", method="ocr", shards=0,
                 keep_remote=False) -> dict:
    """Convert one book PDF to markdown on Kaggle. Blocks until it is done.

    pdf         path to the source PDF
    out_dir     where the markdown lands (default: work/<slug>/ on D:)
    only        chapter indices to convert, e.g. [6, 8]; None = whole book
    timeout     server-side cap in seconds; default sized from the page count
    backend     vlm-engine (default) | hybrid-engine | pipeline
    shards      MinerU processes; 0 = one per GPU
    keep_remote leave the uploaded Dataset in place for the next run

    Returns a dict with book_md, markdown_dir, out_dir, status, kernel, and the
    kernel's own result block (pages, s_per_page, chapters_missing, ...).
    Raises KaggleError, whose message carries the kernel log tail, on failure.
    """
    pdf = Path(pdf).resolve()
    if not pdf.is_file():
        raise FileNotFoundError(pdf)
    slug, ref = _slugs(pdf)
    out = Path(out_dir).resolve() if out_dir else WORK / slug
    out.mkdir(parents=True, exist_ok=True)

    user = check_auth()
    _log("kaggle user: %s | book: %s | slug: %s" % (user, pdf.name, slug))

    preflight(pdf, out, kind=kind)
    pages = page_count(pdf)
    timeout = timeout or sized_timeout(pages)
    _log("%s pages, timeout %d s (%.1f h)"
         % (pages or "?", timeout, timeout / 3600))

    ds_ref = "%s/bookpipe-%s" % (user, ref)
    kn_ref = "%s/bookpipe-run-%s" % (user, ref)
    upload_dataset(pdf, ds_ref, CACHE / slug / "dataset")
    wait_dataset_ready(ds_ref)
    _log("dataset ready: %s" % ds_ref)

    kstage = CACHE / slug / "kernel"
    stage_kernel(kn_ref, ds_ref, kstage, {
        "SLUG": slug, "BACKEND": backend, "METHOD": method,
        "SHARDS": int(shards), "ONLY": list(only or []),
    })
    _log("pushing %s" % kn_ref)
    push = kg("kernels", "push", "-p", ".", "-t", str(timeout),
              "--accelerator", ACCELERATOR, cwd=kstage)
    print(push.strip())
    if "error" in push.lower() and "successfully" not in push.lower():
        raise KaggleError("push failed", push)

    status = follow(kn_ref, poll=poll, cap=timeout + 1800)
    tail = logs(kn_ref)
    (out / "kernel.log").write_text(tail, encoding="utf-8")
    if status != "COMPLETE":
        raise KaggleError("run ended as %s" % status, tail[-4000:])

    return collect(kn_ref, ds_ref, slug, out, tail, status, keep_remote)
