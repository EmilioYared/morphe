/**
 * The chunker's tests.
 *
 * Every case here is one that actually broke the Rust original after the
 * algorithm already appeared to work. They are the port's real contract;
 * `verify.ts` then checks the whole thing against two real books.
 */
import assert from "node:assert/strict";
import { rmSync, existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

import { BOOKS_DIR, PAPERS_DIR, SOURCE_DIRS, figureInSource } from "../src/lib/library.ts";
import { indexed, parseQuery, prepareIndex, searchSources } from "../src/lib/sourcesearch.ts";
import {
  type Decision,
  neighbours as neighboursOf,
  plan as planDecisions,
  wire as wireFor,
} from "../src/lib/decisions.ts";
import { SCANNED_ELSEWHERE } from "../src/lib/sources.ts";
import { parseRange } from "../src/lib/sendfile.ts";
import { plantTubes, project, trefoilTubes, typeKey } from "../src/lib/enhance.ts";
import { layWiring, pointAt, signalAt } from "../src/lib/wiring.ts";
import { videosOf } from "../src/lib/videomarks.ts";
import { dendrogram } from "../src/lib/dendro.ts";
import { architectureBrief, relevant as relevantStages } from "../src/lib/archbrief.ts";
import { convertProgress } from "../src/lib/convertsteps.ts";
import { fontVars, ROLES } from "../src/lib/fonts.ts";
import { check as checkFigure, SpecError } from "../src/lib/viz/spec.ts";
import { cdf, density, fillTemplate, moments, ppf } from "../src/lib/viz/distributions.ts";
import { dragged, formatValue, layers as formulaLayers, packRow, sentencePieces, snap } from "../src/lib/viz/tangle.ts";
import { FIGURES } from "../src/lib/viz/gallery.ts";
import { pairFor, rotate, simplex, sixteenCell, tesseract } from "../src/lib/polytopes.ts";
import { turnMakers } from "../src/lib/turnmade.ts";
import { budsOf, harnessLine, lineage, lineOf } from "../src/lib/lineage.ts";
import { parseBirths, parseHarnessLog } from "../src/lib/lineage-git.ts";
import { around } from "../src/lib/circuit-shape.ts";
import { readLog as readChangeLog, verdictOf as changeVerdict } from "../src/lib/change.ts";
import { assemble, lessonText, nearest, parseLesson } from "../src/lib/agent-harness.ts";
import { carries as fileCarries, inside as insideRepo } from "../src/lib/repo-view.ts";
import { createRepoFile, hashText, saveRepoFile, touchedBy, writeGuard } from "../src/lib/repo-write.ts";
import { filterRuns, pageOf } from "../src/lib/discovertypes.ts";
import { filterNodes } from "../src/lib/taughttypes.ts";
import { diagramLevels } from "../src/lib/storytypes.ts";
import { bloomSeeds, firstRow, grayScott, lorenz, orbitStart, plant as sourcePlant, plantString, rule30, seedOf } from "../src/lib/generative.ts";
import { previews as cardPreviews, view as cardView } from "../src/lib/cards.ts";
import { allNodes as taughtNodes, arrows as typeArrows, checkOf, formDiagram, settledCounts, taughtBrief } from "../src/lib/taughttypes.ts";
import { OPTIONS as ELK_OPTIONS, routePath } from "../src/lib/elklayout.ts";
import { headingTree, walk as walkHeadings, NUMBERED_BOOK } from "../src/lib/headingtree.ts";
import {
  beneath as formalBeneath,
  categoryView,
  layout as formalLayout,
  modulesView,
  relationOf,
} from "../src/lib/formal.ts";
import { cut as cutLesson } from "../src/lib/lesson.ts";
import { INK, at, hue, interference, paint, ripple, seed, sow, step, waves } from "../src/lib/field.ts";
import { readProgress } from "../src/lib/maprun.ts";
import { renderTurn } from "../src/lib/render.ts";
import { python } from "../src/lib/highlight.ts";
import { cleanSelection, isChatId } from "../src/lib/selection.ts";
import { isModel, MODEL_LABELS, MODELS } from "../src/lib/models.ts";
import { bestStreak, dayBefore, grow, plant, points as taskPoints, streak as dayStreak } from "../src/lib/todaygame.ts";
import { depths } from "../src/lib/depths.ts";
import { place as spectrumPlace } from "../src/lib/spectrum.ts";
import { clamp as clampPanel, parsePlaced } from "../src/lib/movable.ts";
import { PIPELINES, cleared, hasPipeline, pipelineFor, through } from "../src/lib/pipelines.ts";
import {
  columns as graphColumns,
  layout as graphLayout,
  pathThrough,
} from "../src/lib/graphlayout.ts";
import { chapterAtPage } from "../src/lib/pagechapter.ts";
import { byChapter, cutsAt, edges, estimate, readRunLog } from "../src/lib/segmentview.ts";
import {
  ALL_STAGES,
  FLOWS,
  LANES,
  PAGES,
  PARTS,
  STAGES,
  WHERE,
  gateCoverage,
  perSourceDoors,
  routes,
} from "../src/lib/architecture.ts";
import { build as buildManual } from "./manual.ts";
import { REACH, countsOf, ranked, reachOf, verdictOf } from "../src/lib/discovertypes.ts";
import { back, forward, start, stepOf } from "../src/lib/storytypes.ts";

let n = 0;
function test(name: string, fn: () => void) {
  fn();
  n += 1;
  console.log(`  ok   ${name}`);
}

async function atest(name: string, fn: () => Promise<void>) {
  await fn();
  n += 1;
  console.log(`  ok   ${name}`);
}

console.log("\n-- depth in a graph");

test("a chain's depths count along it, a diamond's do not double-count", () => {
  const chain = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const d = depths(chain, [
    { from: "a", to: "b" },
    { from: "b", to: "c" },
  ]);
  assert.deepEqual([d.get("a"), d.get("b"), d.get("c")], [0, 1, 2]);

  const dia = depths([{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }], [
    { from: "a", to: "b" },
    { from: "a", to: "c" },
    { from: "b", to: "d" },
    { from: "c", to: "d" },
  ]);
  assert.deepEqual([dia.get("b"), dia.get("c"), dia.get("d")], [1, 1, 2]);
});

test("a cycle returns rather than hanging", () => {
  // The save refuses one, so this can only arrive from a hand-edited map.
  // A wrong row is a far better outcome than a locked tab.
  const d = depths([{ id: "a" }, { id: "b" }], [
    { from: "a", to: "b" },
    { from: "b", to: "a" },
  ]);
  assert.equal(d.size, 2);
});


/* A tutor turn, rendered. The model writes real markdown -- 68 pieces of
   inline LaTeX and a pipe table across the first ten turns measured -- and
   every feature checked here was in that output. */

const TURN = [
  "## Residual connection",
  "",
  "The unit writes $\mathrm{X} \leftarrow \mathrm{X} + \mathrm{MhSa}[\mathrm{X}]$, with $D = 1024$.",
  "",
  "$$\mathrm{X} \leftarrow \mathrm{LayerNorm}[\mathrm{X}]$$",
  "",
  "| token | column |",
  "|---|---|",
  "| 0 | (0.1, 0.4) |",
  "",
  "- **bold** and `code`",
  "",
  "---",
].join("\n");

const ASSETS = "/api/books/UDL/asset";
const turn = await renderTurn(TURN, ASSETS);

await atest("a turn's inline LaTeX renders", async () => {
  assert.ok((turn.html.match(/class="katex/g) ?? []).length >= 3, turn.html.slice(0, 300));
  assert.equal(turn.mathErrors, 0);
});

await atest("and its display LaTeX is a display", async () => {
  assert.ok(turn.html.includes("katex-display"), "no display math");
});

// GFM is ON for a turn and OFF for the book: the book corpus has 24,000
// lines starting with `|` that are absolute-value bars inside display
// maths, and a turn has none of those and does write pipe tables.
await atest("a pipe table is a table, which is why GFM is on here", async () => {
  assert.ok(turn.html.includes("<table>"), "no table");
  assert.ok(turn.html.includes("<th>token</th>"), turn.html.slice(0, 200));
});

await atest("headings, bold, code and rules survive", async () => {
  for (const tag of ["<h2>", "<strong>", "<code>", "<hr>"]) {
    assert.ok(turn.html.includes(tag), `missing ${tag}`);
  }
});

/* A turn is a model's output and must never reach the page as markup.
   There is no rehypeRaw in this pipeline, and sanitize runs regardless. */
await atest("a turn cannot put HTML into the page", async () => {
  const evil = await renderTurn(
    '<script>alert(1)</script>\n\n<img src=x onerror="alert(1)">\n\n[x](javascript:alert(1))',
    ASSETS,
  );
  assert.ok(!evil.html.includes("<script"), evil.html);
  assert.ok(!evil.html.includes("onerror"), evil.html);
  assert.ok(!evil.html.includes("javascript:"), evil.html);
});

// Broken LaTeX is a finding about the tutor, so it is counted and shown
// rather than thrown: one bad expression must not cost the whole turn.
await atest("broken LaTeX is counted, not thrown", async () => {
  const bad = await renderTurn("Try $\frac{1}{$ here.", ASSETS);
  assert.ok(bad.mathErrors >= 1, `errors ${bad.mathErrors}`);
  assert.ok(bad.html.includes("Try"), bad.html);
});

// Only a paragraph that is entirely one `$$...$$` is fenced. Two of them
// on one line are two inline expressions, not one display block wrapping
// the prose between them.
await atest("inline maths is left inline", async () => {
  const r = await renderTurn("The rule $a = b$ and the shape $$c$$ and $$d$$ here.", ASSETS);
  assert.ok(!r.html.includes("katex-display"), r.html.slice(0, 200));
  assert.equal(r.mathErrors, 0);
});

/* The tutor was told it cannot show a figure for as long as nothing
   rewrote the path it was handed. The lesson gives it a library-relative
   one; the asset route is what serves it. */
await atest("a book figure becomes an asset URL", async () => {
  const r = await renderTurn(
    "![Figure 12.7](<UnderstandingDeepLearning 02 09 26 C/p0226-0250_images/b9ed.jpg>)",
    ASSETS,
  );
  assert.ok(r.html.includes(`src="${ASSETS}?p=`), r.html);
  assert.ok(r.html.includes("p0226-0250_images"), r.html);
  assert.ok(r.html.includes('alt="Figure 12.7"'), r.html);
});

/* The path arrives percent-encoded when the link was angle-bracketed and
   the folder has spaces in it. Encoding it twice names `A%2520B`, which is
   a directory that does not exist. */
await atest("a space in the book's folder survives one encoding", async () => {
  const r = await renderTurn("![f](<UnderstandingDeepLearning 02 09 26 C/a_images/b.jpg>)", ASSETS);
  assert.ok(!r.html.includes("%2520"), r.html);
  assert.ok(r.html.includes("UnderstandingDeepLearning%2002"), r.html);
});

/* Rewriting the link is only half of it -- the route still has to find the
   file. The shelf a source sits on is the thing that varies, and resolving
   every source under `Books` is what served a 404 for all eight figures of
   the first paper while its text rendered beside them. This is the fifth
   place that assumed one shelf, so it is tested rather than noticed. */
await atest("a figure is found on the shelf its own source sits on", async () => {
  const paper = path.join(PAPERS_DIR, "2203.11171v4");
  const got = figureInSource(paper, "2203.11171v4/p0001-0024_images/b157.jpg");
  assert.equal(got, path.join(paper, "p0001-0024_images", "b157.jpg"));
  assert.ok(!got?.includes(path.join("library", "Books")), got ?? "null");

  const book = path.join(BOOKS_DIR, "UnderstandingDeepLearning 02 09 26 C");
  assert.equal(
    figureInSource(book, "UnderstandingDeepLearning 02 09 26 C/p0226-0250_images/b9ed.jpg"),
    path.join(book, "p0226-0250_images", "b9ed.jpg"),
  );
});

/* `p` is a request parameter, so the only thing standing between it and
   the disk is containment. Holding it to the one source rather than to the
   shelf is the tighter rule: a slug cannot reach a neighbour's figures,
   and crossing between shelves is refused for the same reason as leaving
   the library. */
await atest("a figure request cannot leave its own source", async () => {
  const paper = path.join(PAPERS_DIR, "2203.11171v4");
  for (const rel of [
    "../Books/UnderstandingDeepLearning 02 09 26 C/p0226-0250_images/b9ed.jpg",
    "../../../apps/web/package.json",
    "2203.11171v4/../../Books/x/y.jpg",
    "/etc/passwd",
  ]) {
    assert.equal(figureInSource(paper, rel), null, rel);
  }
  // A neighbour on the same shelf is as much another source as one across.
  const udl = path.join(BOOKS_DIR, "UnderstandingDeepLearning 02 09 26 C");
  assert.equal(figureInSource(udl, "AI Engineering/p0001-0025_images/a.jpg"), null);
});

/* An `<img>` pointed anywhere else is the model having invented a URL, and
   the reader's browser would fetch it the moment the turn is displayed.
   There is no reading of that which is the book's figure, so it is dropped
   rather than rewritten. */
await atest("a turn cannot fetch from off the library", async () => {
  for (const src of ["https://example.com/x.jpg", "//example.com/x.jpg", "/etc/x.jpg"]) {
    const r = await renderTurn(`before ![x](${src}) after`, ASSETS);
    assert.ok(!r.html.includes("<img"), `${src} -> ${r.html}`);
    assert.ok(r.html.includes("before"), r.html);
  }
});

/* ------------------------------------------ per-kind pipelines and tracks */

/* The point of these: a kind declares its own gates, and a kind with none
   is not the same as a kind that failed somebody else's. Everything below
   is about keeping those two cases apart. */

test("every kind is declared, and a declared pipeline starts at the intake", () => {
  // Off for now: "site", "custom".
  for (const k of ["book", "playlist", "codebase"] as const) {
    assert.ok(PIPELINES.some((p) => p.kind === k), `${k} is declared`);
    assert.equal(pipelineFor(k).kind, k);
    const gates = pipelineFor(k).gates;
    assert.equal(hasPipeline(k), gates.length > 0, `${k} agrees with itself`);
    if (gates.length) {
      // Whatever a kind's stages are, the first gate is whether there is
      // anything to run them on.
      assert.equal(gates[0], "intake", `${k} starts at the intake`);
      assert.equal(new Set(gates).size, gates.length, `${k} has no repeated gate`);
    }
  }
});

/* ------------------------------------------------- the architecture page */

/* The page is a functional description of three pipelines and holds no
   measurements, so the two ways it can be wrong are both structural: it
   can stop matching the pipelines it claims to describe, and it can
   describe a stage without saying enough to be worth reading. These are
   what stop both. */

test("every gate in a kind's pipeline has a stage in that kind's flow", () => {
  for (const { kind, gate, stage: s } of gateCoverage()) {
    assert.ok(s, `${kind} has gate "${gate}" and no stage explaining it`);
    assert.equal(s.kind, kind, `"${gate}" is drawn in the ${kind} flow`);
  }
});

test("no stage claims a gate its own pipeline does not have", () => {
  for (const s of STAGES) {
    if (!s.gate) continue;
    const gates = pipelineFor(s.kind).gates;
    assert.ok(gates.includes(s.gate), `${s.id} claims gate "${s.gate}", which ${s.kind} has not`);
  }
});

test("each flow runs from its own origin to the knowledge graph", () => {
  // Derived rather than a number typed here. A kind that declares gates
  // has a pipeline, and a pipeline nobody drew is a kind this page does
  // not explain -- which is exactly what happened when papers were added
  // and this read `3`.
  const built = PIPELINES.filter((p) => p.gates.length > 0).map((p) => p.kind);
  assert.deepEqual(FLOWS.map((f) => f.kind).sort(), [...built].sort(),
    "a flow per built kind, and no flow for a kind with no pipeline");
  for (const f of FLOWS) {
    assert.ok(f.stages.length >= 6, `${f.kind} has only ${f.stages.length} stages`);
    assert.deepEqual(
      f.stages.map((s) => s.n),
      f.stages.map((_, i) => i + 1),
      `${f.kind} is numbered 1..n with no gaps`,
    );
    assert.ok(f.stages.every((s) => s.kind === f.kind), `${f.kind} holds only its own stages`);
    // The first stage reads what the reader actually started with; what was taught is kept in
    // the diagram, and the last stage asks what else it is. A flow that stops earlier is a flow
    // that does not reach the thing this system is for.
    assert.equal(f.stages[0].reads, f.from, `${f.kind} starts from what it says it starts from`);
    assert.equal(f.stages.at(-2)!.name, "Diagram", `${f.kind} keeps what was taught in the diagram`);
    assert.equal(f.stages.at(-1)!.name, "Correspondences", `${f.kind} ends in correspondences`);
  }
});

test("the page draws the flows the app runs", () => {
  const names = (kind: string) => FLOWS.find((f) => f.kind === kind)!.stages.map((s) => s.name);
  assert.deepEqual(names("codebase"), ["Resolve", "Survey", "Graph", "Plan", "Segment", "Teach", "Diagram", "Correspondences"]);
  for (const kind of ["book", "playlist"]) {
    assert.deepEqual(names(kind).slice(-5), ["Partition", "Segment", "Teach", "Diagram", "Correspondences"], kind);
  }
  for (const f of FLOWS) {
    assert.ok(!f.to.includes("vault"), `${f.kind} does not claim to end in the retired vault`);
  }
});

test("the three flows are separate, and say where they are the same", () => {
  // No stage object is shared between flows: the whole point of drawing
  // them apart is that each chain is readable on its own.
  const ids = STAGES.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length, "no stage id appears twice");
  for (const f of FLOWS) {
    for (const s of f.stages) {
      assert.ok(s.id.startsWith(`${f.kind}:`), `${s.id} is namespaced by its flow`);
    }
  }

  // Where a stage *is* the same code, it says so, and the claim is
  // symmetric -- if the book's Partition names the repository, the
  // repository's Partition has to name the book back.
  for (const s of STAGES) {
    for (const other of s.sharedWith ?? []) {
      assert.notEqual(other, s.kind, `${s.id} cannot be shared with its own flow`);
      const twin = FLOWS.find((f) => f.kind === other)?.stages.find((x) => x.name === s.name);
      assert.ok(twin, `${s.id} says it is shared with ${other}, which has no ${s.name}`);
      assert.ok(
        (twin.sharedWith ?? []).includes(s.kind),
        `${s.id} names ${other}, but ${twin.id} does not name ${s.kind} back`,
      );
      assert.deepEqual(twin.files, s.files, `${s.id} and ${twin.id} claim to be the same code`);
    }
  }
});

test("a stage says what it does, what it guarantees, and what to change", () => {
  for (const s of STAGES) {
    assert.ok(s.line.trim().length > 0, `${s.id} has no one-liner`);
    assert.ok(s.reads.trim().length > 0 && s.writes.trim().length > 0, `${s.id} hides its io`);
    assert.ok(s.cost.trim().length > 0, `${s.id} does not say what it costs`);
    // Functional, not narrative: a stage that cannot name three things
    // it does and two it guarantees has not been described, it has been
    // mentioned.
    assert.ok(s.steps.length >= 3, `${s.id} lists ${s.steps.length} steps`);
    assert.ok(s.rules.length >= 2, `${s.id} lists ${s.rules.length} rules`);
    assert.ok(s.detail.length >= 1, `${s.id} never says why`);
    // The page's real job: I want to change this -- where do I go?
    assert.ok(s.files.length > 0, `${s.id} names nothing that implements it`);
    assert.ok(WHERE[s.where], `${s.id} runs somewhere unnamed`);
    for (const d of s.doors) {
      assert.equal(
        d.perSource === true,
        d.href.includes("{slug}"),
        `${s.id}: a per-source door is the one with a slug in it`,
      );
    }
  }
});

test("the architecture carries no measurements", () => {
  // The failure this exists to catch, and it has happened: prose written
  // while running one source ends up describing that source. A stage
  // that says "67 videos" is explaining a course instead of explaining
  // transcription, and the numbers rot the moment the shelf changes.
  //
  // Small numbers are how a system describes itself -- four layers,
  // seven rungs, depth one, one call per unit -- so the rule is about
  // quantities of *material*, not about every digit.
  const prose = STAGES.flatMap((s) => [s.line, s.cost, ...s.steps, ...s.rules, ...s.detail])
    .concat(FLOWS.map((f) => f.line));
  const counted = /\b\d{1,3}(,\d{3})+\b|\b\d{2,}\s+(videos?|chapters?|units?|concepts?|lectures?|files?|pages?|notes?|words?|sittings?|sources?)\b/i;
  for (const line of prose) {
    const hit = counted.exec(line);
    assert.equal(hit, null, `a measurement leaked into the architecture: ${JSON.stringify(hit?.[0])} in ${JSON.stringify(line.slice(0, 70))}`);
  }
});

/* ------------------------------------------------------ the code graph */

test("what a thing depends on sits to its left", () => {
  const c = graphColumns(["app", "lib", "core"], [
    { from: "app", to: "lib" },
    { from: "lib", to: "core" },
    { from: "app", to: "core" },
  ]);
  assert.deepEqual([c.get("core"), c.get("lib"), c.get("app")], [0, 1, 2]);
});

test("a cycle still gets a column for everything, and does not hang", () => {
  const c = graphColumns(["a", "b", "c"], [
    { from: "a", to: "b" },
    { from: "b", to: "a" },
    { from: "c", to: "a" },
  ]);
  assert.equal(c.size, 3);
  assert.ok(c.get("c")! > c.get("a")!, "what depends on the cycle is right of it");
});

test("a very long chain does not overflow", () => {
  const ids = Array.from({ length: 20000 }, (_, i) => `n${i}`);
  const edges = ids.slice(1).map((id, i) => ({ from: id, to: ids[i] }));
  assert.equal(graphColumns(ids, edges).get("n19999"), 19999);
});

test("an edge to something not drawn is ignored", () => {
  assert.deepEqual([...graphColumns(["a"], [{ from: "a", to: "gone" }]).entries()], [["a", 0]]);
});

test("every node gets its own place, the same way every time", () => {
  const ids = ["a", "b", "c", "d", "e"];
  const edges = [
    { from: "a", to: "c" },
    { from: "b", to: "d" },
    { from: "a", to: "e" },
  ];
  const one = graphLayout(ids, edges);
  assert.equal(new Set(one.map((p) => `${p.column}:${p.row}`)).size, ids.length);
  assert.deepEqual(one, graphLayout([...ids], [...edges]));
});

test("connected nodes are drawn level, which uncrosses them", () => {
  // b -> x and a -> y would cross if each column stayed alphabetical.
  const placed = new Map(
    graphLayout(["a", "b", "x", "y"], [
      { from: "a", to: "y" },
      { from: "b", to: "x" },
    ]).map((p) => [p.id, p]),
  );
  assert.equal(placed.get("a")!.row, placed.get("y")!.row);
  assert.equal(placed.get("b")!.row, placed.get("x")!.row);
});

test("a function's path runs both ways and stops at its depth", () => {
  const edges = [
    { from: "caller", to: "f" },
    { from: "f", to: "g" },
    { from: "g", to: "h" },
    { from: "h", to: "too-far" },
    { from: "unrelated", to: "other" },
  ];
  const p = pathThrough("f", edges, 2);
  assert.deepEqual([...p.ids].sort(), ["caller", "f", "g", "h"]);
  assert.equal(p.cut, false);
  assert.ok(p.edges.every((e) => e.to !== "too-far" && e.from !== "unrelated"));
});

test("a heavily used function is cut off, and says so", () => {
  const edges = Array.from({ length: 200 }, (_, i) => ({ from: "hub", to: `leaf${i}` }));
  const p = pathThrough("hub", edges, 4, 60);
  assert.equal(p.ids.length, 60);
  assert.equal(p.cut, true);
});

/* --------------------------------------------------------- the reader */

test("a page in a book names the chapter holding it", () => {
  const book = [
    { i: 15, startPage: 221, endPage: 253 },
    { i: 16, startPage: 254, endPage: 282 },
  ];
  assert.equal(chapterAtPage(book, 253, 15), 15);
  assert.equal(chapterAtPage(book, 254, 15), 16, "turning forward across a boundary");
  assert.equal(chapterAtPage(book, 253, 16), 15, "and back");
});

test("two chapters of a book may share a page, and it is still a book", () => {
  const book = [
    { i: 16, startPage: 521, endPage: 533 },
    { i: 17, startPage: 534, endPage: 534 },
    { i: 18, startPage: 534, endPage: 535 },
  ];
  assert.equal(chapterAtPage(book, 40, 18), 18, "a page none holds");
  assert.equal(chapterAtPage(book, 525, 1), 16, "a jump lands in the chapter holding it");
  assert.equal(chapterAtPage(book, 534, 18), 18, "the shared page stays with the current one");
  assert.equal(chapterAtPage(book, 534, 16), 17);
});

test("a page no chapter claims leaves the chapter where it was", () => {
  const book = [{ i: 1, startPage: 5, endPage: 9 }, { i: 2, startPage: 20, endPage: 30 }];
  assert.equal(chapterAtPage(book, 12, 2), 2);
  assert.equal(chapterAtPage(book, Number.MAX_SAFE_INTEGER, 2), 2);
});

test("a course's page numbers say nothing, because each chapter is its own PDF", () => {
  const course = [
    { i: 1, startPage: 1, endPage: 16 },
    { i: 2, startPage: 1, endPage: 74 },
    { i: 3, startPage: 1, endPage: 28 },
  ];
  assert.equal(chapterAtPage(course, 20, 3), 3);
  assert.equal(chapterAtPage(course, 5, 2), 2);
});

/* ------------------------------------------------------- the segments */


test("a model with no measurement gets no estimate", () => {
  assert.ok(Math.abs(estimate("haiku", 10)! - 0.034) < 1e-9);
  assert.equal(estimate("opus", 10), null);
});

test("units keep their order under their chapters", () => {
  const got = byChapter([{ chapter: 4 }, { chapter: 4 }, { chapter: 5 }]);
  assert.deepEqual(got.map((c) => [c.chapter, c.items.length]), [[4, 2], [5, 1]]);
});

test("cuts fall between segments, in proportion to their words", () => {
  assert.deepEqual(cutsAt([25, 25, 50]), [0.25, 0.5]);
  assert.deepEqual(cutsAt([100]), [], "one segment has no cut");
  assert.deepEqual(cutsAt([]), []);
});

test("a segment's edges are words, with anything else named", () => {
  const short = edges("## Heading\n\nA few words.\n\n$$\nx = 1\n$$\n\n![](a.png)");
  assert.equal(short.open, "**Heading** A few words. [equation] [figure]");
  assert.equal(short.close, null);

  const long = edges(`${"first ".repeat(100)}middle ${"last ".repeat(100)}`, 30);
  assert.ok(long.open.startsWith("first"));
  assert.ok(long.open.split(" ").every((w) => w === "first"), "never ends inside a word");
  assert.ok(long.close!.split(" ").every((w) => w === "last"), "never starts inside a word");

  // A stop falling inside inline maths would leave a stray `$` and break the render.
  const maths = edges(`${"word ".repeat(40)}$a + b + c + d + e$ ${"word ".repeat(40)}`, 205);
  const stray = (s: string) => (s.match(/\$/g) ?? []).length % 2;
  assert.equal(stray(maths.open), 0);
  assert.equal(stray(maths.close!), 0);
});

/* ------------------------------------------------- per-kind pipelines */

/* `pipelines.ts` is what makes a kind's track its own rather than a
   book's track applied to everything. These are the properties the rest
   of the desk reads off it. */

test("the built pipelines disagree about exactly one gate", () => {
  // The whole reason the pipeline is per kind -- and the shape of the
  // agreement matters as much as the disagreement. Each kind's second
  // gate is how its medium becomes text: a book is converted from a
  // PDF, a repository is surveyed where it lies, a playlist is
  // transcribed from audio. Everything after that is the same, because
  // by then all three are one stitched markdown file. If the second
  // gates ever collapse into one, a kind is being made to run somebody
  // else's stages; if the others ever diverge, the stitched format has
  // stopped being the thing that unifies them.
  //
  // A site joined them: its second gate is its crawl, which is how that
  // medium becomes text. `paper` is deliberately not in this list -- it
  // shares a book's `convert` because after the stitch it *is* a book.md,
  // and the only thing that differs is how the body is bounded inside the
  // intake.
  // Off for now: "site".
  const built = ["book", "playlist", "codebase"] as const;
  const gates = built.map((k) => pipelineFor(k).gates);
  assert.ok(gates.every((g) => g.length === 7), "all seven gates each");

  const second = gates.map((g) => g[1]);
  assert.deepEqual(second, ["convert", "transcribe", "graph"]);
  assert.equal(new Set(second).size, built.length,
               "no two kinds share a second gate");

  for (const g of gates) {
    assert.equal(g[0], "intake", "every kind enters at the intake");
    // The tail is shared: cut into segments, taught, kept in the diagram, then asked what else it is.
    assert.deepEqual(g.slice(3), ["segment", "tutor", "diagram", "correspond"], "and shares the rest");
  }
});

test("a kind with no pipeline clears nothing, however complete its sources", () => {
  // `custom` used to be the example here and is not one any more: a document has its pipeline
  // (put in, then the shared tail). `site` is the kind with no pipeline now: its crawl is built
  // but switched off.
  assert.equal(hasPipeline("site"), false);
  // Not broken and not hidden: there is simply nothing to clear, and
  // saying so is a different claim from failing a book's intake.
  assert.equal(cleared("site", true, 4), 0);
  assert.equal(hasPipeline("custom"), true, "a document has a pipeline");
  // And the converse, so this test cannot quietly become vacuous if the
  // last unbuilt kind is built.
  assert.equal(hasPipeline("playlist"), true, "a playlist has a pipeline");
});

test("a book clears the intake, then one gate per finished station", () => {
  // `feeds` is the intake -- it has a stitched file -- and `done` is the
  // stations finished after it.
  assert.equal(cleared("book", false, 3), 0, "no stitched file is no entry");
  assert.equal(cleared("book", true, 0), 1, "a stitched file clears the intake alone");
  assert.equal(cleared("book", true, 1), 2);
  assert.equal(cleared("book", true, 3), 4);
  const n = pipelineFor("book").gates.length;
  assert.equal(cleared("book", true, 99), n, "never more gates than exist");
  assert.equal(cleared("book", true, -2), 1, "a negative count is still an entry");
});

test("gate counts fall, never rise", () => {
  // `through` turns per-source clearances into how many stand at each
  // gate. A source that cleared gate 3 cleared gates 0, 1 and 2, so the
  // counts are monotone by construction -- and if they ever are not,
  // the band drawn from them would widen downstream.
  const counts = through(5, [1, 2, 2, 5, 0, 4]);
  assert.equal(counts.length, 5);
  for (let i = 1; i < counts.length; i += 1) {
    assert.ok(counts[i] <= counts[i - 1], `gate ${i} holds more than gate ${i - 1}`);
  }
  assert.deepEqual(counts, [5, 4, 2, 2, 1]);
  assert.deepEqual(through(3, []), [0, 0, 0], "an empty shelf is zeroes, not nothing");
});

/* --------------------------------------------- the architecture as router */

/* The landing page is also the way to every other page, which is a claim
   that rots the moment somebody adds a route. These read the app
   directory and check the declaration against it, so a page that exists
   and is pointed at by nothing fails here rather than becoming quietly
   unreachable. */

test("no page link encodes the slug a second time", () => {
  const root = path.join(import.meta.dirname, "..", "src");
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const at = path.join(dir, e.name);
      if (e.isDirectory()) {
        walk(at);
        continue;
      }
      if (!/\.tsx?$/.test(e.name)) continue;
      // Only hrefs. A fetch to /api/... tolerates either spelling, and
      // rewriting working code to satisfy a test is how tests start
      // costing more than they catch.
      const lines = readFileSync(at, "utf8").split("\n");
      lines.forEach((line, n) => {
        if (/href=\{`\/books\/\$\{encodeURIComponent\(/.test(line)) {
          offenders.push(`${path.relative(root, at)}:${n + 1}`);
        }
      });
    }
  };
  walk(root);
  assert.deepEqual(offenders, [], `the slug is already encoded: ${offenders.join(", ")}`);
});

test("every page in the app is reachable from the architecture", () => {
  const root = path.join(import.meta.dirname, "..", "src", "app");
  const found: string[] = [];
  const walk = (dir: string, at: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      // Route groups and private folders are not path segments, and
      // `api/` is not a page -- nothing on the desk navigates to one.
      if (e.isDirectory()) {
        if (e.name === "api" || e.name.startsWith("_")) continue;
        const seg = e.name.startsWith("(") ? "" : `/${e.name.replace(/^\[(.+)\]$/, "{$1}")}`;
        walk(path.join(dir, e.name), at + seg);
      } else if (e.name === "page.tsx") {
        found.push(at || "/");
      }
    }
  };
  walk(root, "");

  const declared = new Set(routes());
  // Pages a machine opens, not a person: the sandbox's frame, photographed by scripts/frames.mjs.
  const forMachines = new Set(["/sandbox/frame"]);
  const orphans = found.filter((r) => !declared.has(r) && !forMachines.has(r));
  assert.deepEqual(
    orphans,
    [],
    `no door opens onto ${orphans.join(", ")} — add it to PAGES or to a station`,
  );
  // The floor exists so a broken walk reads as a failure rather than as
  // an app with no routes. It was 8 when there were four front doors; the
  // hub replaced three of them, so the real number is the one page plus
  // the six per-source stages. Lowering it is the change, not a workaround:
  // a count that only ever rises would fail every deletion.
  assert.ok(found.length >= 6, `${found.length} pages found, which is too few to be the app`);
});

test("no door opens onto a page that is gone", () => {
  const root = path.join(import.meta.dirname, "..", "src", "app");
  for (const href of routes()) {
    const dir = path.join(root, ...href.split("/").filter(Boolean).map((s) =>
      s.replace(/^\{(.+)\}$/, "[$1]"),
    ));
    assert.ok(
      existsSync(path.join(dir, "page.tsx")),
      `${href} is declared as a door, and there is no page there`,
    );
  }
});

test("a non-station page says what is behind it", () => {
  for (const d of PAGES) {
    assert.ok(d.href.startsWith("/"), `${d.label} needs a route`);
    assert.ok(!d.perSource, `${d.label} is not per source`);
    assert.ok((d.line ?? "").trim().length > 0, `${d.label} does not say what it is`);
  }
  // The hub is in the list because the orphan check needs every route
  // declared, and `/` is the one no station opens. This used to be
  // phrased as "a router that omits itself has a hole where somebody
  // would look" -- true while PAGES drew a menu, which it no longer
  // does: the menu had shrunk to a single link back to the current page.
  assert.ok(PAGES.some((d) => d.href === "/"), "the engine names itself");
  assert.equal(new Set(PAGES.map((d) => d.href)).size, PAGES.length, "no page twice");
});

// ── Finding sources among many (lib/sourcesearch.ts) ─────────────────────────────────────────────
const src = (slug: string, title: string, kind: string, stages: [boolean, boolean, boolean, boolean], last = 0) =>
  indexed({ slug, title, kind, stages, last });
const shelf = prepareIndex([
  src("a", "Intro to homotopy type theory", "book", [true, true, true, false], 3),
  src("b", "Homotopy groups of spheres", "hybrid", [true, false, false, false]),
  src("c", "Deep learning", "book", [true, true, true, true], 9),
  src("d", "Essence of linear algebra", "playlist", [true, true, false, false]),
  src("e", "The homotopy hypothesis", "hybrid", [true, true, true, false], 1),
]);

test("a query is words and filters: a kind on its own or as kind:, a stage as stage:", () => {
  assert.deepEqual(parseQuery("hybrid homotopy"), { words: ["homotopy"], kind: "hybrid", stage: "" });
  assert.deepEqual(parseQuery("kind:book stage:notes deep"), { words: ["deep"], kind: "book", stage: "notes" });
  assert.deepEqual(parseQuery("book hybrid"), { words: ["hybrid"], kind: "book", stage: "" }, "only the first kind filters");
});

test("every word must be in the title, and a word at the start ranks first", () => {
  const r = searchSources(shelf, { q: "homotopy" });
  assert.equal(r.total, 3);
  assert.equal(r.items[0].slug, "b", "the title that starts with the word first");
  assert.deepEqual(searchSources(shelf, { q: "homotopy theory" }).items.map((s) => s.slug), ["a"]);
  assert.equal(searchSources(shelf, { q: "zzz" }).total, 0);
});

test("kind counts are over the matches before the kind filter, so each chip shows what it would give", () => {
  const r = searchSources(shelf, { q: "homotopy", kind: "hybrid" });
  assert.equal(r.total, 2);
  assert.deepEqual(r.kinds, { book: 1, hybrid: 2 });
});

test("stages filter: new is never sat, started is sat, a stage name is reached", () => {
  assert.deepEqual(searchSources(shelf, { stage: "new", sort: "name" }).items.map((s) => s.slug), ["d", "b"]);
  assert.deepEqual(searchSources(shelf, { stage: "started" }).items.map((s) => s.slug), ["c", "a", "e"], "most recently sat first");
  assert.deepEqual(searchSources(shelf, { stage: "notes" }).items.map((s) => s.slug), ["c"]);
});

test("results come a page at a time, never the whole list", () => {
  const all = searchSources(shelf, { sort: "name" }).items.map((s) => s.slug);
  assert.deepEqual(searchSources(shelf, { sort: "name", offset: 2, limit: 2 }).items.map((s) => s.slug), all.slice(2, 4));
  assert.equal(searchSources(shelf, { limit: 10_000 }).items.length, 5);
  assert.ok(searchSources(shelf, { limit: 10_000 }).items.length <= 500, "a page is capped");
});

test("a hundred thousand sources: any search answers in well under a tenth of a second", () => {
  const words = "homotopy type theory deep learning linear algebra quantum geometry topology category".split(" ");
  const many = prepareIndex(
    Array.from({ length: 100_000 }, (_, i) =>
      src(`s${i}`, `${words[i % 11]} ${words[(i * 7) % 11]} ${words[(i * 13) % 11]} ${i}`, ["book", "paper", "playlist"][i % 3], [true, i % 2 === 0, i % 3 === 0, i % 9 === 0], i % 3 === 0 ? i : 0),
    ),
  );
  for (const q of [{}, { q: "homotopy" }, { q: "paper quantum geometry" }, { stage: "notes" as const, sort: "name" as const }, { offset: 50_000 }]) {
    searchSources(many, q);
    const t = performance.now();
    const r = searchSources(many, { ...q, limit: 50 });
    const ms = performance.now() - t;
    assert.ok(ms < 100, `${JSON.stringify(q)} took ${ms.toFixed(1)} ms`);
    assert.ok(JSON.stringify(r).length < 20_000, "a page stays small");
  }
});

test("every per-source door opens the source's room on a channel it has", () => {
  // A stage of a source is a channel of its room, `/books/<slug>?ch=<stage>`; the room is the one page.
  const room = path.join(import.meta.dirname, "..", "src", "app", "books", "[slug]");
  assert.ok(existsSync(path.join(room, "page.tsx")), "the source's room exists");
  const channels = new Set(["convert", "clean", "partition", "graph", "plan", "segments", "tutor", "pages", "diagram", "story", "references", "correspond", "classroom", "notes", "prepare", "overview"]);
  const stops = perSourceDoors();
  assert.ok(stops.length > 0, "some stage opens a source");
  for (const { stage, door } of stops) {
    assert.ok(door.href.startsWith("/books/{slug}"), `${door.label} opens a source's room`);
    const ch = new URL(door.href.replace("{slug}", "x"), "http://x").searchParams.get("ch");
    assert.ok(ch === null || channels.has(ch), `${door.href} names a channel the room does not have`);
    assert.ok(door.label.trim().length > 0, `${door.href} has no label`);
    assert.ok(stage.id.includes(":"), `${door.href} is opened by a real stage`);
  }

  // After the intake the stages are the same code on the same shape of file, so every flow opens
  // the same channels; a repository's way in is its graph and plan, with no conversion or partition.
  const shared = ["/books/{slug}?ch=segments", "/books/{slug}?ch=partition", "/books/{slug}?ch=tutor"];
  for (const f of FLOWS) {
    const mine = new Set(f.stages.flatMap((s) => s.doors.filter((d) => d.perSource).map((d) => d.href)));
    const expected =
      f.kind === "codebase"
        ? ["/books/{slug}?ch=graph", "/books/{slug}?ch=plan", "/books/{slug}?ch=segments", "/books/{slug}?ch=tutor"]
        : shared;
    for (const href of expected) assert.ok(mine.has(href), `${f.kind} does not open ${href}`);
  }
});

/* ------------------------------------------------ the map run's own log */

/* The map button spends money, so the number it reports having spent is a
 * measurement and is tested like one. These lines are the shape
 * `conceptmap.py --all` prints: one per unit, refusals marked. */
const MAP_LOG = [
  "46 unit(s) to map",
  "[ 1/46] 005-01   Introduction to Building AI Applications    11 concepts  $0.0054",
  "[ 2/46] 005-02   Planning AI Applications                     9 concepts  $0.0048",
  "[ 3/46] 005-03   REFUSED  two concepts sit on no layer",
  "[ 4/46] 006-01   Understanding Foundation Models             13 concepts  $0.0061",
  "",
  "3 mapped, 1 refused",
].join("\n");

test("the map log reports how far the run has got", () => {
  const { done, total } = readProgress(MAP_LOG);
  assert.equal(total, 46);
  assert.equal(done, 3);
});

test("a refusal is counted, and not as a success", () => {
  const { done, refused } = readProgress(MAP_LOG);
  assert.equal(refused, 1);
  assert.equal(done, 3, "the refused unit must not count as mapped");
});

test("spend is summed from the lines that carry a price", () => {
  assert.equal(Number(readProgress(MAP_LOG).spent.toFixed(4)), 0.0163);
});

test("an empty log reports nothing rather than zero of zero", () => {
  const empty = readProgress("");
  assert.equal(empty.total, 0);
  assert.equal(empty.done, 0);
  assert.equal(empty.spent, 0);
});


test("the fold's grand total is not counted a second time", () => {
  // `--all` folds when it finishes and prints the total spend. That line is
  // not a unit line and must not be added to the per-unit sum.
  const withFold = MAP_LOG + "\n\n  46 of 46 body units mapped\n  $0.2481 in all";
  assert.equal(readProgress(withFold).done, 3);
  assert.equal(Number(readProgress(withFold).spent.toFixed(4)), 0.0163);
});

/* ---------------------------------------------- the decision graph figure */

/* A codebase's figure is the one drawing in this app that is not of a book,
   and the reason is formal rather than aesthetic: a book unit is an interval
   of text and a decision is a subgraph, so no ordering of a repository makes
   its decisions contiguous. What the picture has to get right is therefore
   the order, and these are the ways an order can be drawn wrongly while
   still looking like a graph. */

const D = (id: string, presupposes: string[] = [], over: Partial<Decision> = {}): Decision => ({
  id,
  title: `${id} title`,
  constraints: [
    { constraint: "a", breaks: "x" },
    { constraint: "b", breaks: "y" },
  ],
  decision: { name: `${id} mechanism`, definition: "d" },
  options: [{ approach: "p", tradeoff: "q" }, { approach: "r", tradeoff: "s" }],
  evidence: { files: ["one.py"], commits: [] },
  presupposes,
  layer: "structure",
  rung: 4,
  ...over,
});

test("construction order comes from the edges, not from the ids", () => {
  // D3 presupposes nothing, so it belongs in the first column however it is
  // numbered. Trusting the id would draw a map whose own dependencies
  // contradict it.
  const f = planDecisions({ decisions: [D("D1", ["D3"]), D("D2", ["D1"]), D("D3")] });
  const at = (id: string) => f.cells.find((c) => c.id === id)!;
  assert.equal(at("D3").depth, 0);
  assert.equal(at("D1").depth, 1);
  assert.equal(at("D2").depth, 2);
  assert.ok(at("D3").x < at("D1").x && at("D1").x < at("D2").x, "left to right");
});

test("decisions with nothing before them share the first column", () => {
  const f = planDecisions({ decisions: [D("D1"), D("D2"), D("D3", ["D1"])] });
  assert.deepEqual(f.columns, [2, 1]);
  const first = f.cells.filter((c) => c.depth === 0);
  assert.equal(new Set(first.map((c) => c.x)).size, 1, "one column, one x");
  assert.notEqual(first[0].y, first[1].y, "and they do not sit on top of each other");
});

/* An edge runs from what must exist to what it allows, which is the opposite
   direction from the way `presupposes` reads. Drawn the other way round the
   figure says the system was built backwards. */
test("an edge leaves what is presupposed and arrives at what needs it", () => {
  const f = planDecisions({ decisions: [D("D1"), D("D2", ["D1"])] });
  assert.equal(f.links.length, 1);
  const [l] = f.links;
  assert.equal(l.from, "D1");
  assert.equal(l.to, "D2");
  assert.ok(l.x1 < l.x2, "it points rightward");
  const d1 = f.cells.find((c) => c.id === "D1")!;
  assert.equal(l.x1, d1.x + d1.w, "leaving the right face");
});

test("every edge leaves and arrives horizontally", () => {
  // A straight line between two centres crosses the cells it passes and
  // reads as touching them.
  const f = planDecisions({ decisions: [D("D1"), D("D2", ["D1"])] });
  const d = wireFor(f.links[0]);
  assert.match(d, /^M [\d.]+ [\d.]+ C /, "a cubic, not a line");
});

/* A presupposed id naming no decision is a gap in the map. Dropping it
   silently makes an incomplete map look complete. */
test("a dangling presupposition is reported, not dropped", () => {
  const f = planDecisions({ decisions: [D("D1", ["D9"])] });
  assert.deepEqual(f.unresolved, ["D9"]);
  assert.equal(f.links.length, 0, "and no edge is invented for it");
});

test("a cycle does not hang the layout", () => {
  // The save refuses one, but a hand-edited file could carry it, and a
  // figure that never returns is worse than a figure that is wrong.
  const f = planDecisions({ decisions: [D("D1", ["D2"]), D("D2", ["D1"])] });
  assert.equal(f.cells.length, 2);
});

test("constraints are carried through as the weight of a decision", () => {
  const forced = D("D1", [], {
    constraints: [
      { constraint: "a", breaks: "x" },
      { constraint: "b", breaks: "y" },
      { constraint: "c", breaks: "z" },
    ],
  });
  const f = planDecisions({ decisions: [forced] });
  assert.equal(f.cells[0].forced, 3);
});

test("an unknown layer is drawn as unknown rather than as a layer", () => {
  const f = planDecisions({ decisions: [D("D1", [], { layer: "invented" })] });
  assert.equal(f.cells[0].layer, "unknown");
});

test("a source with no decision map is an empty figure, not a crash", () => {
  for (const empty of [null, undefined, {}, { decisions: [] }]) {
    const f = planDecisions(empty as never);
    assert.equal(f.cells.length, 0);
    assert.equal(f.width, 0);
  }
});

test("both directions of a decision's neighbours are answerable", () => {
  const map = { decisions: [D("D1"), D("D2", ["D1"]), D("D3", ["D1"])] };
  assert.deepEqual(neighboursOf(map, "D1"), { needs: [], allows: ["D2", "D3"] });
  assert.deepEqual(neighboursOf(map, "D2"), { needs: ["D1"], allows: [] });
});

/* ----------------------------------------------------- the shelf listing */

/* Two lists walked the same directory and nobody noticed: `listBooks` grew
   to cover `library/Papers/`, the skip list in `listSources` did not, and
   every paper was read twice and rendered twice under one React key. The
   console said so; nothing else did. */

test("every shelf listBooks walks is skipped by listSources", () => {
  for (const { kind } of SOURCE_DIRS) {
    assert.ok(
      SCANNED_ELSEWHERE.has(kind),
      `listBooks returns ${kind} sources and listSources scans that shelf too, ` +
        `so each one is listed twice`,
    );
  }
});

test("and a kind nothing else reads is not skipped", () => {
  // The skip set is not "everything": a playlist has a library folder that
  // `scanKind` is the only reader of, and skipping it would lose it.
  //
  // `site` was the second example here and is no longer one. It moved when
  // the crawler landed: `crawl.stitch` writes a `book.md`, so `listBooks`
  // walks `websites/` now and `site` *must* be skipped or every crawled
  // site is listed twice — which is the bug the test above exists to
  // catch. The rule did not change; which kinds it covers did, and it is
  // derived from `SOURCE_DIRS` precisely so that move needed no edit here.
  assert.ok(!SCANNED_ELSEWHERE.has("playlist"), "playlists would vanish from the shelf");
  assert.ok(!SCANNED_ELSEWHERE.has("custom"), "custom drops would vanish from the shelf");
});

/* ------------------------------------------------------- the field */

/* One simulation the whole page samples. Extracted from the component
   so the rules can be checked directly instead of inferred from
   pixels -- a Life bug inside a canvas looks like "the animation is a
   bit odd" and nothing else. */

const OPEN = (n: number) => new Float32Array(n).fill(1);
const SHUT = (n: number) => new Float32Array(n);
/** Index into a field of width w. Named `ix` because `at` is the
 *  field's own time-sampling function, imported above. */
const ix = (w: number, x: number, y: number) => y * w + x;

test("a blinker oscillates, which is Conway and nothing else", () => {
  const w = 5, h = 5;
  const cells = new Uint8Array(w * h);
  for (const y of [1, 2, 3]) cells[ix(w, 2, y)] = 1;

  const one = step(cells, w, h);
  assert.deepEqual(
    [...one].map(Number),
    [...new Uint8Array(w * h).map((_, i) =>
      [ix(w, 1, 2), ix(w, 2, 2), ix(w, 3, 2)].includes(i) ? 1 : 0)],
    "a vertical blinker becomes a horizontal one",
  );
  const two = step(one, w, h);
  assert.deepEqual([...two], [...cells], "and back again: period two");
});

test("a block sits still", () => {
  const w = 5, h = 5;
  const cells = new Uint8Array(w * h);
  for (const [x, y] of [[1, 1], [1, 2], [2, 1], [2, 2]]) cells[ix(w, x, y)] = 1;
  assert.deepEqual([...step(cells, w, h)], [...cells]);
});

// The wave used to gate survival: nothing could live where the field was
// dark. That died when the wave started moving — a travelling crest
// switches permission under every cell twice a cycle, and the whole
// field went extinct. The rules now divide the other way, and these two
// tests are the inverse of the ones they replace.
test("the wave does not gate survival: a block lives in the dark", () => {
  const w = 5, h = 5;
  const cells = new Uint8Array(w * h);
  for (const [x, y] of [[1, 1], [1, 2], [2, 1], [2, 2]]) cells[ix(w, x, y)] = 1;
  assert.deepEqual([...step(cells, w, h)], [...cells], "Conway alone decides");
});

test("birth is the wave's job, survival is Conway's", () => {
  const cells = new Uint8Array(100);
  const next = (() => { let v = 7; return () => ((v = (v * 48271) % 2147483647) % 1000) / 1000; })();
  // A dark field is never sown, however long it runs.
  sow(cells, new Float32Array(100).fill(0.1), next, 1, 10, 10);
  assert.equal(cells.reduce((a, b) => a + b, 0), 0);
  // A crest is, and what it leaves is then Conway's business.
  sow(cells, new Float32Array(100).fill(0.95), next, 1, 10, 10);
  assert.equal(cells.reduce((a, b) => a + b, 0), 100);
});

// A torus sends gliders back around and the field ends up busier than
// the data it was drawn from.
test("the edges do not wrap", () => {
  const w = 5, h = 5;
  const cells = new Uint8Array(w * h);
  // Three in the left column: on a torus the right column would see them.
  for (const y of [0, 1, 2]) cells[ix(w, 0, y)] = 1;
  const out = step(cells, w, h);
  assert.equal(out[ix(w, 4, 1)], 0, "the far column stayed dead");
});

test("no sources is an empty field, not a crash", () => {
  const f = interference([], 8, 8);
  assert.equal(f.length, 64);
  assert.ok([...f].every((v) => v === 0));
});

test("amplitude is normalised, so SOW means the same on every shelf", () => {
  for (const emitters of [
    [{ y: 0.5, weight: 1 }],
    [{ y: 0.2, weight: 1 }, { y: 0.8, weight: 2 }],
    [{ y: 0.1, weight: 0.3 }, { y: 0.5, weight: 9 }],
  ]) {
    const wv = waves(emitters, 40, 20);
    const peak = Math.max(...wv.amp);
    assert.ok(Math.abs(peak - 1) < 1e-6, `amplitude peaks at ${peak}, not 1`);
  }
});

// The instantaneous field is amplitude times a cosine, so a cell only
// reaches its amplitude when its crest arrives. Checking t=0 for a peak
// of exactly 1 was checking that one cell happened to be at its crest at
// the moment the clock started, which is a fact about nothing.
test("the travelling field stays in range, and crests as it passes", () => {
  const wv = waves([{ y: 0.3, weight: 1 }, { y: 0.7, weight: 1.4 }], 40, 20);
  let highest = 0;
  for (let t = 0; t < 7; t += 0.17) {
    const f = at(wv, t);
    for (const v of f) {
      assert.ok(v >= 0 && v <= 1, `${v} is outside 0..1`);
      if (v > highest) highest = v;
    }
  }
  assert.ok(highest > 0.98, `nothing ever crested: highest was ${highest}`);
});

// Reusing the buffer is what keeps a travelling field from allocating
// fourteen thousand floats every frame.
test("a reused buffer gives the same answer as a fresh one", () => {
  const wv = waves([{ y: 0.5, weight: 1 }], 20, 10);
  const buf = new Float32Array(200);
  assert.deepEqual([...at(wv, 1.3, buf)], [...at(wv, 1.3)]);
  assert.equal(at(wv, 2.1, buf), buf, "it wrote into the one it was given");
});

// Conway on its own is a closed system and spends what it starts with.
// The crest is what makes this one open.
test("the crest sows, so the field is fed rather than finite", () => {
  const cells = new Uint8Array(400);
  let s = 1;
  const next = () => ((s = (s * 48271) % 2147483647) % 100000) / 100000;
  sow(cells, new Float32Array(400).fill(0.9), next, 1, 20, 20);
  // Not all 400: a shape is placed *from* its anchor, one of the three
  // does not cover its own anchor cell, and a shape at an edge is
  // clipped. Near-total is the right claim; exactly-total would be
  // asserting that sowing still works one cell at a time.
  const filled = cells.reduce((a, b) => a + b, 0);
  assert.ok(filled > 380, `a crest at rate 1 should nearly fill, got ${filled}`);

  const dark = new Uint8Array(400);
  sow(dark, new Float32Array(400).fill(0.5), next, 1, 20, 20);
  assert.equal(dark.reduce((a, b) => a + b, 0), 0, "a trough sows nothing");
});

// The point of sowing shapes rather than cells: a lone cell has no
// neighbours and Conway kills it on the next generation, so a field fed
// single cells never accumulates anything.
test("what the crest drops survives a generation", () => {
  const w = 24, h = 24;
  const cells = new Uint8Array(w * h);
  let s = 99;
  const next = () => ((s = (s * 48271) % 2147483647) % 100000) / 100000;
  const wave = new Float32Array(w * h).fill(0.9);
  sow(cells, wave, next, 0.08, w, h);
  const sown = cells.reduce((a, b) => a + b, 0);
  assert.ok(sown > 0, "something was sown");
  const after = step(cells, w, h).reduce((a, b) => a + b, 0);
  assert.ok(after > 0, "and some of it was still there a generation later");
});

/** How far apart a pixel's channels are: a grey is near zero, a colour is not. */
const chroma = (out: Uint8ClampedArray, px: number) => {
  const c = [...out.slice(px * 4, px * 4 + 3)];
  return Math.max(...c) - Math.min(...c);
};

test("a window shows its own region and clips at the edge", () => {
  const w = 4, h = 4;
  const wave = OPEN(w * h);
  const cells = new Uint8Array(w * h);
  cells[ix(w, 0, 0)] = 1;

  const out = new Uint8ClampedArray(2 * 2 * 4);
  paint(out, cells, wave, { x: 0, y: 0, w: 2, h: 2 }, w, h);
  assert.ok(chroma(out, 0) > 60, "a live cell has colour");

  // A region hanging off the edge must not show the far side.
  const over = new Uint8ClampedArray(2 * 2 * 4);
  paint(over, cells, wave, { x: w - 1, y: 0, w: 2, h: 2 }, w, h);
  assert.deepEqual([...over.slice(4, 7)], [...INK.ground], "past the edge is ground");
});

test("every sampled pixel is opaque, whatever the region", () => {
  const out = new Uint8ClampedArray(3 * 3 * 4);
  paint(out, new Uint8Array(16), OPEN(16), { x: -1, y: -1, w: 3, h: 3 }, 4, 4);
  for (let i = 3; i < out.length; i += 4) assert.equal(out[i], 255);
});

/* The page is a phase transition and these are its states: continuous
   at the top, quantized through the middle, discrete at the bottom. */

test("a live cell has colour in every phase", () => {
  const cells = new Uint8Array(16);
  cells[5] = 1;
  const wave = new Float32Array(16).fill(0.3);
  for (const phase of ["wave", "dither", "cells"] as const) {
    const out = new Uint8ClampedArray(16 * 4);
    paint(out, cells, wave, { x: 0, y: 0, w: 4, h: 4 }, 4, 4, undefined, phase);
    assert.ok(chroma(out, 5) > 60, phase);
  }
});

test("the medium is gone in the last phase", () => {
  const wave = new Float32Array(16).fill(0.95);
  const out = new Uint8ClampedArray(16 * 4);
  paint(out, new Uint8Array(16), wave, { x: 0, y: 0, w: 4, h: 4 }, 4, 4, undefined, "cells");
  // A bright wave with nothing alive in it renders as ground: at the end
  // of the transition only structure is left.
  for (let i = 0; i < out.length; i += 4) {
    assert.deepEqual([...out.slice(i, i + 3)], [...INK.ground]);
  }
});

// Quantizing is the middle of the transition: the same wave that was a
// smooth ramp becomes a countable yes or no per cell.
test("dithering turns one grey into two", () => {
  const wave = new Float32Array(16).fill(0.5);
  const out = new Uint8ClampedArray(16 * 4);
  paint(out, new Uint8Array(16), wave, { x: 0, y: 0, w: 4, h: 4 }, 4, 4, undefined, "dither");
  const shades = new Set<number>();
  for (let i = 0; i < out.length; i += 4) shades.add(out[i]);
  assert.equal(shades.size, 2, "on or off, nothing between");

  const smooth = new Uint8ClampedArray(16 * 4);
  paint(smooth, new Uint8Array(16), wave, { x: 0, y: 0, w: 4, h: 4 }, 4, 4, undefined, "wave");
  const grey = new Set<number>();
  for (let i = 0; i < smooth.length; i += 4) grey.add(smooth[i]);
  assert.equal(grey.size, 1, "the same wave was one flat grey before");
});

test("a brighter wave dithers denser", () => {
  const count = (v: number) => {
    const out = new Uint8ClampedArray(16 * 4);
    paint(out, new Uint8Array(16), new Float32Array(16).fill(v),
          { x: 0, y: 0, w: 4, h: 4 }, 4, 4, undefined, "dither");
    let on = 0;
    for (let i = 0; i < out.length; i += 4) if (out[i] > INK.ground[0]) on++;
    return on;
  };
  assert.equal(count(0), 0, "a trough is empty");
  assert.ok(count(0.3) < count(0.7), "and brightness is how many are on");
  assert.equal(count(1), 16, "a crest is solid");
});

// The threshold depends on position only. If it depended on neighbours
// the field would shimmer between frames on its own, and it already has
// one source of movement.
test("the dither threshold is fixed per cell, not per frame", () => {
  const wave = new Float32Array(64).fill(0.5);
  const once = new Uint8ClampedArray(64 * 4);
  const twice = new Uint8ClampedArray(64 * 4);
  paint(once, new Uint8Array(64), wave, { x: 0, y: 0, w: 8, h: 8 }, 8, 8, undefined, "dither");
  paint(twice, new Uint8Array(64), wave, { x: 0, y: 0, w: 8, h: 8 }, 8, 8, undefined, "dither");
  assert.deepEqual([...once], [...twice]);
});


// The one rule the whole palette rests on.
test("sowing reports what it planted, so a surge can be earned", () => {
  const wave = new Float32Array(64).fill(1);
  const quiet = sow(new Uint8Array(64), wave, () => 0.99, 0.5, 8, 8);
  assert.equal(quiet, 0, "nothing passes the rate check");
  const busy = sow(new Uint8Array(64), wave, () => 0.01, 0.5, 8, 8);
  assert.ok(busy > 0, "a generation that plants says so");
});


/* --- marking a quote where it sits ------------------------------------
 *
 *  The unit view shows the text a concept was read from, with the sentence
 *  itself marked. The split has to survive the thing that makes this hard:
 *  the prose was rewrapped by a converter, so the sentence in the map and
 *  the sentence on the page differ in whitespace and nothing else.
 */
const PROSE = `The learning rate controls how far
each step moves. Too large
and it overshoots.`;


/* --- a heading whose words are next door ------------------------------
 *
 *  The converter writes "## Slide 2: Course Outline" and then
 *  "## Part 1: Neural Networks Foundations" at the same level, so the slide
 *  marker holds one empty line and the prose belongs to its neighbour. A
 *  concept citing the slide lands on nothing and draws as a hairline.
 */
const S = (words: number, startLine: number, endLine: number) => ({ words, startLine, endLine });


/* --- a lesson's figures ------------------------------------------------
 *
 *  A turn comes back from a model and is split before it is rendered: the
 *  prose goes through the sanitiser and KaTeX, and each ```viz block stays
 *  as JSON for the component that draws it. Splitting first is what keeps
 *  the markdown parser away from the JSON -- it would smart-quote it into
 *  something that no longer parses.
 */
const F = "```";

test("a turn with no figure is one piece of prose", () => {
  const parts = cutLesson("Just prose, with `code` and $x^2$.");
  assert.equal(parts.length, 1);
  assert.equal(parts[0].kind, "prose");
});

test("a figure is lifted out whole, in place", () => {
  const md = `Before.

${F}viz
{"kind":"plot"}
${F}

After.
`;
  const parts = cutLesson(md);
  assert.deepEqual(parts.map((p) => p.kind), ["prose", "viz", "prose"]);
  const viz = parts[1] as { kind: "viz"; spec: string };
  assert.equal(viz.spec.trim(), '{"kind":"plot"}');
  assert.ok((parts[0] as { markdown: string }).markdown.includes("Before"));
  assert.ok((parts[2] as { markdown: string }).markdown.includes("After"));
});

test("another language's fence is prose, not a figure", () => {
  // A lesson about this feature will contain the word in prose and inside
  // other fences. Neither is a figure.
  const md = `${F}python
viz = 1
${F}

The word viz in a sentence.
`;
  const parts = cutLesson(md);
  assert.deepEqual(parts.map((p) => p.kind), ["prose"]);
});

test("several figures keep their order and their prose between them", () => {
  const md = `A

${F}viz
{"n":1}
${F}

B

${F}viz
{"n":2}
${F}

C
`;
  const parts = cutLesson(md);
  assert.deepEqual(parts.map((p) => p.kind),
    ["prose", "viz", "prose", "viz", "prose"]);
  assert.equal((parts[1] as { spec: string }).spec.trim(), '{"n":1}');
  assert.equal((parts[3] as { spec: string }).spec.trim(), '{"n":2}');
});

test("a lesson that is only a figure has no prose part", () => {
  const parts = cutLesson(`${F}viz
{"kind":"net"}
${F}
`);
  assert.deepEqual(parts.map((p) => p.kind), ["viz"]);
});

test("an unclosed fence is left as prose rather than swallowing the rest", () => {
  // Better a visible code block than a figure that eats everything after
  // it and reports a JSON error for the whole lesson.
  const parts = cutLesson(`Text.

${F}viz
{"kind":"plot"

more text
`);
  assert.deepEqual(parts.map((p) => p.kind), ["prose"]);
});

/* --- the band under the hero -------------------------------------------
 *
 *  The band claims to be a second reading of the hero's own wave, drawn as
 *  the lines material would take through it. These check the tracer that
 *  claim rests on.
 */
const sheet = (w: number, h: number, f: (x: number, y: number) => number) => {
  const a = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[y * w + x] = f(x, y);
  return a;
};

/* --- the cut, drawn as a tree -------------------------------------------
 *
 *  The layout is pure so that it can be checked here: it ends up on a
 *  canvas, where a mistake is invisible until somebody looks at it.
 */
const chap = (
  title: string,
  words: number,
  units: number,
  role: "front" | "body" | "back" = "body",
  sections = 0,
) => ({
  title,
  words,
  role,
  units: Array.from({ length: units }, (_, i) => `${title}-${i}`),
  sections: Array.from({ length: sections }, () => ({ title: null })),
});

test("a chapter that stayed whole gets no bar to branch from", () => {
  const { limbs } = dendrogram([chap("One", 1000, 1)], 200, 100);
  // Trunk, riser, stem -- and no horizontal bar at the chapter row, because
  // a span between one pair of points is a dot and drawing it made every
  // chapter look as though it had been cut.
  const bars = limbs.filter((l) => l.depth === 1 && l.y0 === l.y1);
  assert.equal(bars.length, 0, "one unit needs no bar");
  assert.equal(limbs.filter((l) => l.depth === 2).length, 1, "one leaf");
});

test("a chapter that was cut carries a bar and a leaf per unit", () => {
  const { limbs, leaves } = dendrogram([chap("Long", 9000, 3)], 300, 100);
  const bars = limbs.filter((l) => l.depth === 1 && l.y0 === l.y1);
  assert.equal(bars.length, 1, "a cut chapter gets its bar");
  assert.equal(leaves, 3);
  const stems = limbs.filter((l) => l.depth === 2);
  assert.ok(stems.every((l) => l.split), "every leaf of a cut chapter is marked");
  // The bar has to actually span its leaves, or the branches hang off air.
  const xs = stems.map((l) => l.x0);
  assert.ok(bars[0].x0 <= Math.min(...xs) + 0.01 && bars[0].x1 >= Math.max(...xs) - 0.01,
    "the bar reaches its outermost leaves");
});

test("back matter is drawn but does not set the scale", () => {
  // The fault this guards: a 29,000-word bibliography is one unit, eight
  // times the largest body unit in the same book. Scaled against it, every
  // real chapter became a stub and the back matter reached the floor on its
  // own -- a picture of the index rather than of the argument.
  const body = chap("Real", 3800, 1);
  const back = chap("Bibliography", 29349, 1, "back");
  const { limbs } = dendrogram([body, back], 300, 100);
  const stem = (title: string) =>
    limbs.find((l) => l.depth === 2 && l.words > 0 &&
      Math.abs(l.words - (title === "Real" ? 3800 : 29349)) < 1)!;

  const real = stem("Real");
  const bib = stem("Bibliography");
  const len = (l: typeof real) => l.y1 - l.y0;
  assert.ok(len(real) > 0, "the body chapter has a stem");
  // Scaled on the body, the body's own largest unit reaches the floor.
  assert.ok(len(real) >= len(bib) - 0.01,
    `a real chapter is not dwarfed (${len(real).toFixed(1)} against ${len(bib).toFixed(1)})`);
  assert.ok(limbs.some((l) => l.aside), "and the aside is still drawn");
});

test("the trunk spans the chapters it carries and no more", () => {
  const { limbs } = dendrogram([chap("A", 100, 1), chap("B", 100, 1), chap("C", 100, 1)],
                               300, 100);
  const trunk = limbs.find((l) => l.depth === 0)!;
  const risers = limbs.filter((l) => l.depth === 1 && l.x0 === l.x1);
  const xs = risers.map((l) => l.x0);
  assert.ok(Math.abs(trunk.x0 - Math.min(...xs)) < 0.01, "starts at the first branch");
  assert.ok(Math.abs(trunk.x1 - Math.max(...xs)) < 0.01, "ends at the last");
});

test("the reveal runs outward, never backwards", () => {
  const { limbs } = dendrogram([chap("A", 4000, 2), chap("B", 9000, 3)], 300, 100);
  const trunk = limbs.find((l) => l.depth === 0)!;
  assert.equal(trunk.at, 0, "the trunk is there first");
  for (const l of limbs) {
    assert.ok(l.at >= 0 && l.at <= 1, `arrival in range (${l.at})`);
    if (l.depth === 2) {
      // A leaf never arrives before the chapter it hangs from.
      const nearest = limbs
        .filter((r) => r.depth === 1 && r.x0 === r.x1 && Math.abs(r.x0 - l.x0) < 300)
        .reduce((a, r) => (Math.abs(r.x0 - l.x0) < Math.abs(a.x0 - l.x0) ? r : a));
      assert.ok(l.at >= nearest.at, "a leaf follows its chapter");
    }
  }
});

test("an empty or unpartitioned book draws nothing rather than throwing", () => {
  assert.equal(dendrogram([], 300, 100).limbs.length, 0);
  assert.equal(dendrogram([chap("No units", 500, 0)], 300, 100).limbs.length, 0);
  assert.equal(dendrogram([chap("A", 100, 1)], 0, 0).limbs.length, 0);
});

test("a live cell is the one thing in a still field with colour", () => {
  const cells = new Uint8Array(25);
  cells[12] = 1;
  const out = new Uint8ClampedArray(25 * 4);
  paint(out, cells, new Float32Array(25).fill(0.5), { x: 0, y: 0, w: 5, h: 5 }, 5, 5);
  assert.ok(chroma(out, 12) > 60, "the cell");
  for (let px = 0; px < 25; px++) {
    if (px !== 12) assert.ok(chroma(out, px) <= 6, `cell ${px} stays grey`);
  }
});

test("live cells take different colours across the field", () => {
  const w = 40;
  const cells = new Uint8Array(w).fill(1);
  const out = new Uint8ClampedArray(w * 4);
  paint(out, cells, new Float32Array(w), { x: 0, y: 0, w, h: 1 }, w, 1);
  const seen = new Set<string>();
  for (let px = 0; px < w; px += 6) seen.add(out.slice(px * 4, px * 4 + 3).join());
  assert.ok(seen.size >= 5, `saw ${seen.size} colours`);
});

test("the spectrum is a cycle of hard steps, so any position lands on a stop", () => {
  assert.deepEqual(hue(INK, 0), INK.spectrum[0]);
  assert.deepEqual(hue(INK, 1), hue(INK, 0));
  assert.deepEqual(hue(INK, -0.5), hue(INK, 0.5));
  for (let f = 0; f < 1; f += 0.03) assert.ok(INK.spectrum.includes(hue(INK, f)), `at ${f}`);
});

test("a fading ring dissolves through the dither and never mixes colours", () => {
  const n = 16;
  const tint = new Float32Array(n).fill(0.3);
  const out = new Uint8ClampedArray(n * 4);
  paint(out, new Uint8Array(n), new Float32Array(n).fill(1), { x: 0, y: 0, w: 4, h: 4 }, 4, 4, undefined, "dither", tint);
  let coloured = 0;
  let grey = 0;
  for (let px = 0; px < n; px++) {
    const c = [...out.slice(px * 4, px * 4 + 3)];
    if (INK.spectrum.some((s) => s[0] === c[0] && s[1] === c[1] && s[2] === c[2])) coloured += 1;
    else if (c.join() === [...INK.wave].join()) grey += 1;
  }
  assert.ok(coloured > 0 && grey > 0, "some of each");
  assert.equal(coloured + grey, n, "nothing in between");
});

test("a place in a sequence runs the spectrum from first to last", () => {
  assert.equal(spectrumPlace(0, 10), "var(--d-orange)");
  assert.equal(spectrumPlace(9, 10), "var(--d-green)");
  assert.equal(spectrumPlace(0, 1), "var(--d-orange)");
  assert.equal(spectrumPlace(0.999, 1), "var(--d-green)", "a progress of nearly 1");
  assert.equal(spectrumPlace(1, 1), "var(--d-green)", "a progress of 1 does not run off the end");
  assert.equal(spectrumPlace(-1, 5), "var(--d-orange)", "nothing selected");
});

test("only a disturbed pixel takes colour, and only a pixel that is on", () => {
  const n = 16;
  const wave = new Float32Array(n).fill(1);
  wave[3] = 0;
  const tint = new Float32Array(n).fill(0);
  tint[0] = 1;
  tint[3] = 1;
  const out = new Uint8ClampedArray(n * 4);
  paint(out, new Uint8Array(n), wave, { x: 0, y: 0, w: 4, h: 4 }, 4, 4, undefined, "dither", tint);
  assert.ok(chroma(out, 0) > 60, "disturbed and on");
  assert.ok(chroma(out, 1) <= 6, "on and undisturbed stays grey");
  assert.ok(chroma(out, 3) <= 6, "disturbed but off stays ground");
});

test("a stone moves the wave near its ring and leaves the rest alone", () => {
  const w = 40;
  const h = 40;
  const wave = new Float32Array(w * h).fill(0.5);
  const tint = new Float32Array(w * h);
  ripple(wave, [{ x: 20, y: 20, age: 2 }], w, h, tint);
  assert.ok(tint.some((v) => v > 0.1), "the ring is recorded");
  assert.equal(tint[0], 0, "and only near it");
  assert.ok(wave.slice(0).some((v) => v !== 0.5), "the ring changed something");
  assert.equal(wave[0], 0.5, "the far corner is untouched");
  assert.ok(wave.every((v) => v >= 0 && v <= 1), "still a wave");
});

test("a moved panel's header stays below an app's own bar", () => {
  const p = clampPanel({ x: 200, y: 10, w: 400, h: 300 }, 1440, 900, 52);
  assert.equal(p.y, 52, "pushed down to where the bar ends");
  assert.equal(clampPanel({ x: 200, y: 400, w: 400, h: 300 }, 1440, 900, 52).y, 400, "left alone below it");
  assert.equal(clampPanel({ x: 200, y: 10, w: 400, h: 300 }, 1440, 900).y, 10, "no bar, no limit but the window");
});

test("a moved panel can always be grabbed again", () => {
  const off = clampPanel({ x: 5000, y: 5000, w: 400, h: null }, 1000, 800);
  assert.ok(off.x <= 1000 - 100, "not off the right edge");
  assert.ok(off.y <= 800 - 30, "its header is above the bottom edge");
  const above = clampPanel({ x: -5000, y: -500, w: 400, h: null }, 1000, 800);
  assert.ok(above.x + above.w >= 100, "not off the left edge");
  assert.equal(above.y, 0, "its header is never above the top");
});

test("a panel stays a usable size, and fits its content until it is resized", () => {
  const small = clampPanel({ x: 0, y: 0, w: 10, h: 10 }, 1000, 800);
  assert.ok(small.w >= 200 && small.h! >= 100, "too small to use");
  assert.equal(clampPanel({ x: 0, y: 0, w: 5000, h: 5000 }, 1000, 800).w, 1000, "no wider than the window");
  assert.equal(clampPanel({ x: 0, y: 0, w: 400, h: null }, 1000, 800).h, null);
});

test("a stored position is only believed if it is one", () => {
  assert.equal(parsePlaced(null), null);
  assert.equal(parsePlaced("not json"), null);
  assert.equal(parsePlaced("null"), null);
  assert.equal(parsePlaced('{"x":"a","y":1,"w":1}'), null);
  assert.deepEqual(parsePlaced('{"x":1,"y":2,"w":300}'), { x: 1, y: 2, w: 300, h: null });
  assert.deepEqual(parsePlaced('{"x":1,"y":2,"w":300,"h":400}'), { x: 1, y: 2, w: 300, h: 400 });
});

const PY = `@dataclass(frozen=True)
class Zone:
    """A node.  # not a comment

    Says 'quoted' things.
    """
    name: str = "a # b"
    def reaches(self, n: int = 0x1F) -> bool:  # does it?
        return len(self.name) > 2.5e3 and not None
`;
const kinds = (code: string) => python(code).filter((t) => t.kind).map((t) => `${t.kind}:${t.text}`);

test("python colouring never loses a character", () => {
  for (const code of [PY, "", "x", '"""cut mid-docstring', "s = 'unclosed\nnext = 1", "a @ b @c\n"]) {
    assert.equal(python(code).map((t) => t.text).join(""), code, JSON.stringify(code));
  }
});

test("python colouring picks out what a reader looks for", () => {
  const k = kinds(PY);
  for (const want of ["dec:@dataclass", "kw:class", "cls:Zone", "kw:def", "fn:reaches", "self:self",
    "bi:len", "bi:str", "bi:int", "num:0x1F", "num:2.5e3", "const:True", "const:None", "kw:not",
    "kw:return", "com:# does it?", 'str:"a # b"']) {
    assert.ok(k.includes(want), `${want} in ${k.join(" ")}`);
  }
});

test("a hash inside a string is not a comment, and a docstring is one string", () => {
  const k = kinds(PY);
  assert.ok(!k.some((x) => x.startsWith("com:# not a comment")), "inside a docstring");
  assert.ok(k.some((x) => x.startsWith('str:"""A node.') && x.endsWith('"""')), "the docstring whole");
  assert.deepEqual(kinds('"""cut mid-docstring'), ['str:"""cut mid-docstring']);
  assert.ok(!kinds("a @ b").some((x) => x.startsWith("dec")), "matrix multiply is not a decorator");
});

test("a python fence comes out coloured, and the text inside it is still escaped", async () => {
  const r = await renderTurn("```python\ndef f(x):\n    return '<b>'\n```\n\n```js\nconst a = 1;\n```", ASSETS);
  assert.ok(r.html.includes('<span class="tk-kw">def</span>'), r.html);
  assert.ok(r.html.includes('<span class="tk-fn">f</span>'), r.html);
  assert.ok(r.html.includes("&#x3C;b>") || r.html.includes("&lt;b&gt;"), "markup in code stays text");
  assert.ok(!r.html.includes("<b>"), "no tag was made from the code");
  assert.ok(r.html.includes("const a = 1;"), "another language is left alone");
});

const dayOf = (date: string, done: number) => ({ date, done, total: done, points: done });

test("a streak counts days in a row with something done, and today only once it has", () => {
  const days = new Map([dayOf("2026-11-03", 1), dayOf("2026-11-04", 2), dayOf("2026-11-05", 1)].map((d) => [d.date, d]));
  assert.equal(dayStreak(days, "2026-11-06"), 3, "an empty today does not break it yet");
  days.set("2026-11-06", dayOf("2026-11-06", 1));
  assert.equal(dayStreak(days, "2026-11-06"), 4);
  assert.equal(dayStreak(days, "2026-11-08"), 0, "a missed day does");
  assert.equal(dayBefore("2026-03-01"), "2026-02-28");
  assert.equal(dayBefore("2026-01-01"), "2025-12-31");
});

test("the best streak is the longest run, across month ends", () => {
  const days = ["2026-10-30", "2026-10-31", "2026-11-01", "2026-11-03"].map((d) => dayOf(d, 1));
  assert.equal(bestStreak(days), 3);
  assert.equal(bestStreak([]), 0);
});

test("a finished task is worth its size, and plants its pattern", () => {
  const tasks = [
    { id: "a", text: "small", size: 1 as const, done: true },
    { id: "b", text: "big", size: 3 as const, done: true },
    { id: "c", text: "open", size: 2 as const, done: false },
  ];
  assert.equal(taskPoints(tasks), 4);
  const cells = plant(tasks, 32, 16);
  assert.equal(cells.reduce((n, c) => n + c, 0), 9, "a block and a glider, and nothing for the open task");
  assert.deepEqual(plant(tasks, 32, 16), cells, "the same day plants the same field");
});

test("the field wraps, so a glider keeps travelling", () => {
  const glider = plant([{ id: "g", text: "g", size: 3, done: true }], 12, 12);
  const later = grow(glider, 12, 12, 48);
  assert.equal(later.reduce((n, c) => n + c, 0), 5, "still a glider after crossing the edge");
});

test("highlighted code keeps its lines and indentation", () => {
  const code = "        parser = argparse.ArgumentParser(\n            prog=\"fly_in\",\n        )\n\n\n\n        return parser\r\n";
  assert.equal(
    cleanSelection(code),
    'parser = argparse.ArgumentParser(\n    prog="fly_in",\n)\n\nreturn parser',
  );
  assert.equal(cleanSelection("  a few  words  "), "a few  words", "prose is only trimmed");
  assert.equal(cleanSelection("x".repeat(5000)).length, 2000, "and kept under the server's limit");
});

test("only a chat id can name a chat", () => {
  assert.ok(isChatId("20261107-164724-1552") && isChatId("unit-001-01"));
  for (const bad of ["../x", "20261107", "unit-1", "20261107-164724-155g", ""]) {
    assert.equal(isChatId(bad), false, bad);
  }
});

test("a model is Claude's or the one on this machine, and nothing else", () => {
  for (const m of MODELS) assert.ok(isModel(m) && MODEL_LABELS[m], m);
  assert.ok(isModel("local"), "the local model is offered");
  for (const bad of ["gpt-4", "local:qwen", "", undefined, 3]) assert.equal(isModel(bad), false, String(bad));
});


// --------------------------------------------------------------- the formal diagram

const fnode = (id: string, module = "M", line = 0) => ({ id, module, line });

test("a formal diagram puts what is used left of what uses it", () => {
  // gan uses learn and pointwise; learn uses nothing; comp uses learn.
  const nodes = [fnode("gan"), fnode("comp"), fnode("learn"), fnode("pointwise")];
  const edges: [string, string][] = [["gan", "learn"], ["gan", "pointwise"], ["comp", "learn"]];
  const at = new Map(formalLayout(nodes, edges).map((p) => [p.id, p]));
  for (const [a, b] of edges) assert.ok(at.get(a)!.col > at.get(b)!.col, `${a} should sit right of ${b}`);
  assert.equal(at.get("learn")!.col, 0);
  assert.equal(at.get("pointwise")!.col, 0);
  // Two boxes never share a cell.
  const cells = new Set([...at.values()].map((p) => `${p.col},${p.row}`));
  assert.equal(cells.size, nodes.length);
});

test("a formal diagram survives a cycle Lean would never write", () => {
  const placed = formalLayout([fnode("a"), fnode("b")], [["a", "b"], ["b", "a"]]);
  assert.equal(placed.length, 2);
});

test("a file's declarations stay together in a column", () => {
  const nodes = [fnode("x1", "X", 1), fnode("y1", "Y", 1), fnode("x2", "X", 2), fnode("y2", "Y", 2)];
  const rows = new Map(formalLayout(nodes, []).map((p) => [p.id, p.row]));
  assert.ok(Math.max(rows.get("x1")!, rows.get("x2")!) < Math.min(rows.get("y1")!, rows.get("y2")!));
});

test("what a formal node rests on is followed to any depth", () => {
  const under = formalBeneath("a", [["a", "b"], ["b", "c"], ["d", "a"]]);
  assert.deepEqual([...under].sort(), ["b", "c"]);
});

test("a statement's relation is the one outside every bracket", () => {
  assert.equal(relationOf("binaryCrossEntropy f x y φ = negLogLik (fun a t => bernoulliPr (sig a) t) f x y φ"), "=");
  assert.equal(relationOf("(∀ φ', lik φ' ≤ lik φ₀) ↔ ∀ φ', nll φ₀ ≤ nll φ'"), "↔");
  assert.equal(relationOf("0 < sig z ∧ sig z < 1"), "∧");
  assert.equal(relationOf("-Real.log 4 ≤ gameValue μ pd pg"), "≤");
  assert.equal(relationOf("∀ x, f x = g x"), null);
  assert.equal(relationOf("Learner A C"), null);
});

const fn = (id: string, module: string, kind: string, goal: string, hyps: string[] = []) =>
  ({ id, module, kind, goal, hyps, type: goal, status: "defined", short: id, line: 1 }) as never;

test("inside a module, theorems are morphisms between the definitions they mention", () => {
  const nodes = [
    fn("M.nll", "M", "def", "ℝ"),
    fn("M.bce", "M", "def", "ℝ"),
    fn("M.sig", "M", "def", "ℝ"),
    fn("M.bce_eq", "M", "theorem", "bce f x = nll (fun a => sig a) f x"),
    fn("M.sig_pos", "M", "theorem", "0 < sig z"),
    fn("M.log_fact", "M", "theorem", "a * log y ≤ b"),
    fn("M.uses_eq", "M", "theorem", "bce f x ≤ nll g x"),
    fn("L.base", "L", "def", "ℝ"),
  ];
  const edges: [string, string][] = [
    ["M.bce_eq", "M.bce"], ["M.bce_eq", "M.nll"], ["M.bce_eq", "M.sig"],
    ["M.sig_pos", "M.sig"],
    ["M.uses_eq", "M.bce"], ["M.uses_eq", "M.nll"], ["M.uses_eq", "M.bce_eq"],
    ["M.bce", "M.sig"], ["M.nll", "L.base"],
  ];
  const v = categoryView({ nodes, edges }, "M");
  const eq = v.morphisms.find((m) => m.id === "M.bce_eq")!;
  assert.equal(eq.from, "M.bce");
  assert.equal(eq.to, "M.nll");
  assert.equal(eq.rel, "=");
  assert.deepEqual(eq.also, ["M.sig"]);
  const loop = v.morphisms.find((m) => m.id === "M.sig_pos")!;
  assert.equal(loop.to, null, "a theorem about one definition is a property of it");
  assert.deepEqual(v.facts, ["M.log_fact"]);
  assert.deepEqual(v.composes, [["M.uses_eq", "M.bce_eq"]]);
  assert.ok(v.built.some(([a, b]) => a === "M.sig" && b === "M.bce"));
  assert.ok(v.objects.some((o) => o.id === "L.base" && o.ghost), "another module's definition is a ghost");
  assert.ok(!v.objects.some((o) => o.id.endsWith("_eq")), "a theorem is never an object");
});

test("a definition named in full, or by dot notation, is still mentioned", () => {
  const nodes = [
    fn("Formal.Learner.comp", "L", "def", "Learner A C"),
    fn("Formal.gradLearner", "L", "def", "Learner X Y"),
    fn("Formal.req", "L", "theorem", "((Formal.gradLearner ε g).comp (Formal.gradLearner ε f)).request p x t = x"),
  ];
  const v = categoryView({ nodes, edges: [["Formal.req", "Formal.gradLearner"], ["Formal.req", "Formal.Learner.comp"]] }, "L");
  const m = v.morphisms.find((x) => x.id === "Formal.req")!;
  assert.equal(m.from, "Formal.gradLearner");
  assert.equal(m.to, "Formal.Learner.comp");
});

test("the library is a category of modules, arrows counted by use", () => {
  const nodes = [fn("A.x", "A", "def", "ℝ"), fn("B.y", "B", "def", "ℝ"), fn("B.t", "B", "theorem", "y = x")];
  const v = modulesView({
    modules: [{ id: "A" }, { id: "B" }] as never,
    nodes,
    edges: [["B.y", "A.x"], ["B.t", "A.x"], ["B.t", "B.y"]],
  });
  assert.deepEqual(v.arrows, [["A", "B", 2]]);
  assert.equal(v.modules.find((m) => m.id === "B")!.morphisms, 1);
});

// --------------------------------------------------------------- the Librarian's architecture

test("the Librarian's architecture holds every pipeline and part, one line a stage", () => {
  const brief = architectureBrief("hello");
  for (const f of [...FLOWS, ...PARTS]) {
    assert.ok(brief.includes(`[flow:${f.kind}]`), `${f.title} is missing`);
    for (const s of f.stages) assert.ok(brief.includes(`[stage:${s.id}]`), `${s.id} is missing`);
  }
  assert.ok(!brief.includes("IN FULL"), "a question about nothing pulls in nothing in full");
});

test("a question pulls in the stages it is about, in full", () => {
  assert.equal(relevantStages("what happens when I keep what a sitting taught?")[0]?.id, "graph:what-was-taught");
  assert.equal(relevantStages("how is the categorical form of what was taught checked?")[0]?.id, "graph:what-was-taught");
  assert.equal(relevantStages("where does the Librarian get its answers from")[0]?.id, "around:the-librarian");
  assert.ok(relevantStages("what does sorry mean in the diagrams").some((s) => s.kind === "graph"));
  const brief = architectureBrief("how is the knowledge graph exported from Lean");
  assert.ok(brief.includes("IN FULL") && brief.includes("Export [stage:graph:export], in The knowledge graph"), brief.slice(-600));
});

test("every part's door opens onto a page that exists", () => {
  const root = path.join(import.meta.dirname, "..", "src", "app");
  for (const s of PARTS.flatMap((f) => f.stages)) {
    for (const d of s.doors) {
      const page = path.join(root, ...d.href.split("?")[0].split("/").filter(Boolean).map((x) => (x === "{slug}" ? "[slug]" : x)), "page.tsx");
      assert.ok(existsSync(page), `${s.id} opens ${d.href}, which has no page`);
    }
  }
});


test("a conversion's steps are read from the lines its log really has", () => {
  // The start of the run that was stopped on 2026-11-11, as the pipeline wrote it.
  const log = [
    "[09:41:23] kaggle user: emilioyared | book: Homotopy type theory.pdf | slug: homotopy-type-theory",
    "[09:41:26] preflight: 43 chapters via printed-toc",
    "[09:41:26] 97 pages, timeout 3012 s (0.8 h)",
    "[09:41:28] uploading 0.7 MB to emilioyared/bookpipe-homotopy-type-theory (create, attempt 1/3)",
    "[09:41:43] dataset ready: emilioyared/bookpipe-homotopy-type-theory",
    "[09:41:43] pushing emilioyared/bookpipe-run-homotopy-type-theory",
    '[09:41:48] emilioyared/bookpipe-run-homotopy-type-theory has status "KernelWorkerStatus.QUEUED"',
  ].join("\n");
  const p = convertProgress(log);
  assert.deepEqual(p.steps.map((s) => s.state), ["done", "done", "now", "todo", "todo"]);
  assert.equal(p.pages, 97);
  assert.equal(p.queued, true, "Kaggle has it but has not started it");
  assert.equal(p.phase, "up", "pages are still going up to be read");
  const running = convertProgress(log + '\n[09:42:10] x has status "KernelWorkerStatus.RUNNING"');
  assert.equal(running.queued, false);
  const back = convertProgress(log + "\n[10:20:00] session closed after 38.2 min\n[10:20:01] downloading output to D:/x");
  assert.deepEqual(back.steps.map((s) => s.state), ["done", "done", "done", "now", "todo"]);
  assert.equal(back.phase, "down", "text is coming back");
  assert.equal(convertProgress("").phase, "idle");
  assert.ok(convertProgress(log, true).steps.every((s) => s.state === "done"), "a finished run has every step done");
});

test("a heading tree nests by number inside a level, as Rijke's book needs", () => {
  // His parts are `#` and every chapter, section and rule `##`; the numbers hold the nesting.
  const secs = Array.from({ length: NUMBERED_BOOK }, (_, i) => `## 4.${i + 1} Sec ${i + 1}\nwords here`);
  const text = ["# Part one", "opening words", "## 4 More inductive types", "intro", ...secs,
    "## Exercises", "do these", "## 5 Next chapter", "more", "# Part two", "## 6 Six", "x"].join("\n");
  const units = [
    { id: "u1", startLine: 1, endLine: 4 + 2 * NUMBERED_BOOK + 2 },
    { id: "u2", startLine: 5 + 2 * NUMBERED_BOOK + 2, endLine: 99 },
  ];
  const roots = headingTree(text, units);
  assert.deepEqual(roots.map((r) => r.title), ["Part one", "Part two"]);
  const [four, five] = roots[0].children;
  assert.equal(four.title, "4 More inductive types");
  assert.equal(four.children.length, NUMBERED_BOOK, "4.x sit inside 4");
  assert.equal(four.children.at(-1)!.children[0].title, "Exercises", "an unnumbered heading sits inside the numbered one above it");
  assert.equal(five.title, "5 Next chapter");
  assert.deepEqual(five.starts, ["u2"], "a unit begins at its first heading");
  assert.equal(roots[0].cutsInside, 1);
  assert.equal(roots[0].words, 2 + 1 + NUMBERED_BOOK * 2 + 2 + 1, "a node counts its own words and its descendants'");
});

test("a heading tree ignores numbers in a book that does not number its sections", () => {
  // AI Engineering writes a list as headings; that must not reshape the book.
  const text = ["# Chapter", "## Attacks", "## 1. Passive phishing", "a", "## 2. Active injection", "b", "## Defences", "c",
    "```", "# not a heading", "```"].join("\n");
  const roots = headingTree(text, [{ id: "u", startLine: 1, endLine: 11 }]);
  assert.equal(roots.length, 1, "a heading inside a fence is a comment");
  assert.deepEqual(roots[0].children.map((c) => c.title), ["Attacks", "1. Passive phishing", "2. Active injection", "Defences"]);
  assert.ok(walkHeadings(roots).every((r) => r.node.unit === "u"));
});

test("a font choice re-points its job's variable, and Dreamware's own sets nothing", () => {
  assert.deepEqual(fontVars({}), {}, "no choices, no overrides");
  assert.deepEqual(fontVars({ chrome: "bricolage", math: "katex" }), {}, "choosing the default sets nothing");
  const v = fontVars({ chrome: "ms-sans", math: "stix-math", pixel: "vga", code: "nonsense" });
  assert.match(v["--font-chrome"], /MS Sans Serif/);
  assert.match(v["--font-math"], /STIX Two Math/);
  assert.match(v["--font-pixel"], /IBM VGA 8x16/);
  assert.equal(v["--font-mono"], undefined, "a choice that does not exist is ignored");
  for (const r of ROLES) {
    assert.equal(r.choices[0].stack, null, `${r.id}: the first choice is Dreamware's own`);
    for (const c of r.choices.slice(1)) {
      assert.ok(c.stack && /(var\(--face-|serif|sans-serif|monospace)/.test(c.stack.split(",").at(-1)!), `${r.id}/${c.id} ends in a fallback`);
    }
  }
});

test("ELK lays a category out in layers, its arrows at right angles with their corners rounded", () => {
  assert.equal(ELK_OPTIONS["elk.algorithm"], "layered");
  assert.equal(ELK_OPTIONS["elk.edgeRouting"], "ORTHOGONAL", "a 1990s diagramming tool's right angles");
  assert.equal(routePath([{ x: 0, y: 0 }, { x: 40, y: 0 }]), "M0,0 L40,0", "a straight arrow is one line");
  const d = routePath([{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 30 }], 6);
  assert.equal(d, "M0,0 L34,0 Q40,0 40,6 L40,30", "a corner is cut by the radius and curved through the bend");
  assert.ok(routePath([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 30 }], 6).includes("L2,0 Q4,0 4,2"),
    "a short leg rounds by half its length, never past it");
  assert.equal(routePath([{ x: 1, y: 1 }]), "", "a route needs two points");
});


// --------------------------------------------------------------- Cardfile


// --------------------------------------------------------------- a run's log

test("a whole-book run's log reads as counts, whichever order units land in", () => {
  const log = [
    "4 unit(s) to segment",
    "[ 1/4] 006-01    5 segments of  2547 words  $0.0040",
    "[ 2/4] 004-02   REFUSED  there is no `boundaries` list",
    "[ 3/4] 005-01    9 segments of  2496 words  $0.0030",
    "",
  ].join("\n");
  const run = readRunLog(log);
  assert.equal(run.done, 2);
  assert.equal(run.total, 4);
  assert.equal(run.refused, 1);
  assert.deepEqual(run.refusedUnits, ["004-02"]);
  assert.ok(Math.abs(run.spent - 0.007) < 1e-9);
});

test("a run that has only announced itself still knows how many units it has", () => {
  assert.equal(readRunLog("58 unit(s) to segment\n").total, 58);
  assert.equal(readRunLog("").total, 0);
});

test("the header alone has nothing to report yet", () => {
  const { done, total } = readProgress("46 unit(s) to map");
  assert.equal(done, 0);
  assert.equal(total, 0, "the total is learnt from the unit lines, not the header");
});

// --------------------------------------------------------------- insights


// --------------------------------------------------------------- the knowledge, as Diagrams reads it


test("what was taught: every node of every sitting, with where it came from, sittings in order", () => {
  const node = (id: string) => ({ id, title: id, taught: "t", book_quote: "b", math: {}, categorical: {} });
  const recs = [{ source: "udl", unit: "007-01", title: "Shallow networks", sittings: { "2": { nodes: [node("S2-N1")] }, "1": { nodes: [node("S1-N1"), node("S1-N2")] } } }];
  const all = taughtNodes(recs as never);
  assert.deepEqual(all.map((n) => n.id), ["S1-N1", "S1-N2", "S2-N1"], "sitting 1 before sitting 2");
  assert.equal(all[0].key, "udl/007-01/S1-N1");
  assert.equal(all[2].seq, 2);
  assert.equal(all[0].unitTitle, "Shallow networks");
});

test("a card is a node a sitting kept: its front asks, its back quotes the tutor and the book", () => {
  const node = { id: "S1-N1", title: "ReLU", taught: "ReLU clips negatives to zero.", book_quote: "The ReLU returns max(0, z).",
    math: { statement: "$a(z) = \\max(0, z)$", plain: "It keeps positives and zeroes the rest.", symbols: [] }, categorical: { framing: "morphism" } };
  const records = [{ source: "udl", unit: "007-01", title: "Deep networks", sittings: { "1": { nodes: [node] } } }];
  const fsrs = { due: new Date("2026-11-13T10:00:00Z"), stability: 0, difficulty: 0, elapsed_days: 0, scheduled_days: 0, reps: 0, lapses: 0, learning_steps: 0, state: 0 };
  const card = { id: "udl/007-01/S1-N1", added: "", fsrs, log: [] };
  const v = cardView(card as never, records as never)!;
  assert.match(v.front, /^ReLU:/);
  assert.deepEqual(v.back.map((b) => b.quote), ["ReLU clips negatives to zero.", "The ReLU returns max(0, z)."]);
  assert.equal(v.plain, "It keeps positives and zeroes the rest.");
  assert.ok(!v.index.includes("ReLU"), "the index line does not give the answer away");
  assert.equal(cardView({ ...card, id: "udl/007-01/S9-N9" } as never, records as never), null, "a card whose node is gone shows nothing");
  const next = cardPreviews(card as never, new Date("2026-11-13T10:00:00Z"));
  const t = (g: "again" | "hard" | "good" | "easy") => new Date(next[g]).getTime();
  assert.ok(t("again") <= t("hard") && t("hard") <= t("good") && t("good") < t("easy"), "a better grade never brings it back sooner");
});

test("the Librarian is told the kept nodes a question is about, and nothing else", () => {
  const node = (id: string, title: string, taught: string) => ({ id, title, taught, book_quote: "b",
    math: { statement: "$x$", plain: "plain words", symbols: [] }, categorical: { framing: "composite", why: "layers in order" }, lean: { status: "checked" } });
  const recs = [{ source: "udl", unit: "007-01", title: "Deep networks", sittings: { "1": { nodes: [
    node("S1-N1", "ReLU activation", "ReLU clips negative values to zero."),
    node("S1-N2", "Composition of layers", "A deep network composes shallow layers.") ] } } }];
  const b = taughtBrief("how does relu work?", recs as never);
  assert.ok(b.includes("ReLU activation") && b.includes("the tutor taught"), b);
  assert.ok(b.includes("framed by the book as: composite"), b);
  assert.ok(b.includes("Lean: checked"), b);
  assert.ok(!b.includes("Composition of layers"), "a node the question is not about stays out");
  assert.equal(taughtBrief("pizza", recs as never), "");
});

test("a form in dependent type theory is drawn: types as boxes, functions as arrows, a family over what it depends on", () => {
  assert.deepEqual(typeArrows("(x : A) → B x → Type"), ["(x : A)", "B x", "Type"], "split at the top-level arrows only");
  assert.deepEqual(typeArrows("(A → B) → C"), ["(A → B)", "C"]);
  const d = formDiagram({ declarations: [
    { name: "A", kind: "type", signature: "A : Type" },
    { name: "Id", kind: "family", signature: "Id : A → A → Type" },
    { name: "refl", kind: "function", signature: "refl : (x : A) → Id x x" },
    { name: "x", kind: "element", signature: "x : A" },
  ] });
  assert.deepEqual(d.boxes.map((b) => [b.label, b.items]), [["A", ["x"]], ["Id", []]], "Id x x is drawn as the family's own box");
  assert.deepEqual(d.edges.map((e) => [e.label, e.dashed]), [["over ×2", true], ["refl", false]], "a family over A twice is one arrow, counted");
  assert.deepEqual(checkOf({ lean: { status: "checked", lean: "def f := 1" } }), { status: "checked", lean: "def f := 1", checker: "lean", code: "def f := 1" }, "an earlier record reads as a Lean check");
  assert.equal(checkOf({ check: { checker: "agda", status: "admitted" } })?.checker, "agda");
  assert.equal(checkOf({}), undefined);
});

test("a shape is drawn as it was put together: a square as two routes between two corners", () => {
  const d = formDiagram({
    declarations: [
      { name: "E", kind: "function", signature: "E : ℝ → ℝ" },
      { name: "half", kind: "function", signature: "half : ℝ → ℝ" },
      { name: "scale", kind: "function", signature: "scale : ℝ → ℝ" },
    ],
    shape: { composites: [{ name: "side", chain: ["half", "E"] }], squares: [{ law: "halving", left: ["half", "E"], right: ["E", "scale"] }] },
  });
  assert.equal(d.boxes.length, 4, "four corners, though every map is ℝ → ℝ");
  assert.deepEqual(d.edges.map((e) => e.label).sort(), ["E", "E", "half", "scale"], "a composite that is a side is not drawn again");
  assert.ok(d.boxes.some((b) => b.items.includes("≡ by halving")), "the far corner says which law joins the routes");
  assert.deepEqual(settledCounts({ checker: "lean", status: "checked", laws: { a: "proved", b: "by definition", c: "by definition" } }),
    { proved: 1, definition: 2, said: 0, admitted: 0, missing: 0 });
  assert.equal(settledCounts({ checker: "lean", status: "checked" }), null, "an earlier record has no marks");
});

console.log("\n-- the manual");

test("docs/MORPHE.md is what the chapters and the architecture build today (else run `npm run manual`)", () => {
  const out = path.join(import.meta.dirname, "..", "..", "..", "docs", "MORPHE.md");
  assert.ok(existsSync(out), "docs/MORPHE.md is missing: run `npm run manual` in apps/web");
  assert.ok(readFileSync(out, "utf8").replace(/\r\n/g, "\n") === buildManual(), "docs/MORPHE.md is out of date: run `npm run manual` in apps/web");
});

test("the manual's reference holds every stage of every pipeline and part", () => {
  const text = buildManual();
  for (const s of ALL_STAGES) assert.ok(text.includes(`. ${s.name}\n`), `${s.id} is missing from the manual`);
});

console.log(`\n${n} ok, 0 failed`);

test("correspondences: the strongest first, and only a proof merges the two bodies", () => {
  const hs = [{ status: "analogy" as const, n: 1 }, { status: "refused" as const, n: 2 }, { status: "proved" as const, n: 3 }, { status: "stated" as const, n: 4 }, { status: "proved" as const, n: 5 }];
  assert.deepEqual(ranked(hs).map((h) => h.n), [3, 5, 4, 2, 1], "proved, stated, refused, analogy; the model's order within");
  assert.deepEqual(countsOf(hs), { proved: 2, stated: 1, refused: 1, analogy: 1 });
  assert.equal(REACH.proved, 1, "a proof makes them one body");
  assert.ok(REACH.stated < 1 && REACH.refused < REACH.stated && REACH.analogy < REACH.refused, "less merged the less Lean accepts");
});

test("correspondences: a proof of something other than the kind claimed is said, and merges less", () => {
  const shown = { status: "proved" as const, kind: "isomorphism" as const, obligation: { types: {}, earned: true, why: "", axioms: [], direct: null } };
  const not = { ...shown, obligation: { ...shown.obligation, earned: false } };
  const old = { status: "proved" as const, kind: "isomorphism" as const };
  assert.equal(reachOf(shown), 1, "shown as claimed: one body");
  assert.ok(reachOf(not) < REACH.stated && reachOf(not) > REACH.refused, "proved but not as claimed sits between");
  assert.equal(verdictOf(not), "Lean proves it, but not as an isomorphism");
  assert.equal(reachOf(old), 1, "a run from before obligations is drawn as it was");
  assert.deepEqual(ranked([not, shown]).map((h) => h.obligation.earned), [true, false], "shown before not, within a status");
});

test("a story moves a sentence at a time, asks before telling, and its picture follows", () => {
  const story = {
    scenes: [
      { narration: ["a", "b"], predict: { question: "q", answer: "x" } },
      { narration: ["c"], predict: null },
    ],
  } as unknown as Parameters<typeof forward>[0];
  assert.deepEqual(start(story, 0), { scene: 0, said: -1 }, "a scene that asks starts with its question");
  assert.deepEqual(start(story, 1), { scene: 1, said: 0 }, "one that does not starts with its first sentence");
  assert.deepEqual(forward(story, { scene: 0, said: -1 }), { scene: 0, said: 0 });
  assert.deepEqual(forward(story, { scene: 0, said: 1 }), { scene: 1, said: 0 }, "past a scene's last sentence, the next scene");
  assert.deepEqual(forward(story, { scene: 1, said: 0 }), { scene: 1, said: 0 }, "the end stays the end");
  assert.deepEqual(back(story, { scene: 1, said: 0 }), { scene: 0, said: 1 }, "back from a scene's start, the last sentence before");
  assert.deepEqual(back(story, { scene: 0, said: 0 }), { scene: 0, said: -1 }, "back to the question");
  assert.equal(stepOf(-1, 3), 0, "while the question is asked, the first step");
  assert.equal(stepOf(5, 3), 2, "past its steps, the last stays");
});

test("a correspondence's two bodies: the right polytopes, and they meet as their kind says", () => {
  const t = tesseract();
  assert.equal(t.verts.length, 16);
  assert.equal(t.edges.length, 32, "a tesseract has 32 edges");
  const x = sixteenCell();
  assert.equal(x.edges.length, 24, "a 16-cell has 24 edges");
  assert.equal(simplex().edges.length, 10, "a 5-cell has 10 edges");
  const near = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i])) < 1e-9;
  // Equivalence: a quarter turn in x-w carries the tesseract to itself.
  for (const v of t.verts) assert.ok(t.verts.some((u) => near(rotate(v, Math.PI / 2, 0, 0), u)));
  // Duality: the 16-cell's corners are the centres of the tesseract's cells.
  for (const v of x.verts) assert.equal(t.verts.filter((u) => u.every((c, i) => v[i] === 0 || c === v[i])).length, 8);
  const place = (p: { body: { verts: number[][] }; at?: number[] }) => p.body.verts.map((v) => v.map((c, i) => c + (p.at?.[i] ?? 0)));
  // Adjunction: proved, the two simplices share exactly one corner; refused, none.
  const shared = (r: number, kind: "adjunction" | "shared structure") => {
    const [a, b] = pairFor(kind, r).map(place);
    return a.filter((u) => b.some((v) => near(u, v))).length;
  };
  assert.equal(shared(1, "adjunction"), 1, "an adjunction meets at one corner");
  assert.equal(shared(0.3, "adjunction"), 0);
  // Shared structure: proved, the tesseracts share a cubic cell, eight corners.
  assert.equal(shared(1, "shared structure"), 8, "shared structure is a shared cell");
  assert.equal(shared(0.3, "shared structure"), 0);
});

test("Diagrams' nodes are narrowed by source and by every word searched for", () => {
  const n = (source: string, title: string, taught: string, plain = "") =>
    ({ source, title, taught, math: { plain }, unit: "001-01", unitTitle: "Numerical Differentiation", categorical: { framing: "map" } }) as never;
  const all = [n("pinn", "Derivative as limit of secant slope", "the slope of the secant"), n("pinn", "Taylor expansion", "a polynomial"), n("udl", "Softmax", "turns scores into probabilities", "normalised exponentials")];
  assert.equal(filterNodes(all, {}).length, 3, "nothing asked: everything");
  assert.equal(filterNodes(all, { source: "pinn" }).length, 2);
  assert.deepEqual(filterNodes(all, { q: "deriv" }).map((x: { title: string }) => x.title), ["Derivative as limit of secant slope"], "a word inside a longer one");
  assert.equal(filterNodes(all, { q: "secant taylor" }).length, 0, "every word must be found");
  assert.equal(filterNodes(all, { q: "exponentials" }).length, 1, "the mathematics in words is searched");
  assert.equal(filterNodes(all, { q: "differentiation" }).length, 3, "and the unit's title");
  assert.equal(filterNodes(all, { source: "udl", q: "taylor" }).length, 0);
});

test("discover's runs: searched by claims and partners, filtered by kind and verdict, and paged", () => {
  const r = (id: string, title: string, kinds: string[], claims: string[], counts: Record<string, number>) => ({ id, title, started: "", running: false, kinds, claims, counts }) as never;
  const runs = [
    r("a", "Code length as summed surprise", ["duality", "equivalence"], ["Code length reverses the order of probability Real.logb"], { proved: 2, stated: 0, refused: 0, analogy: 0 }),
    r("b", "Lamps lit in both patterns", ["isomorphism", "analogy"], ["Lamps are subsets Set.inter"], { proved: 1, stated: 0, refused: 0, analogy: 1 }),
    r("c", "A walk", ["representation"], ["walk is injective mersenne"], { proved: 0, stated: 1, refused: 0, analogy: 0 }),
  ];
  assert.deepEqual(filterRuns(runs, { q: "mersenne" }).map((x: { id: string }) => x.id), ["c"], "a partner's name finds its run");
  assert.deepEqual(filterRuns(runs, { kind: "duality" }).map((x: { id: string }) => x.id), ["a"]);
  assert.deepEqual(filterRuns(runs, { status: "analogy" }).map((x: { id: string }) => x.id), ["b"]);
  assert.deepEqual(filterRuns(runs, { q: "duality" }).map((x: { id: string }) => x.id), ["a"], "a kind's name is searched too");
  assert.equal(filterRuns(runs, { status: "refused" }).length, 0);
  const xs = Array.from({ length: 25 }, (_, i) => i);
  assert.deepEqual(pageOf(xs, 0, 12), { items: xs.slice(0, 12), page: 0, pages: 3 });
  assert.deepEqual(pageOf(xs, 2, 12).items, [24], "the last page holds the rest");
  assert.equal(pageOf(xs, 9, 12).page, 2, "a page past the end is the last");
  assert.deepEqual(pageOf([], 0, 12), { items: [], page: 0, pages: 1 }, "nothing is one empty page");
});

test("a story's diagram: a loop does not push its boxes away, and its closing arrow is drawn back", () => {
  const loop = diagramLevels({ nodes: [{ id: "a" }, { id: "b" }, { id: "c" }], edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }, { from: "c", to: "a" }] });
  assert.deepEqual([...loop.level.values()], [0, 1, 2], "three boxes, three columns, however many times the loop goes round");
  assert.deepEqual([...loop.back], [2], "c to a closes the loop");
  const fork = diagramLevels({ nodes: [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }], edges: [{ from: "a", to: "b" }, { from: "a", to: "c" }, { from: "b", to: "d" }, { from: "c", to: "d" }] });
  assert.deepEqual([...fork.level.values()], [0, 1, 1, 2], "a fork and its join");
  assert.equal(fork.back.size, 0);
  const self = diagramLevels({ nodes: [{ id: "a" }], edges: [{ from: "a", to: "a" }] });
  assert.deepEqual([[...self.level.values()], [...self.back]], [[0], [0]], "an arrow to itself is a loop too");
});

test("a source's plant: a branch a chapter, a twig a unit, lit where sat with, a leaf where kept", () => {
  const growth = [
    [{ sat: true, kept: true }, { sat: false, kept: false }],
    [{ sat: true, kept: false }],
  ];
  assert.equal(plantString(growth), "F[+c[+UL]f[-u]]F[-c[+U]]", "the L-system string the chapters rewrite to");
  const p = sourcePlant(growth);
  assert.equal(p.strokes.filter((x) => x.depth === 2).length, 3, "one twig for each unit");
  assert.equal(p.strokes.filter((x) => x.depth === 2 && x.lit).length, 2, "lit for the two sat with");
  assert.equal(p.leaves.length, 1, "one leaf, for the one unit with something kept");
  assert.ok(p.strokes.every((x) => x.depth === 2 || x.lit), "every chapter sat with: trunk and branches lit too");
  assert.ok(!sourcePlant([[{ sat: false, kept: false }]]).strokes.some((x) => x.lit), "nothing sat with, nothing lit");
  assert.deepEqual(sourcePlant([]).strokes, [], "a source not cut is no plant");
  const [x0, y0, x1, y1] = p.box;
  assert.ok(y0 < 0 && y1 <= 1e-9 && x0 < x1, "it grows up from the root, and its box holds it");
});

test("the attractor's orbits: the same for the same node, different for another, and bounded", () => {
  assert.equal(seedOf("pinn/001-01/n1"), seedOf("pinn/001-01/n1"));
  assert.notDeepEqual(orbitStart("pinn/001-01/n1"), orbitStart("pinn/001-01/n2"));
  let p = orbitStart("a node");
  for (let i = 0; i < 5000; i++) p = lorenz(p);
  assert.ok(p.every((v) => Number.isFinite(v)) && Math.abs(p[0]) < 30 && Math.abs(p[1]) < 40 && p[2] > 0 && p[2] < 60, `stays on the attractor: ${p}`);
});

test("the bloom grows from one seed for each node kept, and stays in range", () => {
  const w = 40, h = 20;
  const one = bloomSeeds(w, h, 1, "s"), five = bloomSeeds(w, h, 5, "s");
  const lit = (b: Float32Array) => b.reduce((n, v) => n + (v > 0 ? 1 : 0), 0);
  assert.ok(lit(five.b) > lit(one.b), "more nodes kept, more seeds");
  const before = lit(one.b);
  for (let i = 0; i < 200; i++) grayScott(one.a, one.b, w, h);
  assert.ok(lit(one.b) > before, "it grows");
  assert.ok([...one.a, ...one.b].every((v) => Number.isFinite(v) && v >= -0.01 && v <= 1.01), "and stays between 0 and 1");
});

test("the warm-up: one live cell for each source, then rule 30", () => {
  const row = firstRow(64, ["pinn", "udl", "hott"]);
  assert.ok(row.reduce((n, v) => n + v, 0) >= 1 && row.reduce((n, v) => n + v, 0) <= 3, "a cell for each (two may share one)");
  assert.deepEqual([...firstRow(64, ["pinn"])], [...firstRow(64, ["pinn"])], "the same library wakes the same way");
  assert.equal(firstRow(9, []).reduce((n, v) => n + v, 0), 1, "an empty library still wakes, from the middle");
  // Rule 30 from one cell: 1 -> 111 -> 11001.
  const one = new Uint8Array(9);
  one[4] = 1;
  assert.deepEqual([...rule30(one)], [0, 0, 0, 1, 1, 1, 0, 0, 0]);
  assert.deepEqual([...rule30(rule30(one))], [0, 0, 1, 1, 0, 0, 1, 0, 0]);
});

test("a unit's original videos come from the stitcher's markers, headings not counted as speech", () => {
  const L = [
    '<!-- ke:video {"file": "01-aaa.md"} -->', // 1
    "first words", // 2
    "<!-- ke:t 00:01:00 -->", // 3
    "more words", // 4
    "<!-- ke:t 00:02:30 -->", // 5
    "tail of one", // 6
    "# Chapter two", // 7
    '<!-- ke:video {"file": "02-b-b_c.md"} -->', // 8
    "second video", // 9
    "<!-- ke:t 00:01:10 -->", // 10
    "later", // 11
  ];
  assert.deepEqual(videosOf(L, 4, 4), [{ id: "aaa", start: 60, end: 150 }], "mid-video: from the stamp before, to the stamp after");
  assert.deepEqual(videosOf(L, 7, 9), [{ id: "b-b_c", start: 0, end: 70 }], "a heading before a video is not the last video's speech");
  assert.deepEqual(videosOf(L, 6, 9), [{ id: "aaa", start: 150, end: null }, { id: "b-b_c", start: 0, end: 70 }], "across two videos, the first to its end");
  assert.deepEqual(videosOf(["no markers"], 1, 1), [], "a source with no videos has none");
});

test("a byte range is read the way a browser asks for one", () => {
  assert.equal(parseRange(null, 100), null);
  assert.deepEqual(parseRange("bytes=0-", 100), [0, 99]);
  assert.deepEqual(parseRange("bytes=10-19", 100), [10, 19]);
  assert.deepEqual(parseRange("bytes=90-500", 100), [90, 99]);
  assert.deepEqual(parseRange("bytes=-10", 100), [90, 99]);
  assert.equal(parseRange("bytes=100-", 100), "bad");
  assert.equal(parseRange("bytes=20-10", 100), "bad");
});

test("the wiring runs one trace through every stage in order, a row a flow", () => {
  const flows = [
    { kind: "a", stages: [{ id: "a1", where: "local" }, { id: "a2", where: "model" }, { id: "a3", where: "gpu" }] },
    { kind: "b", stages: [{ id: "b1", where: "person" }, { id: "b2", where: "local" }] },
  ];
  const w = layWiring(flows);
  assert.deepEqual(w.nodes.map((n) => n.id), ["a1", "a2", "a3", "b1", "b2"]);
  // Distance along the trace only grows, stage after stage.
  for (let k = 1; k < w.nodes.length; k++) assert.ok(w.nodes[k].s > w.nodes[k - 1].s);
  // The second row runs back the other way, and its stages span the same width.
  assert.ok(w.nodes[3].x > w.nodes[4].x);
  assert.equal(w.nodes[3].x, w.nodes[2].x);
  // Every node is on the trace at its own distance.
  for (const n of w.nodes) assert.deepEqual(pointAt(w.path, n.s), { x: n.x, y: n.y });
  // Two pads a node; the signal between stages lies between their distances.
  assert.equal(w.pads.length, 10);
  const mid = signalAt(w.nodes, 1, 0.5);
  assert.ok(mid > w.nodes[1].s && mid < w.nodes[2].s);
  assert.ok(signalAt(w.nodes, -1, 0) < w.nodes[0].s);
  // No via sits on a row's copper.
  for (const v of w.vias) assert.ok(Math.abs(v.y - Math.round(v.y / 15) * 15) >= 3.2);
});

test("ENHANCE is read from capitals typed in time, and nothing else completes it", () => {
  const type = (keys: string, gap = 100) => {
    let st = { text: "", at: 0 };
    let hit = 0;
    let now = 1000;
    for (const k of keys) {
      now += gap;
      const r = typeKey(st, k, now);
      st = r.typed;
      if (r.done) hit++;
    }
    return hit;
  };
  assert.equal(type("ENHANCE"), 1);
  assert.equal(type("enhance"), 0);
  assert.equal(type("EENHANCE"), 1);
  assert.equal(type("ENHANENHANCE"), 1);
  assert.equal(type("ENHANCE", 2500), 0);
  assert.equal(type("ENHANCEENHANCE"), 2);
});

test("the pictures become tubes, and tubes land on the screen", () => {
  const knot = trefoilTubes(90);
  assert.equal(knot.length, 90);
  // A true knot: its strands pass over and under (depth both ways).
  assert.ok(knot.some((k) => k.a[2] > 0.2) && knot.some((k) => k.a[2] < -0.2));
  const plant = plantTubes([{ x1: 0, y1: 10, x2: 0, y2: 0, depth: 0, lit: true }], [{ x: 0, y: 0 }], [0, 0, 1, 10]);
  assert.equal(plant.length, 2);
  const f = project(knot, { yaw: 0, pitch: 0, dist: 4, scale: 100 }, 400, 300);
  assert.equal(f.length, 90 * 12);
  for (let i = 0; i < 90; i++) {
    assert.ok(f[i * 12] > 0 && f[i * 12] < 400 && f[i * 12 + 1] > 0 && f[i * 12 + 1] < 300);
    assert.ok(f[i * 12 + 3] > 0);
  }
});

test("a turn's figures: the story's pictures and the plane are checked before they draw", () => {
  const ok = (spec: unknown) => checkFigure(JSON.stringify(spec));
  const refused = (spec: unknown, why: RegExp) =>
    assert.throws(() => ok(spec), (e: unknown) => e instanceof SpecError && why.test(e.message));
  // The plane: the matrix and the vectors are expressions in declared parameters, compiled in order.
  const plane = ok({
    kind: "plane",
    matrix: [["a", 1], [0, "d"]],
    params: [{ name: "a", from: -2, to: 3, value: 2 }, { name: "d", from: -2, to: 3, value: 3 }],
    vectors: [{ x: 1, y: "d", label: "v" }],
    show: { square: true, eigen: true },
  });
  assert.equal(plane.fns.length, 6);
  assert.deepEqual(plane.fns.map((f) => f({ a: 2, d: 3 })), [2, 1, 0, 3, 1, 3]);
  refused({ kind: "plane", matrix: [["zz", 0], [0, 1]] }, /zz/);
  refused({ kind: "plane", matrix: [[1, 0]] }, /2x2/);
  // The stepped pictures.
  assert.equal(ok({ kind: "equation", steps: [{ tex: "A\\hat{\\imath}", note: "where i lands" }, { tex: "x" }] }).spec.kind, "equation");
  refused({ kind: "equation", steps: [] }, /1 to 12 steps/);
  refused({ kind: "diagram", nodes: [{ id: "a", label: "A" }], edges: [{ from: "a", to: "b" }] }, /two boxes that exist/);
  refused({ kind: "diagram", nodes: [{ id: "a", label: "A" }, { id: "a", label: "B" }] }, /share the id/);
  refused({ kind: "numbers", columns: ["x", "y"], rows: [["1", "2"], ["3"]] }, /row 2 has 1 cells/);
  assert.deepEqual(ok({ kind: "numbers", columns: ["x"], rows: [[1], [2]] }).spec, { kind: "numbers", columns: ["x"], rows: [["1"], ["2"]] });
  assert.equal(ok({ kind: "statement", text: "A matrix records where the basis vectors land." }).spec.kind, "statement");
  refused({ kind: "statement", text: " " }, /sentence/);
  refused({ kind: "film" }, /unknown figure kind "film"/);
});

test("explorable figures: the distributions agree with scipy's numbers", () => {
  const near = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
  near(density("norm", { loc: 0, scale: 1 }, 0), 0.3989422804);
  near(cdf("norm", { loc: 0, scale: 1 }, 1.959964), 0.975, 1e-6);
  near(ppf("norm", { loc: 0, scale: 1 }, 0.975), 1.959964, 1e-5);
  near(density("binom", { p: 0.5, n: 10 }, 5), 0.24609375);
  near(cdf("binom", { p: 0.5, n: 10 }, 5), 0.623046875);
  near(cdf("poisson", { mu: 4 }, 4), 0.6288369351);
  near(cdf("gamma", { scale: 1, a: 2 }, 2), 0.5939941503);
  near(cdf("beta", { a: 2, b: 3 }, 0.5), 0.6875);
  const [m, sd] = moments("lognorm", { scale: 10, s: 0.4 });
  near(m, 10.832870677, 1e-6);
  near(sd, 4.512393, 1e-5);
  assert.equal(ppf("poisson", { mu: 4 }, 0.5), 4);
  assert.equal(fillTemplate("{mean} ± {sd} days", "norm", { loc: 3, scale: 0.5 }, 1), "3.0 ± 0.5 days");
  assert.equal(fillTemplate("n = {n}, p = {p:.2f}", "binom", { p: 0.25, n: 12 }, 1), "n = 12, p = 0.25");
});

test("explorable figures: a drag moves in steps, a typed value lands on the grid", () => {
  const p = { min: -5, max: 5, step: 0.1, pixelsPerStep: 7 };
  assert.equal(dragged(1.5, 70, p), 2.5);
  assert.equal(dragged(1.5, 7000, p), 5);
  assert.equal(dragged(1.5, 70, p, 10), 5);
  assert.equal(dragged(1.5, 70, p, 0.1), 1.6);
  assert.equal(snap(0.23, { min: 0, max: 1, step: 0.1 }), 0.2);
  assert.equal(formatValue(-0.00001, 2), "0.00");
  assert.deepEqual(sentencePieces("eat {n} cookies"), [{ kind: "text", text: "eat " }, { kind: "slot", name: "n" }, { kind: "text", text: " cookies" }]);
  const row = packRow<{ cx: number; w: number; x?: number }>([{ cx: 50, w: 80 }, { cx: 60, w: 80 }], 0, 300);
  assert.ok(row[1].x! >= row[0].x! + 80 + 16, "labels do not overlap");
  assert.deepEqual(formulaLayers(["a", "b", "c"], { a: [], b: ["a"], c: ["a", "b"] }), [["a"], ["b"], ["c"]]);
  assert.throws(() => formulaLayers(["a", "b"], { a: ["b"], b: ["a"] }), /circle/);
});

test("explorable figures: each kind is checked before it draws", () => {
  const ok = (spec: unknown) => checkFigure(JSON.stringify(spec));
  const refused = (spec: unknown, why: RegExp) =>
    assert.throws(() => ok(spec), (e: unknown) => e instanceof SpecError && why.test(e.message));
  const f = ok({
    kind: "formula", tex: String.raw`y = \tangle{a}x + \tangle{b}`,
    params: { a: { value: 1, min: -2, max: 2, step: 0.1 }, b: { value: 0, min: -1, max: 1, step: 0.5 } },
    plot: { x: [-1, 1], curves: [{ f: "a*x + b" }] },
  });
  assert.equal(f.fns.length, 1);
  assert.equal(f.fns[0]({ a: 2, b: 1, x: 3 }), 7);
  refused({ kind: "formula", tex: String.raw`y = \tangle{a}`, params: {} }, /\\tangle\{a\} has no entry/);
  refused({ kind: "formula", tex: String.raw`y = \tangle{a}`, params: { a: { value: 1 }, b: { value: 1 } } }, /parameter b is never marked/);
  refused({ kind: "formula", tex: String.raw`y = \note{w}{\tangle{a}}`, params: { a: { value: 1 } } }, /\\note\{w\} has no text/);
  refused({ kind: "formula", tex: String.raw`y = \tangle{a}`, params: { a: { value: 1 } }, plot: { x: [0, 1], curves: [{ f: "a*zz" }] } }, /zz/);
  refused({ kind: "formula", tex: String.raw`y = \tangle{a}`, params: { a: { value: 9, min: 0, max: 5 } } }, /outside its range/);
  refused({ kind: "formula", tex: String.raw`y = x` }, /at least one/);
  const sen = ok({ kind: "sentence", text: "a {n} b {out}", params: { n: { value: 2, min: 0, max: 9 } }, outputs: { out: { f: "n*2" } } });
  assert.equal(sen.fns[0]({ n: 3 }), 6);
  refused({ kind: "sentence", text: "a {nope}", params: {} }, /\{nope\} is not a parameter/);
  refused({ kind: "sentence", text: "a {c}", choices: { c: ["only one"] } }, /two or more options/);
  assert.equal(ok({ kind: "distribution", family: "binom", params: { n: 12 } }).spec.kind, "distribution");
  refused({ kind: "distribution", family: "zipf" }, /unknown family/);
  refused({ kind: "distribution", family: "norm", params: { mu: 0 } }, /not mu/);
  refused({ kind: "distribution", family: "binom", params: { p: 1.5 } }, /outside what binom allows/);
  refused({ kind: "distribution", family: "norm", text: "no slot" }, /\{dist\}/);
  refused({ kind: "derivation", steps: [{ tex: "x" }] }, /2 to 16 steps/);
  const dag = ok({ kind: "formulas", formulas: { a: { tex: "a = 1", f: "1" }, b: { tex: String.raw`b = \use{a} + \tangle{k}`, f: "a + k" } }, params: { k: { value: 1 } } });
  assert.deepEqual((dag.spec as { layers: string[][] }).layers, [["a"], ["b"]]);
  assert.equal(dag.fns[1]({ a: 1, k: 2 }), 3);
  refused({ kind: "formulas", formulas: { a: String.raw`a = \use{b}`, b: String.raw`b = \use{a}` } }, /circle/);
  refused({ kind: "formulas", formulas: { a: String.raw`a = \use{z}`, b: "b = 1" } }, /not a formula here/);
});

test("explorable figures: every figure in the gallery checks", () => {
  for (const f of FIGURES) {
    assert.doesNotThrow(() => checkFigure(JSON.stringify(f.spec)), f.title);
  }
  assert.ok(FIGURES.length >= 8);
});


test("inspect: every file named as writing a turn exists", () => {
  const root = path.resolve(import.meta.dirname, "..", "..", "..");
  const cases: [string, number, string][] = [];
  for (const v of ["", "v1", "v2", "v3", "v4", "v5", "v6", "v7", "v8"]) for (const i of [0, 3]) for (const q of ["", "off"]) cases.push([v, i, q]);
  for (const [v, i, q] of cases) {
    const ms = turnMakers(v, i, q, "tutor");
    assert.ok(ms.length > 0, `${v} turn ${i}`);
    for (const m of ms) assert.ok(existsSync(path.join(root, m.file)), `${v} turn ${i}: ${m.file}`);
  }
  for (const i of [0, 3]) {
    const ms = turnMakers("v6", i, "off", "tutor", true);
    assert.ok(ms.some((m) => m.file.endsWith("unitplan.py")) && ms.some((m) => m.file.endsWith("workflows/unit.py")), `idea turn ${i}`);
    assert.ok(!ms.some((m) => m.file.endsWith("open-gloss.md")), `idea turn ${i} is not the opening's`);
    for (const m of ms) assert.ok(existsSync(path.join(root, m.file)), `idea turn ${i}: ${m.file}`);
  }
  assert.deepEqual(turnMakers("v6", 0, "", "learner"), []);
  assert.ok(turnMakers("v6", 0, "", "tutor").some((m) => m.file.endsWith("open-gloss.md")));
  assert.ok(turnMakers("v6", 0, "off", "tutor").some((m) => m.file.endsWith("no-say-back.md")));
});

test("the machine reads inside the repository only, never library/ or the learner's state", () => {
  for (const bad of ["../x", "library/Books", "packages/tutor/state/x.json", "apps/web/node_modules/a", ".git/config", "a/../../b"]) {
    assert.equal(insideRepo(bad), null, bad);
  }
  assert.ok(insideRepo("apps/web/src/lib/repo-view.ts"));
  assert.equal(fileCarries("packages/tutor/config/harness/tutor/crux.md"), "prompt");
  assert.equal(fileCarries("services/ingest/pipeline/hybrid.py"), "code");
  assert.equal(fileCarries("apps/web/package.json"), "data");
});

test("the machine's editor writes inside the repository only, atomically, and never over a newer file", async () => {
  for (const bad of [
    "../x.ts", "a/../../b.ts", "library/Books/x.md", "services/library/x.py", "Library/x.md", ".git/config", "apps/web/node_modules/a/index.js",
    "apps/web/.next/x.js", "apps/web/.next-prod/x.js", "apps/web/public/fonts/a.woff2", "README.md:stream", "C:/Windows/x.txt", "packages/tutor/state/x.json", "",
  ]) {
    assert.ok("refused" in writeGuard(bad), bad);
  }
  assert.deepEqual(writeGuard("apps\\web\\src\\lib\\repo-write.ts"), { abs: insideRepo("apps/web/src/lib/repo-write.ts"), rel: "apps/web/src/lib/repo-write.ts" });

  const rel = "apps/web/scripts/.editor-save-test.txt";
  const abs = path.join(process.cwd(), "scripts", ".editor-save-test.txt");
  writeFileSync(abs, "one\r\ntwo\r\n");
  try {
    const base = hashText("one\ntwo\n");
    await assert.rejects(saveRepoFile(rel, "x", hashText("something else")), /changed on disk/);
    await assert.rejects(saveRepoFile(rel, "a\0b", base), /NUL/);
    await assert.rejects(saveRepoFile("apps/web/scripts/.no-such-file.txt", "x", base), /does not exist/);
    await assert.rejects(saveRepoFile("library/x.md", "x", base), /never written/);
    const saved = await saveRepoFile(rel, "one\ntwo\nthree\n", base);
    assert.equal(saved.hash, hashText("one\ntwo\nthree\n"));
    assert.equal(readFileSync(abs, "utf8"), "one\r\ntwo\r\nthree\r\n", "its own line ends are kept");
    assert.deepEqual(readdirSync(path.dirname(abs)).filter((n) => n.endsWith(".save")), [], "no temporary file is left");
  } finally {
    unlinkSync(abs);
  }

  // A new file: made empty where nothing is, its folders with it, never over a file or in library/.
  const fresh = "apps/web/scripts/.editor-new-test/inner/note.md";
  const freshDir = path.join(process.cwd(), "scripts", ".editor-new-test");
  try {
    const made = await createRepoFile(fresh);
    assert.equal(made.hash, hashText(""));
    assert.equal(readFileSync(path.join(freshDir, "inner", "note.md"), "utf8"), "");
    await assert.rejects(createRepoFile(fresh), /already exists/);
    await assert.rejects(createRepoFile("library/new.md"), /never written/);
    await assert.rejects(createRepoFile("apps/web/node_modules/x/new.js"), /dependency/);
    await assert.rejects(createRepoFile("apps/web/public/fonts/x.woff2"), /not text/);
  } finally {
    rmSync(freshDir, { recursive: true, force: true });
  }

  // Which files open on the change's diff: by the record's files (a rename joins both names) or its diff.
  const diff = [{ path: "apps/web/src/app/page.tsx", patch: "diff --git a/apps/web/src/app/page.tsx b/apps/web/src/app/page.tsx\n@@ -1 +1 @@\n-a\n+b\n" }];
  assert.ok(touchedBy([], diff, "apps/web/src/app/page.tsx"));
  assert.ok(touchedBy([{ path: "old/name.ts\tnew/name.ts" }], [], "new/name.ts"));
  assert.ok(!touchedBy([{ path: "a.ts" }], diff, "b.ts"));
});

test("lineage: parents from descriptions, scores on the shared set, the kept line to what is in use", () => {
  const run = (v: string, set: string, overall: number, started: string) =>
    ({ id: `${v}-${set}`, set, task: "tutor", model: "sonnet", workflow: `tutor@${v}`, started, summary: { items: 5, usable: 5, seconds: 1, cost_usd: 1, overall } }) as never;
  const listing = {
    sets: [],
    tasks: { tutor: { label: "Tutoring", metrics: [{ key: "overall", label: "overall" }], facts: [] } },
    workflows: {
      tutor: {
        active: "v1",
        versions: [
          { version: "v1", about: "the old way", flow: null },
          { version: "v3", about: "one medium", flow: null },
          { version: "v5", about: "v3 with the term first", flow: null },
          { version: "v6", about: "glossed: v5 won round 2", flow: null },
          { version: "v7", about: "v6's teaching with tools", flow: null },
        ],
      },
    },
    runs: [run("v1", "a", 0.6, "1"), run("v3", "a", 0.8, "2"), run("v5", "a", 0.79, "3"), run("v6", "a", 0.83, "4"), run("v7", "a", 0.85, "5"), run("v7", "b", 0.9, "6")],
    running: null,
  } as never;
  const [t] = lineage(listing, { tutor: "v6" });
  const at = Object.fromEntries(t.nodes.map((n) => [n.version, n]));
  assert.equal(t.set, "a");
  assert.equal(at.v5.parent, "v3");
  assert.equal(at.v3.parent, "v1");
  assert.equal(at.v7.parent, "v6");
  assert.equal(at.v7.score, 0.85);
  assert.equal(at.v7.runs.length, 2);
  assert.deepEqual(t.nodes.filter((n) => n.kept).map((n) => n.version), ["v1", "v3", "v5", "v6"]);
  assert.ok(at.v6.inUse && !at.v7.kept);
});

test("lineage from git: a version is born at the commit that registered it, run or not", () => {
  const log = [
    "@@C\taaaaaaa1111\t2026-11-12T19:27:09+02:00\tsandbox: the first",
    "+++ b/services/ingest/pipeline/workflows/segment.py",
    '+@register("segment", "v1", "As segmentation was")',
    "@@C\tbbbbbbb2222\t2026-11-29T19:00:48+02:00\tweb: crux first",
    '+@register("tutor", "v3", "One medium, \\"crux\\" then try"',
    '+@register("tutor", "v4", "try then crux",',
    "@@C\tccccccc3333\t2026-11-30T10:00:00+02:00\ttutor: reword v3",
    '+@register("tutor", "v3", "reworded later")',
  ].join("\n");
  const born = parseBirths(log);
  assert.equal(born.segment.v1.hash, "aaaaaaa");
  assert.equal(born.tutor.v3.date, "2026-11-29T19:00:48+02:00");
  assert.equal(born.tutor.v3.about, 'One medium, "crux" then try');
  assert.equal(born.tutor.v4.subject, "web: crux first");

  const run = (id: string, v: string, set: string, overall: number, started: string) =>
    ({ id, set, task: "tutor", model: "sonnet", workflow: `tutor@${v}`, started, summary: { items: 5, usable: 5, seconds: 1, cost_usd: 1, overall } }) as never;
  const listing = {
    sets: [],
    tasks: { tutor: { label: "Tutoring", metrics: [{ key: "overall", label: "overall" }], facts: [] } },
    workflows: { tutor: { active: "v3", versions: [{ version: "v3", about: "one medium", flow: null }] } },
    runs: [
      run("r1-tutor-v3", "v3", "a", 0.8, "1"),
      // A candidate's probe ran over v3: it is not v3's run and does not move v3's score.
      run("20261202-1200-a-202612021341-fq1p-b", "v3", "a", 0.9, "2"),
      run("20261202-1300-a-202612021430-yzcu", "v3", "other", 0.7, "3"),
    ],
    running: null,
  } as never;
  const [t] = lineage(listing, {}, { born: { tutor: { v3: { ...born.tutor.v3 }, v4: { ...born.tutor.v4 } } } });
  const at = Object.fromEntries(t.nodes.map((n) => [n.version, n]));
  assert.deepEqual(t.nodes.map((n) => n.version), ["v3", "v4", "202612021341-fq1p-b", "202612021430-yzcu"]);
  assert.equal(at.v3.score, 0.8);
  assert.equal(at.v3.runs.length, 1);
  assert.equal(at.v4.born?.hash, "bbbbbbb");
  assert.equal(at.v4.score, null);
  assert.ok(at.v3.inUse && !at.v4.inUse);
  const b = at["202612021341-fq1p-b"];
  assert.equal(b.kind, "candidate");
  assert.equal(b.parent, "v3");
  assert.equal(b.score, 0.9);
  assert.deepEqual(b.change, { id: "202612021341-fq1p", candidate: "b" });
  assert.ok(!b.inUse && !b.kept);
  // Probed on another set: its score is kept but not placed on this line.
  assert.equal(at["202612021430-yzcu"].score, null);
  assert.deepEqual(at["202612021430-yzcu"].offSet, { set: "other", score: 0.7 });
});

test("lineage buds: a change in flight grows on the lines its files touch, one bud a candidate", () => {
  const H = [".agent/system-prompt.md", ".agent/guardrails.md", ".agent/harness.json"];
  assert.equal(lineOf(".agent/guardrails.md", H), "harness");
  assert.equal(lineOf(".agent/library/2026-12-02-x.md", H), "harness");
  assert.equal(lineOf("services/ingest/pipeline/workflows/tutor.py"), "tutor");
  assert.equal(lineOf("services/ingest/pipeline/workflows/__init__.py"), null);
  assert.equal(lineOf("packages/tutor/config/harness/tutor/open-gloss.md"), "tutor");
  assert.equal(lineOf("apps/web/src/app/n.css"), null);

  const one = { id: "202612021341-fq1p", state: "ready", prompt: "gloss shorter", aim: [], files: [{ path: "packages/tutor/config/harness/tutor/open-gloss.md" }, { path: "apps/web/x.tsx" }], probe: null };
  assert.deepEqual(budsOf(one, H), [{ line: "tutor", candidate: null, probed: null }]);
  const two = {
    id: "202612022018-icb6",
    state: "proposing",
    prompt: "teach and guard",
    aim: [".agent/guardrails.md"],
    files: [],
    probe: null,
    candidates: [
      { name: "a" as const, files: [{ path: "services/ingest/pipeline/workflows/tutor.py" }, { path: ".agent/guardrails.md" }], probe: null },
      // Nothing changed yet: the files the learner pointed at say where it will grow.
      { name: "b" as const, files: [], probe: null },
    ],
  };
  assert.deepEqual(
    budsOf(two, H).map((b) => `${b.line}:${b.candidate}`),
    ["tutor:a", "harness:a", "harness:b"],
  );

  const listing = {
    sets: [],
    tasks: { tutor: { label: "Tutoring", metrics: [{ key: "overall", label: "overall" }], facts: [] } },
    workflows: { tutor: { active: "v1", versions: [{ version: "v1", about: "", flow: null }, { version: "v2", about: "", flow: null }] } },
    runs: [],
    running: null,
  } as never;
  const commits = parseHarnessLog(
    [
      "@@C\tccccccc3333\t2026-12-02T16:47:09+02:00\tagent: a lesson kept",
      "",
      ".agent/library/INDEX.md",
      ".agent/library/2026-12-02-x.md",
      "@@C\taaaaaaa1111\t2026-12-02T14:01:43+02:00\tweb: the agent",
      "",
      ".agent/system-prompt.md",
      ".agent/guardrails.md",
    ].join("\n"),
  );
  assert.deepEqual(commits.map((c) => c.files.length), [2, 2]);
  const changes = [
    { id: "c1", state: "accepted", prompt: "p1", started: "2026-12-02T13:00:00.000Z" },
    { id: "c2", state: "reverted", prompt: "p2", started: "2026-12-02T15:00:00.000Z" },
  ];
  const harness = harnessLine(commits, { ".agent/system-prompt.md": "system prompt", ".agent/guardrails.md": "guardrails", ".agent/library/INDEX.md": "memory" }, changes, two, H);
  const tasks = lineage(listing, {}, { change: two }, harness);
  assert.deepEqual(tasks.map((t) => t.task), ["harness", "tutor"]);
  const [h, tu] = tasks;
  assert.deepEqual(h.nodes.map((n) => `${n.version}:${n.kind}`), ["h1:version", "h2:version", "202612022018-icb6-a:bud", "202612022018-icb6-b:bud"]);
  assert.deepEqual(h.nodes[0].components, ["system prompt", "guardrails"]);
  assert.deepEqual(h.nodes[1].components, ["memory"]);
  assert.ok(h.nodes[1].inUse && !h.nodes[0].inUse);
  // c1 started at 15:00 +02:00, after h1 and before h2; c2 at 17:00 +02:00, under h2.
  assert.deepEqual(h.nodes.map((n) => (n.under ?? []).map((u) => u.id).join()), ["c1", "c2", "", ""]);
  assert.equal(h.nodes[2].parent, "h2");
  assert.deepEqual(tu.nodes.filter((n) => n.kind === "bud").map((n) => `${n.version}<${n.parent}`), ["202612022018-icb6-a<v1"]);
});

test("circuit: what a file uses to its left, what uses it to its right, stopping at the screen", () => {
  const f = (p: string) => ({ path: p, lines: 1, precision: "pattern" as const, symbols: 0, kind: p.endsWith(".md") ? ("prompt" as const) : ("code" as const) });
  const e = (from: string, to: string, kind: "import" | "runs" | "reads" = "import") => ({ from, to, kind, names: [] });
  const P = "apps/web/src/app/books/[slug]/page.tsx";
  const c = {
    files: ["a.py", "p.md", "lib/s.ts", "c/Sit.tsx", "c/Tutor.tsx", P, "apps/web/src/app/books/[slug]/x.tsx"].map(f),
    edges: [e("a.py", "p.md", "reads"), e("lib/s.ts", "a.py", "runs"), e("c/Sit.tsx", "lib/s.ts"), e("c/Tutor.tsx", "c/Sit.tsx"), e(P, "c/Tutor.tsx"), e("apps/web/src/app/books/[slug]/x.tsx", P)],
    cycles: [],
    summary: { files: 7, prompts: 1, edges: 6, by_kind: {} },
  };
  const n = around(c, "lib/s.ts");
  assert.deepEqual(n.uses, [["a.py"], ["p.md"]]);
  assert.deepEqual(n.usedBy, [["c/Sit.tsx"], ["c/Tutor.tsx"], [P]]);
  assert.equal(n.edges.length, 5);
});

test("a change: the agent's stream read as steps, its closing words and its cost", () => {
  const lines = [
    JSON.stringify({ type: "system", subtype: "init" }),
    JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Read", input: { file_path: ["D:", "personal_projects", "KW-change", "packages", "tutor", "config", "harness", "tutor", "open-gloss.md"].join("\\") } }] } }),
    JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "The first sentence runs long." }, { type: "tool_use", name: "Edit", input: { file_path: "D:/personal_projects/KW-change/packages/tutor/config/harness/tutor/open-gloss.md" } }] } }),
    "not json",
    JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "Kept the crux under 20 words.", total_cost_usd: 0.0412 }),
  ].join("\n");
  const got = readChangeLog(lines);
  assert.deepEqual(got.steps.map((s) => s.kind), ["read", "said", "edit"]);
  assert.equal(got.steps[0].what, "packages/tutor/config/harness/tutor/open-gloss.md");
  assert.equal(got.steps[2].what, "packages/tutor/config/harness/tutor/open-gloss.md");
  assert.equal(got.summary, "Kept the crux under 20 words.");
  assert.equal(got.cost, 0.0412);
  assert.ok(got.done && !got.error);
  assert.ok(!readChangeLog(lines.split("\n").slice(0, 3).join("\n")).done);
});

test("the agent's library: a verdict is the measurement's, lessons round-trip and the nearest are read", async () => {
  const probe = (overall: number | null, base: number | null) => ({ probe: { job: "j", set: "s", workflow: "v6", run: "r", overall, baseline: base === null ? null : { run: "b", overall: base } } });
  assert.equal(changeVerdict({ probe: null }), "unmeasured");
  assert.equal(changeVerdict(probe(0.86, 0.833)), "helped");
  assert.equal(changeVerdict(probe(0.8, 0.833)), "hurt");
  assert.equal(changeVerdict(probe(0.835, 0.833)), "no effect");
  assert.equal(changeVerdict(probe(0.86, null)), "confounded");

  const l = { title: "Short crux sentences read better", change: "c1", asked: "Keep the crux under 20 words", files: ["packages/tutor/config/harness/tutor/open-gloss.md"], verdict: "helped" as const, decided: "accepted" as const, date: "2026-12-02", text: "The limit held.\nNext time, check the twin." };
  const back = parseLesson("library/x.md", lessonText(l));
  assert.deepEqual({ ...back, file: undefined }, { ...l, from: undefined, file: undefined });

  const other = { ...l, title: "Wider cards on Today", asked: "make the today cards wider", files: ["apps/web/src/app/today/page.tsx"], date: "2026-12-03" };
  const lib = [parseLesson("a", lessonText(other))!, back!];
  assert.equal(nearest(lib, "the crux sentence is too long", ["packages/tutor/config/harness/tutor/open-gloss.md"])[0].title, l.title);
  assert.equal(nearest(lib, "today page cards", [])[0].title, "Wider cards on Today");
  assert.deepEqual(nearest(lib, "zebra quartz", []), []);

  const a = await assemble("shorten the crux", ["packages/tutor/config/harness/tutor/open-gloss.md"]);
  assert.deepEqual(a.reads.slice(0, 4), ["system prompt", "guardrails", "tool guidance", "skill edit-a-prompt"]);
  assert.ok(a.text.includes("Never touch `library/`"));
  const b = await assemble("move the find button left", ["apps/web/src/components/n/NShell.tsx"]);
  assert.ok(!b.reads.includes("skill edit-a-prompt"));
});
