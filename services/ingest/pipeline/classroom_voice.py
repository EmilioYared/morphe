"""A classroom voiced by Kokoro, on demand: every phrase the player speaks, as its own clip.

    python pipeline/classroom_voice.py <book.md> --unit 001-01 [--seq 1] [--voice af_heart]
    python pipeline/classroom_voice.py --ready

The player speaks a classroom phrase by phrase: each slide's "say" steps, and each quiz's opening
line. This records each of those with Kokoro-82M (`voice.py`, on this machine, no network, no cost)
into `state/<source>/voice/<unit>-<seq>/`, beside a `manifest.json` mapping each phrase's text to
its clip. The player plays a phrase's clip when it has one, and the browser's voice when not, so the
reveals and highlights stay in step either way, phrase stepping works, and the speed is the clip's
playback rate.

Made only when the learner asks (the player's button), in the background. The manifest is written
after every clip, so the page can show progress, and a run that stops is picked up where it stopped.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import voice  # noqa: E402
from common import STATE, book_slug  # noqa: E402


def sitting_file(slug: str, unit: str, seq: int) -> Path:
    stem = unit if seq <= 1 else "%s-%d" % (unit, seq)
    return STATE / slug / "sittings" / ("%s.json" % stem)


def voice_dir(slug: str, unit: str, seq: int) -> Path:
    return STATE / slug / "voice" / ("%s-%d" % (unit, max(1, seq)))


def phrases(scenes: list) -> list:
    """What the player says, in the order it says it, each once."""
    out: list = []
    for sc in scenes:
        if sc.get("kind") == "quiz":
            said = [sc.get("intro") or ""]
        else:
            said = [s.get("text") or "" for s in sc.get("script") or [] if s.get("do") == "say"]
        for t in said:
            if t.strip() and t not in out:
                out.append(t)
    return out


def spoken(text: str) -> str:
    """The words Kokoro is given: the slide's bold marks dropped; its maths is read by `voice.speakable`."""
    return re.sub(r"\*\*", "", text).strip()


def make(book_md: Path, unit: str, seq: int = 1, who: str = voice.VOICE) -> dict:
    slug = book_slug(book_md)
    rec = json.loads(sitting_file(slug, unit, seq).read_text(encoding="utf-8"))
    scenes = (rec.get("whole") or {}).get("scenes") or []
    if not scenes:
        raise SystemExit("unit %s sitting %d is not a classroom: it has no scenes to voice" % (unit, seq))
    texts = phrases(scenes)
    out = voice_dir(slug, unit, seq)
    out.mkdir(parents=True, exist_ok=True)
    man_path = out / "manifest.json"
    try:
        man = json.loads(man_path.read_text(encoding="utf-8"))
        if man.get("voice") != who:
            man = {}
    except (OSError, ValueError):
        man = {}
    clips = dict(man.get("clips") or {})

    def save(**more) -> dict:
        m = {"voice": who, "unit": unit, "seq": seq, "total": len(texts),
             "done": sum(1 for t in texts if t in clips), "clips": clips,
             "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"), **more}
        man_path.write_text(json.dumps(m, indent=1, ensure_ascii=False), encoding="utf-8")
        return m

    save(finished=False)
    for i, text in enumerate(texts):
        if text in clips and (out / clips[text]["file"]).exists():
            continue
        name = "p%03d.wav" % (i + 1)
        samples, rate = voice.say(spoken(text), who)
        voice.write_wav(out / name, samples, rate)
        clips[text] = {"file": name, "seconds": round(len(samples) / rate, 2)}
        save(finished=False)
        print("[voice] %d/%d" % (len(clips), len(texts)), flush=True)
    return save(finished=True)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("book", nargs="?")
    ap.add_argument("--unit")
    ap.add_argument("--seq", type=int, default=1)
    ap.add_argument("--voice", default=voice.VOICE)
    ap.add_argument("--ready", action="store_true", help="say whether a voice can be made here, as JSON")
    a = ap.parse_args()
    if a.ready:
        print(json.dumps({"why_not": voice.ready()}))
        return
    if not a.book or not a.unit:
        ap.error("a book and --unit")
    why = voice.ready()
    if why:
        raise SystemExit(why)
    m = make(Path(a.book), a.unit, a.seq, a.voice)
    print(json.dumps({k: v for k, v in m.items() if k != "clips"}))


if __name__ == "__main__":
    main()
