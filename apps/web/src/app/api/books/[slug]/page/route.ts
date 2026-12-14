import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";

export const dynamic = "force-dynamic";

/**
 * One crawled page, as it was saved.
 *
 * Two modes, because there are two questions. `?render=1` shows the page;
 * without it the response is `text/plain` and shows the markup.
 *
 * **Rendering somebody else's HTML from your own origin is the thing to
 * get right here.** Served as plain `text/html` it would run on this
 * app's origin — its scripts could read this origin's storage and call
 * this app's own routes, which answer to whatever can reach them. The
 * answer is not to refuse to render it. It is to give the document an
 * opaque origin: `Content-Security-Policy: sandbox` applies the sandbox
 * flags to the response itself, so the isolation holds no matter how the
 * document is loaded, rather than depending on the embedding page
 * remembering to ask for it.
 *
 * `allow-scripts` is granted and `allow-same-origin` is not. That pair is
 * the safe one — scripts run, but in an origin of their own, so there is
 * no `document.cookie`, no `localStorage` and no same-origin fetch back
 * into this app. (The two together would undo the sandbox entirely, which
 * is the mistake worth naming in a comment rather than rediscovering.)
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const url = new URL(req.url);
  const rel = url.searchParams.get("file") ?? "";
  const render = url.searchParams.get("render") === "1";
  if (!rel) return NextResponse.json({ error: "file required" }, { status: 400 });

  const book = await findBook(slug);
  if (!book) return NextResponse.json({ error: "no such source" }, { status: 404 });
  if (book.kind !== "site") {
    return NextResponse.json(
      { error: `A ${book.kind} has no crawled pages.` },
      { status: 400 },
    );
  }

  const root = path.resolve(book.dir, "pages");
  const full = path.resolve(book.dir, rel);
  if (full !== path.normalize(full) || !full.startsWith(root + path.sep)) {
    return NextResponse.json({ error: "not a saved page" }, { status: 400 });
  }

  let html: string;
  try {
    html = await readFile(full, "utf8");
  } catch {
    return NextResponse.json({ error: "no such saved page" }, { status: 404 });
  }

  if (!render) {
    return new NextResponse(html, {
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "content-disposition": `inline; filename="${path.basename(full)}.txt"`,
        "x-content-type-options": "nosniff",
      },
    });
  }

  return new NextResponse(await withBase(book.dir, rel, html), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      // The isolation, on the response rather than on whoever embeds it.
      "content-security-policy": "sandbox allow-scripts allow-popups",
      "x-content-type-options": "nosniff",
      // Not a page to index or to keep in a shared cache.
      "x-robots-tag": "noindex, nofollow",
      "cache-control": "private, no-store",
    },
  });
}

/**
 * The saved markup with a `<base>` pointing at where it came from.
 *
 * Without this the page renders unstyled: a saved document's stylesheets
 * and images are usually relative paths, and relative to *this* route they
 * are nothing. With it they resolve against the original site, which is
 * the honest trade and worth stating plainly — **the markup is the
 * archive, the styling is live.** If the site changes its CSS the saved
 * page will look different tomorrow, and if the site disappears it will
 * render bare. The text, which is what the archive is for, is in the file
 * either way.
 */
async function withBase(dir: string, rel: string, html: string): Promise<string> {
  let origin = "";
  try {
    const rec = JSON.parse(await readFile(path.join(dir, "pages.json"), "utf8")) as {
      pages?: { file?: string; url?: string }[];
    };
    origin = rec.pages?.find((p) => p.file === rel.replace(/\\/g, "/"))?.url ?? "";
  } catch {
    origin = "";
  }
  if (!origin || /<base\s/i.test(html)) return html;

  // The page's own CSP has to go, and this is the reason rather than a
  // convenience.
  //
  // `42exam.net` ships `default-src 'self'; style-src 'self' …;
  // script-src 'self'; base-uri 'self'`. On its own origin that is correct
  // and worth having. Served from here, every `'self'` means *this* app:
  // `base-uri 'self'` makes the browser ignore the `<base>` below, so
  // `css/main.css` resolves against localhost and 404s, and `style-src`
  // would have refused the real one even if it had resolved. The page came
  // out as unstyled text and the cause was a header written by someone
  // defending a site they had no idea was being read from a copy.
  //
  // Dropping it costs nothing that was protecting anything here: a CSP in
  // the document guards the document's own origin against injection, and
  // this document has an opaque origin of its own. What actually isolates
  // it is the `Content-Security-Policy: sandbox` on the *response*, which
  // the document cannot weaken — that one stays.
  html = html.replace(
    /<meta[^>]+http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi,
    "<!-- the page's own CSP, removed: see withBase() -->",
  );

  const tag = `<base href="${origin.replace(/"/g, "&quot;")}">`;
  // After `<head>` when there is one, so the base precedes the links it
  // has to resolve; prepended otherwise, since a document without a head
  // still gets one implicitly and a leading `<base>` lands inside it.
  const head = html.match(/<head[^>]*>/i);
  return head
    ? html.slice(0, head.index! + head[0].length) + tag +
      html.slice(head.index! + head[0].length)
    : tag + html;
}
