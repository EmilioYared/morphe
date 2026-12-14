/**
 * What the Clean stage checked, so its page can show the evidence and not only the verdict.
 *
 * `clean.py` reports what it would hide: the blocks over the line. This asks the same module the
 * same question with the line lowered to two copies, so the page can also show what came closest
 * without being hidden, and one page's paragraphs marked. It imports `clean.py` and calls its own
 * `paragraphs`, `find` and `on_pages`, so what is shown is what Clean does; it reads and never writes.
 */
import { spawn } from "node:child_process";
import path from "node:path";

import { fromFiles } from "./memo.ts";
import { findPython, INGEST } from "./pipeline.ts";

export interface CleanCandidate {
  text: string;
  key: string;
  /** Copies of it in the text: what the rule counts. */
  count: number;
  /** The pages (the page index's `n`) its copies sit on, each once. */
  pages: number[];
  hidden: boolean;
  kept: boolean;
}

export interface CleanEvidence {
  pages: number;
  needed: number;
  /** Every paragraph, and those the rule may hide (not maths, code, a heading or the frontmatter). */
  paragraphs: number;
  eligible: number;
  /** Distinct paragraphs that occur at least twice. */
  repeated: number;
  candidates: CleanCandidate[];
}

export interface CleanPagePar {
  line: number;
  text: string;
  /** hidden: a block over the line; repeat: one of the candidates shown, under it. */
  mark: "hidden" | "repeat" | null;
  key: string | null;
}

export interface CleanPage {
  n: number;
  printed: string | null;
  pars: CleanPagePar[];
}

const PROGRAM = String.raw`
import json, sys
from pathlib import Path
sys.path.insert(0, str(Path.cwd() / "pipeline"))
import clean

book = Path(sys.argv[1]); top = int(sys.argv[2]); want = int(sys.argv[3])
text = book.read_text(encoding="utf-8").replace("\r\n", "\n")
pages = clean.page_count(book)
keep = clean.kept(book)
real = clean.find(text, pages, keep)
lines = real["lines"]
pars = clean.paragraphs(lines)
over = {b["key"] for b in real["blocks"]}
clean.FLOOR, clean.SHARE = 2, 0.0
loose = clean.find(text, 0, keep)
idx = book.parent / "page_index.json"
spans = (json.loads(idx.read_text(encoding="utf-8")).get("pages") or []) if idx.exists() else []

def ns(block):
    seen = []
    for i in clean.on_pages(block, book)["on_pages"]:
        n = spans[i].get("n", i + 1)
        if n not in seen:
            seen.append(n)
    return seen

shown = loose["blocks"][:max(top, len(over))]
if want <= 0:
    out = {"pages": pages, "needed": real["needed"], "paragraphs": len(pars),
           "eligible": sum(1 for _, _, ok in pars if ok), "repeated": len(loose["blocks"]),
           "candidates": [{"text": b["text"], "key": b["key"], "count": b["count"], "pages": ns(b),
                           "hidden": b["key"] in over and not b["kept"], "kept": b["kept"]} for b in shown]}
else:
    span = next((s for s in spans if s.get("n") == want), None)
    if span is None:
        raise SystemExit("no page %d in the page index" % want)
    keys = {b["key"] for b in shown}
    got = []
    for a, b, ok in pars:
        if b + 1 < span["line"] or a + 1 > span["end_line"]:
            continue
        k = clean._key("\n".join(lines[a:b + 1])) if ok else None
        mark = "hidden" if k in over and k not in keep else "repeat" if k in keys else None
        got.append({"line": a + 1, "text": "\n".join(lines[a:b + 1])[:1200], "mark": mark, "key": k if mark else None})
    out = {"n": want, "printed": span.get("printed"), "pars": got}
print(json.dumps(out, ensure_ascii=False))
`;

function run<T>(args: string[]): Promise<T> {
  const python = findPython();
  if (!python) return Promise.reject(new Error("No Python found. Create services/ingest/.venv."));
  return new Promise<T>((resolve, reject) => {
    const child = spawn(python, ["-c", PROGRAM, ...args], {
      cwd: INGEST,
      env: { ...process.env, PYTHONIOENCODING: "utf-8" },
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("the check did not answer within 100s"));
    }, 100_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(JSON.parse(out) as T);
      else reject(new Error(err.trim().split("\n").pop() ?? `the check exited ${code}`));
    });
  });
}

function watched(bookMd: string): string[] {
  const dir = path.dirname(bookMd);
  return [
    bookMd,
    path.join(dir, "page_index.json"),
    path.join(dir, "clean.keep.json"),
    path.join(INGEST, "pipeline", "clean.py"),
  ];
}

/** The rule's numbers and the closest candidates, over the line or not. */
export function cleanEvidence(bookMd: string, top = 12): Promise<CleanEvidence> {
  return fromFiles(`clean-evidence\u0000${bookMd}\u0000${top}`, watched(bookMd), () =>
    run<CleanEvidence>([bookMd, String(top), "0"]),
  );
}

/** One page's paragraphs, each marked hidden, a candidate under the line, or neither. */
export function cleanPage(bookMd: string, n: number, top = 12): Promise<CleanPage> {
  return fromFiles(`clean-page\u0000${bookMd}\u0000${top}\u0000${n}`, watched(bookMd), () =>
    run<CleanPage>([bookMd, String(top), String(n)]),
  );
}
