"""A playlist of lectures, as a book the rest of the desk already reads.

A playlist arrives as one transcript per video: `merge.py` writes a `.md`
with frontmatter and a `## [00:04:12]` heading every window or so. That
is the right document for one video and the wrong one for a course, for
two reasons that both have to be fixed here.

**A video is not a chapter.** Sixty-seven videos of two thousand words
are sixty-seven chapters of two thousand words, and the partitioner --
which exists to cut a chapter down to something teachable -- has nothing
left to do. The titles already say what the real chapters are: this
course numbers its videos `1.0`, `1.1`, ... `Hands-On 1.3`, so seven
lectures of sixteen to twenty-five thousand words are sitting in the
names. Group on that and the file has a book's shape, which is the shape
every later stage was built for.

**A timestamp is not a section.** There are 1,930 `## [hh:mm:ss]`
headings in this playlist. Left alone they are 1,930 cut points named
after a clock, and the partitioner would faithfully produce units called
`[00:12:30]`. They are provenance, not structure, so they become
comments: `prose_words` skips a line starting with `<!--`, so they cost
nothing in any count, and a later stage that wants to jump to the moment
can still read them.

Nothing here downloads, transcribes or spends GPU. `transcribe/run.py`
already did that; this reads what it wrote.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

from partition import MAX_WORDS

# A video longer than this keeps its timestamps as headings, because they
# are the only structure it has. Below it they are folded away. The
# fraction leaves the partitioner room to pack a part with a neighbour
# instead of emitting every part as its own undersized unit.
SPLIT_AT = int(MAX_WORDS * 0.8)

# ----------------------------------------------------------------- reading

FRONT_KEY = re.compile(r"^([a-z_]+):\s*(.*)$")

# A lecture number as it appears in a video's title. Two digits each
# because a course has tens of lectures, not hundreds, and a looser
# pattern starts matching version numbers.
NUMBER = re.compile(r"(\d{1,2})\.(\d{1,2})")

# `merge.py` heads each transcript window with the time it started.
STAMP_HEAD = re.compile(r"^##\s*\[(\d{1,2}:\d{2}:\d{2})\]\s*$")

# The `N.0` video of a lecture is its overview, and when that is all the
# title says, the playlist has not named the lecture.
OVERVIEW = re.compile(r"^lecture\s+overview\b[\s\-–—:]*", re.I)

SEPARATORS = (" - ", " – ", " — ", ": ")


def seconds(stamp: str) -> int:
    """`00:13:54` as 834. Anything unparseable is 0 rather than a raise."""
    try:
        parts = [int(x) for x in (stamp or "").split(":")]
    except ValueError:
        return 0
    if not 1 <= len(parts) <= 3:
        return 0
    total = 0
    for p in parts:
        total = total * 60 + p
    return total


def read_video(path: Path) -> dict:
    """One transcript: its frontmatter and its body, title line removed.

    The document repeats its own title as a level-one heading. Stitched
    into a chapter that is somebody else's `#`, that would be a second
    chapter -- so it goes, and the section heading is written from the
    frontmatter instead.
    """
    raw = path.read_text(encoding="utf-8", errors="replace").replace("\r\n", "\n")
    meta: dict[str, str] = {}
    body = raw
    if raw.startswith("---\n"):
        end = raw.find("\n---", 4)
        if end != -1:
            for line in raw[4:end].split("\n"):
                m = FRONT_KEY.match(line.strip())
                if m:
                    meta[m.group(1)] = m.group(2).strip().strip('"')
            body = raw[end + 4:].lstrip("\n")

    lines = body.split("\n")
    if lines and lines[0].startswith("# "):
        lines = lines[1:]

    def num(key: str) -> int:
        try:
            return int(meta.get(key) or 0)
        except ValueError:
            return 0

    return {
        "file": path.name,
        "title": meta.get("title") or path.stem,
        "duration": meta.get("duration", ""),
        "seconds": seconds(meta.get("duration", "")),
        "words": num("words"),
        "slides": num("slides"),
        "body": "\n".join(lines).strip(),
    }


def read(folder: Path) -> list[dict]:
    """Every transcript, in playlist order.

    The `NN-` prefix the transcriber writes *is* the playlist position,
    so sorting on the filename sorts on the playlist. Nothing after this
    is allowed to reorder them; see `group`.
    """
    return [read_video(p) for p in sorted(folder.glob("*.md"))
            if not p.name.startswith("_")]


def origin_of(folder: Path) -> str:
    """The URL this playlist came from, if the run recorded one.

    `_run.json` keeps the target it was given, which is the real origin
    -- a folder path only says where the transcripts landed.
    """
    try:
        run = json.loads((folder / "_run.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError, UnicodeDecodeError):
        return str(folder)
    return str(run.get("target") or folder)


# ---------------------------------------------------------------- grouping

def lecture_no(title: str, within: int = 60) -> int | None:
    """The lecture a title claims, or None when it claims nothing.

    `Knowledge Graphs - 1.5 Knowledge Graphs` claims lecture 1, and so
    does `Hands-On 1.1 Graph Creation from Text`. `Excursion 1:
    Reification and RDF*` claims nothing: excursions run in their own
    numbering, which is the reason position decides and this does not.
    """
    m = NUMBER.search(title[:within])
    return int(m.group(1)) if m else None


def group(videos: list[dict]) -> list[dict]:
    """Videos gathered into lectures, in playlist order.

    Order comes from the playlist and never from the parsed numbers,
    because the numbers are not unique. This playlist has a `3.0 Lecture
    Overview` *and* a `3.0 Hands-On Overview`, and a `1.1 From Data to
    Knowledge` alongside a `Hands-On 1.1`. Sorting on them would
    interleave a lecture with its own practical.

    A parsed number is used for one decision only -- whether a new
    lecture starts at this video -- and only when it is the next one up.
    A title claiming lecture 1 while we are inside lecture 5 is a
    decimal that is not a lecture number, so it is ignored instead of
    cutting the course in half.
    """
    if not any(lecture_no(v["title"]) is not None for v in videos):
        # Nothing in the titles says which lecture a video belongs to,
        # so the only grouping that is not invented is one per video.
        return [{"n": i, "videos": [v]} for i, v in enumerate(videos, start=1)]

    chapters: list[dict] = []
    cur: dict | None = None
    for v in videos:
        n = lecture_no(v["title"])
        nxt = 0 if cur is None else cur["n"] + 1
        if cur is None or (n is not None and n == nxt):
            cur = {"n": nxt if n is None else n, "videos": []}
            chapters.append(cur)
        cur["videos"].append(v)
    return chapters


def series_prefix(titles: list[str]) -> str:
    """The prefix every title shares, trimmed back to a separator.

    Every video here is called `Knowledge Graphs - <something>`, and
    repeating the course name in all sixty-seven section headings says
    nothing. Trimming to a separator keeps a shared prefix from cutting
    a word in half -- the common prefix of `1.0 ...` and `1.1 ...` ends
    mid-number, and `1.` is not the name of anything.
    """
    if len(titles) < 2:
        return ""
    pre = titles[0]
    for t in titles[1:]:
        while pre and not t.startswith(pre):
            pre = pre[:-1]
        if not pre:
            return ""
    cuts = [pre.rfind(s) + len(s) for s in SEPARATORS if pre.rfind(s) != -1]
    return pre[:max(cuts)] if cuts else ""


def short(title: str, series: str) -> str:
    """A title without the course name repeated in front of it."""
    return title[len(series):] if series and title.startswith(series) else title


def chapter_title(ch: dict, series: str) -> str:
    """What to call a lecture.

    The `N.0` video is the lecture's own overview and usually carries
    its name. When it is called nothing but "Lecture Overview" the
    playlist genuinely does not name that lecture, and a positional name
    is the honest answer -- naming it from its contents would be a guess
    wearing the clothes of a fact.
    """
    for v in ch["videos"]:
        m = re.match(r"^(\d{1,2})\.(\d{1,2})\s*[-–—:]?\s*(.*)$",
                     short(v["title"], series))
        if m and int(m.group(1)) == ch["n"] and m.group(2) == "0":
            rest = OVERVIEW.sub("", m.group(3)).strip(" -–—:")
            return rest or "Lecture %d" % ch["n"]
    # A chapter that is one video is named by that video: "Vectors | Chapter 1, Essence of linear
    # algebra" is called "Vectors", its own name, not a position.
    if len(ch["videos"]) == 1:
        name = re.split(r"\s+[|]\s+", short(ch["videos"][0]["title"], series))[0].strip(" -–—:")
        if name:
            return name
    return "Lecture %d" % ch["n"]


# --------------------------------------------------------------- stitching

def fold_stamps(text: str) -> str:
    """Timestamp headings become markers, so they stop being structure.

    Fence-aware for the same reason the partitioner's scanner is: a
    hands-on video that quotes a shell session would otherwise have its
    `#` comments rewritten.
    """
    out: list[str] = []
    fence: str | None = None
    for line in text.split("\n"):
        t = line.strip()
        mark = "```" if t.startswith("```") else "~~~" if t.startswith("~~~") else None
        if fence is None:
            if mark:
                fence = mark
                out.append(line)
                continue
        else:
            if mark == fence and len(set(t)) <= 1:
                fence = None
            out.append(line)
            continue
        m = STAMP_HEAD.match(t)
        out.append("<!-- ke:t %s -->" % m.group(1) if m else line)
    return "\n".join(out)


def windows(body: str) -> list[tuple[str, str]]:
    """The body cut at its timestamp headings, as `(stamp, text)`.

    Whatever precedes the first timestamp keeps an empty stamp, so no
    speech is dropped by a transcript that opens with prose.
    """
    out: list[tuple[str, str]] = []
    stamp, buf = "", []
    for line in body.split("\n"):
        m = STAMP_HEAD.match(line.strip())
        if m:
            if buf and "".join(buf).strip():
                out.append((stamp, "\n".join(buf).strip()))
            stamp, buf = m.group(1), []
        else:
            buf.append(line)
    if buf and "".join(buf).strip():
        out.append((stamp, "\n".join(buf).strip()))
    return out


def sections(v: dict, series: str, split_at: int = SPLIT_AT) -> list[tuple[str, str]]:
    """A video as `##` sections: one, or several when it is too long.

    Folding the timestamps away costs nothing for a ten-minute video and
    everything for an hour-long one. The partitioner cuts a chapter on
    its level-two headings; once the timestamps are comments, a video
    longer than the threshold has no heading inside it at all, so it
    comes out whole however big it is. Those are exactly the videos
    whose timestamps have to stay headings -- a seventy-minute lecture
    of twelve thousand words offers no other structure.

    So the rule is by size, not by taste: under the threshold the
    timestamps are noise and go, over it they are the only scaffolding
    there is and they stay, as the boundaries of a part.
    """
    name = short(v["title"], series)
    if v["words"] <= split_at:
        return [(name, fold_stamps(v["body"]))]

    parts: list[tuple[str, str]] = []
    buf: list[tuple[str, str]] = []
    first, count = "", 0
    for stamp, text in windows(v["body"]):
        n = len(text.split())
        if buf and count + n > split_at:
            parts.append((first, buf))
            buf, first, count = [], stamp, 0
        if not buf:
            first = stamp or first
        buf.append((stamp, text))
        count += n
    if buf:
        parts.append((first, buf))

    out: list[tuple[str, str]] = []
    for i, (stamp, group) in enumerate(parts, start=1):
        # The part is named for the video and the moment it starts, so a
        # unit built from it still says which lecture it came from.
        head = "%s [%s]" % (name, stamp) if stamp else "%s (%d)" % (name, i)
        body = "\n\n".join("<!-- ke:t %s -->\n\n%s" % (s, t) if s else t
                           for s, t in group)
        out.append((head, body))
    return out


def survey(folder: Path, origin: str = "") -> dict:
    """What the playlist is, before anything is cut.

    The counterpart of a repository's survey: the shape of the source,
    cheap, with no model involved.
    """
    videos = read(folder)
    series = series_prefix([v["title"] for v in videos])
    chapters = group(videos)
    lectures = [{
        "n": c["n"],
        "title": chapter_title(c, series),
        "videos": len(c["videos"]),
        "words": sum(v["words"] for v in c["videos"]),
        "seconds": sum(v["seconds"] for v in c["videos"]),
    } for c in chapters]

    def tally(pattern: str) -> int:
        rx = re.compile(pattern, re.I)
        return sum(1 for v in videos if rx.search(short(v["title"], series)))

    return {
        "origin": origin or origin_of(folder),
        "series": series.strip(" -–—:"),
        "videos": len(videos),
        "lectures": lectures,
        "words": sum(v["words"] for v in videos),
        "seconds": sum(v["seconds"] for v in videos),
        "hands_on": tally(r"\bhands?[\s-]?on\b"),
        "excursions": tally(r"\bexcursion\b"),
        "slides": sum(v["slides"] for v in videos),
        # Videos long enough to keep their timestamps as cut points. A
        # playlist of hour-long lectures is all of them; one of short
        # sections is none.
        "split": sum(1 for v in videos if v["words"] > SPLIT_AT),
        # A transcript with no words is a video whose audio failed, and
        # it has to be visible rather than averaged away.
        "empty": [v["file"] for v in videos if not v["words"]],
    }


def stitch(folder: Path, slug: str, title: str, out: Path, origin: str = "") -> dict:
    """The playlist as one markdown file, in the format a book uses.

    A lecture becomes a `#` chapter and a video becomes a `##` section
    inside it, which is exactly what `assemble.py` writes for a book and
    what `partition.py` reads. Both markers carry their counts so a
    later stage never has to re-derive the grouping.
    """
    videos = read(folder)
    if not videos:
        raise FileNotFoundError("no transcripts in %s" % folder)

    series = series_prefix([v["title"] for v in videos])
    chapters = group(videos)
    parts: list[str] = []
    out_chapters: list[dict] = []
    words = 0

    for ch in chapters:
        head = chapter_title(ch, series)
        body: list[str] = []
        n_sections = 0
        for v in ch["videos"]:
            segs = sections(v, series)
            n_sections += len(segs)
            for k, (name, text) in enumerate(segs, start=1):
                body.append("## %s\n" % name)
                meta = {"file": v["file"], "duration": v["duration"],
                        "words": v["words"]}
                if len(segs) > 1:
                    meta["part"] = "%d/%d" % (k, len(segs))
                body.append("<!-- ke:video %s -->\n" % json.dumps(meta))
                body.append(text + "\n")
            words += v["words"]

        marker = json.dumps({
            "i": ch["n"],
            "stem": head,
            "videos": len(ch["videos"]),
            "sections": n_sections,
            "seconds": sum(v["seconds"] for v in ch["videos"]),
        })
        parts.append("# %s\n\n<!-- ke:chapter %s -->\n\n%s"
                     % (head, marker, "\n".join(body).rstrip()))
        out_chapters.append({
            "i": ch["n"],
            "title": head,
            "videos": len(ch["videos"]),
            "words": sum(v["words"] for v in ch["videos"]),
        })

    front = "\n".join([
        "---",
        'book: "%s"' % slug,
        'title: "%s"' % title.replace('"', "'"),
        'kind: "playlist"',
        'origin: "%s"' % (origin or origin_of(folder)).replace('"', "'"),
        "chapters: %d" % len(out_chapters),
        "videos: %d" % len(videos),
        "words: %d" % words,
        "---",
        "",
    ])
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(front + "\n\n".join(parts) + "\n", encoding="utf-8")
    return {"chapters": out_chapters, "words": words,
            "videos": len(videos), "path": str(out)}
