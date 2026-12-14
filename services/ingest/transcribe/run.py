"""Transcribe a YouTube playlist or single video on Kaggle.

    python transcribe/run.py "https://www.youtube.com/playlist?list=..." --out "D:\\lectures"
    python transcribe/run.py "https://www.youtube.com/watch?v=..." --out "D:\\lectures"
    python transcribe/run.py <url> --limit 1            # one video, to size a long run
    python transcribe/run.py <url> --fetch-only         # download the audio, stop there

A playlist returns one .txt per video, a single video returns one .txt; that
falls out of yt-dlp reporting both as a list of entries, so there is no separate
code path for the two cases.

Audio is downloaded **here** and shipped to Kaggle as a Dataset. Fetching it on
the kernel would have been better and was tried first: the probe found YouTube
serving two requests and then refusing three in a row with "Sign in to confirm
you're not a bot". The download is resumable and skips what it already has, so a
dropped connection costs only the file it was on.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from pipeline.kaggle_api import (CACHE, KAGGLE, KaggleError, _apply_config,  # noqa: E402
                                 dataset_file_names,
                                 _log, check_auth, follow, kg, logs,
                                 wait_dataset_ready)
from transcribe import fetch, merge, notebook  # noqa: E402

NOTEBOOK = "kaggle_transcribe.ipynb"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("url", nargs="?", default="",
                    help="playlist or video URL (omit when --audio is given)")
    ap.add_argument("--audio-file", nargs="+", metavar="PATH",
                    help="transcribe local audio instead of fetching a URL. "
                         "Anything ffmpeg can open: the kernel resamples "
                         "everything to 16 kHz mono before the model sees it, "
                         "so the container is not the model's problem")
    ap.add_argument("--out", help="output directory (default work/transcripts)")
    ap.add_argument("--model", default="nvidia/canary-qwen-2.5b")
    ap.add_argument("--limit", type=int, default=0,
                    help="transcribe at most this many videos (0 = all)")
    ap.add_argument("--batch", type=int, default=8, help="windows per generate() call")
    ap.add_argument("--window", type=float, default=28.0,
                    help="seconds of audio per request. Canary is trained on "
                         "utterances of a few tens of seconds and silently "
                         "stops early on much more than that")
    ap.add_argument("--fetch-only", action="store_true",
                    help="download the audio and stop, spending no GPU quota")
    ap.add_argument("--timeout", type=int, default=4 * 3600,
                    help="server-side cap in seconds -- the only cancel this "
                         "client has, so it is never left off")
    ap.add_argument("--merge", action="store_true",
                    help="after transcribing, write the .md with frontmatter "
                         "that downstream tools read, not just the .txt. Off "
                         "by default so existing callers are unaffected")
    ap.add_argument("--name", default="bookpipe-transcribe",
                    help="kernel/dataset slug; change it to run two at once")
    a = ap.parse_args()

    # Transcripts and video titles carry whatever the speaker said, including
    # non-ASCII; this console is cp1252 and would raise part-way through.
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass

    out = Path(a.out).resolve() if a.out else ROOT / "work" / "transcripts"
    if out.drive.upper().startswith("C:"):
        raise SystemExit("refusing to write to %s -- C: is out of space; pass a "
                         "--out under D:" % out)

    audio = ROOT / "work" / "transcribe-audio" / a.name

    if a.audio_file:
        # 1a. Already have the audio. Skipping resolve and download is the
        #     whole point: a voice note on this machine has no URL to
        #     resolve, and yt-dlp has nothing to do with it.
        shutil.rmtree(audio, ignore_errors=True)
        audio.mkdir(parents=True, exist_ok=True)
        videos = []
        for i, raw_path in enumerate(a.audio_file, 1):
            src = Path(raw_path).expanduser().resolve()
            if not src.is_file():
                raise SystemExit("no such audio file: %s" % src)
            stem = "%02d-%s" % (i, fetch.slug(src.stem))
            # The extension is kept: ffmpeg sniffs the container anyway,
            # but a name that lies about it is a bad thing to debug.
            dst = audio / (stem + src.suffix.lower())
            shutil.copy2(src, dst)
            videos.append({"index": i, "id": stem, "title": src.stem[:200],
                           "duration": 0, "stem": stem,
                           "audio_file": dst.name,
                           "bytes": dst.stat().st_size})
            print("  %2d. %-52s %6.1f MB"
                  % (i, src.stem[:52], dst.stat().st_size / 1e6))
        print()
        print("%d local file(s), no download" % len(videos))
    else:
        if not a.url:
            raise SystemExit("give a URL, or --audio-file for local audio")
        # 1. Resolve and download here, because YouTube will not serve Kaggle.
        print("resolving %s" % a.url)
        videos = fetch.resolve(a.url, limit=a.limit)
        hours = sum(v.get("duration") or 0 for v in videos) / 3600
        print("%d video(s), %.1f h of audio" % (len(videos), hours))

        videos = fetch.download(videos, audio)
        print(fetch.summarize(videos))
        videos = [v for v in videos if v.get("audio_file")]
        if not videos:
            raise SystemExit("nothing downloaded -- see the errors above")
    if a.fetch_only:
        print("\naudio: %s\n--fetch-only, stopping before the GPU" % audio)
        return

    user = check_auth()
    kernel_ref, data_ref = "%s/%s" % (user, a.name), "%s/%s-audio" % (user, a.name)
    print("\nkaggle user: %s\nkernel:      %s\ndataset:     %s\noutput:      %s\n"
          % (user, kernel_ref, data_ref, out))

    # 2. Ship the audio. videos.json travels with it so the kernel needs no
    #    metadata call of its own -- it could not make one anyway.
    upload_audio(audio, videos, data_ref)

    # 3. Transcribe.
    config = {"SOURCE": "dataset", "URL": a.url or "(local audio)", "MODEL": a.model,
              "WINDOW": a.window, "MAX_WINDOW": a.window + 10.0,
              "BATCH": a.batch, "LIMIT": a.limit}
    stage = CACHE / "transcribe" / "run"
    shutil.rmtree(stage, ignore_errors=True)
    stage.mkdir(parents=True)

    nb = notebook.build()
    for cell in nb["cells"]:
        if cell["source"] and cell["source"][0].startswith("# --- config"):
            cell["source"] = [_apply_config(line, config) for line in cell["source"]]
    (stage / NOTEBOOK).write_text(json.dumps(nb, indent=1), encoding="utf-8")
    (stage / "kernel-metadata.json").write_text(json.dumps({
        "id": kernel_ref, "title": kernel_ref.split("/", 1)[1][:50],
        "code_file": NOTEBOOK, "language": "python", "kernel_type": "notebook",
        "is_private": True, "enable_gpu": True, "enable_tpu": False,
        "enable_internet": True, "dataset_sources": [data_ref],
        "competition_sources": [], "kernel_sources": [], "model_sources": [],
    }, indent=2), encoding="utf-8")

    print(kg("kernels", "push", "-p", ".", "-t", str(a.timeout),
             "--accelerator", "NvidiaTeslaT4", cwd=stage).strip())

    try:
        status = follow(kernel_ref, poll=60, cap=a.timeout + 900)
    finally:
        # Worth having even on a timeout -- it says how far the run got.
        out.mkdir(parents=True, exist_ok=True)
        try:
            (out / "kernel.log").write_text(logs(kernel_ref), encoding="utf-8")
        except KaggleError as e:
            print("could not fetch logs: %s" % e)
    print("status:", status)

    # Into a directory emptied first, because `kaggle kernels output` SKIPS any
    # file already present at the target. Downloading straight into `out` would
    # silently keep the previous run's transcripts and report them as this
    # run's -- which is exactly what happened to a probe here, where the log was
    # fresh (this code writes it) and the JSON beside it was hours old.
    raw = out / "kaggle"
    shutil.rmtree(raw, ignore_errors=True)
    raw.mkdir(parents=True, exist_ok=True)
    kg("kernels", "output", kernel_ref, "-p", str(raw))
    promote(raw, out)
    summarize(out)
    print("\ntranscripts: %s" % out)

    if a.merge:
        # merge.py has always been a standalone CLI that nothing invoked, so
        # a completely successful transcription left .txt files and no
        # markdown -- and markdown with frontmatter is what every consumer
        # of this actually globs for.
        recs = json.loads((out / "transcripts.json").read_text(encoding="utf-8"))
        made = 0
        for rec in sorted(recs.values(), key=lambda r: r.get("index", 0)):
            if not rec.get("ok"):
                continue
            name = Path(rec.get("file") or ("%02d" % rec.get("index", 0))).stem + ".md"
            (out / name).write_text(
                merge.build(rec, [], title=rec.get("title")), encoding="utf-8")
            made += 1
        print("merged %d transcript(s) to markdown" % made)


def ready_cap(size_bytes: int) -> int:
    """How long to let Kaggle ingest an upload before calling it stuck.

    The 900 s default is sized for the book pipeline's 14 MB PDF. A 298 MB audio
    dataset takes longer simply because it is bigger, so the cap scales with the
    payload instead of blaming the dataset for the pipeline's assumption.
    """
    return max(900, min(3 * 3600, int(size_bytes / 1e6 * 8)))


# Phrases that actually indicate an authentication failure, rather than
# three digits that happen to appear in a progress bar.
_AUTH_PHRASES = (
    "authentication required to call the kaggle api",
    "401 unauthorized",
    "403 forbidden",
    "invalid_grant",
    "token has expired",
    "could not authenticate",
)


def _looks_like_auth_failure(low: str) -> bool:
    return any(p in low for p in _AUTH_PHRASES)


def _landed(ref: str, expected: set) -> bool:
    """Does the dataset hold what we meant to send?

    The only honest answer to "did the upload work". A listing failure
    counts as no, because an unverifiable upload should be retried rather
    than assumed.
    """
    if not expected:
        return False
    try:
        return expected <= dataset_file_names(ref)
    except KaggleError:
        return False


def upload_audio(audio: Path, videos: list[dict], ref: str, attempts: int = 3) -> None:
    """Publish the downloaded audio as a private Dataset.

    The metadata is written into the audio directory rather than copying a few
    hundred MB into a staging directory to say the same thing.
    """
    (audio / "videos.json").write_text(json.dumps(videos, indent=1), encoding="utf-8")
    (audio / "dataset-metadata.json").write_text(json.dumps({
        "title": ref.split("/", 1)[1][:50], "id": ref,
        "licenses": [{"name": "CC0-1.0"}],
    }, indent=2), encoding="utf-8")

    # A dataset that does not exist answers `status` with 403, not 404, so test
    # for the positive case rather than enumerating error codes.
    exists = kg("datasets", "status", ref).strip().lower().startswith("ready")

    # Re-running the same playlist would otherwise push the same few hundred MB
    # up again, which on this connection is the most expensive thing the
    # pipeline does. A receipt of what was last uploaded is kept beside the
    # audio; the manifest is fingerprinted too, so a changed video list is
    # never skipped just because the audio filenames still match.
    receipt = audio / ".uploaded.json"
    payload = [p for p in audio.iterdir()
               if p.is_file() and p.name != receipt.name]
    payload_bytes = sum(p.stat().st_size for p in payload)
    want = {"ref": ref, "files": sorted(p.name for p in payload),
            "manifest": hashlib.sha256(
                (audio / "videos.json").read_bytes()).hexdigest()}
    # Ask Kaggle what it actually holds rather than trusting a local note. The
    # receipt is written after the transfer, so a session that expires between
    # the two leaves the bytes uploaded and the receipt absent -- and re-sending
    # 300 MB on this connection is the most expensive mistake available.
    remote: set[str] = set()
    if exists:
        try:
            remote = dataset_file_names(ref)
        except KaggleError:
            remote = set()
    # dataset-metadata.json describes the upload; Kaggle consumes it and never
    # lists it as content, so comparing against it would make "is everything
    # there?" permanently false.
    expected = {n for n in want["files"] if n != "dataset-metadata.json"}
    have_remotely = bool(remote) and expected <= remote
    receipt_matches = False
    if exists and receipt.is_file():
        try:
            receipt_matches = json.loads(receipt.read_text(encoding="utf-8")) == want
        except (ValueError, OSError):
            receipt_matches = False
    if exists and (receipt_matches or have_remotely):
        _log("%s already holds these %d file(s) -- skipping the upload"
             % (ref, len(want["files"])))
        receipt.write_text(json.dumps(want, indent=1), encoding="utf-8")
        wait_dataset_ready(ref, cap=ready_cap(payload_bytes))
        return
    verb = ["version", "-m", "transcribe upload", "-d"] if exists else ["create"]
    mb = sum(p.stat().st_size for p in audio.iterdir() if p.is_file()) / 1e6
    for i in range(1, attempts + 1):
        _log("uploading %.0f MB to %s (%s, attempt %d/%d)"
             % (mb, ref, verb[0], i, attempts))
        res = kg("datasets", *verb, "-p", ".", "-r", "skip", cwd=audio)
        low = res.lower()

        # Whether the bytes arrived is a question about the dataset, not
        # about the wording of the client output. Ask Kaggle.
        #
        # This check used to be `"401" in low or "forbidden" in low`, which
        # matched three digits anywhere in a few hundred lines of upload
        # chatter -- a transfer rate of 401kB/s, a byte count, a random
        # continuation token. It fired on a transfer that had completely
        # succeeded, raised "session expired" over 342 MB of uploaded audio,
        # and discarded the client output so nothing could say otherwise.
        # Verifying before refusing costs one cheap call and cannot throw
        # away a finished upload.
        if _landed(ref, expected):
            if _looks_like_auth_failure(low):
                _log("the client reported an auth error but the files are on "
                     "the dataset -- treating the upload as done")
            receipt.write_text(json.dumps(want, indent=1), encoding="utf-8")
            wait_dataset_ready(ref, cap=ready_cap(payload_bytes))
            return

        if _looks_like_auth_failure(low):
            raise KaggleError(
                "Kaggle rejected the upload as unauthenticated, and the "
                "files are not on the dataset.\n"
                'Re-authenticate with:  "%s" auth login\n'
                "The downloaded audio stays on D:, so a re-run resumes "
                "rather than re-fetching.\n\n"
                "What the client said:\n%s" % (KAGGLE, res.strip()[-1500:]))

        if "error" not in low or "successfully" in low:
            # Receipt first: the bytes are up, and that is what it records. If
            # the readiness poll then fails, a re-run must not resend them.
            receipt.write_text(json.dumps(want, indent=1), encoding="utf-8")
            wait_dataset_ready(ref, cap=ready_cap(payload_bytes))
            return
        _log("upload attempt %d failed: %s" % (i, res.strip()[-300:]))
        time.sleep(10 * i)
    raise KaggleError("audio upload failed after %d attempts" % attempts, res)


def promote(raw: Path, out: Path) -> None:
    """Copy this run's results up out of the raw download.

    Driven by the manifest rather than by globbing, so a .txt left behind by
    some earlier playlist is never presented as part of this one.
    """
    state = raw / "transcripts.json"
    if not state.is_file():
        return
    for name in ("transcripts.json", "playlist.json"):
        if (raw / name).is_file():
            shutil.copy2(raw / name, out / name)
    for rec in json.loads(state.read_text(encoding="utf-8")).values():
        src = raw / (rec.get("file") or "")
        if rec.get("ok") and src.is_file():
            shutil.copy2(src, out / src.name)


def summarize(out: Path) -> None:
    state = out / "transcripts.json"
    if not state.is_file():
        print("\nno transcripts.json came back -- see kernel.log")
        return
    rows = sorted(json.loads(state.read_text(encoding="utf-8")).values(),
                  key=lambda r: r["index"])
    ok = [r for r in rows if r.get("ok")]
    audio = sum(r.get("audio_seconds", 0) for r in ok)
    gpu = sum(r.get("gpu_seconds", 0) for r in ok)
    print("\n%d/%d transcribed | %.1f h of audio | %.0f min of GPU | RTFx %.1f"
          % (len(ok), len(rows), audio / 3600, gpu / 60, (audio / gpu) if gpu else 0))
    for r in rows:
        if r.get("ok"):
            en = r.get("english_ratio")
            print("  %2d. %-42s %6d words  en=%s%s"
                  % (r["index"], r["title"][:42], r["words"],
                     ("%.2f" % en) if en is not None else " -- ",
                     "  <-- NOT ENGLISH, likely an auto-dub" if en is not None
                     and en < 0.15 else ""))
        else:
            print("  %2d. %-46s FAILED %s"
                  % (r["index"], r["title"][:46], (r.get("error") or "")[:60]))


if __name__ == "__main__":
    main()
