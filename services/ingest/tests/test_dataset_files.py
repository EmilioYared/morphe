"""Reading a dataset's file list without being fooled by pagination.

The CLI pages at 20 by default and prints a "Next Page Token" line when there
is more. A 21-file dataset therefore answers with 20 names, which read as "one
file is missing" and re-sent a 412 MB upload that had already completed -- on a
connection where that is the most expensive mistake available.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from pipeline.kaggle_api import parse_dataset_files  # noqa: E402

PAGE_1 = """Next Page Token = CfDJ8LXGgraiXMNClPzcySXY5U4_QmRG
name,size,creationDate

01-a.webm,18795623,2026-10-03 07:59:27.965000

02-b.m4a,17669346,2026-10-03 07:59:28.222000
"""

PAGE_LAST = """name,size,creationDate

videos.json,343,2026-10-03 07:59:29.000000
"""


def test_names_are_read_from_a_page():
    names, token = parse_dataset_files(PAGE_1)
    assert names == {"01-a.webm", "02-b.m4a"}


def test_the_next_page_token_is_returned_when_more_remains():
    _, token = parse_dataset_files(PAGE_1)
    assert token == "CfDJ8LXGgraiXMNClPzcySXY5U4_QmRG"


def test_a_final_page_reports_no_token():
    names, token = parse_dataset_files(PAGE_LAST)
    assert names == {"videos.json"} and token is None


def test_the_header_row_is_not_a_file():
    names, _ = parse_dataset_files(PAGE_LAST)
    assert not any(n.startswith("name") for n in names)


def test_the_token_line_is_not_a_file():
    names, _ = parse_dataset_files(PAGE_1)
    assert not any("Next Page" in n for n in names)


def test_an_empty_listing_is_empty_not_an_error():
    assert parse_dataset_files("") == (set(), None)


def test_pages_union_to_the_whole_dataset():
    a, _ = parse_dataset_files(PAGE_1)
    b, _ = parse_dataset_files(PAGE_LAST)
    assert a | b == {"01-a.webm", "02-b.m4a", "videos.json"}
