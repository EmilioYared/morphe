/**
 * The renderer, against the real books.
 *
 * Rendering is the whole point of the comparison view, and the two ways it
 * fails are both silent: maths that comes out as literal `$...$`, and meta
 * that this system wrote leaking into a pane that is supposed to show only
 * the book. Both are counted here rather than noticed later.
 */
import assert from "node:assert/strict";

import { listBooks } from "../src/lib/library.ts";
import { chapterHtml, chapterMarkdown, readToc, stripMeta } from "../src/lib/render.ts";

const ASSETS = "/api/books/x/asset";

function ok(label: string, detail = "") {
  console.log(`  ok   ${label}${detail ? ` — ${detail}` : ""}`);
}

console.log("\n-- stripping what we wrote");
{
  const text = [
    "---",
    'book: "x"',
    "words: 99",
    "---",
    "",
    "# Preface",
    "",
    '<!-- ke:chapter {"i": 1, "pages": "5-14"} -->',
    "",
    "Real prose.",
    "",
  ].join("\n");
  const out = stripMeta(text);
  assert.ok(!out.includes("ke:chapter"), "the marker survived");
  assert.ok(!out.includes("words: 99"), "the frontmatter survived");
  assert.equal(out.trim(), "# Preface\n\nReal prose.");
  ok("frontmatter and markers removed", "nothing but the book is left");
}

console.log("\n-- a heading inside a fence is a comment");
{
  // Prince's book carries eight PyTorch listings whose comments start a
  // line. Counted as chapters, 29 became 37, and because each bogus one
  // sliced a real chapter in half the pane rendered empty.
  const { tableOfContents } = await import("../src/lib/render.ts");
  const text = [
    "---",
    'title: "Book"',
    "---",
    "",
    "# Real Chapter",
    "",
    '<!-- ke:chapter {"i": 1, "pages": "1-9"} -->',
    "",
    "Prose.",
    "",
    "```python",
    "# define input size, hidden layer size",
    "D_i, D_k = 10, 40",
    "# create model with two hidden layers",
    "model = nn.Sequential()",
    "```",
    "",
    "More prose.",
    "",
    "# Second Chapter",
    "",
    '<!-- ke:chapter {"i": 2, "pages": "10-20"} -->',
    "",
    "Prose.",
    "",
  ].join("\n");

  const toc = tableOfContents(text, "x");
  assert.equal(toc.chapters.length, 2, toc.chapters.map((c) => c.title).join(" | "));
  assert.deepEqual(toc.chapters.map((c) => c.title), ["Real Chapter", "Second Chapter"]);
  assert.ok(
    toc.chapters[0].endLine > 14,
    "the first chapter must still contain the listing, not stop at it",
  );
  ok("python comments in a fence are not chapters", "29 chapters, not 37");

  // A tilde rule is not a fence close: GEB writes `~~~~P`.
  const tildes = ["# One", "", "~~~txt", "~~~~P", "# not a heading", "~~~", "", "# Two", ""].join("\n");
  assert.deepEqual(
    tableOfContents(tildes, "x").chapters.map((c) => c.title),
    ["One", "Two"],
  );
  ok("a tilde rule does not close a tilde fence");
}

console.log("\n-- maths the markdown stage cannot see");
{
  // A real MacKay table cell. The `$...$` is inside raw HTML, so the
  // markdown stage never touches it; without the hast pass it renders as
  // literal dollars in 2,864 cells.
  const md =
    "<table><tr><td>Received r</td><td>Ratio  $\\frac{P(\\mathbf{r} \\mid s=1)}{P(\\mathbf{r} \\mid s=0)}$ </td></tr>" +
    "<tr><td>000</td><td> $\\gamma^{-3}$ </td></tr></table>";
  const { html, mathErrors } = await (await import("../src/lib/render.ts")).renderMarkdown(md, ASSETS);
  assert.ok(html.includes("<table>"), "the table did not survive sanitizing");
  assert.ok(html.includes("katex"), "no maths was rendered inside the table");
  assert.ok(!html.includes("$\\gamma"), "a dollar expression was left as text");
  assert.equal(mathErrors, 0, "KaTeX refused a cell");
  ok("table cells render their maths", "raw HTML kept, dollars picked up after parsing");
}

{
  // Absolute-value bars open a line inside display maths 24,000 times in
  // MacKay. With GFM tables on, some of those lines become table rows.
  const md = "$$\n| T _ {N \\beta} | 2 ^ {- N (H + \\beta)} < 1, \\tag {4.36}\n$$\n";
  const { html, mathErrors } = await (await import("../src/lib/render.ts")).renderMarkdown(md, ASSETS);
  assert.ok(!html.includes("<table"), "a pipe-led maths line became a table");
  assert.equal(mathErrors, 0, "the display block did not render");
  ok("pipes inside maths stay maths", "no table stole the line");
}

{
  const md = "![](MacKay/001_preface_images/abc.jpg)\n";
  const { html } = await (await import("../src/lib/render.ts")).renderMarkdown(md, ASSETS);
  assert.ok(html.includes(`${ASSETS}?p=MacKay%2F001_preface_images%2Fabc.jpg`), html);
  assert.ok(html.includes('loading="lazy"'), "601 images per book must not load at once");
  ok("images point at the asset route");
}

{
  // A book's directory is named after its PDF, and those names have spaces.
  // A markdown URL ends at its first space, so the unbracketed form stopped
  // being an image link at all -- 330 figures lost without a warning. The
  // bracketed form then arrives percent-encoded, and encoding it twice
  // gives a path with a literal `%20` in it that serves nothing.
  const { renderMarkdown } = await import("../src/lib/render.ts");
  const want = `${ASSETS}?p=${encodeURIComponent("Deep Learning 02 09/p1_images/a.jpg")}`;

  const bracketed = await renderMarkdown("![](<Deep Learning 02 09/p1_images/a.jpg>)\n", ASSETS);
  assert.ok(bracketed.html.includes("<img"), "a bracketed path with spaces must render");
  assert.ok(bracketed.html.includes(want), bracketed.html);
  assert.ok(!bracketed.html.includes("%2520"), "the path was encoded twice");
  ok("a figure path containing spaces survives", "bracketed, then decoded once");

  const bare = await renderMarkdown("![](Deep Learning 02 09/p1_images/a.jpg)\n", ASSETS);
  assert.ok(!bare.html.includes("<img"), "markdown really does end the url at the space");
  ok("and the unbracketed form is what the assembler must not write");
}

{
  const md = '<img src="x.jpg" onerror="alert(1)">\n\n<script>alert(2)</script>\n';
  const { html } = await (await import("../src/lib/render.ts")).renderMarkdown(md, ASSETS);
  assert.ok(!html.includes("onerror"), "an event handler survived");
  assert.ok(!html.includes("<script"), "a script survived");
  ok("converted HTML is sanitized", "the markdown is machine-written from an arbitrary PDF");
}

console.log("\n-- the real books");
const books = (await listBooks()).filter((b) => b.bookMd);
assert.ok(books.length > 0, "no converted book to render");

for (const b of books) {
  const toc = await readToc(b.bookMd!, b.title);
  const title = decodeURIComponent(b.slug);

  // Every chapter's markdown, checked for leaks; a sample rendered, because
  // all 63 of MacKay is minutes and the leak is what matters per chapter.
  let leaks = 0;
  for (const c of toc.chapters) {
    const md = await chapterMarkdown(b.bookMd!, b.title, c.i);
    if (md === null || md.includes("<!--") || md.startsWith("---\n")) leaks += 1;
  }

  const pick = [1, Math.ceil(toc.chapters.length / 2), toc.chapters.length].filter(
    (n, i, a) => a.indexOf(n) === i,
  );
  let errors = 0;
  let math = 0;
  let tables = 0;
  let images = 0;
  const t0 = Date.now();
  for (const i of pick) {
    const r = await chapterHtml(b.bookMd!, b.title, i, ASSETS);
    assert.ok(r, `chapter ${i} did not render`);
    errors += r.mathErrors;
    math += (r.html.match(/class="katex/g) ?? []).length;
    tables += (r.html.match(/<table/g) ?? []).length;
    images += (r.html.match(/<img/g) ?? []).length;
    assert.ok(!r.html.includes("ke:chapter"), `chapter ${i} leaked a marker`);
  }
  const ms = Date.now() - t0;

  assert.equal(leaks, 0, `${leaks} chapters leaked meta`);
  console.log(
    `\n  ${title}\n` +
      `    ${toc.chapters.length} chapters · ${toc.words.toLocaleString()} words · ` +
      `front matter: pages 1-${toc.frontMatterPages} unconverted\n` +
      `    first chapter "${toc.chapters[0].title}" at pdf page ${toc.chapters[0].startPage}\n` +
      `    last  chapter "${toc.chapters.at(-1)!.title}" at pdf page ${toc.chapters.at(-1)!.startPage}\n` +
      `    sampled chapters ${pick.join(", ")}: ${math} maths, ${tables} tables, ${images} images, ` +
      `${errors} maths refused, ${ms} ms`,
  );
  assert.ok(ms / pick.length < 8000, `${Math.round(ms / pick.length)} ms a chapter is too slow`);
}

console.log("\nrender ok\n");
