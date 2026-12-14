"""A YouTube playlist (or one video) as a source, from its captions: no download of audio, no GPU.

    python pipeline/captions.py <playlist or video url> --slug <folder> [--title T] [--limit N] [--out DIR]

The other way in, `transcribe/run.py`, downloads the audio and transcribes it with a speech model on
Kaggle: hours, and a rented GPU. Most lectures already have captions, written by a person (best) or
by YouTube's recogniser (good enough to teach from), and yt-dlp reads them in seconds. So this is the
default, and transcription stays for videos with no captions.

  1. List the playlist (yt-dlp), keeping each video's id, title, length and its own chapters.
  2. For each video, fetch its English captions, a person's when there are any, else the automatic
     ones, as json3 (timed lines).
  3. Write one transcript a video, `NN-<id>.md`, in the format the playlist stitcher reads:
     frontmatter (title, duration, words, url), the video's chapters as `###` headings, and a
     `## [hh:mm:ss]` stamp about every minute, which the stitcher folds into comments.
  4. Stitch them (`playlist.stitch`) into the source's `book.md`, and register it with `playlist.json`
     (its title, the number of videos, and every video with its id and chapters, so a later stage can
     play the original video at the right moment).

The raw captions are kept beside the transcripts: they are the bytes that cannot be fetched again
for certain. Like a repository, a playlist is registered, not shelved: everything goes under
`packages/tutor/state/<slug>/`, where `/books/<slug>` finds it (`findRegistered`), or under `--out`.
Nothing is written to the library.
yt-dlp's cache is `KE_YTDLP_CACHE`, else D:/dev/yt-dlp/cache where that exists, else
`services/ingest/.cache/yt-dlp` (git-ignored), so a machine without a D: drive needs nothing set.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
STATE = ROOT / "packages" / "tutor" / "state"
CACHE = (os.environ.get("KE_YTDLP_CACHE")
         or next((p for p in [r"D:\dev\yt-dlp\cache"] if Path(p).is_dir()), None)
         or str(HERE.parent / ".cache" / "yt-dlp"))
STAMP_EVERY = 60.0
LANGS = ["en", "en-orig", "en-US", "en-GB"]


def ytdlp(*args: str, timeout: int = 600) -> subprocess.CompletedProcess:
    """yt-dlp as this Python has it (the module), its cache kept on D:."""
    return subprocess.run([sys.executable, "-m", "yt_dlp", "--cache-dir", CACHE, "--no-warnings", *args],
                          capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)


def clock(t: float) -> str:
    t = int(t)
    return "%02d:%02d:%02d" % (t // 3600, t // 60 % 60, t % 60)


def listing(url: str, limit: int = 0) -> tuple[list[dict], str]:
    """The videos of a playlist (or the one video), in order: id, title, seconds."""
    args = ["--flat-playlist", "--dump-single-json"]
    if limit:
        args += ["--playlist-end", str(limit)]
    p = ytdlp(*args, url)
    if p.returncode != 0:
        raise RuntimeError("yt-dlp could not read %s: %s" % (url, (p.stderr or "")[-300:]))
    d = json.loads(p.stdout)
    entries = d.get("entries") or [d]
    out = []
    for i, e in enumerate(entries, 1):
        if not e or not e.get("id"):
            continue
        out.append({"n": i, "id": e["id"], "title": e.get("title") or e["id"], "seconds": float(e.get("duration") or 0)})
    return out, d.get("title") or (out[0]["title"] if out else "playlist")


def captions_of(video: dict, raw: Path) -> tuple[Path | None, str, dict]:
    """Fetch one video's English captions (a person's first) and its metadata; the json3 file, which
    kind they were ("manual" or "automatic"), and the video's info (chapters, length)."""
    stem = "%02d-%s" % (video["n"], video["id"])
    p = ytdlp("--skip-download", "--write-info-json", "--write-subs", "--write-auto-subs", "--sub-langs", ",".join(LANGS),
              "--sub-format", "json3", "--sleep-requests", "1", "--retries", "10", "--extractor-retries", "5",
              "-o", str(raw / (stem + ".%(ext)s")), "https://www.youtube.com/watch?v=" + video["id"], timeout=900)
    info = {}
    info_file = raw / (stem + ".info.json")
    if info_file.exists():
        info = json.loads(info_file.read_text(encoding="utf-8"))
        info_file.unlink()  # The full info is large; what is kept goes into playlist.json.
    manual = set((info.get("subtitles") or {}).keys())
    for lang in LANGS:
        f = raw / ("%s.%s.json3" % (stem, lang))
        if f.exists():
            return f, ("manual" if lang in manual else "automatic"), info
    if p.returncode != 0 and not info:
        raise RuntimeError((p.stderr or "")[-300:])
    return None, "none", info


def lines_of(json3: Path) -> list[tuple[float, str]]:
    """Timed caption lines: (start in seconds, text), joined and cleaned."""
    d = json.loads(json3.read_text(encoding="utf-8"))
    out = []
    for e in d.get("events", []):
        text = "".join(s.get("utf8", "") for s in e.get("segs") or []).replace("\n", " ").strip()
        # Bracketed asides are not speech: [Music], [Applause], a translator's credit.
        text = re.sub(r"\[[^\]]{0,120}\]", "", text).strip()
        if text:
            out.append((e.get("tStartMs", 0) / 1000.0, re.sub(r"\s+", " ", text)))
    return out


def transcript(video: dict, lines: list[tuple[float, str]], chapters: list[dict], kind: str) -> str:
    """One video as the stitcher reads it: frontmatter, its chapters as `###` headings, a stamp a minute."""
    marks = sorted([(float(c.get("start_time") or 0), "### " + (c.get("title") or "").strip()) for c in chapters if c.get("title")])
    body: list[str] = []
    paragraph: list[str] = []
    next_stamp = 0.0
    k = 0

    def flush():
        if paragraph:
            body.append(" ".join(paragraph))
            body.append("")
            paragraph.clear()

    for t, text in lines:
        while k < len(marks) and marks[k][0] <= t:
            flush()
            body += [marks[k][1], ""]
            k += 1
        if t >= next_stamp:
            flush()
            body += ["## [%s]" % clock(t), ""]
            next_stamp = t + STAMP_EVERY
        paragraph.append(text)
    flush()
    text = "\n".join(body).strip()
    words = len(re.sub(r"^#+.*$", "", text, flags=re.M).split())
    front = ["---", 'title: "%s"' % video["title"].replace('"', "'"), "duration: %s" % clock(video["seconds"]), "words: %d" % words,
             'url: "https://www.youtube.com/watch?v=%s"' % video["id"], 'captions: "%s"' % kind, "---", ""]
    return "\n".join(front) + "# " + video["title"] + "\n\n" + text + "\n"


def run(url: str, slug: str, title: str | None, limit: int, out: Path, log=print) -> dict:
    import playlist
    raw = out / "captions"
    tdir = out / "transcripts"
    raw.mkdir(parents=True, exist_ok=True)
    tdir.mkdir(parents=True, exist_ok=True)
    videos, ptitle = listing(url, limit)
    log("%d video%s in %s" % (len(videos), "" if len(videos) == 1 else "s", ptitle))
    (tdir / "_run.json").write_text(json.dumps({"target": url, "via": "captions", "at": time.strftime("%Y-%m-%d %H:%M")}), encoding="utf-8")
    kept, missing = [], []
    for v in videos:
        stem = "%02d-%s" % (v["n"], v["id"])
        try:
            f, kind, info = captions_of(v, raw)
        except Exception as e:  # noqa: BLE001 -- one video's failure is recorded, the rest go on
            missing.append({"n": v["n"], "id": v["id"], "title": v["title"], "why": str(e)[:200]})
            log("  %02d %s: failed (%s)" % (v["n"], v["title"][:60], str(e)[:80]))
            continue
        v["seconds"] = float(info.get("duration") or v["seconds"])
        chapters = [{"start": c.get("start_time"), "title": c.get("title")} for c in info.get("chapters") or []]
        if not f:
            missing.append({"n": v["n"], "id": v["id"], "title": v["title"], "why": "no English captions; transcribe it instead"})
            log("  %02d %s: no English captions" % (v["n"], v["title"][:60]))
            continue
        lines = lines_of(f)
        (tdir / (stem + ".md")).write_text(transcript(v, lines, info.get("chapters") or [], kind), encoding="utf-8")
        kept.append({**v, "captions": kind, "chapters": chapters, "url": "https://www.youtube.com/watch?v=" + v["id"]})
        log("  %02d %s: %s captions, %d lines" % (v["n"], v["title"][:60], kind, len(lines)))
    if not kept:
        raise SystemExit("no video had English captions; use transcription instead")
    name = title or ptitle
    made = playlist.stitch(tdir, slug, name, out / "book.md", origin=url)
    (out / "playlist.json").write_text(json.dumps({"title": name, "origin": url, "via": "captions", "videos": len(kept),
                                                   "bytes": sum(f.stat().st_size for f in tdir.glob("*.md")),
                                                   "list": kept, "missing": missing},
                                                  indent=1, ensure_ascii=False), encoding="utf-8")
    log("%s: %d of %d videos, %d chapters, %d words; book.md written" % (name, len(kept), len(videos), len(made["chapters"]), made["words"]))
    return {**made, "missing": missing, "kept": len(kept)}


def main(argv: list[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("url")
    ap.add_argument("--slug", required=True, help="the source's folder name")
    ap.add_argument("--title", help="the source's title (default: the playlist's)")
    ap.add_argument("--limit", type=int, default=0, help="only the first N videos")
    ap.add_argument("--out", help="where to write (default: packages/tutor/state/<slug>)")
    a = ap.parse_args(argv)
    if not re.fullmatch(r"[\w .,()&'-]{1,120}", a.slug):
        raise SystemExit("not a usable folder name: %s" % a.slug)
    out = Path(a.out) if a.out else STATE / a.slug
    run(a.url, a.slug, a.title, a.limit, out, log=lambda s: print(s, flush=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
