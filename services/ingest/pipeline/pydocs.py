"""The official Python documentation, looked up one section at a time.

Nothing is put in a model's context wholesale. The documentation publishes an
index of every name it documents (`objects.inv`, the file Sphinx writes for
cross-references), which maps a name such as `argparse.ArgumentParser` or a
glossary term such as `decorator` to the page and anchor that explain it. A
lookup finds the best entries there, fetches those pages, and keeps only the
section the anchor marks.

The index is kept in `services/ingest/.cache/` for a week, so a question costs
one or two page fetches rather than a download of the index each time.

The documentation read is the one for the Python running this pipeline, so an
answer does not describe a feature that version does not have.

A section is returned with the names of the sections it links to. A method's
entry often lists its parameters in a line each and links to where each is
explained, and those names are what a second lookup needs.
"""
from __future__ import annotations

import re
import sys
import time
import zlib
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urljoin
from urllib.request import Request, urlopen

VERSION = "%d.%d" % sys.version_info[:2]
DOCS = "https://docs.python.org/%s/" % VERSION
INVENTORY = DOCS + "objects.inv"
CACHE = Path(__file__).resolve().parent.parent / ".cache" / ("python-objects-%s.inv" % VERSION)
#: Names of linked sections handed back with a section, at most.
MAX_LINKS = 15
MAX_AGE = 7 * 24 * 3600
USER_AGENT = "KnowledgeWeb/0.1 (local study tool)"
TIMEOUT = 20
SECTION_CHARS = 6000

#: What the index holds that a learner could ask about. C API entries are left out.
ROLES = ("py:", "std:label", "std:term", "std:doc", "std:keyword")
_ROW = re.compile(r"(.+?)\s+(\S+:\S+)\s+(-?\d+)\s+(\S*)\s+(.*)")
_VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source",
         "track", "wbr"}

_inventory: list[dict] | None = None


class DocsError(RuntimeError):
    """The documentation could not be reached or read."""


#: A dropped connection is tried again this many times, a moment apart.
RETRIES = 2


def fetch(url: str, opener=urlopen, sleep=time.sleep) -> bytes:
    for attempt in range(RETRIES + 1):
        try:
            with opener(Request(url, headers={"User-Agent": USER_AGENT}), timeout=TIMEOUT) as r:
                return r.read()
        except HTTPError as e:
            if e.code < 500 or attempt == RETRIES:
                raise DocsError("The Python documentation could not be reached: %s" % e) from e
        except (URLError, OSError) as e:
            if attempt == RETRIES:
                raise DocsError("The Python documentation could not be reached: %s" % e) from e
        except ValueError as e:
            raise DocsError("The Python documentation could not be reached: %s" % e) from e
        sleep(1 + attempt)
    raise DocsError("The Python documentation could not be reached.")


def parse_inventory(data: bytes) -> list[dict]:
    """The entries of a Sphinx inventory, version 2."""
    head = data.split(b"\n", 4)
    if len(head) < 5 or not head[0].startswith(b"# Sphinx inventory version 2"):
        raise DocsError("The Python documentation's index is not in a form this can read.")
    try:
        body = zlib.decompress(head[4]).decode("utf-8")
    except (zlib.error, UnicodeDecodeError) as e:
        raise DocsError("The Python documentation's index could not be read.") from e
    out = []
    for line in body.splitlines():
        m = _ROW.match(line)
        if not m:
            continue
        name, role, _, uri, shown = m.groups()
        if not role.startswith(ROLES):
            continue
        if uri.endswith("$"):
            uri = uri[:-1] + name
        out.append({"name": name, "role": role, "uri": uri,
                    "shown": name if shown == "-" else shown})
    return out


def inventory(opener=urlopen, cache: Path = CACHE, now=time.time) -> list[dict]:
    """The index, from the cache while it is fresh."""
    global _inventory
    if _inventory is not None and cache == CACHE:
        return _inventory
    data = None
    if cache.exists() and now() - cache.stat().st_mtime < MAX_AGE:
        data = cache.read_bytes()
    if data is None:
        try:
            data = fetch(INVENTORY, opener)
        except DocsError:
            # A stale copy beats no answer.
            if not cache.exists():
                raise
            data = cache.read_bytes()
        else:
            cache.parent.mkdir(parents=True, exist_ok=True)
            cache.write_bytes(data)
    rows = parse_inventory(data)
    if cache == CACHE:
        _inventory = rows
    return rows


def _page(uri: str) -> str:
    """The page an address is on, by its file name: `argparse` for `library/argparse.html#help`."""
    return uri.split("#")[0].rsplit("/", 1)[-1].removesuffix(".html").lower()


def _score(e: dict, q: str, ql: str, words: list[str]) -> float:
    name, shown = e["name"], e["shown"].lower()
    py = e["role"].startswith("py:")
    if name == q:
        s = 100.0
    elif name.lower() == ql:
        s = 95.0
    elif shown == ql:
        s = 90.0
    elif " " in ql and ql.split(" ", 1) == [_page(e["uri"]), shown]:
        # "argparse help": the section called help on the argparse page.
        s = 88.0
    elif py and name.endswith("." + q):
        s = 80.0
    elif words and all(w in shown or w in name.lower() or w in e["uri"].lower() for w in words):
        s = 50.0
    else:
        return 0.0
    # The language before a section about it, and a short name before a long one.
    return s + (3 if py else 0) + (2 if e["role"] == "std:term" else 0) - len(name) / 100


def lookup(query: str, entries: list[dict], limit: int = 2) -> list[dict]:
    """The best entries for a name or a short topic, most relevant first."""
    q = query.strip().strip("`").removesuffix("()").strip()
    if not q:
        return []
    ql = q.lower()
    words = [w for w in re.split(r"[\s_.]+", ql) if len(w) > 1]
    ranked = sorted(((s, e) for e in entries if (s := _score(e, q, ql, words)) > 0),
                    key=lambda x: -x[0])
    out: list[dict] = []
    seen: set[str] = set()
    for _, e in ranked:
        if e["uri"] not in seen:
            seen.add(e["uri"])
            out.append(e)
        if len(out) >= limit:
            break
    return out


class _Tree(HTMLParser):
    """A forgiving tree of the page: enough to find an element by id and read it."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = {"tag": "root", "attrs": {}, "kids": [], "up": None}
        self.at = self.root
        self.ids: dict[str, dict] = {}

    def handle_starttag(self, tag, attrs):
        node = {"tag": tag, "attrs": dict(attrs), "kids": [], "up": self.at}
        self.at["kids"].append(node)
        if node["attrs"].get("id"):
            self.ids.setdefault(node["attrs"]["id"], node)
        if tag not in _VOID:
            self.at = node

    def handle_endtag(self, tag):
        node = self.at
        while node is not None and node["tag"] != tag:
            node = node["up"]
        if node is not None and node["up"] is not None:
            self.at = node["up"]

    def handle_data(self, data):
        self.at["kids"].append(data)


def _text(node: dict) -> str:
    out: list[str] = []

    def walk(n):
        for k in n["kids"]:
            if isinstance(k, str):
                out.append(k)
            elif k["tag"] in ("script", "style") or "headerlink" in (k["attrs"].get("class") or ""):
                continue
            else:
                walk(k)
                if k["tag"] in ("p", "dt", "dd", "li", "pre", "div", "section", "h1", "h2", "h3",
                                "h4", "tr"):
                    out.append(" ")
    walk(node)
    return " ".join("".join(out).split())


def _marked(tree: _Tree, anchor: str) -> list[dict]:
    """The elements an anchor marks: a definition and its description, or a section."""
    node = tree.ids.get(anchor) if anchor else None
    if node is None:
        main = next((n for n in tree.ids.values() if n["tag"] == "section"), None)
        return [main or tree.root]
    if node["tag"] == "dt":
        siblings = [k for k in node["up"]["kids"] if isinstance(k, dict)]
        i = siblings.index(node)
        after = next((k for k in siblings[i + 1:] if k["tag"] == "dd"), None)
        return [node] + ([after] if after else [])
    # A bare marker, such as a module's empty span, means the section around it.
    while len(_text(node)) < 40 and node["up"] is not None:
        node = node["up"]
        if node["tag"] in ("section", "div", "dl"):
            break
    return [node]


def section(html: str, anchor: str) -> str:
    """The text the anchor marks: a definition with its description, or a section."""
    tree = _Tree()
    tree.feed(html)
    return " ".join(_text(n) for n in _marked(tree, anchor))[:SECTION_CHARS].strip()


def _hrefs(nodes: list[dict]) -> list[str]:
    out: list[str] = []

    def walk(n):
        for k in n["kids"]:
            if isinstance(k, dict):
                if k["tag"] == "a" and k["attrs"].get("href") and \
                        "headerlink" not in (k["attrs"].get("class") or ""):
                    out.append(k["attrs"]["href"])
                walk(k)
    for n in nodes:
        walk(n)
    return out


def links(html: str, anchor: str, page: str, entries: list[dict]) -> list[str]:
    """The names of the documented sections this one links to, in order, without itself.

    `page` is the page's path under the docs, such as `library/argparse.html`.
    A link to anything the index does not name is left out. A name the index uses
    for more than one thing, such as `help`, is given with its page, as in
    `argparse help`, so looking it up finds this one.
    """
    tree = _Tree()
    tree.feed(html)
    by_uri: dict[str, str] = {}
    uses: dict[str, int] = {}
    for e in entries:
        by_uri.setdefault(e["uri"], e["shown"])
        uses[e["shown"].lower()] = uses.get(e["shown"].lower(), 0) + 1
    own = "%s#%s" % (page, anchor) if anchor else page
    out: list[str] = []
    for href in _hrefs(_marked(tree, anchor)):
        full = urljoin(DOCS + page, href)
        if not full.startswith(DOCS):
            continue
        uri = full[len(DOCS):]
        name = by_uri.get(uri)
        if name and uses.get(name.lower(), 0) > 1:
            name = "%s %s" % (_page(uri), name)
        if name and uri != own and name not in out:
            out.append(name)
        if len(out) >= MAX_LINKS:
            break
    return out


def search(query: str, opener=urlopen) -> list[dict]:
    """The best-matching entries for a query, as sources not yet read."""
    return lookup(query, inventory(opener))


def read(entry: dict, opener=urlopen, pages: dict | None = None) -> dict | None:
    """One entry's title, address, text and linked sections, or None if it holds nothing."""
    path, _, anchor = entry["uri"].partition("#")
    url = DOCS + path
    cache = pages if pages is not None else {}
    if url not in cache:
        cache[url] = fetch(url, opener).decode("utf-8", errors="replace")
    text = section(cache[url], anchor)
    if not text:
        return None
    return {"title": entry["shown"], "url": url + ("#" + anchor if anchor else ""), "text": text,
            "links": links(cache[url], anchor, path, inventory(opener))}
