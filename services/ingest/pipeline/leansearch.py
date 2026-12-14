"""LeanSearch (https://leansearch.net), searching Mathlib by meaning.

The word index matches words and the shape index matches the form of statements; LeanSearch
matches what a statement means, from an informal description of each Mathlib declaration. It is
asked the way Mathlib's own client asks it (`LeanSearchClient`, in `.lake/packages`): one POST
with every query, answered with a list of results for each.

Its Mathlib is not necessarily this one, so a caller keeps only names the local index also has.
Unreachable, it answers nothing and says why; a run goes on without it. `KE_LEANSEARCH=off` turns
it off, and `KE_LEANSEARCH_URL` points it elsewhere.
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request

URL = os.environ.get("KE_LEANSEARCH_URL", "https://leansearch.net/search")
AGENT = "knowledge-web-discover"


def enabled() -> bool:
    return os.environ.get("KE_LEANSEARCH", "on").lower() not in ("off", "0", "no")


def search(queries: list[str], per: int = 5, timeout: int = 60) -> tuple[list[dict], str | None]:
    """Each query's best `per` declarations, in query order, each once; and why nothing came back,
    if nothing did."""
    queries = [q.strip() for q in queries if q and q.strip()][:12]
    if not queries:
        return [], None
    if not enabled():
        return [], "LeanSearch is turned off (KE_LEANSEARCH=off)"
    body = json.dumps({"query": queries, "num_results": per}).encode("utf-8")
    req = urllib.request.Request(URL, data=body, method="POST", headers={
        "Content-Type": "application/json", "accept": "application/json", "User-Agent": AGENT})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            data = json.loads(r.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as e:
        return [], "LeanSearch could not be reached: %s" % e
    return rows(data, queries), None


def rows(data, queries: list[str]) -> list[dict]:
    """LeanSearch's answer as rows: name, kind, type, a description, and the query that found it."""
    out, seen = [], set()
    for q, hits in zip(queries, data if isinstance(data, list) else []):
        for h in hits if isinstance(hits, list) else []:
            res = h.get("result", h) if isinstance(h, dict) else {}
            name = res.get("name")
            name = ".".join(name) if isinstance(name, list) else name
            if not name or name in seen:
                continue
            seen.add(name)
            out.append({"name": name, "kind": res.get("kind"), "type": (res.get("type") or "")[:400],
                        "doc": (res.get("informal_description") or res.get("docstring") or "")[:300], "query": q})
    return out
