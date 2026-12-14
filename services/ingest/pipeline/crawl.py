"""A website as a source: every page's HTML, its text, and what links to what.

Three things make this different from every other intake here.

**The bytes are the irreplaceable part.** A PDF on disk converts the same
way tomorrow. A page does not: the site changes, and a fetch that was not
saved cannot be repeated. So the raw HTML is written verbatim, once, and
every later question -- what is the text, what does it link to, what
changed -- is answered from the file rather than from the network. This is
the same reason `library/` is write-denied: the fetched bytes are the one
thing that cannot be made again cheaply.

**"The same site" is not "the same host".** The site this was built
against, `42exam.net`, is six hosts: the root plus `rank02` through
`rank06`. Scoping to the exact host would crawl one page and call it a
website. So the scope is the registrable domain and everything under it,
and nothing else -- a crawler that follows an outbound link has stopped
being a source and started being the internet.

**The sitemap is a hint, not an inventory.** That site's `sitemap.xml`
lists five URLs and its homepage links to six; `rank06` is linked and
unlisted. So the sitemap seeds the queue and the links extend it, and
neither is trusted to be complete on its own.

There is a delay between requests, defaulting to a second and taking a
`Crawl-delay` if the site asks for more, and requests are sequential. That
is as much self-interest as courtesy: a fast crawl from one address is what
gets an address rate-limited or blocked, and a blocked crawl is a crawl
that does not finish. The page cap is there for the same reason -- a
misread link pattern should cost a wasted minute, not a thousand requests.

`robots.txt` is read and obeyed by default, and `--ignore-robots` turns
that off. It is a default rather than a rule because the two are different
questions: a page can be served to anyone who asks for it and still be
listed there, since that file tells crawlers what is *worth* indexing as
much as what is off limits. Whether to archive a page you can already open
is the caller's call, so the flag exists and the default is the polite one.
"""

from __future__ import annotations

import hashlib
import json
import re
import time
import urllib.robotparser
from pathlib import Path
from urllib.parse import urldefrag, urljoin, urlparse, urlunparse

import requests
from bs4 import BeautifulSoup

UA = ("KnowledgeEngine/0.1 (personal study archive; "
      "one request at a time, robots.txt respected)")
DELAY = 1.0
MAX_PAGES = 500
MAX_DEPTH = 6
TIMEOUT = 25
# Only HTML is a page. A PDF or an image reached from a link is a file the
# site serves, not a node in its own graph, and fetching it here would
# quietly turn a crawl into a download.
HTML_TYPES = ("text/html", "application/xhtml+xml")
# Extensions worth not even asking about.
SKIP_EXT = re.compile(
    r"\.(pdf|zip|gz|tar|png|jpe?g|gif|svg|webp|ico|mp4|mp3|wav|avi|mov|"
    r"css|js|json|xml|rss|atom|woff2?|ttf|eot|exe|dmg|docx?|xlsx?|pptx?)$",
    re.I,
)
# A "page" that is really a login, a logout or a cart action: following
# these is how a crawler ends up changing state on someone's server.
SKIP_PATH = re.compile(r"/(logout|signout|sign-out|login|signin|sign-in|"
                       r"register|cart|checkout|admin)(/|$|\?)", re.I)


def domain(host: str) -> str:
    """The registrable domain, roughly -- the last two labels.

    Deliberately crude: a public-suffix list is the correct answer and is a
    dependency and a data file that goes stale. Two labels is right for
    `42exam.net` and wrong for `foo.co.uk`, where it scopes to `co.uk` and
    would let a crawl wander. So `in_scope` takes the *start URL's* host as
    well, and a host is in scope only if it is that host or a subdomain of
    this domain -- which for `foo.co.uk` collapses back to the start host
    and crawls less rather than more.
    """
    parts = (host or "").lower().split(".")
    return ".".join(parts[-2:]) if len(parts) >= 2 else host.lower()


SUFFIXES = ("co.uk", "org.uk", "ac.uk", "gov.uk", "com.au", "net.au",
            "org.au", "co.nz", "co.jp", "co.in", "com.br", "com.mx",
            "co.za", "com.tr", "com.cn", "edu.au", "ac.jp")


def scope_of(start: str) -> tuple[str, str]:
    """`(host, domain)` for a start URL: what a crawl may touch."""
    host = (urlparse(start).hostname or "").lower()
    d = domain(host)
    # A two-label "domain" that is really a public suffix would widen the
    # scope to every site under it, so fall back to the start host alone.
    if d in SUFFIXES:
        return host, host
    return host, d


def in_scope(url: str, host: str, dom: str) -> bool:
    """Is this URL part of the same site?"""
    p = urlparse(url)
    if p.scheme not in ("http", "https"):
        return False
    h = (p.hostname or "").lower()
    if not h:
        return False
    if h == host or h == dom:
        return True
    return h.endswith("." + dom)


def normalise(url: str) -> str:
    """One spelling per page.

    A fragment is a position within a page, not a page: `#ranks` and the
    page it sits on are one fetch, and treating them as two is how a
    six-page site becomes a nine-page crawl of the same six documents.
    A trailing slash on a non-root path is dropped, the host is lowercased,
    and the default port is removed -- all of which are the same document
    served under more than one name.
    """
    url, _frag = urldefrag(url.strip())
    p = urlparse(url)
    host = (p.hostname or "").lower()
    if p.port and not ((p.scheme == "http" and p.port == 80)
                       or (p.scheme == "https" and p.port == 443)):
        host = "%s:%d" % (host, p.port)
    path = re.sub(r"/{2,}", "/", p.path or "/")
    if len(path) > 1:
        path = path.rstrip("/") or "/"
    # The query is kept: `?page=2` is a different document. Parameters are
    # sorted so one page reached two ways is one page.
    query = "&".join(sorted(q for q in (p.query or "").split("&") if q))
    return urlunparse((p.scheme, host, path, "", query, ""))


def filename(url: str) -> str:
    """A filesystem-safe, stable, unique name for a page's HTML.

    Slug plus a hash of the full URL: the slug is so a person can find a
    page in the folder, and the hash is because two different URLs can slug
    to the same thing and silently overwrite each other.
    """
    p = urlparse(url)
    host = (p.hostname or "page").replace(".", "-")
    path = re.sub(r"[^a-z0-9]+", "-", (p.path or "/").lower()).strip("-")
    if p.query:
        path = "%s-%s" % (path, re.sub(r"[^a-z0-9]+", "-", p.query.lower()).strip("-"))
    stem = "%s%s" % (host, "-" + path if path else "-index")
    h = hashlib.sha1(url.encode("utf-8")).hexdigest()[:8]
    return "%s-%s.html" % (stem[:90].strip("-"), h)


# Never content, on any page: dropping these can only help.
DEAD = ("script", "style", "noscript", "template", "svg", "iframe")
# *Usually* furniture -- a nav bar repeated on every page should not become
# the body of every page. But only usually, which is why removing them is
# attempted and then checked rather than simply done. `42exam.net` keeps
# all 433 words of its homepage inside `<header>`; stripping these
# unconditionally reported that page as empty, and an empty `<main>` sat
# there as a fallback that agreed.
FURNITURE = ("nav", "header", "footer", "form", "button", "aside")
# How much of a page's text may be removed as furniture before the removal
# is treated as a mistake about this page rather than a clean-up of it.
KEEP_SHARE = 0.35
MIN_WORDS = 20


def extract(html: str, url: str) -> dict:
    """A page's title, its text, and the links it makes.

    The links come from the document *before* the furniture is stripped,
    because navigation is exactly where a site says what it contains.
    The text comes from after, because navigation is not what a page says.
    """
    soup = BeautifulSoup(html, "lxml")

    links, raw = [], []
    for a in soup.find_all("a", href=True):
        href = a["href"].strip()
        if not href or href.startswith(("#", "mailto:", "tel:", "javascript:")):
            continue
        raw.append(href)
        links.append(normalise(urljoin(url, href)))

    title = ""
    if soup.title and soup.title.string:
        title = " ".join(soup.title.string.split())
    if not title:
        h1 = soup.find("h1")
        title = " ".join(h1.get_text(" ").split()) if h1 else ""

    desc = ""
    tag = soup.find("meta", attrs={"name": "description"})
    if tag and tag.get("content"):
        desc = " ".join(tag["content"].split())

    for el in soup(list(DEAD)):
        el.decompose()

    # The container with the most to say, not the first one with a
    # semantic name: this site has a `<main>` that is empty and a
    # `<header>` holding the whole page, so trusting the name alone
    # reported the homepage as having no content at all.
    body = soup.body or soup
    main = body
    for cand in list(soup.find_all(["main", "article"])):
        if len(cand.get_text(" ", strip=True).split()) > \
           len(main.get_text(" ", strip=True).split()):
            main = cand

    def words_of(node) -> list[str]:
        return re.sub(r"\n{3,}", "\n\n", node.get_text("\n", strip=True)).split()

    full = words_of(main)
    # Try the furniture removal, then check it did not take the page with
    # it. A heuristic that can empty a document has to be allowed to fail.
    trimmed = BeautifulSoup(str(main), "lxml")
    for el in trimmed(list(FURNITURE)):
        el.decompose()
    kept = words_of(trimmed)
    use = (trimmed
           if full and len(kept) >= max(MIN_WORDS, KEEP_SHARE * len(full))
           else main)

    text = re.sub(r"\n{3,}", "\n\n", use.get_text("\n", strip=True))
    heads = [" ".join(h.get_text(" ").split())
             for h in use.find_all(["h1", "h2", "h3"])]

    return {"title": title, "description": desc, "text": text,
            "words": len(text.split()),
            "headings": [h for h in heads if h][:60],
            "links": sorted(set(links)), "anchors": len(raw)}


def sitemap_urls(session, base: str, limit: int = 2000) -> list[str]:
    """Whatever `sitemap.xml` offers, as a seed and not an inventory.

    Follows one level of sitemap index. Failure is normal and silent: most
    sites have no sitemap, and the crawl does not depend on one.
    """
    out: list[str] = []
    try:
        r = session.get(urljoin(base, "/sitemap.xml"), timeout=TIMEOUT)
        if r.status_code != 200:
            return []
        soup = BeautifulSoup(r.text, "xml")
        for sm in soup.find_all("sitemap"):
            loc = sm.find("loc")
            if not loc:
                continue
            try:
                r2 = session.get(loc.get_text(strip=True), timeout=TIMEOUT)
                inner = BeautifulSoup(r2.text, "xml")
                out += [l.get_text(strip=True) for l in inner.find_all("loc")]
            except requests.RequestException:
                continue
        out += [l.get_text(strip=True) for l in soup.find_all("loc")
                if l.parent.name == "url"]
    except (requests.RequestException, Exception):   # noqa: BLE001
        return []
    return out[:limit]


def robots(session, start: str) -> tuple[urllib.robotparser.RobotFileParser, float]:
    """The site's own rules, and any delay it asks for.

    A site that cannot be asked is crawled as though it said nothing --
    which is the convention -- but a site that says no is obeyed.
    """
    rp = urllib.robotparser.RobotFileParser()
    base = "%s://%s" % (urlparse(start).scheme, urlparse(start).netloc)
    rp.set_url(urljoin(base, "/robots.txt"))
    delay = 0.0
    try:
        r = session.get(urljoin(base, "/robots.txt"), timeout=TIMEOUT)
        if r.status_code == 200:
            rp.parse(r.text.splitlines())
            for line in r.text.splitlines():
                m = re.match(r"\s*crawl-delay\s*:\s*([\d.]+)", line, re.I)
                if m:
                    try:
                        delay = max(delay, float(m.group(1)))
                    except ValueError:
                        pass
        else:
            rp.parse([])
    except requests.RequestException:
        rp.parse([])
    return rp, delay


def crawl(start: str, out_dir, max_pages: int = MAX_PAGES,
          max_depth: int = MAX_DEPTH, delay: float = DELAY,
          obey_robots: bool = True) -> dict:
    """Fetch a site, breadth first, saving every page's HTML as it goes.

    Breadth first because depth is meaningful here: the pages one click
    from the entry are what the site is about, and a depth-first walk down
    a paginated list would spend the page budget on page 40 of a listing
    before seeing the second section.

    Writes as it goes rather than at the end -- a crawl interrupted after
    forty pages has forty pages on disk, and `pages.json` is rewritten each
    time so the manifest never claims more than the folder holds.
    """
    out = Path(out_dir)
    pages_dir = out / "pages"
    pages_dir.mkdir(parents=True, exist_ok=True)

    start = normalise(start)
    host, dom = scope_of(start)
    session = requests.Session()
    session.headers["User-Agent"] = UA

    rp, asked = robots(session, start)
    pause = max(delay, asked)

    seeds = [start]
    for u in sitemap_urls(session, start):
        n = normalise(u)
        if in_scope(n, host, dom) and n not in seeds:
            seeds.append(n)

    queue: list[tuple[str, int, str]] = [(u, 0, "" if u == start else "sitemap")
                                         for u in seeds]
    seen = {u for u, _, _ in queue}
    pages: list[dict] = []
    skipped: list[dict] = []
    last = 0.0

    while queue and len(pages) < max_pages:
        url, depth, via = queue.pop(0)

        if obey_robots and not rp.can_fetch(UA, url):
            skipped.append({"url": url, "why": "robots.txt disallows it"})
            continue
        if SKIP_EXT.search(urlparse(url).path) or SKIP_PATH.search(url):
            skipped.append({"url": url, "why": "not a page"})
            continue

        wait = pause - (time.monotonic() - last)
        if wait > 0:
            time.sleep(wait)
        last = time.monotonic()

        try:
            r = session.get(url, timeout=TIMEOUT, allow_redirects=True)
        except requests.RequestException as e:
            skipped.append({"url": url, "why": str(e)[:160]})
            continue

        ctype = (r.headers.get("content-type") or "").split(";")[0].strip().lower()
        if r.status_code != 200 or ctype not in HTML_TYPES:
            skipped.append({"url": url,
                            "why": "HTTP %d, %s" % (r.status_code, ctype or "no type")})
            continue

        # A redirect means the page's real name is the one it landed on.
        final = normalise(r.url)
        if final != url and final in seen and any(p["url"] == final for p in pages):
            skipped.append({"url": url, "why": "redirects to a page already saved"})
            continue
        seen.add(final)

        name = filename(final)
        (pages_dir / name).write_text(r.text, encoding="utf-8", errors="replace")
        got = extract(r.text, final)

        pages.append({
            "url": final,
            "requested": url if url != final else None,
            "file": "pages/%s" % name,
            "depth": depth,
            "via": via,
            "status": r.status_code,
            "bytes": len(r.content),
            "fetched": time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime()),
            "title": got["title"],
            "description": got["description"],
            "words": got["words"],
            "headings": got["headings"],
            "links": got["links"],
            "anchors": got["anchors"],
        })
        print("[%3d] d%d %5dw  %s" % (len(pages), depth, got["words"], final),
              flush=True)

        if depth < max_depth:
            for link in got["links"]:
                if link in seen or not in_scope(link, host, dom):
                    continue
                seen.add(link)
                queue.append((link, depth + 1, final))

        _write(out, start, host, dom, pages, skipped, queue, pause)

    return _write(out, start, host, dom, pages, skipped, queue, pause)


def _write(out: Path, start: str, host: str, dom: str, pages: list,
           skipped: list, queue: list, pause: float) -> dict:
    """The manifest, rewritten after every page.

    Includes what is still queued, so an interrupted crawl says what it had
    not got to rather than looking finished.
    """
    inside = {p["url"] for p in pages}
    edges = [{"from": p["url"], "to": l}
             for p in pages for l in p["links"] if l in inside]
    outbound = sorted({l for p in pages for l in p["links"]
                       if not in_scope(l, host, dom)})
    rec = {
        "kind": "site",
        "start": start,
        "host": host,
        "domain": dom,
        "crawl_delay": pause,
        "pages": pages,
        "skipped": skipped,
        "pending": [u for u, _, _ in queue],
        "summary": {
            "pages": len(pages),
            "words": sum(p["words"] for p in pages),
            "bytes": sum(p["bytes"] for p in pages),
            "hosts": sorted({urlparse(p["url"]).hostname or "" for p in pages}),
            "internal_links": len(edges),
            "outbound": len(outbound),
            "depth": max((p["depth"] for p in pages), default=0),
            "pending": len(queue),
            "skipped": len(skipped),
        },
        "outbound_links": outbound[:200],
    }
    (out / "pages.json").write_text(
        json.dumps(rec, indent=1, ensure_ascii=False), encoding="utf-8")
    return rec


def reextract(out_dir) -> dict:
    """Read the text out of the saved HTML again, without re-fetching.

    This is what saving the bytes verbatim buys. The extractor is a pile of
    heuristics about where a page keeps its content, and it was wrong on
    the first site it met -- `42exam.net` puts its homepage inside
    `<header>`, which the first version stripped, reporting 433 words as
    zero. Fixing that cost no requests: the HTML was already on disk, so
    the correction is a local re-read rather than a second crawl of
    somebody else's server.
    """
    out = Path(out_dir)
    rec = json.loads((out / "pages.json").read_text(encoding="utf-8"))
    changed = []
    for p in rec["pages"]:
        f = out / p["file"]
        if not f.exists():
            continue
        got = extract(f.read_text(encoding="utf-8", errors="replace"), p["url"])
        before = p["words"]
        p.update({"title": got["title"] or p["title"],
                  "description": got["description"],
                  "words": got["words"],
                  "headings": got["headings"],
                  "links": got["links"],
                  "anchors": got["anchors"]})
        if before != got["words"]:
            changed.append({"url": p["url"], "was": before, "now": got["words"]})

    host, dom = rec["host"], rec["domain"]
    inside = {p["url"] for p in rec["pages"]}
    rec["summary"].update({
        "words": sum(p["words"] for p in rec["pages"]),
        "internal_links": sum(1 for p in rec["pages"]
                              for l in p["links"] if l in inside),
    })
    rec["outbound_links"] = sorted({l for p in rec["pages"] for l in p["links"]
                                    if not in_scope(l, host, dom)})[:200]
    (out / "pages.json").write_text(
        json.dumps(rec, indent=1, ensure_ascii=False), encoding="utf-8")
    return {"pages": len(rec["pages"]), "changed": changed,
            "words": rec["summary"]["words"]}


def graph(out_dir) -> dict:
    """The site as nodes and edges, for drawing.

    An edge is kept only when both ends were fetched. A link to a page the
    crawl never reached is real, and it is not an edge in *this* graph: it
    would draw a node with no title, no words and no position, and a figure
    that mixes pages with placeholders is a figure nobody can read.
    Those links are counted instead, as `dangling`.
    """
    rec = json.loads((Path(out_dir) / "pages.json").read_text(encoding="utf-8"))
    pages = rec["pages"]
    index = {p["url"]: i for i, p in enumerate(pages)}

    nodes = [{
        "id": p["url"],
        "title": p["title"] or urlparse(p["url"]).path or p["url"],
        "host": urlparse(p["url"]).hostname or "",
        "path": urlparse(p["url"]).path or "/",
        "depth": p["depth"],
        "words": p["words"],
        "file": p["file"],
    } for p in pages]

    # A link on nearly every page is a menu item, not a relationship.
    #
    # This matters more than it sounds. `42exam.net` links all six of its
    # pages from all six of its pages, so the raw link graph is complete:
    # every node 5-in and 5-out, thirty edges, and nothing learnable from
    # the picture. Drawn as a hairball it would look like a richly
    # connected site; what it actually is is one nav bar.
    #
    # So an edge whose target is linked from almost everywhere is marked
    # `nav`, and what is left is what one page says about another. For this
    # site that leaves nothing, which is the honest answer: it is a hub
    # with six leaves and no cross-references.
    from_pages: dict[str, set] = {}
    for p in pages:
        for l in set(p["links"]):
            if l in index and l != p["url"]:
                from_pages.setdefault(l, set()).add(p["url"])

    n = len(pages)
    # Needs enough pages for "almost everywhere" to mean anything: on three
    # pages, two inbound links is not evidence of a menu.
    threshold = max(3, int(round(0.8 * (n - 1)))) if n >= 5 else n + 1

    edges, dangling = [], 0
    for p in pages:
        for l in p["links"]:
            if l == p["url"]:
                continue
            if l in index:
                edges.append({"from": p["url"], "to": l,
                              "nav": len(from_pages.get(l, ())) >= threshold})
            else:
                dangling += 1

    # In-degree says what the site considers central: a page every other
    # page links to is its hub, and that is not always the entry point.
    deg: dict[str, int] = {x["id"]: 0 for x in nodes}
    body: dict[str, int] = {x["id"]: 0 for x in nodes}
    for e in edges:
        deg[e["to"]] = deg.get(e["to"], 0) + 1
        if not e["nav"]:
            body[e["to"]] = body.get(e["to"], 0) + 1
    for x in nodes:
        x["links_in"] = deg.get(x["id"], 0)
        x["links_out"] = sum(1 for e in edges if e["from"] == x["id"])
        x["body_in"] = body.get(x["id"], 0)

    navs = sum(1 for e in edges if e["nav"])
    return {"start": rec["start"], "domain": rec["domain"],
            "nodes": nodes, "edges": edges,
            "summary": dict(rec["summary"], dangling=dangling,
                            edges=len(edges), nav_edges=navs,
                            body_edges=len(edges) - navs)}


def harvest(out_dir, delay: float = DELAY, max_scripts: int = 14,
            quiet: bool = False) -> dict:
    """Read the data behind each saved page, and say which pages needed it.

    Runs over the saved HTML, so it costs requests only for the script
    files a page loads -- and only for pages that look like shells, since
    a page carrying its own prose has nothing to recover.

    The scripts it fetches are saved too. They are as much the page as the
    HTML was: a payload that was read and not kept is a page that cannot
    be re-read when the extractor improves, which is the mistake this
    whole flow is arranged to avoid.
    """
    import payload as pay

    out = Path(out_dir)
    rec = json.loads((out / "pages.json").read_text(encoding="utf-8"))
    data_dir = out / "data"
    asset_dir = out / "pages" / "_scripts"
    session = requests.Session()
    session.headers["User-Agent"] = UA
    host, dom = rec["host"], rec["domain"]
    last = 0.0
    found = 0

    for p in rec["pages"]:
        p["shell"] = pay.is_shell(p["words"], p["bytes"])
        f = out / p["file"]
        if not f.exists():
            continue
        html = f.read_text(encoding="utf-8", errors="replace")
        src = pay.sources(html, p["url"])

        sets: list[dict] = []
        for block in src["inline"]:
            sets += pay.parse(block["text"])

        # A page that already told us what it is about does not need its
        # scripts fetched; most of them are behaviour, not content.
        if p["shell"]:
            for url in src["external"][:max_scripts]:
                if not in_scope(url, host, dom):
                    continue
                wait = delay - (time.monotonic() - last)
                if wait > 0:
                    time.sleep(wait)
                last = time.monotonic()
                try:
                    r = session.get(url, timeout=TIMEOUT)
                except requests.RequestException:
                    continue
                if r.status_code != 200:
                    continue
                asset_dir.mkdir(parents=True, exist_ok=True)
                name = filename(url).replace(".html", ".js")
                (asset_dir / name).write_text(r.text, encoding="utf-8", errors="replace")
                got = pay.parse(r.text)
                for g in got:
                    g["from"] = url
                sets += got

        rows = [g for g in sets if g["records"]]
        if not rows:
            p.pop("data", None)
            p["records"] = 0
            continue

        # The largest set is the page's subject; the rest is usually
        # configuration and translation tables, kept in the same file
        # rather than thrown away.
        rows.sort(key=lambda g: len(g["records"]), reverse=True)
        data_dir.mkdir(parents=True, exist_ok=True)
        stem = Path(p["file"]).stem + ".json"
        (data_dir / stem).write_text(
            json.dumps({"url": p["url"], "sets": rows}, indent=1, ensure_ascii=False),
            encoding="utf-8")
        p["data"] = "data/%s" % stem
        p["records"] = len(rows[0]["records"])
        found += p["records"]
        # Silent under --json: a progress line on stdout ahead of the
        # payload is a report the caller cannot parse, and the work still
        # happened -- which is the worst shape for a failure, because the
        # files are right and the answer says nothing was done.
        if not quiet:
            print("[data] %-44s %s: %d records"
                  % (p["url"][:44], rows[0]["name"] or "inline", p["records"]),
                  flush=True)

    rec["summary"]["shells"] = sum(1 for p in rec["pages"] if p.get("shell"))
    rec["summary"]["records"] = found
    (out / "pages.json").write_text(
        json.dumps(rec, indent=1, ensure_ascii=False), encoding="utf-8")
    return {"pages": len(rec["pages"]), "shells": rec["summary"]["shells"],
            "records": found}


# Fields that are a record's name, in the order worth trying.
NAMED = ("name", "title", "label", "heading", "slug", "id")
# Fields whose value is a map of language code to text. English is taken
# for the stitched document; the rest stay in the data file, which is the
# point of keeping the payload rather than the rendering.
LANG = re.compile(r"^[a-z]{2}(?:[-_][A-Za-z]{2})?$")


def _say(value, depth: int = 0) -> str:
    """One field's value as readable text, whatever shape it is."""
    if isinstance(value, str):
        return value.strip()
    if isinstance(value, (int, float, bool)) or value is None:
        return "" if value is None else str(value)
    if isinstance(value, dict):
        keys = list(value)
        if keys and all(LANG.match(k) for k in keys):
            # A translation table: the document takes one language.
            return str(value.get("en") or value.get(keys[0]) or "").strip()
        return "\n".join("**%s.** %s" % (k, _say(v, depth + 1))
                         for k, v in value.items() if _say(v, depth + 1))
    if isinstance(value, list):
        parts = [_say(v, depth + 1) for v in value]
        parts = [x for x in parts if x]
        if not parts:
            return ""
        return "\n".join("- %s" % x.replace("\n", "\n  ") for x in parts)
    return str(value)


def record_md(rec: dict, i: int) -> tuple[str, str]:
    """One record as a titled block of markdown."""
    title = ""
    for k in NAMED:
        v = rec.get(k)
        if isinstance(v, str) and v.strip():
            title = v.strip()
            break
        if isinstance(v, (int, float)) and not title:
            title = "%s %s" % (k, v)
    title = title or "Record %d" % (i + 1)

    body: list[str] = []
    for k, v in rec.items():
        if k in NAMED and v and str(v).strip() == title:
            continue
        text = _say(v)
        if not text:
            continue
        body.append("**%s.**\n\n%s" % (k.replace("_", " "), text)
                    if "\n" in text else "**%s.** %s" % (k.replace("_", " "), text))
    return title, "\n\n".join(body)


def _record_chapters(out: Path, page: dict, start: int) -> dict:
    """A page's records as chapters, one each.

    Only the largest set becomes chapters. The others in the file are
    usually a configuration table and a translation table -- real data,
    worth keeping, and not what the page is about.
    """
    lines: list[str] = []
    try:
        doc = json.loads((out / page["data"]).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError, KeyError):
        return {"lines": [], "count": 0}

    sets = doc.get("sets") or []
    if not sets:
        return {"lines": [], "count": 0}
    rows = sets[0]["records"]

    made = 0
    for i, r in enumerate(rows):
        title, text = record_md(r, i)
        if not text.strip():
            continue
        made += 1
        n = start + made
        lines += [
            "# %s" % title,
            "",
            "<!-- ke:chapter %s -->" % json.dumps(
                {"i": n, "role": "body", "pages": "", "n_pages": 0,
                 "url": page["url"], "depth": page["depth"],
                 "record": i + 1, "of": len(rows),
                 "stem": re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:60]},
                ensure_ascii=False),
            "",
            # Where this came from, and that it was data rather than prose
            # on the page -- so a reader of the stitched file can tell the
            # difference without going back to the crawl.
            "<!-- ke:record %s -->" % json.dumps(
                {"url": page["url"], "set": sets[0].get("name", ""),
                 "index": i + 1}, ensure_ascii=False),
            "",
            text,
            "",
        ]
    return {"lines": lines, "count": made}


def register(out_dir, title: str = "") -> dict:
    """Write the `site.json` that makes a crawled folder a source."""
    out = Path(out_dir)
    rec = json.loads((out / "pages.json").read_text(encoding="utf-8"))
    home = next((p for p in rec["pages"] if p["url"] == rec["start"]), None)
    name = title or (home or {}).get("title") or rec["domain"]
    # A site's title is usually its homepage's `<title>`, which usually
    # carries the site's name and a tagline. The name alone is wanted here.
    name = re.split(r"\s+[-|–—:]\s+", name)[0].strip() or rec["domain"]
    doc = {
        "kind": "site",
        "title": name,
        "origin": rec["start"],
        "domain": rec["domain"],
        "pages": rec["summary"]["pages"],
        # Two counts, because they answer different questions and one of
        # them alone is misleading. `words` is the prose the pages carried;
        # on a site that builds itself in the browser that is the furniture
        # and almost nothing else. `records` is what the payloads held, and
        # it is where the content actually is -- the site this was built
        # against reads 770 against 95.
        "words": rec["summary"]["words"],
        "records": rec["summary"].get("records", 0),
        "shells": rec["summary"].get("shells", 0),
        "bytes": rec["summary"]["bytes"],
        "crawled": time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime()),
    }
    (out / "site.json").write_text(
        json.dumps(doc, indent=2, ensure_ascii=False), encoding="utf-8")
    return doc


def stitch(out_dir, slug: str = "") -> dict:
    """The crawled pages as the one `book.md` the rest of the desk reads.

    One page, one chapter, in crawl order -- which is breadth first, so the
    entry page comes first and the pages one click away follow. A site has
    no front or back matter, so every chapter states `role: body` for the
    same reason a course's lectures do: `partition.chapter_role` would
    otherwise read a short page as a title page and drop it out of the
    body.

    The URL is recorded in a comment above each chapter. `prose_words`
    skips a line starting with `<!--`, so provenance costs nothing in any
    count and a later stage can still say which page a passage came from.
    """
    out = Path(out_dir)
    rec = json.loads((out / "pages.json").read_text(encoding="utf-8"))
    name = slug or out.name
    body: list[str] = []
    chapters = 0

    for p in sorted(rec["pages"], key=lambda x: (x["depth"], x["url"])):
        # A page whose content is a payload becomes one chapter per record
        # rather than one chapter of the page's furniture. The alternative
        # was a single chapter holding fourteen subjects, which the
        # partitioner would then have to cut back apart without knowing
        # where the seams are -- and it already knows, because the records
        # arrived as records.
        if p.get("data"):
            made = _record_chapters(out, p, chapters)
            if made["count"]:
                body += made["lines"]
                chapters += made["count"]
                continue

        text = ""
        f = out / p["file"]
        if f.exists():
            text = extract(f.read_text(encoding="utf-8", errors="replace"),
                           p["url"])["text"]
        if not text.strip():
            continue
        chapters += 1
        title = p["title"] or urlparse(p["url"]).path or p["url"]
        body += [
            "# %s" % title,
            "",
            "<!-- ke:chapter %s -->" % json.dumps(
                {"i": chapters, "role": "body", "pages": "", "n_pages": 0,
                 "url": p["url"], "depth": p["depth"],
                 "stem": re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:60]},
                ensure_ascii=False),
            "",
            "<!-- ke:page %s -->" % json.dumps({"url": p["url"]}, ensure_ascii=False),
            "",
            text,
            "",
        ]

    doc = "\n".join(body).rstrip() + "\n"
    words = sum(len(ln.split()) for ln in doc.split("\n")
                if not ln.lstrip().startswith(("<!--", "#")))
    front = [
        "---",
        'book: "%s"' % name,
        'title: "%s"' % (rec.get("domain") or name),
        'kind: "site"',
        'origin: "%s"' % rec["start"],
        "pages: %d" % rec["summary"]["pages"],
        "chapters: %d" % chapters,
        "words: %d" % words,
        "---",
        "",
    ]
    path = out / "book.md"
    path.write_text("\n".join(front) + doc, encoding="utf-8", newline="")
    return {"file": str(path), "chapters": chapters, "words": words,
            "pages": rec["summary"]["pages"]}


def check(start: str) -> dict:
    """What the site says before anything is made for it.

    Answered by the same robots parser the crawl uses, so the desk and the
    crawl cannot disagree about whether a site allows this. A host that
    cannot be reached at all is a different answer from one that says no,
    and the caller needs to tell them apart.
    """
    session = requests.Session()
    session.headers["User-Agent"] = UA
    try:
        rp, asked = robots(session, start)
    except Exception as e:                      # noqa: BLE001
        return {"allowed": None, "delay": 0.0, "why": str(e)[:200]}
    allowed = bool(rp.can_fetch(UA, normalise(start)))
    host, dom = scope_of(start)
    return {"allowed": allowed, "delay": asked, "host": host, "domain": dom,
            "why": "" if allowed else "robots.txt disallows the start URL"}


def main() -> None:
    import argparse

    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("url", nargs="?", help="where to start")
    ap.add_argument("--out", help="the source directory")
    ap.add_argument("--max-pages", type=int, default=MAX_PAGES)
    ap.add_argument("--max-depth", type=int, default=MAX_DEPTH)
    ap.add_argument("--delay", type=float, default=DELAY,
                    help="seconds between requests; raised if robots.txt asks")
    ap.add_argument("--ignore-robots", action="store_true",
                    help="fetch pages robots.txt asks crawlers to skip. They "
                         "are still pages a browser would serve you; this is "
                         "a convention for bots, not an access control.")
    ap.add_argument("--graph", action="store_true",
                    help="print the graph from a crawl already on disk")
    ap.add_argument("--check", metavar="URL",
                    help="ask robots.txt whether this may be crawled, and stop")
    ap.add_argument("--harvest", action="store_true",
                    help="read the data behind each saved page; fetches the "
                         "script files a shell page loads, nothing else")
    ap.add_argument("--reextract", action="store_true",
                    help="re-read the text from the saved HTML; no requests")
    ap.add_argument("--register", nargs="?", const="", metavar="TITLE",
                    help="write site.json so the shelf sees it")
    ap.add_argument("--stitch", action="store_true",
                    help="write book.md from the saved pages")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()

    # Answered before anything else, because it is the one mode with no
    # source directory: the point of asking is to find out whether making
    # one is worth doing.
    if a.check:
        out = check(a.check)
        if a.json:
            print(json.dumps(out, indent=1, ensure_ascii=False))
            return
        print("%s: %s%s"
              % (a.check,
                 "allowed" if out["allowed"] else
                 "not allowed" if out["allowed"] is False else "could not ask",
                 (", asks for %ss between requests" % out["delay"])
                 if out.get("delay") else ""))
        if out.get("why"):
            print("  %s" % out["why"])
        return

    if not a.out:
        ap.error("--out, except with --check")

    if a.register is not None:
        doc = register(a.out, a.register)
        if a.json:
            print(json.dumps(doc, indent=1, ensure_ascii=False))
            return
        print("registered %s: %s, %d pages, %d words"
              % (Path(a.out) / "site.json", doc["title"], doc["pages"], doc["words"]))
        return

    if a.stitch:
        register(a.out)
        out = stitch(a.out)
        if a.json:
            print(json.dumps(out, indent=1, ensure_ascii=False))
            return
        print("%s" % out["file"])
        print("  %d chapters from %d pages, %d words"
              % (out["chapters"], out["pages"], out["words"]))
        return

    if a.harvest:
        out = harvest(a.out, a.delay, quiet=a.json)
        if a.json:
            print(json.dumps(out, indent=1, ensure_ascii=False))
            return
        print()
        print("%d pages, %d of them shells, %d records recovered"
              % (out["pages"], out["shells"], out["records"]))
        return

    if a.reextract:
        out = reextract(a.out)
        if a.json:
            print(json.dumps(out, indent=1, ensure_ascii=False))
            return
        print("%d pages re-read from disk, %d words in all"
              % (out["pages"], out["words"]))
        for c in out["changed"]:
            print("  %s: %d -> %d words" % (c["url"][:60], c["was"], c["now"]))
        return

    if a.graph:
        g = graph(a.out)
        if a.json:
            print(json.dumps(g, indent=1, ensure_ascii=False))
            return
        s = g["summary"]
        print("%s -- %d pages, %d links between them (%d of them menu "
              "links, %d not), %d to pages not crawled"
              % (g["domain"], s["pages"], s["edges"], s["nav_edges"],
                 s["body_edges"], s["dangling"]))
        if s["edges"] and not s["body_edges"]:
            print("  Every link here is on nearly every page: this is a nav")
            print("  bar, not a structure. The graph is complete and says so.")
        print()
        for n in sorted(g["nodes"], key=lambda x: (-x["links_in"], x["id"])):
            print("  %2d in (%d not menu) %2d out  d%d %5dw  %s"
                  % (n["links_in"], n["body_in"], n["links_out"], n["depth"],
                     n["words"], n["title"][:54]))
        return

    if not a.url:
        ap.error("a url, or --graph")

    rec = crawl(a.url, a.out, a.max_pages, a.max_depth, a.delay,
                obey_robots=not a.ignore_robots)
    # Registering and stitching here rather than in a second job: a crawl
    # that stops after writing `pages.json` leaves a folder full of HTML
    # that the shelf cannot see and nothing downstream can read. One job,
    # one finished source.
    harvest(a.out, a.delay, quiet=a.json)
    doc = register(a.out)
    book = stitch(a.out)
    if a.json:
        print(json.dumps(rec["summary"], indent=1, ensure_ascii=False))
        return
    s = rec["summary"]
    print()
    print("registered as %s" % doc["title"])
    print("%s -- %d chapters" % (book["file"], book["chapters"]))
    print("%d pages, %d words, %d hosts, %d links between pages"
          % (s["pages"], s["words"], len(s["hosts"]), s["internal_links"]))
    print("  hosts: %s" % ", ".join(s["hosts"]))
    if s["pending"]:
        print("  %d still queued (page cap or depth reached)" % s["pending"])
    for sk in rec["skipped"][:12]:
        print("  skipped %s -- %s" % (sk["url"][:68], sk["why"]))


if __name__ == "__main__":
    main()
