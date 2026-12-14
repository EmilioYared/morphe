"""Book PDF -> markdown, converted on Kaggle GPUs.

    import sys; sys.path.insert(0, r"D:\\book pipeline")
    from pipeline import convert_book

    r = convert_book(r"D:\\books\\some book.pdf")
    r["book_md"]        # D:\\book pipeline\\work\\some-book\\book.md
    r["markdown_dir"]   # one .md per chapter, plus extracted images
    r["result"]         # pages, s_per_page, chapters_missing, ...

The call blocks until the remote run reaches a terminal state and the output is
on disk, and raises KaggleError -- carrying the kernel's own log tail -- if it
does not. See README.md for the stage breakdown and pipeline/kaggle_api.py for
the options.
"""

from .assemble import assemble, book_slug
from .kaggle_api import KaggleError, collect_book, convert_book
from .refine import refine_book

__all__ = ["convert_book", "collect_book", "KaggleError", "assemble", "book_slug", "refine_book"]
