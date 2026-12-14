/**
 * Turning a stitched `book.md` back into something that looks like a book.
 *
 * The point of rendering is comparison: the printed page is on the left, so
 * the markdown has to be shown as structure -- headings, figures, tables,
 * equations -- rather than as source. A heading that the converter lost
 * reads as a missing heading here, and as a paragraph that will not stop in
 * the source.
 *
 * Three things about this corpus decide the pipeline below, and all three
 * were measured rather than assumed:
 *
 *   - Tables arrive as raw `<table><tr><td>` HTML, not as pipe tables, and
 *     their cells contain `$...$`. Markdown-stage math never sees inside
 *     raw HTML, so the dollars have to be picked up again after the HTML is
 *     parsed.
 *   - The 24,000 lines beginning with `|` are absolute-value bars inside
 *     display math, not table rows. GFM tables are therefore off: they
 *     would compete with the maths for those lines and win some.
 *   - Rendering is per chapter. One MacKay is 1.9 MB of markdown and 6,000
 *     expressions; KaTeX on all of it at once is tens of seconds and a DOM
 *     no browser enjoys.
 */
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkRehype from "remark-rehype";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import rehypeKatex from "rehype-katex";
import rehypeStringify from "rehype-stringify";
import { SKIP, visit } from "unist-util-visit";
import type { Element, Root, RootContent, Text } from "hast";

import { fenceScanner } from "./fence.ts";
import { PYTHON, python } from "./highlight.ts";
import { readPartition, type Partition } from "./partition.ts";

export interface Chapter {
  /** Position in `book.md`, 1-based. Not the printed chapter number: the
   *  front matter and the appendices are chapters here too. */
  i: number;
  title: string;
  /** The printed range as the stitcher wrote it, e.g. "34-59". */
  pages: string | null;
  startPage: number | null;
  endPage: number | null;
  /** The per-chapter file this came from, which names the image folder. */
  stem: string | null;
  /** 1-based and inclusive, into `book.md`. */
  startLine: number;
  endLine: number;
  /** Characters of markdown, for sizing a placeholder before it loads. */
  chars: number;
}

export interface Toc {
  title: string;
  words: number;
  chapters: Chapter[];
  /**
   * PDF pages before the first chapter starts.
   *
   * The cover, the title page, the copyright page and the printed contents
   * are not chapters in the table of contents, so the splitter never sent
   * them to the converter and no markdown exists for them. That is a gap
   * worth naming rather than hiding: it is the commonest reason the
   * markdown appears to start in the wrong place.
   */
  frontMatterPages: number;
}

/**
 * Everything the stitcher added, taken back out.
 *
 * The frontmatter and the `ke:chapter` markers are this system talking to
 * itself. They are not in the book, so they are not in the comparison.
 */
export function stripMeta(text: string): string {
  let out = text;
  if (out.startsWith("---\n")) {
    const end = out.indexOf("\n---", 4);
    if (end !== -1) out = out.slice(end + 4).replace(/^\r?\n/, "");
  }
  // Every comment, not just `ke:chapter`: a comment is never printed, so
  // one in the markdown is either ours or the converter's.
  out = out.replace(/<!--[\s\S]*?-->[ \t]*\r?\n?/g, "");
  // A marker sat on its own line between blanks, so taking it out leaves a
  // hole. Markdown does not care, but the raw view shows the file.
  return out.replace(/\n{3,}/g, "\n\n");
}

function parseMarker(line: string): Record<string, unknown> | null {
  const m = line.trim().match(/^<!--\s*ke:chapter\s*([\s\S]*?)\s*-->$/);
  if (!m) return null;
  try {
    return JSON.parse(m[1]) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Prose words, counting the way the chunker does so the two agree. */
function wordsIn(lines: string[]): number {
  let n = 0;
  for (const line of lines) {
    const t = line.trim();
    if (!t || t.startsWith("#") || t.startsWith("|") || t.startsWith("![")) continue;
    n += t.split(/\s+/).filter(Boolean).length;
  }
  return n;
}

/**
 * The chapters of a stitched book, with their line ranges.
 *
 * Deliberately lighter than the chunker: this is what the contents rail and
 * the lazy renderer need, and it has to be instant on a 1.9 MB file.
 */
export function tableOfContents(text: string, fallbackTitle: string): Toc {
  const lines = text.split("\n");
  const chapters: Chapter[] = [];
  // A `#` inside a fence is a comment, not a heading. Prince's book has
  // eight PyTorch listings whose comments begin a line, and reading them as
  // chapters turned 29 chapters into 37 -- each bogus one slicing a real
  // chapter in half, so the pane rendered empty.
  const fenced = fenceScanner();

  for (let ix = 0; ix < lines.length; ix++) {
    const line = lines[ix];
    if (fenced(line)) continue;

    const marker = parseMarker(line);
    if (marker) {
      const last = chapters[chapters.length - 1];
      if (last) {
        last.pages = typeof marker.pages === "string" ? marker.pages : null;
        last.stem = typeof marker.stem === "string" ? marker.stem : null;
        const [a, b] = (last.pages ?? "").split("-").map((n) => Number.parseInt(n, 10));
        last.startPage = Number.isFinite(a) ? a : null;
        last.endPage = Number.isFinite(b) ? b : last.startPage;
      }
      continue;
    }
    if (line.startsWith("# ")) {
      const prev = chapters[chapters.length - 1];
      if (prev) prev.endLine = Math.max(ix, prev.startLine);
      chapters.push({
        i: chapters.length + 1,
        title: line.slice(2).trim(),
        pages: null,
        startPage: null,
        endPage: null,
        stem: null,
        startLine: ix + 1,
        endLine: lines.length,
        chars: 0,
      });
    }
  }

  for (const c of chapters) {
    const body = lines.slice(c.startLine - 1, c.endLine);
    c.chars = body.reduce((a, l) => a + l.length + 1, 0);
  }

  const fm = frontmatter(text);
  const first = chapters[0]?.startPage ?? 1;
  return {
    title: fm.title || fallbackTitle,
    words: Number.parseInt(fm.words ?? "", 10) || wordsIn(lines),
    chapters,
    frontMatterPages: Math.max(0, first - 1),
  };
}

/** The stitcher writes scalars only, so this is not a YAML parser. */
export function frontmatter(text: string): Record<string, string> {
  if (!text.startsWith("---\n")) return {};
  const end = text.indexOf("\n---", 4);
  if (end === -1) return {};
  const out: Record<string, string> = {};
  for (const line of text.slice(4, end).split("\n")) {
    const m = line.match(/^([A-Za-z_]\w*):\s*(.*)$/);
    if (m) out[m[1]] = m[2].replace(/^"(.*)"$/, "$1").trim();
  }
  return out;
}

/* ---------------------------------------------------------------- rendering */

/**
 * Dollar-delimited maths left in the tree after the markdown stage.
 *
 * `remark-math` works on markdown, and the content of a raw HTML block is
 * not markdown, so the `$\gamma^{-3}$` in 2,864 table cells survives as
 * literal text. This finds what is left and marks it the way `rehype-katex`
 * expects, which also makes it the safety net for anything the markdown
 * stage declined -- `$ x $` with inner spaces, mostly.
 */
function rehypeDollarMath() {
  // `$$...$$` first so a display pair is not read as two inline ones.
  const pattern = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;
  const opaque = new Set(["code", "pre", "script", "style", "math"]);

  return (tree: Root) => {
    visit(tree, "element", (node: Element) => {
      if (node.properties?.className) {
        const cls = String(node.properties.className);
        if (cls.includes("math")) return "skip" as const;
      }
      if (opaque.has(node.tagName)) return "skip" as const;

      let changed = false;
      const out: RootContent[] = [];
      for (const child of node.children as RootContent[]) {
        if (child.type !== "text" || !child.value.includes("$")) {
          out.push(child);
          continue;
        }
        const parts = split(child as Text, pattern);
        if (parts) {
          out.push(...parts);
          changed = true;
        } else {
          out.push(child);
        }
      }
      if (changed) node.children = out as Element["children"];
      return undefined;
    });
  };
}

function split(node: Text, pattern: RegExp): RootContent[] | null {
  pattern.lastIndex = 0;
  const parts: RootContent[] = [];
  let at = 0;
  let m: RegExpExecArray | null;

  while ((m = pattern.exec(node.value)) !== null) {
    const body = (m[1] ?? m[2] ?? "").trim();
    if (!body) continue;
    if (m.index > at) parts.push({ type: "text", value: node.value.slice(at, m.index) });
    parts.push({
      type: "element",
      tagName: "span",
      properties: {
        className: ["math", m[1] !== undefined ? "math-display" : "math-inline"],
      },
      children: [{ type: "text", value: body }],
    });
    at = m.index + m[0].length;
  }

  if (!parts.length) return null;
  if (at < node.value.length) parts.push({ type: "text", value: node.value.slice(at) });
  return parts;
}

/**
 * What a converted PDF is allowed to contain.
 *
 * The markdown is machine-written from an arbitrary file, so the raw HTML
 * in it is untrusted and is sanitized. Sanitizing runs before KaTeX so
 * KaTeX's own output -- which is a great deal of markup with a great many
 * attributes -- does not have to be whitelisted.
 */
const schema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), "span", "div", "table", "tbody", "tr", "td", "th"],
  attributes: {
    ...defaultSchema.attributes,
    // `className` carries `math-inline` / `math-display` from the markdown
    // stage; without it KaTeX has nothing to find.
    span: [...(defaultSchema.attributes?.span ?? []), "className"],
    div: [...(defaultSchema.attributes?.div ?? []), "className"],
    td: [...(defaultSchema.attributes?.td ?? []), "colSpan", "rowSpan"],
    th: [...(defaultSchema.attributes?.th ?? []), "colSpan", "rowSpan"],
  },
};

/**
 * Point every image at the asset route.
 *
 * `book.md` sits one level above the chapter markdown it was stitched from,
 * so its image links are written relative to the library's `Books`
 * directory: `MacKay/001_preface_images/<hash>.jpg`.
 */
function rehypeAssets(base: string) {
  return (tree: Root) => {
    visit(tree, "element", (node: Element) => {
      if (node.tagName !== "img") return;
      const src = node.properties?.src;
      if (typeof src !== "string" || /^(https?:|data:|\/)/.test(src)) return;
      // The markdown stage percent-encodes what it resolves, so an
      // angle-bracketed path containing a space arrives as `A%20B`. Encoding
      // that again gives `A%2520B`, which resolves to a directory with a
      // literal `%20` in its name and serves nothing. Decode first so this
      // is idempotent whichever form the link was written in.
      let rel = src;
      try {
        rel = decodeURI(src);
      } catch {
        /* a literal % that is not an escape; use it as it came */
      }
      node.properties!.src = `${base}?p=${encodeURIComponent(rel)}`;
      node.properties!.loading = "lazy";
      node.properties!.decoding = "async";
    });
  };
}

export interface Rendered {
  html: string;
  /** Expressions KaTeX refused. A converter that mangles a formula shows up
   *  here before anyone reads the chapter. */
  mathErrors: number;
}

/**
 * A turn's figures, pointed at the asset route -- and nothing else.
 *
 * The only image a turn may legitimately show is one of the book's own,
 * which the lesson hands it as a path relative to the library's `Books`
 * directory. A src carrying a protocol or a leading slash was not in the
 * material it was given, so it is the model having invented a URL, and an
 * `<img>` pointed at a host of the model's choosing is fetched by the
 * reader's browser the moment the turn is displayed. Those are dropped
 * rather than rewritten: there is no reading of them that is the book's
 * figure. The path that remains is still only a request -- the asset route
 * resolves it inside the library and serves images alone.
 */
function rehypeTurnAssets(base: string) {
  return (tree: Root) => {
    visit(tree, "element", (node: Element, i, parent) => {
      if (node.tagName !== "img") return;
      const src = node.properties?.src;
      if (typeof src !== "string" || /^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(src)) {
        if (parent && typeof i === "number") {
          parent.children.splice(i, 1);
          return [SKIP, i];
        }
        return;
      }
      // Same decode-first reason as `rehypeAssets`: an angle-bracketed path
      // with a space in it arrives already percent-encoded, and encoding it
      // twice names a directory that does not exist.
      let rel = src;
      try {
        rel = decodeURI(src);
      } catch {
        /* a literal % that is not an escape; use it as it came */
      }
      node.properties!.src = `${base}?p=${encodeURIComponent(rel)}`;
      node.properties!.loading = "lazy";
      node.properties!.decoding = "async";
    });
  };
}

/**
 * One tutor turn, rendered.
 *
 * A separate pipeline from `renderMarkdown` above, because the source is a
 * different thing with different hazards and the two disagree on exactly
 * one setting that matters:
 *
 *   - **GFM tables are ON here and OFF there.** The book corpus has 24,000
 *     lines beginning with `|` that are absolute-value bars inside display
 *     math, so tables would compete with the maths and win some. A tutor
 *     turn has no display-math bars and does write pipe tables — the
 *     embedding-lookup table in 015-02 is one — so the same switch has to
 *     go the other way.
 *   - **No `rehypeRaw`.** The book's tables arrive as raw HTML and have to
 *     be parsed; a turn is a model's output and must never be able to put
 *     HTML into the page. Markdown only, then sanitize.
 *   - **Asset rewriting is narrower.** The book's own images are already
 *     trusted markup; a turn's are a model writing a path, so only a
 *     library-relative one is rewritten and everything else is dropped.
 *
 * Sanitizing runs before KaTeX for the same reason as above: KaTeX emits a
 * great deal of markup and whitelisting it is worse than not needing to.
 */
/**
 * `$$x$$` on one line becomes a fenced block, so it renders as display.
 *
 * The tutor writes its display maths inline-style — every `$$` measured in
 * its output opens and closes on the same line — and micromark reads that
 * as inline math with a doubled marker, so a centred equation comes out
 * the size of body text in the middle of a sentence. Fencing it is what
 * the author meant; the alternative is telling the model to write its
 * maths differently, which is a prompt change to fix a rendering bug.
 *
 * Only a paragraph that is *entirely* one `$$...$$` is touched. A line
 * with prose around it is genuinely inline and is left alone.
 */
function fenceDisplayMath(markdown: string): string {
  return markdown.replace(
    /^[ \t]*\$\$((?:(?!\$\$)[^\n])+)\$\$[ \t]*$/gm,
    (_m, tex: string) => `$$\n${tex.trim()}\n$$`,
  );
}

/**
 * Colour the code in a fence whose language is known.
 *
 * After the sanitizer, so the spans it adds are its own and the text inside
 * them is the text the sanitizer already passed. Python only, for now.
 */
function rehypeHighlight() {
  return (tree: Root) => {
    visit(tree, "element", (node: Element) => {
      if (node.tagName !== "code") return;
      const cls = node.properties?.className;
      const lang = Array.isArray(cls)
        ? cls.map(String).find((c) => c.startsWith("language-"))?.slice(9)
        : undefined;
      if (!lang || !PYTHON.has(lang)) return;
      if (!node.children.every((c) => c.type === "text")) return;
      const code = node.children.map((c) => (c as Text).value).join("");
      node.children = python(code).map((t): Element | Text =>
        t.kind
          ? {
              type: "element",
              tagName: "span",
              properties: { className: [`tk-${t.kind}`] },
              children: [{ type: "text", value: t.text }],
            }
          : { type: "text", value: t.text },
      );
      return SKIP;
    });
  };
}

/** Turns already rendered, by their text: a turn is rendered once, not on every read of its sitting. */
const RENDERED = new Map<string, Rendered>();

export async function renderTurn(markdown: string, assetBase: string): Promise<Rendered> {
  const key = `${assetBase}\u0000${markdown}`;
  const hit = RENDERED.get(key);
  if (hit) return hit;
  const out = await renderTurnFresh(markdown, assetBase);
  RENDERED.set(key, out);
  if (RENDERED.size > 2000) RENDERED.delete(RENDERED.keys().next().value as string);
  return out;
}

async function renderTurnFresh(markdown: string, assetBase: string): Promise<Rendered> {
  let mathErrors = 0;

  const file = await unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkMath)
    .use(remarkRehype)
    .use(rehypeSanitize, schema)
    .use(rehypeHighlight)
    .use(rehypeTurnAssets, assetBase)
    .use(rehypeKatex, {
      // A turn is not worth refusing to show because one expression came
      // back malformed — and a turn that writes bad LaTeX is a finding
      // about the tutor, so it should be visible rather than fatal.
      throwOnError: false,
      strict: false,
      trust: false,
      maxSize: 64,
      maxExpand: 256,
      errorColor: "#b4342a",
    })
    .use(() => (tree: Root) => {
      visit(tree, "element", (node: Element) => {
        const cls = node.properties?.className;
        if (Array.isArray(cls) && cls.includes("katex-error")) mathErrors += 1;
      });
    })
    .use(rehypeStringify)
    .process(fenceDisplayMath(markdown));

  return { html: String(file), mathErrors };
}

export async function renderMarkdown(markdown: string, assetBase: string): Promise<Rendered> {
  let mathErrors = 0;

  const file = await unified()
    .use(remarkParse)
    .use(remarkMath)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(rehypeSanitize, schema)
    .use(rehypeHighlight)
    .use(rehypeDollarMath)
    .use(rehypeAssets, assetBase)
    .use(rehypeKatex, {
      // A book is not worth refusing to show because one formula came back
      // malformed: the broken one is marked and the chapter still renders.
      throwOnError: false,
      strict: false,
      trust: false,
      maxSize: 64,
      maxExpand: 256,
      errorColor: "#b4342a",
    })
    .use(() => (tree: Root) => {
      visit(tree, "element", (node: Element) => {
        const cls = node.properties?.className;
        if (Array.isArray(cls) && cls.includes("katex-error")) mathErrors += 1;
      });
    })
    .use(rehypeStringify, { allowDangerousHtml: true })
    .process(markdown);

  return { html: String(file), mathErrors };
}

/* ------------------------------------------------------------------ caching */

interface Cached {
  key: string;
  toc: Toc;
  lines: string[];
}

let cache: Cached | null = null;
const htmlCache = new Map<string, Rendered>();
const pagedCache = new Map<string, { sections: PageSection[]; mathErrors: number }>();

/** Keyed by path and mtime, so a re-conversion invalidates everything
 *  without anyone having to remember to clear it. */
async function load(bookMd: string, fallbackTitle: string): Promise<Cached> {
  const key = `${bookMd}:${(await stat(bookMd)).mtimeMs}`;
  if (cache?.key === key) return cache;

  // The stitcher writes CRLF on Windows. Normalising here rather than
  // coping with it in six places: the frontmatter fence, the blank-line
  // collapse and the maths delimiters are all written against `\n`, and a
  // stray `\r` makes each of them fail quietly. It cost the book its real
  // title once -- `---\r\n` is not a frontmatter opener, so every book was
  // named after its folder.
  const text = (await readFile(bookMd, "utf8")).replace(/\r\n/g, "\n");
  const next: Cached = {
    key,
    toc: tableOfContents(text, fallbackTitle),
    lines: text.split("\n"),
  };
  cache = next;
  htmlCache.clear();
  pagedCache.clear();
  return next;
}

export async function readToc(bookMd: string, fallbackTitle: string): Promise<Toc> {
  return (await load(bookMd, fallbackTitle)).toc;
}

/**
 * The contents, plus whether the pane can show pages at all.
 *
 * One reader, because there were two: the page that renders the comparison
 * read the contents alone, so `hasPages` arrived undefined and the paged
 * view was off in the app while the route that nothing rendered reported it
 * on. A book converted before pages were recorded has no index, and one
 * whose `book.md` changed since has a stale one -- neither can be scrolled
 * against the PDF.
 */
export async function readTocForView(
  bookMd: string,
  fallbackTitle: string,
): Promise<Toc & { hasPages: boolean; pagesStale: boolean; partition: Partition | null }> {
  const [toc, index, cut] = await Promise.all([
    readToc(bookMd, fallbackTitle),
    readPageIndex(bookMd),
    readPartition(bookMd),
  ]);
  return {
    ...toc,
    hasPages: Boolean(index && !index.stale),
    pagesStale: Boolean(index?.stale),
    // A partition whose line numbers point into a book that has since been
    // rewritten is worse than none, so a stale one arrives as null.
    partition: cut && !cut.stale ? cut : null,
  };
}

/** One chapter of pure markdown: no frontmatter, no markers, nothing this
 *  system wrote. */
export async function chapterMarkdown(
  bookMd: string,
  fallbackTitle: string,
  i: number,
): Promise<string | null> {
  const { toc, lines } = await load(bookMd, fallbackTitle);
  const c = toc.chapters[i - 1];
  if (!c) return null;
  return stripMeta(lines.slice(c.startLine - 1, c.endLine).join("\n")).trim();
}

/* --------------------------------------------------------------- the pages */

export interface PageMark {
  n: number;
  printed: string | null;
  line: number;
  endLine: number;
}

export interface PageIndex {
  pages: PageMark[];
  /** The index records the book's size when it was written. If the book has
   *  changed since, the line numbers point somewhere else entirely, and
   *  showing pages that are confidently wrong is worse than showing none. */
  stale: boolean;
}

/** The page index `pageassemble` writes beside `book.md`, or null for a book
 *  converted before pages were recorded. */
export async function readPageIndex(bookMd: string): Promise<PageIndex | null> {
  const at = path.join(path.dirname(bookMd), "page_index.json");
  try {
    const raw = JSON.parse(await readFile(at, "utf8")) as {
      book_lines?: number;
      book_bytes?: number;
      pages?: { n: number; printed?: string | null; line: number; end_line: number }[];
    };
    if (!raw.pages?.length) return null;

    // Compare against the book as this module reads it: line endings
    // normalised. A book written with CRLF is longer on disk than the byte
    // count recorded beside it, and comparing raw bytes called every such
    // index stale -- which silently turned the paged view off.
    const text = (await readFile(bookMd, "utf8")).replace(/\r\n/g, "\n");
    const lines = text.split("\n").length - 1;
    const stale =
      raw.book_lines !== lines || raw.book_bytes !== Buffer.byteLength(text, "utf8");

    return {
      stale,
      pages: raw.pages.map((p) => ({
        n: p.n,
        printed: p.printed ?? null,
        line: p.line,
        endLine: p.end_line,
      })),
    };
  } catch {
    return null;
  }
}

export interface PageSection {
  /** The PDF page this came from, or null for the chapter's own heading. */
  n: number | null;
  printed: string | null;
  html: string;
}

/**
 * One chapter, rendered a page at a time.
 *
 * Splitting at page boundaries is safe because the converter does no work
 * across them -- each page's blocks are self-contained, so no table, fence
 * or paragraph is cut in half. That is measured, not assumed; it is the
 * same property that makes page batches free.
 *
 * The lines between page ranges -- the chapter heading and its marker --
 * lead the chapter as a section belonging to no page.
 */
export async function chapterPages(
  bookMd: string,
  fallbackTitle: string,
  i: number,
  assetBase: string,
): Promise<{ sections: PageSection[]; mathErrors: number } | null> {
  const { key, toc, lines } = await load(bookMd, fallbackTitle);
  const c = toc.chapters[i - 1];
  if (!c) return null;

  const ck = `${key}:${i}:paged`;
  const hit = pagedCache.get(ck);
  if (hit) return hit;

  const index = await readPageIndex(bookMd);
  if (!index || index.stale) return null;

  const mine = index.pages
    .filter((p) => p.line >= c.startLine && p.line <= c.endLine)
    .sort((a, b) => a.line - b.line);
  if (!mine.length) return null;

  const slice = async (from: number, to: number): Promise<string> =>
    stripMeta(lines.slice(from - 1, to).join("\n")).trim();

  const sections: PageSection[] = [];
  let mathErrors = 0;

  const lead = await slice(c.startLine, mine[0].line - 1);
  if (lead) {
    const r = await renderMarkdown(lead, assetBase);
    mathErrors += r.mathErrors;
    sections.push({ n: null, printed: null, html: r.html });
  }

  for (const p of mine) {
    const md = await slice(p.line, p.endLine);
    if (!md) continue;
    const r = await renderMarkdown(md, assetBase);
    mathErrors += r.mathErrors;
    sections.push({ n: p.n, printed: p.printed, html: r.html });
  }

  const out = { sections, mathErrors };
  pagedCache.set(ck, out);
  return out;
}

export async function chapterHtml(
  bookMd: string,
  fallbackTitle: string,
  i: number,
  assetBase: string,
): Promise<Rendered | null> {
  const { key } = await load(bookMd, fallbackTitle);
  const ck = `${key}:${i}`;
  const hit = htmlCache.get(ck);
  if (hit) return hit;

  const md = await chapterMarkdown(bookMd, fallbackTitle, i);
  if (md === null) return null;
  const out = await renderMarkdown(md, assetBase);
  htmlCache.set(ck, out);
  return out;
}
