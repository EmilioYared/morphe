"""The playlist stage, without a model and without a network.

Everything here is the part that would still be wrong if the transcriber
were perfect: how videos are gathered into lectures, what happens to the
timestamps, and whether the stitched file collides with the partitioner
that has to cut it.

Most of these exist because the thing they check was wrong once, or
would have been. Each such case says so, because a check whose reason is
lost gets deleted by the next person who finds it inconvenient.
"""
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "pipeline"))

from pipeline.playlist import (SPLIT_AT, chapter_title,  # noqa: E402
                               fold_stamps, group, lecture_no, read,
                               seconds, sections, series_prefix, short,
                               stitch, survey, windows)

n = 0


def test(name, fn):
    global n
    fn()
    n += 1
    print("  ok   %s" % name)


def video(title: str, words: int = 100, duration: str = "00:10:00",
          body: str = "") -> dict:
    return {"file": "x.md", "title": title, "duration": duration,
            "seconds": seconds(duration), "words": words, "slides": 0,
            "body": body}


def playlist(entries: list[tuple[str, str]]) -> Path:
    """A throwaway folder of transcripts. Entries are `(title, body)`."""
    d = Path(tempfile.mkdtemp(prefix="ke-pl-"))
    for i, (title, body) in enumerate(entries, start=1):
        words = len(body.split())
        # Only safe characters: a `:` in a Windows filename opens an NTFS
        # alternate data stream instead of failing, so `Excursion 1:
        # Aside` silently became a file the glob could not see.
        stem = "".join(c if c.isalnum() else "-" for c in title.lower())[:40]
        (d / ("%02d-%s.md" % (i, stem))).write_text(
            '---\ntitle: "%s"\nduration: 00:10:00\nwords: %d\nslides: 0\n'
            "source: transcript\n---\n\n# %s\n\n%s\n" % (title, words, title, body),
            encoding="utf-8")
    return d


# --------------------------------------------------------------- grouping

def t_a_lecture_number_is_read_from_the_title():
    assert lecture_no("Knowledge Graphs - 1.5 Knowledge Graphs") == 1
    # A practical belongs to the lecture it names, not to its own series.
    assert lecture_no("Knowledge Graphs - Hands-On 4.2 - Reasoning") == 4
    # An excursion claims nothing: its number is its own sequence, which
    # is why position decides and the number does not.
    assert lecture_no("Knowledge Graphs - Excursion 1: Reification") is None
    assert lecture_no("Stanford CS329A - Part 3 Robust Verification") is None


def t_videos_group_into_lectures_in_playlist_order():
    vids = [video("0.0 Lecture Overview"), video("1.0 Representation"),
            video("1.1 From Data"), video("Hands-On 1.2 NLP"),
            video("2.0 Lecture Overview"), video("Excursion 1: RDF*"),
            video("2.6 Inference")]
    got = [[v["title"] for v in c["videos"]] for c in group(vids)]
    assert len(got) == 3, got
    assert got[0] == ["0.0 Lecture Overview"]
    # The hands-on stays with lecture 1 and the excursion with lecture 2,
    # both by position rather than by any number of their own.
    assert got[1][-1] == "Hands-On 1.2 NLP", got[1]
    assert got[2][1] == "Excursion 1: RDF*", got[2]


def t_a_number_out_of_sequence_is_not_a_lecture():
    """The guard that keeps a decimal from cutting the course in half.

    A title claiming lecture 1 while we are inside lecture 5 is a version
    number or a figure reference, not a new lecture. Without this a
    playlist mentioning `OWL 2.0` in a lecture-5 title would start a
    second lecture 2 after lecture 5 and reorder the whole course.
    """
    vids = [video("1.0 Start"), video("2.0 Next"), video("2.1 More"),
            video("Rules in OWL 1.1 revisited"), video("3.0 Third")]
    got = group(vids)
    assert len(got) == 3, [c["n"] for c in got]
    assert [c["n"] for c in got] == [1, 2, 3]
    # The odd one stayed where the playlist put it.
    assert got[1]["videos"][-1]["title"] == "Rules in OWL 1.1 revisited"


def t_repeated_section_numbers_do_not_reorder():
    """This playlist has a `3.0 Lecture Overview` *and* a `3.0 Hands-On
    Overview`, and a `1.1 From Data` alongside a `Hands-On 1.1`. Sorting
    on the parsed numbers would interleave a lecture with its own
    practical; ordering comes from the playlist, and only from there.
    """
    vids = [video("3.0 Lecture Overview"), video("3.1 Querying"),
            video("3.0 Hands-On Overview"), video("Hands-On 3.1 SPARQL")]
    got = group(vids)
    assert len(got) == 1, [c["n"] for c in got]
    assert [v["title"] for v in got[0]["videos"]] == [v["title"] for v in vids]


def t_no_numbering_anywhere_gives_one_chapter_per_video():
    """A playlist of standalone talks has nothing that says which lecture
    a video belongs to, and inventing a grouping would be a guess. One
    chapter per video is the only honest answer -- and it is the shape
    the nine-part CS329A course arrives in.
    """
    vids = [video("Part 1 Overview"), video("Part 2 Test-Time Compute"),
            video("Part 3 Verification")]
    got = group(vids)
    assert len(got) == 3, got
    assert all(len(c["videos"]) == 1 for c in got)


# ----------------------------------------------------------------- naming

def t_the_series_name_is_not_repeated_in_every_section():
    titles = ["Knowledge Graphs - 1.0 A", "Knowledge Graphs - 1.1 B",
              "Knowledge Graphs - Excursion 1: C"]
    assert series_prefix(titles) == "Knowledge Graphs - "
    assert short(titles[1], series_prefix(titles)) == "1.1 B"
    # Trimmed to a separator, so a shared prefix never cuts a word or a
    # number in half: the raw common prefix of `1.0` and `1.1` ends at
    # `1.`, which is the name of nothing.
    assert not series_prefix(["1.0 Alpha", "1.1 Alder"]).endswith("1.")


def t_a_lecture_is_named_by_its_own_overview():
    ch = {"n": 1, "videos": [video("1.0 Knowledge Representation with Graphs"),
                             video("1.1 From Data to Knowledge")]}
    assert chapter_title(ch, "") == "Knowledge Representation with Graphs"
    # The overview's name survives when it is a real title behind the
    # boilerplate.
    ch4 = {"n": 4, "videos": [video("4.0 Lecture Overview - Ontologies as Key")]}
    assert chapter_title(ch4, "") == "Ontologies as Key"


def t_an_unnamed_lecture_is_named_by_position_not_by_guess():
    """Lectures 2 and 3 of this course are called nothing but "Lecture
    Overview". Naming them from their contents would be a guess wearing
    the clothes of a fact, so they get a positional name.
    """
    ch = {"n": 2, "videos": [video("2.0 Lecture Overview"), video("2.1 RDF")]}
    assert chapter_title(ch, "") == "Lecture 2"
    # A later `N.0` is a different thing and must not supply the name:
    # `3.0 Hands-On Overview` is not what lecture 3 is called.
    ch3 = {"n": 3, "videos": [video("3.0 Lecture Overview"),
                              video("3.0 Hands-On Overview")]}
    assert chapter_title(ch3, "") == "Lecture 3"


# ------------------------------------------------------------- timestamps

def t_timestamps_stop_being_headings():
    """There are 1,930 `## [hh:mm:ss]` headings in this playlist. Left
    alone they are 1,930 cut points named after a clock, and the
    partitioner would faithfully emit units called `[00:12:30]`.
    """
    got = fold_stamps("## [00:00:00]\n\nhello\n\n## [00:04:12]\n\nmore\n")
    assert "## [" not in got, got
    assert "<!-- ke:t 00:00:00 -->" in got and "<!-- ke:t 00:04:12 -->" in got
    assert "hello" in got and "more" in got
    # `prose_words` skips a line starting with `<!--`, so folding them
    # this way costs nothing in any word count.
    from pageassemble import prose_words
    assert prose_words(got) == 2, prose_words(got)


def t_timestamp_folding_is_fence_aware():
    """A hands-on video quoting a shell session has `#` lines that are
    comments, which is the same trap the partitioner's scanner was
    taught about.
    """
    got = fold_stamps("```sh\n## [00:00:00]\n```\n## [00:01:00]\n\nsaid\n")
    assert "```sh\n## [00:00:00]\n```" in got, got
    assert "<!-- ke:t 00:01:00 -->" in got, got


def t_windows_keep_speech_before_the_first_timestamp():
    got = windows("opening words\n\n## [00:01:00]\n\nafter\n")
    assert len(got) == 2, got
    assert got[0] == ("", "opening words"), got[0]
    assert got[1] == ("00:01:00", "after"), got[1]


# ------------------------------------------------- the long-video rescue

def t_a_short_video_is_one_section():
    v = video("1.1 Short", words=500, body="## [00:00:00]\n\nword " * 10)
    got = sections(v, "")
    assert len(got) == 1 and got[0][0] == "1.1 Short", got


def t_a_long_video_keeps_its_timestamps_as_cut_points():
    """The rule that rescues a playlist of hour-long lectures.

    The partitioner cuts a chapter on its level-two headings. Once the
    timestamps are comments a video longer than the threshold has no
    heading inside it at all, so it comes out whole however big it is --
    and CS329A's videos are 12,000 words each, three times over. Those
    are exactly the videos whose timestamps have to stay headings,
    because a seventy-minute recording offers no other structure.
    """
    body = "\n\n".join("## [00:%02d:00]\n\n%s" % (i, "word " * 400)
                       for i in range(12))
    v = video("Part 1", words=4800, body=body)
    got = sections(v, "")
    assert len(got) > 1, "a 4800-word video must be cut: %d" % len(got)
    # Measured the way the partitioner measures: `prose_words` skips the
    # timestamp markers, and counting them instead reports a part as 32
    # words over a limit it is exactly on.
    from pageassemble import prose_words
    for name, text in got:
        assert prose_words(text) <= SPLIT_AT, (name, prose_words(text))
        # Every part still says which video and which moment it is, so a
        # unit built from it can be traced back to the recording.
        assert name.startswith("Part 1"), name
    assert "[00:" in got[1][0], got[1][0]


# --------------------------------------------------------- stitched shape

def t_a_video_title_does_not_become_a_second_chapter():
    """Each transcript repeats its own title as a level-one heading.
    Stitched into a chapter that is somebody else's `#`, that would be a
    second chapter -- the prose twin of the trap the codebase stitcher
    hit with READMEs.
    """
    d = playlist([("1.0 First", "alpha beta"), ("1.1 Second", "gamma delta")])
    out = d / "book.md"
    stitch(d, "s", "S", out)
    lines = out.read_text(encoding="utf-8").split("\n")
    tops = [ln for ln in lines if ln.startswith("# ") and not ln.startswith("##")]
    assert len(tops) == 1, tops
    assert [ln for ln in lines if ln.startswith("## ")] == ["## 1.0 First",
                                                            "## 1.1 Second"]


def t_the_stitched_file_carries_the_markers_the_partitioner_reads():
    d = playlist([("1.0 First", "alpha"), ("2.0 Second", "beta")])
    out = d / "book.md"
    st = stitch(d, "slug-here", "Title Here", out, origin="https://x/y")
    body = out.read_text(encoding="utf-8")
    for want in ('book: "slug-here"', 'kind: "playlist"', "chapters: 2",
                 "videos: 2", "https://x/y"):
        assert want in body, want
    assert body.count("<!-- ke:chapter ") == 2, body
    # Each section records the transcript it came from, so a unit can be
    # traced to a file and a moment without re-deriving the grouping.
    assert body.count("<!-- ke:video ") == 2
    assert len(st["chapters"]) == 2


def t_the_partitioner_cuts_the_stitched_file_on_its_videos():
    """The whole point of the format: the stage that already exists has
    to take this file unchanged.
    """
    from partition import partition
    d = playlist([("1.0 Overview", "word " * 50)]
                 + [("1.%d Part" % i, "word " * 1500) for i in range(1, 7)])
    out = d / "book.md"
    stitch(d, "s", "S", out)
    res = partition(out, d / "partition.json")
    units = [u for u in res["units"] if u["role"] == "body"]
    assert len(units) > 1, "one lecture of 9000 words must be cut: %s" % units
    for u in units:
        assert u["words"] <= 4000, (u["id"], u["words"])
        assert "oversized" not in (u.get("flags") or []), u


# ------------------------------------------------------------- the survey

def t_the_survey_counts_what_is_there():
    d = playlist([("1.0 Overview", "a b c"), ("Hands-On 1.1 Try", "d e"),
                  ("Excursion 1: Aside", "f")])
    s = survey(d)
    assert s["videos"] == 3
    assert s["hands_on"] == 1 and s["excursions"] == 1, s
    assert s["words"] == 6, s["words"]
    assert len(s["lectures"]) == 1
    assert s["empty"] == [], s["empty"]


def t_a_failed_transcript_is_named_not_averaged_away():
    """A video whose audio failed has no words. Rolling it into a mean
    hides it; the run that produced this playlist was itself marked
    failed by a check that looked at the wrong thing.
    """
    d = playlist([("1.0 Fine", "a b c"), ("1.1 Silent", "")])
    s = survey(d)
    assert len(s["empty"]) == 1, s["empty"]
    assert s["empty"][0].endswith(".md")


def t_underscored_files_are_not_videos():
    d = playlist([("1.0 Real", "a b")])
    (d / "_run.log").write_text("log\n", encoding="utf-8")
    (d / "_notes.md").write_text("# notes\n\nx\n", encoding="utf-8")
    assert len(read(d)) == 1, [v["file"] for v in read(d)]


def t_a_duration_becomes_seconds():
    assert seconds("00:13:54") == 834
    assert seconds("01:00:00") == 3600
    assert seconds("") == 0 and seconds("nonsense") == 0


for fn_name, fn in sorted(((k, v) for k, v in list(globals().items())
                           if k.startswith("t_") and callable(v)),
                          key=lambda kv: kv[0]):
    test(fn_name[2:].replace("_", " "), fn)

print("\n%d ok, 0 failed\n" % n)
