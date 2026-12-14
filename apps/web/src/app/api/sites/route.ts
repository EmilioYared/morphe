import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

import { SITES_DIR } from "@/lib/library";
import { pyJson, startCrawl } from "@/lib/pipeline";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** A folder name derived from a host. Checked, never sanitised silently. */
const SAFE = /^[a-z0-9][a-z0-9.-]{0,80}$/;

/**
 * Crawl a website.
 *
 * The URL is parsed here and robots.txt is read before a folder exists,
 * because a site that refuses to be crawled should be refused at the
 * intake rather than after a source and a job have been made for it.
 *
 * The crawl itself is detached: it is one request at a time with a pause
 * between them, so even a small site takes longer than a web request
 * should, and a large one takes hours.
 */
export async function POST(req: Request) {
  // Everything, including the parts that look like they cannot throw. A
  // handler that throws past its own error handling returns an empty 500,
  // and an empty 500 is the one failure that tells you nothing at all —
  // which cost a long detour here when the real fault was two missing
  // packages in the venv the server runs.
  try {
    return await crawlSite(req);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) },
      { status: 500 },
    );
  }
}

async function crawlSite(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    url?: string;
    name?: string;
    maxPages?: number;
    maxDepth?: number;
    delay?: number;
    obeyRobots?: boolean;
  };

  const raw = (body.url ?? "").trim();
  if (!raw) return NextResponse.json({ error: "a URL to start from" }, { status: 400 });

  let url: URL;
  try {
    url = new URL(raw.includes("://") ? raw : `https://${raw}`);
  } catch {
    return NextResponse.json({ error: `Not a URL: ${raw}` }, { status: 400 });
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return NextResponse.json(
      { error: `${url.protocol} is not something to crawl.` },
      { status: 400 },
    );
  }

  // The folder is named from the host, because a page title changes and a
  // folder name is a slug other things remember.
  const name = (body.name ?? url.hostname.replace(/^www\./, "")).trim().toLowerCase();
  if (!SAFE.test(name)) {
    return NextResponse.json({ error: `"${name}" will not do as a folder name.` },
                             { status: 400 });
  }

  const dir = path.join(SITES_DIR, name);
  if (existsSync(path.join(dir, "pages.json"))) {
    return NextResponse.json(
      { error: `${name} has already been crawled. Delete it, or pick another name.` },
      { status: 409 },
    );
  }

  // Ask the site before making anything. `crawl.py --check` answers from
  // its own robots parser, so the desk and the crawl cannot disagree about
  // whether a site allows this.
  let check: { allowed?: boolean; delay?: number; why?: string };
  try {
    check = await pyJson("crawl.py", ["--check", url.toString(), "--json"], 60_000);
  } catch (e) {
    return NextResponse.json(
      { error: `Could not reach ${url.hostname}: ${e instanceof Error ? e.message : e}` },
      { status: 502 },
    );
  }
  // `robots.txt` is the default and not a gate. It is answered up front so
  // the desk can say what the site asked for, and a caller who has read
  // that and still wants the pages passes `obeyRobots: false` — the pages
  // are ones a browser would serve them either way.
  const obeyRobots = body.obeyRobots !== false;
  if (check.allowed === false && obeyRobots) {
    return NextResponse.json(
      {
        error:
          `${url.hostname} lists the start URL in its robots.txt as one crawlers ` +
          `should skip. Crawl it anyway by asking again without robots.txt, or ` +
          `start from a path it does not list.`,
        robots: "disallowed",
      },
      { status: 409 },
    );
  }

  const maxPages = clamp(body.maxPages, 1, 5000, 500);
  const maxDepth = clamp(body.maxDepth, 0, 12, 6);
  // A floor, low enough not to be in the way and not zero: requests from
  // one address with no gap between them is what gets the address
  // rate-limited, and the crawl then stops having read what you wanted.
  const delay = Math.max(0.1, Math.min(30, Number(body.delay) || 1));

  try {
    await mkdir(dir, { recursive: true });
    const job = await startCrawl(url.toString(), dir, maxPages, maxDepth,
                                 delay, obeyRobots);
    return NextResponse.json({
      slug: encodeURIComponent(name),
      dir,
      start: url.toString(),
      host: url.hostname,
      maxPages,
      maxDepth,
      delay: Math.max(delay, obeyRobots ? check.delay ?? 0 : 0),
      askedFor: check.delay ?? 0,
      obeyRobots,
      job,
      started: true,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) },
                             { status: 500 });
  }
}

function clamp(v: unknown, lo: number, hi: number, dflt: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : dflt;
}
