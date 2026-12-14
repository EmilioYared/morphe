"""Silence-aware windowing for long audio.

Canary-Qwen is trained on utterances of a few tens of seconds. A 70-minute
lecture has to be cut up before it reaches the model, and *where* the cuts land
is not a detail: a blind cut every 30 seconds eventually falls mid-word, and the
two halves are then transcribed as two wrong words. Worse, the error is
invisible in the output -- it reads as a plausible sentence.

So cuts are placed in silence. ffmpeg's `silencedetect` filter reports the quiet
intervals; this module turns them into window boundaries, preferring a cut near
the target length and falling back to a hard cut only when speech genuinely runs
longer than the maximum window.

Kept out of the notebook so it can be tested on this machine without spending
GPU quota to find out that the arithmetic is wrong. The notebook builder embeds
this file's source verbatim, so there is still only one copy of it.
"""

from __future__ import annotations

import re

# ffmpeg writes these to stderr, one per line, as
#   [silencedetect @ 0x...] silence_start: 12.345
#   [silencedetect @ 0x...] silence_end: 13.001 | silence_duration: 0.656
_SILENCE = re.compile(r"silence_(start|end):\s*(-?[0-9.]+)")


def parse_silences(stderr: str, duration: float | None = None):
    """Pair up silence_start/silence_end lines into (start, end) intervals.

    A file that ends mid-silence produces a start with no matching end; that
    trailing interval is closed at `duration` when one is known and dropped
    otherwise, since a window boundary past the end of the audio is useless.
    """
    out, start = [], None
    for kind, value in _SILENCE.findall(stderr):
        t = float(value)
        if kind == "start":
            start = max(0.0, t)
        elif start is not None:
            if t > start:
                out.append((start, t))
            start = None
    if start is not None and duration is not None and duration > start:
        out.append((start, duration))
    return sorted(out)


def plan_windows(duration: float, silences, target: float = 28.0,
                 minimum: float = 8.0, maximum: float = 38.0):
    """Cut `duration` seconds of audio into (start, end) windows.

    Greedy and left-to-right: from each boundary, look for a silence whose
    usable part falls within [minimum, maximum] of it and cut as close to
    `target` as that silence allows. With no such silence the window is cut hard
    at `maximum`, which is the case the model has to cope with -- unbroken
    speech for the better part of a minute.
    """
    if duration <= 0:
        return []
    if duration <= maximum:
        return [(0.0, duration)]

    silences = sorted(silences)
    cuts = [0.0]
    while duration - cuts[-1] > maximum:
        lo, hi = cuts[-1] + minimum, cuts[-1] + maximum
        want = cuts[-1] + target
        best, best_cost = None, None
        for s, e in silences:
            # The part of this silence we are allowed to cut in.
            a, b = max(s, lo), min(e, hi)
            if a > b:
                continue
            cut = min(max(want, a), b)
            cost = abs(cut - want)
            if best_cost is None or cost < best_cost:
                best, best_cost = cut, cost
            if s > hi:
                break
        cuts.append(best if best is not None else hi)

    windows = [(cuts[i], cuts[i + 1]) for i in range(len(cuts) - 1)]
    windows.append((cuts[-1], duration))
    # A sliver at the end is silence or a clipped syllable either way; fold it
    # into its predecessor rather than sending the model a third of a second.
    if len(windows) > 1 and windows[-1][1] - windows[-1][0] < 1.0:
        tail = windows.pop()
        windows[-1] = (windows[-1][0], tail[1])
    return windows


def stitch(texts) -> str:
    """Join per-window transcripts back into one body of text.

    Windows are cut at silence, so a boundary is a pause -- usually a sentence
    end, sometimes a breath. Joining with a space is right for both; joining
    with a newline would invent paragraph breaks the audio does not have.
    """
    parts = [t.strip() for t in texts if t and t.strip()]
    return " ".join(parts)
