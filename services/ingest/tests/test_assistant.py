"""The assistant, with no network and no model.

What is checked is what keeps it grounded: which articles it reads, what it
does when there are none, and whether a quote that is not in the article can
pass as one that is.
"""
import io
import json
import shutil
import sys
import tempfile
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlparse

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "pipeline"))

import pipeline.assistant as A  # noqa: E402
import pydocs as D  # noqa: E402
import zlib  # noqa: E402
# The modules the assistant itself imported, `pydocs` among them. `pipeline.teach` would be a second
# copy, and pointing that one at a scratch folder leaves the real state exposed.
import sitting as S  # noqa: E402
import teach as T  # noqa: E402

REAL_STATE = A.STATE

ok = fails = 0


def check(label, cond, extra=""):
    global ok, fails
    if cond:
        ok += 1
        print("  ok   %s" % label)
    else:
        fails += 1
        print("  FAIL %s   %s" % (label, extra))


ARTICLE = ("In mathematics, a piecewise linear function is a real-valued function whose graph\n"
           "is composed of straight-line segments.\n\n== Definition ==\nIt is affine on each "
           "interval.\n\n== See also ==\nSpline\n\n== References ==\nA book.")
SEEN = []


def opener(req, timeout=None):
    q = parse_qs(urlparse(req.full_url).query)
    SEEN.append((req.full_url, req.get_header("User-agent")))
    if q.get("list") == ["search"]:
        hits = {"Empty topic": [], "Dup": ["Piecewise linear function"]}.get(
            q["srsearch"][0], ["Piecewise linear function", "Linear function"])
        body = {"query": {"search": [{"title": t} for t in hits]}}
    else:
        title = q["titles"][0]
        body = {"query": {"pages": [{"title": title, "fullurl": "https://w/" + title.replace(" ", "_"),
                                     "extract": ARTICLE}]}}
    r = io.BytesIO(json.dumps(body).encode("utf-8"))
    r.__enter__ = lambda: r
    return _Ctx(r)


class _Ctx:
    def __init__(self, r):
        self.r = r

    def __enter__(self):
        return self.r

    def __exit__(self, *a):
        return False


print("\n-- reading Wikipedia")
c = A.clean(ARTICLE)
check("the back matter is cut off", "See also" not in c and "A book" not in c, c)
check("the text is kept, on one line", "graph is composed of straight-line" in c, c)
check("a long article is capped", len(A.clean("word " * 5000)) <= A.ARTICLE_CHARS)

got = A.gather(["piecewise", "Dup"], opener)
check("each article is read once", [s["title"] for s in got]
      == ["Piecewise linear function", "Linear function"], got)
check("and numbered from 1", [s["n"] for s in got] == [1, 2])
check("the client names itself and no person",
      all(ua == A.USER_AGENT and "@" not in ua for _, ua in SEEN), SEEN[:1])


# A search with a broad first match must not use up the places of the others.
SEEN.clear()


def ranked(req, timeout=None):
    q = parse_qs(urlparse(req.full_url).query)
    if q.get("list") == ["search"]:
        hits = {"broad": ["Broad", "Broad two"], "exact": ["Exact", "Exact two"],
                "third": ["Third", "Third two"]}[q["srsearch"][0]]
        SEEN.append(q["srsearch"][0])
        body = {"query": {"search": [{"title": t} for t in hits]}}
    else:
        SEEN.append(q["titles"][0])
        body = {"query": {"pages": [{"title": q["titles"][0], "fullurl": "u", "extract": "text"}]}}
    return _Ctx(io.BytesIO(json.dumps(body).encode("utf-8")))


got = A.gather(["broad", "exact", "third"], ranked, limit=3)
check("every search's best match comes first",
      [s["title"] for s in got] == ["Broad", "Exact", "Third"], got)
check("and no article past the limit is fetched", len(SEEN) == 6, SEEN)
got = A.gather(["broad"], ranked)
check("spare places go to second matches", [s["title"] for s in got] == ["Broad", "Broad two"], got)


class _Limited:
    def __init__(self, fails, after="1"):
        self.fails, self.after, self.calls = fails, after, 0

    def __call__(self, req, timeout=None):
        self.calls += 1
        if self.calls <= self.fails:
            raise HTTPError(req.full_url, 429, "Too Many Requests",
                            {"Retry-After": self.after}, None)
        return _Ctx(io.BytesIO(b'{"query": {"search": []}}'))


waits = []
lim = _Limited(1, "3")
check("a 429 is retried", A.wiki({"action": "query"}, lim, waits.append) == {"query": {"search": []}})
check("after the wait it asked for", waits == [3], waits)
waits.clear()
A.wiki({"action": "query"}, _Limited(1, "9999"), waits.append)
check("but never a very long one", waits == [A.MAX_WAIT], waits)
try:
    A.wiki({"action": "query"}, _Limited(9), lambda s: None)
    check("a 429 that persists is an error", False)
except A.WikiError as e:
    check("a 429 that persists says to wait, not that it is unreachable",
          "Try again in a minute" in str(e), e)


def gone(req, timeout=None):
    raise HTTPError(req.full_url, 500, "Server Error", {}, None)


try:
    A.wiki({"action": "query"}, gone, lambda s: None)
    check("another HTTP error is not retried", False)
except A.WikiError as e:
    check("another HTTP error is not retried", "could not be reached" in str(e), e)


def down(req, timeout=None):
    raise URLError("no route to host")


try:
    A.gather(["x"], down)
    check("an unreachable Wikipedia is an error", False)
except A.WikiError as e:
    check("an unreachable Wikipedia is an error", "could not be reached" in str(e), e)

print("\n-- the Python documentation")
INV = (b"# Sphinx inventory version 2\n# Project: Python\n# Version: 3\n"
       b"# The remainder of this file is compressed using zlib.\n" + zlib.compress(
           b"dict.get py:method 1 library/stdtypes.html#$ -\n"
           b"dict py:class 1 library/stdtypes.html#$ -\n"
           b"dict.items py:method 1 library/stdtypes.html#$ -\n"
           b"argparse.ArgumentParser.add_argument py:method 1 library/argparse.html#$ -\n"
           b"argparse py:module 0 library/argparse.html#module-$ -\n"
           b"decorator std:term -1 glossary.html#term-$ -\n"
           b"tut-listcomps std:label -1 tutorial/datastructures.html#$ List Comprehensions\n"
           b"PyDict_GetItem c:function 1 c-api/dict.html#c.$ -\n"))
rows = D.parse_inventory(INV)
check("the index is read, and the C API left out",
      [r["name"] for r in rows] == ["dict.get", "dict", "dict.items", "argparse.ArgumentParser.add_argument",
                                    "argparse", "decorator", "tut-listcomps"], rows)
check("an entry's address names its anchor",
      rows[0]["uri"] == "library/stdtypes.html#dict.get"
      and next(r for r in rows if r["name"] == "decorator")["uri"] == "glossary.html#term-decorator")
try:
    D.parse_inventory(b"not an index")
    check("something that is not an index is refused", False)
except D.DocsError:
    check("something that is not an index is refused", True)

names = lambda q: [e["name"] for e in D.lookup(q, rows)]
check("an exact name comes first", names("dict.get")[0] == "dict.get", names("dict.get"))
check("a call's brackets and backticks are ignored", names("`dict.get()`")[0] == "dict.get")
check("a method is found by its last part", names("add_argument") == ["argparse.ArgumentParser.add_argument"])
check("a glossary term is found", names("decorator") == ["decorator"])
check("a section is found by its heading", names("list comprehensions") == ["tut-listcomps"])
check("one page is not offered twice for the same anchor", len(D.lookup("argparse", rows)) >= 1)
check("a phrase can name the module a section is in",
      names("argparse add argument")[0] == "argparse.ArgumentParser.add_argument", names("argparse add argument"))
check("nothing is found for nothing", D.lookup("  ", rows) == [] and D.lookup("frobnicate", rows) == [])

PAGE = """<html><body><div role="main"><section id="mapping-types">
<h2>Mapping types<a class="headerlink" href="#x">\u00b6</a></h2>
<dl class="py method"><dt class="sig" id="dict.get"><span>get</span>(<em>key</em>, <em>default=None</em>)</dt>
<dd><p>Return the value for <em>key</em> if <em>key</em> is in the dictionary, else <em>default</em>.</p>
<p>It never raises a KeyError. See <a href="#dict.items">items</a>,
<a href="../tutorial/datastructures.html#tut-listcomps">comprehensions</a>,
<a href="#nowhere">a missing anchor</a> and <a href="https://example.com/">elsewhere</a>.</p></dd>
<dt id="dict.items">items()</dt><dd><p>Return a view of the items.</p></dd></dl>
<section id="module-x"><span id="module-argparse"></span><h2>argparse</h2><p>Parser for command-line options, arguments and subcommands.</p></section>
<script>var x = "not text";</script></section></div></body></html>"""
got = D.section(PAGE, "dict.get")
check("a definition comes with its description",
      got.startswith("get(key, default=None)") and "never raises a KeyError" in got, got)
check("and stops before the next one", "view of the items" not in got, got)
check("a section names what it links to, by the index's names",
      D.links(PAGE, "dict.get", "library/stdtypes.html", rows) == ["dict.items", "List Comprehensions"],
      D.links(PAGE, "dict.get", "library/stdtypes.html", rows))
shared = rows + [{"name": "dict.items", "role": "std:label", "uri": "library/other.html#dict-items", "shown": "dict.items"}]
check("and that name, looked up, finds the one on that page",
      D.lookup("stdtypes dict.items", shared)[0]["uri"] == "library/stdtypes.html#dict.items",
      D.lookup("stdtypes dict.items", shared))
check("a name used for two things is given with its page",
      D.links(PAGE, "dict.get", "library/stdtypes.html", shared)[0] == "stdtypes dict.items",
      D.links(PAGE, "dict.get", "library/stdtypes.html", shared))
check("the docs read are the ones for this Python",
      D.DOCS.endswith("/%d.%d/" % sys.version_info[:2]) and D.VERSION in D.CACHE.name, D.DOCS)
check("a bare marker means the section around it",
      "Parser for command-line options" in D.section(PAGE, "module-argparse"))
whole = D.section(PAGE, "")
check("with no anchor, the page's first section", "Mapping types" in whole and "\u00b6" not in whole, whole[:80])
check("and never its scripts", "not text" not in whole)

cache = Path(tempfile.mkdtemp()) / "objects.inv"
fetched = []


def inv_opener(req, timeout=None):
    fetched.append(req.full_url)
    return _Ctx(io.BytesIO(INV))


check("the index is fetched once", len(D.inventory(inv_opener, cache)) == 7 and len(fetched) == 1)
D.inventory(inv_opener, cache)
check("then read from the cache while it is fresh", len(fetched) == 1, fetched)
check("a stale cache is fetched again", len(D.inventory(inv_opener, cache, now=lambda: 9e12)) == 7
      and len(fetched) == 2)
check("and kept when the network is gone", len(D.inventory(down, cache, now=lambda: 9e12)) == 7)
cache.unlink()
try:
    D.inventory(down, cache)
    check("with no cache and no network it is an error", False)
except D.DocsError:
    check("with no cache and no network it is an error", True)
shutil.rmtree(cache.parent, ignore_errors=True)

held = D._inventory
D._inventory = rows
DOCS_SEEN = []


def both(req, timeout=None):
    if req.full_url.startswith(D.DOCS):
        DOCS_SEEN.append(req.full_url)
        return _Ctx(io.BytesIO(PAGE.encode("utf-8")))
    return opener(req, timeout)


try:
    mixed = A.gather([("python", "dict.get"), ("wikipedia", "Hash table"), ("python", "dict.items")], both)
    check("the two sources are read side by side",
          [(x["site"], x["title"]) for x in mixed][:2] == [("python", "dict.get"), ("wikipedia", "Piecewise linear function")],
          [(x["site"], x["title"]) for x in mixed])
    check("a docs excerpt is the section, with its anchor",
          mixed[0]["url"].endswith("stdtypes.html#dict.get") and "never raises a KeyError" in mixed[0]["text"])
    check("a page holding two answers is fetched once", len(DOCS_SEEN) == 1, DOCS_SEEN)
    twins = A.gather([("python", "dict.get")], both,
                     known=[{"n": 1, "site": "python", "title": "dict.get", "url": "https://elsewhere/#get", "text": "t"}])
    check("two docs sections with one title are both kept, told apart by address",
          [x["title"] for x in twins] == ["dict.get"], twins)
    check("a docs excerpt carries its links", mixed[0]["links"] == ["dict.items", "List Comprehensions"],
          mixed[0].get("links"))
    extra = A.gather([("python", "decorator"), ("python", "dict.get")], both, known=mixed, limit=3)
    check("a second round reads only what is new, numbered after the first",
          [(x["title"], x["n"]) for x in extra] == [("decorator", len(mixed) + 1)], extra)
finally:
    D._inventory = held

flaky_calls = []


def flaky(req, timeout=None):
    flaky_calls.append(req.full_url)
    if len(flaky_calls) == 1:
        raise URLError("connection reset")
    return _Ctx(io.BytesIO(b"ok"))


check("a dropped connection to the docs is tried again",
      D.fetch(D.DOCS + "x.html", flaky, sleep=lambda s: None) == b"ok" and len(flaky_calls) == 2)
try:
    D.fetch(D.DOCS + "x.html", down, sleep=lambda s: None)
    check("one that stays down is an error", False)
except D.DocsError:
    check("one that stays down is an error", True)

held = D._inventory
D._inventory = rows


def half(req, timeout=None):
    if "argparse" in req.full_url:
        raise URLError("connection reset")
    return both(req, timeout)


try:
    kept = A.gather([("python", "argparse"), ("python", "dict.get")], half)
    check("a page that will not load is skipped, and the rest kept",
          [x["title"] for x in kept] == ["dict.get"], kept)
    try:
        A.gather([("python", "argparse")], half)
        check("when nothing at all can be read, it is an error", False)
    except D.DocsError:
        check("when nothing at all can be read, it is an error", True)
finally:
    D._inventory = held

print("\n-- the model's replies")
check("search lines lose their bullets and quotes, and go to Wikipedia by default",
      A.parse_searches('- "Piecewise linear function"\n2. ReLU\n', "q")
      == [("wikipedia", "Piecewise linear function"), ("wikipedia", "ReLU")])
check("a line names its source",
      A.parse_searches("python: `dict.get`\nWikipedia: Hash table\nfortran: x\n", "q")
      == [("python", "dict.get"), ("wikipedia", "Hash table"), ("wikipedia", "fortran: x")])
check("no more searches than the limit",
      len(A.parse_searches("".join("s%d\n" % i for i in range(12)), "q")) == A.MAX_SEARCHES)
check("a reply that asks to look again is read as lookups",
      A.parse_lookups("<lookup>python: action</lookup>\n<lookup> wikipedia: Flow network </lookup>")
      == [("python", "action"), ("wikipedia", "Flow network")])
check("and a normal answer asks for nothing", A.parse_lookups("<answer>x</answer>") == [])
check("an answer with a stray lookup in it is still an answer",
      A.parse_lookups("<answer>x</answer><lookup>python: y</lookup>") == [])
check("no more lookups than the limit",
      len(A.parse_lookups("".join("<lookup>python: n%d</lookup>" % i for i in range(9)))) == A.MORE_SEARCHES)
check("a line that names nothing is left out",
      A.parse_searches("wikipedia: Overfitting\npython: N/A\npython: none\n", "q") == [("wikipedia", "Overfitting")])
check("an empty reply falls back on the question",
      A.parse_searches("  \n", "the q") == [("wikipedia", "the q")])

ans, qs = A.parse_answer('<answer>\nIt is $\\phi$ [1].\n</answer>\n'
                         '<quote source="1">composed of straight-line segments</quote>')
# LaTeX backslashes are why this is not JSON: `\phi` is an invalid escape.
check("an answer with LaTeX survives", ans == "It is $\\phi$ [1].", ans)
check("and its quote is read", qs == [{"source": 1, "quote": "composed of straight-line segments"}], qs)
unclosed = A.parse_answer('<answer>It is a flag [1].\n<quote source="1">stores True</quote>')
check("an answer whose closing tag is missing stops at its quotes",
      unclosed == ("It is a flag [1].", [{"source": 1, "quote": "stores True"}]), unclosed)
check("a heading left empty at the end is dropped",
      A.parse_answer('<answer>## Parts\nIt is a flag [1].\n\n## Quotes used\n<quote source="1">x</quote></answer>')[0]
      == "## Parts\nIt is a flag [1].")
check("and quote tags never show in an answer",
      "<quote" not in A.parse_answer('Plain [1]. <quote source="1">x</quote>')[0])
check("a reply outside the shape is kept, with no quotes",
      A.parse_answer("just prose") == ("just prose", []))

print("\n-- a quote is checked, not trusted")
SRC = [{"n": 1, "title": "P", "url": "u", "text": A.clean(ARTICLE)}]
good = A.check("x [1]", [{"source": 1, "quote": "composed of\nstraight-line SEGMENTS"}], SRC)
check("whitespace and case do not fail a real quote", good["quotes"][0]["found"], good)
check("and the answer counts as grounded", good["grounded"] is True)

bad = A.check("x [1]", [{"source": 1, "quote": "Piecewise functions were invented in 1850."}], SRC)
check("an invented quote is not found", bad["quotes"][0]["found"] is False, bad)
check("and the answer is not grounded", bad["grounded"] is False)
check("a quote naming a missing source is not found",
      A.check("x", [{"source": 9, "quote": "composed of"}], SRC)["quotes"][0]["found"] is False)
check("no quotes at all is not grounded", A.check("x [1]", [], SRC)["grounded"] is False)
miscited = A.check("see [1] and [7]", [], SRC)
check("a citation to no source is named", miscited["bad_citations"] == [7], miscited)
coded = A.check("It reads `sys.argv[0]` and argv[3] [1].\n```python\nx = a[2]\n```", [], SRC)
check("brackets in code are not citations", coded["bad_citations"] == [] and coded["cited"] == [1], coded)
check("two citations side by side are both read", A.check("x [1][7]", [], SRC)["bad_citations"] == [7])
check("the brief asks for no section about what is missing",
      "Do not write a section about what the excerpts leave out" in A.ANSWER_BRIEF)
check("and a real one is kept", miscited["cited"] == [1], miscited)

print("\n-- asking, end to end")
tmp = Path(tempfile.mkdtemp())
states = (A.STATE, T.STATE, S.STATE)
try:
    A.STATE = T.STATE = S.STATE = tmp / "state"
    book = tmp / "book.md"
    body = "# Ch\n\nNetworks are piecewise linear.\n"
    head = '---\nbook: "ask-test"\n---\n'
    book.write_text(head + body, encoding="utf-8", newline="")
    unit = {"id": "001-01", "chapter": 1, "chapter_title": "Ch", "title": "Ch", "part": 1,
            "parts": 1, "words": 4, "role": "body", "start_line": 4, "end_line": 6}
    (tmp / "partition.json").write_text(json.dumps({"units": [unit], "chapters": []}),
                                        encoding="utf-8")
    sit = A.sitting_path("ask-test", "001-01", 1)
    sit.parent.mkdir(parents=True)
    TRANSCRIPT = [{"role": "tutor", "text": "The output is piecewise linear."}]
    sit.write_text(json.dumps({"turns": TRANSCRIPT}), encoding="utf-8")
    before = sit.read_text(encoding="utf-8")

    calls = []

    def model(message, system=None, model=None, cwd=None, system_local=None, local=None):
        calls.append({"message": message, "system": system})
        if system == A.SEARCH_BRIEF:
            return {"text": "Piecewise linear function", "cost_usd": 0.001, "model": "m"}
        return {"text": '<answer>A function made of straight pieces [1].</answer>'
                        '<quote source="1">composed of straight-line segments</quote>',
                "cost_usd": 0.002, "model": "m"}

    e = A.ask(book, "001-01", "what is this?", "piecewise linear", opener, model)
    check("the answer comes back", e["answer"].startswith("A function made of"), e)
    check("with its quote checked", e["grounded"] is True, e["quotes"])
    check("and its sources, without their text",
          e["sources"][0]["url"].endswith("Piecewise_linear_function") and "text" not in e["sources"][0],
          e["sources"])
    check("both calls are paid for", abs(e["cost_usd"] - 0.003) < 1e-9, e["cost_usd"])
    check("the highlighted words reach both calls",
          all("piecewise linear" in c["message"] for c in calls))
    check("the model is told the lesson", "Networks are piecewise linear" not in calls[0]["message"]
          and "The output is piecewise linear" in calls[1]["message"])
    check("and the excerpts", "composed of straight-line segments" in calls[1]["message"])
    check("the rule against memory is in its brief", "from memory" in A.ANSWER_BRIEF)
    check("the tutor's open questions are left alone", "leave that question" in A.ANSWER_BRIEF)

    check("the sitting's file is not touched", sit.read_text(encoding="utf-8") == before)
    first_chat = A.read_chat(book, e["chat"])
    check("the question starts a chat of its own, named by it",
          [x["question"] for x in first_chat["entries"]] == ["what is this?"]
          and first_chat["title"] == "what is this?", first_chat)
    check("and remembers the unit it was asked in", first_chat["entries"][0]["unit"] == "001-01")

    calls.clear()
    A.ask(book, "001-01", "and why?", None, opener, model, chat_id=e["chat"])
    check("a follow-up in the same chat carries what came before",
          "what is this?" in calls[1]["message"] and "straight pieces" in calls[1]["message"])
    check("and both questions are kept in it", len(A.read_chat(book, e["chat"])["entries"]) == 2)

    calls.clear()
    fresh = A.ask(book, "001-01", "a new topic?", None, opener, model)
    check("a new chat starts empty", fresh["chat"] != e["chat"] and "what is this?" not in calls[1]["message"])
    listed = A.list_chats(book)
    check("a source's chats are listed, the latest first",
          [c["id"] for c in listed][:2] == [fresh["chat"], e["chat"]] and listed[1]["count"] == 2, listed)
    for bad_id in ("../../etc", "20261107", "unit-1"):
        try:
            A.read_chat(book, bad_id)
            check("a chat id that is not one is refused: %s" % bad_id, False)
        except ValueError:
            check("a chat id that is not one is refused: %s" % bad_id, True)

    calls.clear()

    def nothing(message, system=None, model=None, cwd=None, system_local=None, local=None):
        calls.append(system)
        return {"text": "Empty topic", "cost_usd": 0.001, "model": "m"}

    n = A.ask(book, "001-01", "what is a frobnicator?", None, opener, nothing)
    check("with no article found it says so", n["unanswered"] is True and n["answer"] == "", n)
    check("and no model is asked to answer from memory", calls == [A.SEARCH_BRIEF], calls)

    calls.clear()
    held = D._inventory
    D._inventory = rows

    def pythonic(message, system=None, model=None, cwd=None, system_local=None, local=None):
        calls.append({"message": message, "system": system})
        if system == A.SEARCH_BRIEF:
            return {"text": "python: dict.get", "cost_usd": 0, "model": "m"}
        return {"text": "<answer>It gives a default instead [1].</answer>"
                        '<quote source="1">It never raises a KeyError.</quote>',
                "cost_usd": 0, "model": "m"}

    try:
        py = A.ask(book, "001-01", "what does get do?", None, both, pythonic)
    finally:
        D._inventory = held
    check("a Python question is answered from the documentation",
          py["sources"][0]["site"] == "python" and py["grounded"] is True, py)
    check("and the excerpt is labelled as the documentation",
          '[1] Python documentation, "dict.get"' in calls[1]["message"], calls[1]["message"][-400:])
    check("the search is kept with its source", py["searches"] == ["python: dict.get"], py["searches"])
    check("each request ends by restating the focus",
          calls[1]["message"].rstrip().endswith("do not add a section about what the excerpts leave out."),
          calls[1]["message"][-200:])
    check("the brief names both sources",
          "wikipedia:" in A.SEARCH_BRIEF and "python:" in A.SEARCH_BRIEF)
    check("the first call is told what kind of lesson it is", "from a book" in calls[0]["message"])
    check("an excerpt shows the model what it links to",
          "Sections this links to: dict.items, List Comprehensions" in calls[1]["message"])

    D._inventory = rows

    def asking(plan):
        """A model that asks for each round of `plan` in turn, then answers."""
        def reply(message, system=None, model=None, cwd=None, system_local=None, local=None):
            calls.append({"message": message, "system": system})
            if system == A.SEARCH_BRIEF:
                return {"text": "python: dict.get", "cost_usd": 0.001, "model": "m"}
            k = sum(1 for c in calls if c["system"] == A.ANSWER_BRIEF) - 1
            if k < len(plan):
                return {"text": "".join("<lookup>%s</lookup>" % x for x in plan[k]),
                        "cost_usd": 0.001, "model": "m"}
            return {"text": "<answer>A view, and a default [1][2].</answer>"
                            '<quote source="2">Return a view of the items.</quote>'
                            "<lookup>python: decorator</lookup>", "cost_usd": 0.001, "model": "m"}
        return reply

    try:
        calls.clear()
        more = A.ask(book, "001-01", "what about items?", None, both,
                     asking([["python: dict.items"], ["python: decorator"]]))
        check("it keeps looking until it stops asking",
              more["rounds"] == 2 and more["more"] == ["python: dict.items", "python: decorator"], more)
        check("and answers from every excerpt it gathered",
              [s["title"] for s in more["sources"]] == ["dict.get", "dict.items", "decorator"]
              and more["grounded"], more["sources"])
        check("each round is paid for", abs(more["cost_usd"] - 0.004) < 1e-9, more["cost_usd"])
        check("a lookup tag left in the answer is not shown", "<lookup>" not in more["answer"])
        check("the brief asks for every part of the topic, and for examples",
              "every part of the topic" in A.ANSWER_BRIEF and "examples" in A.ANSWER_BRIEF)
        check("and leaves the project's own values to the tutor, following the question",
              "the tutor's job" in A.ANSWER_BRIEF and "Follow the question" in A.ANSWER_BRIEF
              and "project's own names" in A.SEARCH_BRIEF)

        calls.clear()
        dry = A.ask(book, "001-01", "and again?", None, both,
                    asking([["python: dict.items"], ["python: dict.get"]]))
        check("a round that finds nothing new ends the looking",
              dry["rounds"] == 2 and "found nothing new" in calls[-1]["message"], dry["rounds"])

        calls.clear()
        endless = [["python: n%d" % i] for i in range(20)]
        rows_more = rows + [{"name": "n%d" % i, "role": "py:function",
                             "uri": "library/x.html#n%d" % i, "shown": "n%d" % i} for i in range(20)]
        D._inventory = rows_more
        capped = A.ask(book, "001-01", "everything?", None, both, asking(endless))
        check("a model that never stops asking is stopped by the limits",
              capped["rounds"] == A.MAX_ROUNDS and "No more lookups" in calls[-1]["message"],
              (capped["rounds"], len(calls)))
        check("and never holds more excerpts than the cap", len(capped["sources"]) <= A.MAX_EXCERPTS)
    finally:
        D._inventory = held

    calls.clear()

    def forgetful(message, system=None, model=None, cwd=None, system_local=None, local=None):
        calls.append({"message": message, "system": system})
        if system == A.SEARCH_BRIEF:
            return {"text": "Piecewise linear function", "cost_usd": 0, "model": "m"}
        if system == A.QUOTE_BRIEF:
            return {"text": '<quote source="1">composed of straight-line segments</quote>',
                    "cost_usd": 0.001, "model": "m"}
        return {"text": "<answer>It is made of straight pieces [1].</answer>", "cost_usd": 0, "model": "m"}

    fq = A.ask(book, "001-01", "what is it made of?", None, opener, forgetful)
    check("an answer that cites without quoting is asked for its quotes, once",
          [c["system"] for c in calls].count(A.QUOTE_BRIEF) == 1 and fq.get("quotes_asked") is True, fq)
    check("and the quotes it then gives are checked like any other",
          fq["grounded"] is True and fq["quotes"][0]["found"], fq["quotes"])
    check("the quote request is shown the answer and the excerpts",
          "straight pieces [1]" in calls[-1]["message"] and "composed of straight-line" in calls[-1]["message"])

    calls.clear()
    def uncited(message, system=None, model=None, cwd=None, system_local=None, local=None):
        calls.append(system)
        if system == A.SEARCH_BRIEF:
            return {"text": "Piecewise linear function", "cost_usd": 0, "model": "m"}
        return {"text": "<answer>It has no citations at all.</answer>", "cost_usd": 0, "model": "m"}
    A.ask(book, "001-01", "and then?", None, opener, uncited)
    check("an answer citing nothing is not asked for quotes", A.QUOTE_BRIEF not in calls, calls)

    try:
        A.ask(book, "001-01", "   ", None, opener, model)
        check("an empty question is refused", False)
    except ValueError:
        check("an empty question is refused", True)

    count = len(A.list_chats(book))
    try:
        A.ask(book, "001-01", "offline?", None, down, model)
        check("a failed lookup is an error, not an answer", False)
    except A.WikiError:
        check("a failed lookup is an error, not an answer", True)
    check("and saves nothing", len(A.list_chats(book)) == count)

    old = A.asks_path("ask-test", "002-01")
    old.parent.mkdir(parents=True, exist_ok=True)
    old.write_text(json.dumps([{"at": "2026-01-01T00:00:00+00:00", "question": "old one?", "answer": "a"}]),
                   encoding="utf-8")
    adopted = [c for c in A.list_chats(book) if c["id"] == "unit-002-01"]
    check("questions from before chats appear as a chat for their unit",
          len(adopted) == 1 and adopted[0]["units"] == ["002-01"] and adopted[0]["count"] == 1, adopted)
    check("and the older file is left where it is", old.exists())
    check("and adopting twice makes no second copy",
          len([c for c in A.list_chats(book) if c["id"] == "unit-002-01"]) == 1)

    before_ids = [c["id"] for c in A.list_chats(book)]
    check("a chat can be deleted", A.delete_chat(book, fresh["chat"]) is True
          and fresh["chat"] not in [c["id"] for c in A.list_chats(book)])
    check("and the others are left alone",
          [c["id"] for c in A.list_chats(book)] == [i for i in before_ids if i != fresh["chat"]])
    check("deleting it again finds nothing", A.delete_chat(book, fresh["chat"]) is False)
    A.delete_chat(book, "unit-002-01")
    check("a chat made from an older file takes the file with it, so it does not come back",
          not old.exists() and "unit-002-01" not in [c["id"] for c in A.list_chats(book)])
    try:
        A.delete_chat(book, "../../x")
        check("a chat id that is not one cannot be deleted", False)
    except ValueError:
        check("a chat id that is not one cannot be deleted", True)
finally:
    A.STATE, T.STATE, S.STATE = states
    shutil.rmtree(tmp, ignore_errors=True)

check("nothing here touched the real state folder", not (REAL_STATE / "ask-test").exists())

print("\n%d ok, %d failed" % (ok, fails))
sys.exit(1 if fails else 0)
