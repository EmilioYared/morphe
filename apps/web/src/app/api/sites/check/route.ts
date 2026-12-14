import { NextResponse } from "next/server";

import { pyJson } from "@/lib/pipeline";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Ask a site whether it may be crawled, and make nothing.
 *
 * Separate from the crawl so the answer can be shown before anything
 * exists: finding out that a host refuses *after* creating a folder and a
 * job leaves an empty source on the shelf and a page that has to explain
 * itself. Answered by the crawler's own robots parser, so the desk and the
 * crawl cannot disagree about what a site allows.
 */
export async function POST(req: Request) {
  const { url } = (await req.json().catch(() => ({}))) as { url?: string };
  const raw = (url ?? "").trim();
  if (!raw) return NextResponse.json({ error: "a URL to ask about" }, { status: 400 });

  let parsed: URL;
  try {
    parsed = new URL(raw.includes("://") ? raw : `https://${raw}`);
  } catch {
    return NextResponse.json({ error: `Not a URL: ${raw}` }, { status: 400 });
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return NextResponse.json(
      { error: `${parsed.protocol} is not something to crawl.` },
      { status: 400 },
    );
  }

  try {
    return NextResponse.json(
      await pyJson("crawl.py", ["--check", parsed.toString(), "--json"], 60_000),
    );
  } catch (e) {
    return NextResponse.json(
      { error: `Could not reach ${parsed.hostname}: ${e instanceof Error ? e.message : e}` },
      { status: 502 },
    );
  }
}
