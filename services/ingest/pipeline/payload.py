"""The data a page was built from, when the page is only a shell.

A crawl saves what the server sent. For a server-rendered site that is the
page. For a site that builds itself in the browser it is the machinery, and
the text extractor faithfully reports the empty state: `rank03.42exam.net`
came back as forty-six words, one of which was "No subjects match your
search." Its fourteen subjects were never in the HTML at all. They are in
`js/data.js`, generated from the site's own sources, and that file holds
more than the rendered page ever shows at once -- nine languages where the
screen shows one, plus a difficulty and a filename per record that the
cards do not display.

That is the argument for preferring the payload over rendering a page in a
browser and reading the DOM. **A DOM is one state.** It is the current
filter, the open tab, the chosen language, and the accordion that happens
to be expanded. The payload is every state, already structured, and it
costs one request instead of a browser.

What this does not help with is content that exists nowhere until a click
asks a server for it. That needs a browser, and it is a different stage;
this one exists because most of what looks like it needs clicking does not.

Three shapes are recognised, which covers most of what generated sites
emit:

  * `<script type="application/ld+json">` -- schema.org, already JSON;
  * `<script id="__NEXT_DATA__">` and friends -- a framework's state blob;
  * `var NAME = [...]` or `window.NAME = {...}`, inline or in a file the
    page loads.

The third is the awkward one, because it is JavaScript rather than JSON:
bare keys, trailing commas, comments, sometimes single quotes. It is
parsed by walking the text rather than by pattern-matching it, for a
reason worth stating -- a regex that quotes bare keys will also "fix" the
inside of a string that happens to contain `word:`, and these payloads are
full of prose.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from urllib.parse import urljoin

# `var SUBJECTS = [`, `window.DATA = {`, `const rows = [`.
ASSIGN = re.compile(
    r"(?:^|[\s;])(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*(?=[\[{])"
    r"|(?:^|[\s;])window\.([A-Za-z_$][\w$]*)\s*=\s*(?=[\[{])",
    re.M,
)
SCRIPT = re.compile(r"<script\b([^>]*)>(.*?)</script\s*>", re.S | re.I)
ATTR = re.compile(r"""([\w:-]+)\s*=\s*["']([^"']*)["']""")
IDENT = re.compile(r"[A-Za-z_$][\w$]*")

# A page whose words are thin against its bytes is mostly machinery. The
# measure is deliberately crude and computed from what a crawl already
# records: on the site this was built against the real page scores about
# twenty-one words per kilobyte and every shell scores under eight.
SHELL_WORDS_PER_KB = 9.0


def is_shell(words: int, nbytes: int) -> bool:
    """Whether a page looks like a container for content it did not carry."""
    if nbytes <= 0:
        return False
    return (words / (nbytes / 1024.0)) < SHELL_WORDS_PER_KB


def to_json(src: str) -> str:
    """A JavaScript object literal rewritten as JSON.

    Walked character by character rather than pattern-matched, because
    every fix this makes -- quoting a bare key, dropping a trailing comma,
    converting a single-quoted string, removing a comment -- is only
    correct *outside* a string, and the strings here are paragraphs of
    prose that contain colons, braces, apostrophes and `//`.
    """
    out: list[str] = []
    i, n = 0, len(src)

    while i < n:
        c = src[i]

        # A double-quoted string passes through whole, escapes and all.
        if c == '"':
            j = i + 1
            out.append(c)
            while j < n:
                if src[j] == "\\" and j + 1 < n:
                    out.append(src[j:j + 2])
                    j += 2
                    continue
                out.append(src[j])
                if src[j] == '"':
                    j += 1
                    break
                j += 1
            i = j
            continue

        # A single-quoted one becomes double-quoted, with its own inner
        # double quotes escaped so the rewrite cannot break the string.
        if c == "'":
            j = i + 1
            buf: list[str] = []
            while j < n:
                if src[j] == "\\" and j + 1 < n:
                    # `\'` is only an escape inside single quotes; in JSON
                    # it is invalid, so it becomes a bare apostrophe.
                    buf.append("'" if src[j + 1] == "'" else src[j:j + 2])
                    j += 2
                    continue
                if src[j] == "'":
                    j += 1
                    break
                buf.append(src[j])
                j += 1
            body = "".join(buf).replace('"', '\\"')
            out.append('"%s"' % body)
            i = j
            continue

        if src.startswith("//", i):
            j = src.find("\n", i)
            i = n if j < 0 else j
            continue
        if src.startswith("/*", i):
            j = src.find("*/", i)
            i = n if j < 0 else j + 2
            continue

        # A bare key: an identifier whose next non-space character is a
        # colon. `true`, `null` and the rest are values, not keys, and are
        # left alone -- which the colon test already decides.
        m = IDENT.match(src, i)
        if m:
            k = m.end()
            while k < n and src[k] in " \t\r\n":
                k += 1
            if k < n and src[k] == ":":
                out.append('"%s"' % m.group(0))
                i = m.end()
                continue
            out.append(m.group(0))
            i = m.end()
            continue

        # A trailing comma before a closing bracket.
        if c == ",":
            k = i + 1
            while k < n and src[k] in " \t\r\n":
                k += 1
            if k < n and src[k] in "}]":
                i += 1
                continue

        out.append(c)
        i += 1

    return "".join(out)


def literal(src: str, start: int) -> str | None:
    """The `[...]` or `{...}` beginning at `start`, brackets balanced.

    Counting brackets has to ignore the ones inside strings, which is the
    same reason `to_json` walks rather than matches: a description
    containing `}` would otherwise end the record early.
    """
    if start >= len(src) or src[start] not in "[{":
        return None
    depth, i, n = 0, start, len(src)
    while i < n:
        c = src[i]
        if c in "\"'":
            q, i = c, i + 1
            while i < n:
                if src[i] == "\\":
                    i += 2
                    continue
                if src[i] == q:
                    break
                i += 1
            i += 1
            continue
        if c in "[{":
            depth += 1
        elif c in "]}":
            depth -= 1
            if depth == 0:
                return src[start:i + 1]
        i += 1
    return None


def parse(text: str) -> list[dict]:
    """Every named object or array literal in a script, as records.

    Returns a list of `{"name": ..., "records": [...]}`. A payload is
    usually one array of things; an object is kept as a single record
    rather than guessed at, since the shape that matters is decided by
    whoever reads it, not here.
    """
    found: list[dict] = []

    # Plain JSON first: a `<script type="application/ld+json">` body, or a
    # framework's state blob, is already the thing.
    stripped = text.strip()
    if stripped.startswith(("{", "[")):
        try:
            got = json.loads(stripped)
            return [{"name": "", "records": got if isinstance(got, list) else [got]}]
        except json.JSONDecodeError:
            pass

    for m in ASSIGN.finditer(text):
        name = m.group(1) or m.group(2) or ""
        body = literal(text, m.end())
        if not body:
            continue
        try:
            got = json.loads(to_json(body))
        except json.JSONDecodeError:
            continue
        if isinstance(got, list):
            rows = [r for r in got if isinstance(r, dict)]
        elif isinstance(got, dict):
            rows = [got]
        else:
            continue
        if rows:
            found.append({"name": name, "records": rows})

    return found


def sources(html: str, url: str) -> dict:
    """Where a page's data might be: inline blocks, and files it loads."""
    inline: list[dict] = []
    external: list[str] = []

    for m in SCRIPT.finditer(html):
        attrs = dict(ATTR.findall(m.group(1) or ""))
        body = m.group(2) or ""
        src = attrs.get("src")
        if src:
            external.append(urljoin(url, src))
            continue
        kind = (attrs.get("type") or "").lower()
        ident = attrs.get("id") or ""
        if "json" in kind or ident in ("__NEXT_DATA__", "__NUXT_DATA__"):
            inline.append({"id": ident or kind, "text": body})
        elif ASSIGN.search(body):
            inline.append({"id": ident or "inline", "text": body})

    return {"inline": inline, "external": external}
