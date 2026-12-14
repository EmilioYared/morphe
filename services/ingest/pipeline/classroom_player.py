"""Watch and score classrooms: unit@v5's, played in a page, and OpenMAIC's, scored like ours.

  play <run>                          one page per piece of a Sandbox run of unit@v5, written beside the
                                      run (`sandbox/runs/<run>-play/`), each self-contained: the slides,
                                      the script spoken by the browser's voice, the parts revealed and lit
                                      as the narration reaches them, the quizzes answerable.
  openmaic <stage-id> <set> <piece>   an OpenMAIC classroom (its own server, port 3000) said in words, one
                                      turn a scene, and scored by `sandbox_tasks/unit.py` against the
                                      piece's key, as a run of ours is.
"""
from __future__ import annotations

import argparse
import base64
import html
import json
import re
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from common import ROOT, STATE  # noqa: E402

SHELVES = ("Books", "Courses", "Papers")
MEDIA = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif"}


def _figure_uri(src: str) -> str | None:
    for base in [ROOT / "library" / s for s in SHELVES] + [STATE]:
        p = base / src
        if p.is_file() and p.suffix.lower() in MEDIA:
            return "data:%s;base64,%s" % (MEDIA[p.suffix.lower()], base64.b64encode(p.read_bytes()).decode())
    return None


def _inline_figures(scenes: list[dict]) -> list[dict]:
    out = json.loads(json.dumps(scenes))
    for sc in out:
        for p in sc.get("parts") or []:
            if p.get("type") == "figure":
                p["uri"] = _figure_uri(str(p.get("src") or ""))
    return out


PAGE = r"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>__TITLE__</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css">
<script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js"></script>
<style>
:root { --paper: #f6f3ea; --ink: #141414; --card: #ffffff; --hot: #ffd23f; --dim: #6b6b6b; --ok: #16a34a; --bad: #dc2626; --b: 2.5px solid var(--ink); }
* { box-sizing: border-box; }
body { margin: 0; background: var(--paper); color: var(--ink); font: 16px/1.5 "Segoe UI", system-ui, sans-serif; }
.app { display: grid; grid-template-columns: 250px minmax(0, 1fr); min-height: 100vh; }
nav { border-right: var(--b); padding: 16px 12px; overflow: auto; max-height: 100vh; position: sticky; top: 0; }
nav h1 { font-size: 15px; margin: 0 0 4px; } nav p { margin: 0 0 12px; color: var(--dim); font-size: 13px; }
nav ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
nav button { width: 100%; text-align: left; border: 2px solid transparent; background: none; padding: 6px 8px; font: inherit; font-size: 14px; cursor: pointer; display: flex; gap: 8px; }
nav button small { color: var(--dim); min-width: 1.6em; }
nav button[aria-current="true"] { border: var(--b); background: var(--hot); box-shadow: 3px 3px 0 var(--ink); }
nav button:hover { background: #fff; }
main { padding: 18px clamp(12px, 3vw, 36px) 40px; display: grid; gap: 14px; align-content: start; }
.slide { background: var(--card); border: var(--b); box-shadow: 6px 6px 0 var(--ink); aspect-ratio: 16 / 9; padding: 3.2% 4%; display: flex; flex-direction: column; gap: 2.2%; overflow: hidden; container-type: inline-size; }
.slide h2 { margin: 0; font-size: 3.6cqw; line-height: 1.15; }
.parts { flex: 1; display: grid; gap: 2cqw; align-content: start; min-height: 0; }
.parts.cols { grid-template-columns: 1fr 1fr; }
.part { font-size: 2.1cqw; transition: opacity .35s, box-shadow .25s, background .25s; border: 2px solid transparent; padding: .6cqw .9cqw; min-height: 0; }
.part.hidden { opacity: 0; }
.part.lit { background: #fff8d6; border-color: var(--ink); box-shadow: 4px 4px 0 var(--hot); }
.part ul { margin: 0; padding-left: 1.3em; } .part li { margin: .2em 0; }
.part table { border-collapse: collapse; font-size: 1.9cqw; } .part th, .part td { border: 1.5px solid var(--ink); padding: .25em .6em; text-align: center; }
.part th { background: var(--paper); }
.part svg { width: 100%; height: auto; max-height: 26cqw; display: block; }
.part img { max-width: 100%; max-height: 26cqw; display: block; margin: 0 auto; }
.part figcaption { font-size: 1.6cqw; color: var(--dim); text-align: center; }
.part pre { margin: 0; font: 1.7cqw/1.4 Consolas, monospace; background: var(--paper); padding: .6em; border: 1.5px solid var(--ink); overflow: auto; }
.part.math { text-align: center; font-size: 2.5cqw; }
.side-left { grid-column: 1; } .side-right { grid-column: 2; }
.caption { border: var(--b); background: var(--card); padding: 12px 16px; min-height: 76px; font-size: 18px; box-shadow: 4px 4px 0 var(--ink); }
.caption .who { font-size: 12px; color: var(--dim); display: block; margin-bottom: 2px; }
.bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.bar button, .bar select { border: var(--b); background: var(--card); font: 600 14px/1 inherit; padding: 9px 14px; cursor: pointer; box-shadow: 3px 3px 0 var(--ink); }
.bar button:active { transform: translate(2px, 2px); box-shadow: 1px 1px 0 var(--ink); }
.bar button.primary { background: var(--hot); }
.bar .where { margin-left: auto; color: var(--dim); font-size: 14px; }
.quiz { display: grid; gap: 1.6cqw; overflow: auto; }
.q { font-size: 2cqw; } .q p { margin: 0 0 .5em; font-weight: 600; }
.opts { display: grid; gap: .5cqw; }
.opts button { text-align: left; border: 2px solid var(--ink); background: #fff; padding: .5em .8em; font: inherit; font-size: 1.8cqw; cursor: pointer; }
.opts button.right { background: #dcfce7; border-color: var(--ok); } .opts button.wrong { background: #fee2e2; border-color: var(--bad); }
.why { font-size: 1.7cqw; color: var(--dim); margin-top: .4em; }
button:focus-visible, select:focus-visible { outline: 3px solid #2563eb; outline-offset: 2px; }
@media (max-width: 760px) { .app { grid-template-columns: 1fr; } nav { position: static; max-height: 220px; border-right: 0; border-bottom: var(--b); } }
@media (prefers-reduced-motion: reduce) { .part { transition: none; } }
</style></head><body>
<div class="app">
  <nav aria-label="Scenes"><h1>__TITLE__</h1><p>__SUB__</p><ol id="list"></ol></nav>
  <main>
    <section class="slide" id="slide" aria-live="polite"></section>
    <div class="caption" id="caption"><span class="who">Narration</span><span id="said">Press Play to start.</span></div>
    <div class="bar">
      <button type="button" id="prev">&#9664; Back</button>
      <button type="button" class="primary" id="play">Play</button>
      <button type="button" id="next">Next &#9654;</button>
      <select id="rate" aria-label="Speed"><option value="0.9">0.9&times;</option><option value="1" selected>1&times;</option><option value="1.15">1.15&times;</option><option value="1.3">1.3&times;</option><option value="1.5">1.5&times;</option></select>
      <label><input type="checkbox" id="voice" checked> Voice</label>
      <span class="where" id="where"></span>
    </div>
  </main>
</div>
<script>
const SCENES = __SCENES__;
const $ = (id) => document.getElementById(id);
let at = 0, step = 0, playing = false, token = 0;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function rich(s) {
  let out = esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  return out.replace(/\$([^$]+)\$/g, (m, tex) => { try { return katex.renderToString(tex.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"), { throwOnError: false }); } catch { return m; } });
}
function part(p) {
  const el = document.createElement("div");
  el.className = "part" + (p.hidden ? " hidden" : "") + (p.side ? " side-" + p.side : "") + (p.type === "math" ? " math" : "");
  el.dataset.id = p.id;
  if (p.type === "text") el.innerHTML = rich(p.text);
  else if (p.type === "bullets") el.innerHTML = "<ul>" + (p.items || []).map((x) => "<li>" + rich(x) + "</li>").join("") + "</ul>";
  else if (p.type === "math") { try { el.innerHTML = katex.renderToString(p.latex || "", { displayMode: true, throwOnError: false }); } catch { el.textContent = p.latex; } }
  else if (p.type === "table") el.innerHTML = "<table><thead><tr>" + (p.header || []).map((h) => "<th>" + rich(h) + "</th>").join("") + "</tr></thead><tbody>" + (p.rows || []).map((r) => "<tr>" + r.map((c) => "<td>" + rich(c) + "</td>").join("") + "</tr>").join("") + "</tbody></table>";
  else if (p.type === "svg") { el.innerHTML = p.svg || ""; el.querySelectorAll("script").forEach((s) => s.remove()); el.setAttribute("role", "img"); el.setAttribute("aria-label", p.alt || "drawing"); }
  else if (p.type === "figure") el.innerHTML = (p.uri ? '<img alt="' + esc(p.caption) + '" src="' + p.uri + '">' : "<em>(figure not found)</em>") + (p.caption ? "<figcaption>" + rich(p.caption) + "</figcaption>" : "");
  else if (p.type === "code") el.innerHTML = "<pre>" + esc(p.code) + "</pre>";
  return el;
}
function show(k) {
  stop(); at = Math.max(0, Math.min(SCENES.length - 1, k)); step = 0;
  const sc = SCENES[at], slide = $("slide");
  slide.innerHTML = "<h2>" + rich(sc.title) + "</h2>";
  if (sc.kind === "quiz") {
    const box = document.createElement("div"); box.className = "quiz";
    (sc.questions || []).forEach((q, qi) => {
      const d = document.createElement("div"); d.className = "q";
      d.innerHTML = "<p>" + (qi + 1) + ". " + rich(q.q) + "</p>";
      const opts = document.createElement("div"); opts.className = "opts";
      (q.options || []).forEach((o, oi) => {
        const b = document.createElement("button"); b.type = "button"; b.innerHTML = rich(o);
        b.onclick = () => {
          [...opts.children].forEach((c, ci) => { c.disabled = true; if (ci === q.answer) c.classList.add("right"); });
          if (oi !== q.answer) b.classList.add("wrong");
          const w = document.createElement("div"); w.className = "why"; w.innerHTML = (oi === q.answer ? "Right. " : "Not quite. ") + rich(q.why); d.appendChild(w);
        };
        opts.appendChild(b);
      });
      d.appendChild(opts); box.appendChild(d);
    });
    slide.appendChild(box);
  } else {
    const parts = document.createElement("div"); parts.className = "parts" + ((sc.parts || []).some((p) => p.side) ? " cols" : "");
    (sc.parts || []).forEach((p) => parts.appendChild(part(p)));
    slide.appendChild(parts);
  }
  $("said").innerHTML = sc.kind === "quiz" ? rich(sc.intro || "Answer the questions.") : "Press Play.";
  document.querySelectorAll("nav button").forEach((b, i) => b.setAttribute("aria-current", i === at ? "true" : "false"));
  $("where").textContent = "Scene " + (at + 1) + " of " + SCENES.length;
}
function lit(id) { document.querySelectorAll(".part").forEach((e) => e.classList.toggle("lit", e.dataset.id === id)); }
function speak(text, t) {
  return new Promise((done) => {
    const ms = Math.max(1800, text.split(/\s+/).length * 330 / +$("rate").value);
    if (!$("voice").checked || !("speechSynthesis" in window)) { setTimeout(done, ms); return; }
    const u = new SpeechSynthesisUtterance(text.replace(/\$([^$]+)\$/g, "$1")); u.rate = +$("rate").value;
    let ended = false; const fin = () => { if (!ended) { ended = true; done(); } };
    u.onend = fin; u.onerror = fin; speechSynthesis.speak(u);
    setTimeout(fin, ms * 3 + 4000);
  });
}
async function play() {
  const mine = ++token; playing = true; $("play").textContent = "Pause";
  const sc = SCENES[at];
  if (sc.kind === "quiz") { await speak(sc.intro || "", mine); playing = false; $("play").textContent = "Play"; return; }
  const script = sc.script || [];
  while (step < script.length && token === mine) {
    const s = script[step++];
    if (s.do === "reveal") { const e = document.querySelector('.part[data-id="' + s.id + '"]'); if (e) e.classList.remove("hidden"); lit(s.id); }
    else if (s.do === "spotlight") lit(s.id);
    else if (s.do === "say") { $("said").innerHTML = rich(s.text); await speak(s.text, mine); }
  }
  if (token !== mine) return;
  lit(null); playing = false; $("play").textContent = "Play";
  if (at < SCENES.length - 1) { show(at + 1); play(); }
}
function stop() { token++; playing = false; $("play").textContent = "Play"; if ("speechSynthesis" in window) speechSynthesis.cancel(); }
$("play").onclick = () => (playing ? stop() : play());
$("next").onclick = () => show(at + 1);
$("prev").onclick = () => show(at - 1);
document.addEventListener("keydown", (e) => { if (e.target.tagName === "SELECT") return; if (e.key === "ArrowRight") show(at + 1); else if (e.key === "ArrowLeft") show(at - 1); else if (e.key === " ") { e.preventDefault(); playing ? stop() : play(); } });
SCENES.forEach((s, i) => { const li = document.createElement("li"); const b = document.createElement("button"); b.type = "button"; b.innerHTML = "<small>" + (i + 1) + "</small><span>" + (s.kind === "quiz" ? "Quiz: " : "") + rich(s.title) + "</span>"; b.onclick = () => show(i); li.appendChild(b); $("list").appendChild(li); });
window.addEventListener("load", () => show(0));
</script></body></html>"""


def page(title: str, sub: str, scenes: list[dict]) -> str:
    data = json.dumps(_inline_figures(scenes), ensure_ascii=False).replace("</", "<\\/")
    return PAGE.replace("__TITLE__", html.escape(title)).replace("__SUB__", html.escape(sub)).replace("__SCENES__", data)


def play(run_id: str) -> list[Path]:
    from sandbox import RUNS
    path = Path(run_id) if Path(run_id).is_file() else RUNS / ("%s.json" % run_id.removesuffix(".json"))
    run = json.loads(path.read_text(encoding="utf-8"))
    out_dir = path.with_name(path.stem + "-play")
    out_dir.mkdir(exist_ok=True)
    written = []
    for row in run.get("items") or run.get("rows") or []:
        ans = row.get("answer") or {}
        if not ans.get("scenes"):
            continue
        title = row.get("title") or row.get("id") or "Classroom"
        sc = row.get("score") or {}
        sub = "%s: %d scenes, coverage %s" % (row.get("id", ""), len(ans["scenes"]), sc.get("coverage", "?"))
        f = out_dir / ("%s.html" % re.sub(r"[^\w.-]+", "_", str(row.get("id") or title))[:80])
        f.write_text(page(title, sub, ans["scenes"]), encoding="utf-8")
        written.append(f)
    return written


# ---------------------------------------------------------------------------------- OpenMAIC


def _plain_html(s: str) -> str:
    return html.unescape(re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", s or ""))).strip()


def openmaic_turns(stage: dict) -> list[dict]:
    """An OpenMAIC classroom in words, one turn a scene: a slide's text and equations, then its speech; a
    quiz's questions with their answers; an interactive page's visible text."""
    turns = []
    for sc in sorted(stage.get("scenes") or [], key=lambda s: s.get("order", 0)):
        out = ["## %s" % sc.get("title", "")]
        c = sc.get("content") or {}
        if sc.get("type") == "slide":
            for e in (c.get("canvas") or {}).get("elements") or []:
                if e.get("type") == "text":
                    t = _plain_html(e.get("content", ""))
                    if t:
                        out.append(t)
                elif e.get("type") == "latex":
                    out.append("$$%s$$" % e.get("latex", ""))
                elif e.get("type") == "table":
                    out.append(_plain_html(json.dumps(e.get("data") or e.get("cells") or "", ensure_ascii=False)))
                elif e.get("type") in ("chart", "image"):
                    out.append("[%s]" % e.get("type"))
        elif sc.get("type") == "quiz":
            for k, q in enumerate(c.get("questions") or [], 1):
                opts = ["%s) %s" % (o.get("value", ""), _plain_html(o.get("label") or o.get("content") or "")) if isinstance(o, dict) else str(o)
                        for o in q.get("options") or []]
                out.append("Q%d. %s\nOptions: %s\nAnswer: %s. %s" % (k, _plain_html(q.get("question") or q.get("stem") or ""),
                                                                     " | ".join(opts), q.get("answer"), _plain_html(q.get("analysis") or "")))
        else:
            out.append(_plain_html(re.sub(r"<(script|style)[\s\S]*?</\1>", " ", c.get("html") or "")))
        said = " ".join(a.get("text", "") for a in sc.get("actions") or [] if a.get("type") == "speech")
        if said:
            out.append("Narration: " + said)
        turns.append({"sitting": 1, "text": "\n\n".join(out), "title": sc.get("title")})
    return turns


def openmaic_score(stage_id: str, set_name: str, piece: str, base: str = "http://localhost:3000") -> dict:
    from sandbox import SETS
    from sandbox_tasks import unit
    stage = json.load(urllib.request.urlopen("%s/api/stages/%s" % (base, stage_id), timeout=60))
    items = json.loads((SETS / ("%s.json" % set_name)).read_text(encoding="utf-8"))["items"]
    item = next(i for i in items if i["id"] == piece)
    turns = openmaic_turns(stage)
    return {"turns": turns, "score": unit.score(item, {"turns": turns})}


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("play")
    p.add_argument("run")
    o = sub.add_parser("openmaic")
    o.add_argument("stage")
    o.add_argument("set")
    o.add_argument("piece")
    o.add_argument("--save")
    a = ap.parse_args()
    if a.cmd == "play":
        for f in play(a.run):
            print(f)
    else:
        r = openmaic_score(a.stage, a.set, a.piece)
        s = r["score"]
        from sandbox_tasks import unit
        print("OpenMAIC %s: %s" % (a.stage, unit.line({}, None, s)))
        print("judge $%.2f" % (s.get("judge_cost_usd") or 0))
        if a.save:
            Path(a.save).write_text(json.dumps(r, indent=1, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main()
