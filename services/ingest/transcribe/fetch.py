"""Resolve a YouTube URL and download its audio on this machine.

This exists because YouTube refuses Kaggle. The probe measured it: two early
requests were served, then three in a row came back "Sign in to confirm you're
not a bot" -- the datacenter-IP block. Fetching on the kernel would have saved
the upload entirely, so it was worth testing, but it is not available.

So audio is fetched here, where the connection is residential, and shipped to
Kaggle as a Dataset. The connection is also flaky, which shapes every choice
below:

  * **A low bitrate is asked for.** Speech recognition resamples to 16 kHz mono
    anyway, so anything above about 64 kbps is bytes that get thrown away on
    arrival. It roughly halves the upload.
  * **Downloads resume.** yt-dlp continues a partial file by default; this keeps
    the part files and never deletes them on failure.
  * **Finished files are skipped.** Re-running after a dropped connection picks
    up where it stopped rather than starting the playlist again.

No ffmpeg is needed here: the audio stream is downloaded as served, and the
kernel -- which has ffmpeg -- does the resampling.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
import time
from pathlib import Path

# The language clause is the important part, and it was learned expensively.
# YouTube auto-dubs videos into many languages and offers each dub as its own
# audio track; "bestaudio" picks whichever sorts first, which on a 20-video
# playlist silently delivered Telugu, Bengali and Punjabi for eleven of them.
# The transcripts were not hallucinated -- the model correctly transcribed a dub
# -- and nothing in word count, coverage or window statistics showed it.
#
# So the original track is demanded first, then any English one, and only then
# anything at all. Within each the bitrate preference is a nicety: opus at
# ~50-70 kbps is transparent for speech once it is 16 kHz mono, so anything
# higher is bytes thrown away on arrival.
FORMAT = ("bestaudio[format_note*=original][abr<=70]/"
          "bestaudio[format_note*=original]/"
          "bestaudio[language^=en][abr<=70]/"
          "bestaudio[language^=en]/"
          "bestaudio[abr<=70]/bestaudio/best")


def _ytdlp(*args: str, timeout: int = 3600) -> subprocess.CompletedProcess:
    return subprocess.run([sys.executable, "-m", "yt_dlp", *args],
                          capture_output=True, text=True, timeout=timeout)


def slug(s: str, n: int = 60) -> str:
    s = re.sub(r"[^A-Za-z0-9]+", "-", (s or "").strip()).strip("-").lower()
    return s[:n].rstrip("-") or "untitled"


def resolve(url: str, limit: int = 0) -> list[dict]:
    """URL -> the list of videos behind it.

    `--flat-playlist` keeps this to one metadata call instead of touching every
    video. A single-video URL comes back as a one-entry list, which is what
    makes the playlist and single-video cases the same code path everywhere
    downstream.
    """
    r = _ytdlp("-J", "--flat-playlist", "--no-warnings", url, timeout=600)
    if r.returncode != 0 and "{" not in r.stdout:
        raise RuntimeError("could not resolve %s:\n%s" % (url, r.stderr[-800:]))
    info = json.loads(r.stdout[r.stdout.index("{"):])
    entries = info.get("entries") or ([info] if info.get("id") else [])
    entries = [e for e in entries if e and e.get("id")]
    if limit:
        entries = entries[:limit]
    return [{"index": i + 1, "id": e["id"],
             "title": (e.get("title") or e["id"])[:200],
             "duration": e.get("duration") or 0,
             "stem": "%02d-%s" % (i + 1, slug(e.get("title") or e["id"]))}
            for i, e in enumerate(entries)]


def download(videos: list[dict], dest: Path, fmt: str = FORMAT) -> list[dict]:
    """Download each video's audio into `dest`, skipping what is already there."""
    dest.mkdir(parents=True, exist_ok=True)
    for v in videos:
        done = [p for p in dest.glob(v["stem"] + ".*") if p.suffix != ".part"]
        if done:
            v["audio_file"] = done[0].name
            v["bytes"] = done[0].stat().st_size
            print("  %2d. %-52s have it (%.1f MB)"
                  % (v["index"], v["title"][:52], v["bytes"] / 1e6))
            continue

        print("  %2d. %-52s downloading..." % (v["index"], v["title"][:52]), flush=True)
        # A 403 here is not a network error and --retries will not fix it:
        # YouTube's media URLs are signed and short-lived, so one that expires
        # between extraction and transfer is refused outright. The cure is a
        # fresh extraction, which means invoking yt-dlp again rather than
        # retrying the transfer. Partial files are kept, so a retry resumes.
        # Each attempt is a fresh extraction, and the later ones also widen the
        # format. A 403 that survives re-extraction is usually one particular
        # stream being refused rather than the video being unavailable, so the
        # fallbacks ask for a different rendition -- ordinary format selection,
        # which is why the bitrate preference is the first thing given up.
        # Every fallback keeps the language constraint. Widening to plain
        # "bestaudio" on a 403 would quietly hand back an auto-dub, and a dub is
        # worse than a failed download: a failure is visible in the summary,
        # whereas fluent Telugu in place of English passes every check.
        attempts = [
            fmt,
            "bestaudio[format_note*=original]/bestaudio[language^=en]",
            "worstaudio[format_note*=original]/worstaudio[language^=en]",
        ]
        got, r = [], None
        for i, selector in enumerate(attempts):
            r = _ytdlp("-f", selector, "-o", str(dest / (v["stem"] + ".%(ext)s")),
                       "--no-playlist", "--no-warnings", "--continue",
                       "--retries", "20", "--fragment-retries", "20",
                       "--socket-timeout", "30",
                       "https://www.youtube.com/watch?v=" + v["id"])
            got = [p for p in dest.glob(v["stem"] + ".*") if p.suffix != ".part"]
            if got:
                if i:
                    print("      recovered with format %r" % selector, flush=True)
                break
            err = (r.stderr or "") + (r.stdout or "")
            if "403" not in err and "Forbidden" not in err:
                break          # a different failure; re-extracting will not help
            if i + 1 < len(attempts):
                print("      403 (refused stream); retrying as %r [%d/%d]"
                      % (attempts[i + 1], i + 2, len(attempts)), flush=True)
                time.sleep(5 * (i + 1))
        if not got:
            v["error"] = ((r.stderr or r.stdout) if r else "no attempt")[-400:]
            print("      FAILED: %s" % v["error"][-200:])
            continue
        v["audio_file"] = got[0].name
        v["bytes"] = got[0].stat().st_size
        print("      %.1f MB" % (v["bytes"] / 1e6))
    return videos


def summarize(videos: list[dict]) -> str:
    have = [v for v in videos if v.get("audio_file")]
    mb = sum(v.get("bytes", 0) for v in have) / 1e6
    hrs = sum(v.get("duration", 0) for v in have) / 3600
    return ("%d/%d downloaded, %.1f h of audio, %.0f MB to upload"
            % (len(have), len(videos), hrs, mb))
