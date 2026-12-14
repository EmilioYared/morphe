import { existsSync } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";

import { COURSES_DIR } from "@/lib/library";
import { kaggleReady, pyJson, startCourse } from "@/lib/pipeline";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** A folder name the server will create. No separators, no traversal. */
const SAFE = /^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,80}$/;

export interface HybridItem {
  path: string;
  type: "pdf" | "md";
  title: string;
  from?: string;
  bytes?: number;
}

/**
 * A hybrid source: Markdown files, PDFs and folders of them, in the order given (`hybridsource.py`).
 *
 * `{act: "expand", paths}` says what chapters those files and folders give, in order, without making
 * anything: a folder stands for its own Markdown and PDFs, by name. `{act: "create", title, items}`
 * makes the source in that order: its Markdown is read at once, and if it has PDFs they are converted
 * on Kaggle in one job (`course.py --convert`). A source of Markdown alone is ready when this answers.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    act?: string;
    paths?: string[];
    title?: string;
    name?: string;
    items?: HybridItem[];
  };

  if (body.act === "expand") {
    const paths = (body.paths ?? []).map((p) => String(p).trim().replace(/^"|"$/g, "")).filter(Boolean);
    if (!paths.length) return NextResponse.json({ error: "Give a file or a folder." }, { status: 400 });
    try {
      return NextResponse.json(await pyJson("hybridsource.py", ["--expand", ...paths], 60_000));
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
    }
  }

  if (body.act !== "create") return NextResponse.json({ error: "act must be expand or create" }, { status: 400 });

  const title = (body.title ?? "").trim();
  const items = (body.items ?? []).filter((x) => x && typeof x.path === "string" && (x.type === "pdf" || x.type === "md"));
  if (!title) return NextResponse.json({ error: "Give the source a title." }, { status: 400 });
  if (!items.length) return NextResponse.json({ error: "Nothing to make a source of." }, { status: 400 });
  const name = (body.name ?? title).replace(/[^A-Za-z0-9 ._()-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  if (!SAFE.test(name)) {
    return NextResponse.json({ error: `"${title}" will not do as a folder name; start it with a letter or a digit.` }, { status: 400 });
  }
  const dir = path.join(COURSES_DIR, name);
  if (existsSync(path.join(dir, "course.json"))) {
    return NextResponse.json({ error: `A source already exists at ${name}. Pick another title.` }, { status: 409 });
  }

  try {
    const made = await pyJson<{ needs_convert: boolean; chapters: number; pdfs: number; markdown: number; read: { missing_images: Record<string, string[]> } }>(
      "hybridsource.py",
      ["--create", dir, "--title", title],
      240_000,
      JSON.stringify(items.map((x) => ({ path: x.path, type: x.type, title: (x.title ?? "").trim() }))),
    );
    // PDFs go to Kaggle now if it is linked; otherwise the source waits on its Convert stage.
    const kaggle = made.needs_convert && kaggleReady();
    const job = kaggle ? await startCourse(dir) : null;
    return NextResponse.json({
      slug: encodeURIComponent(name),
      title,
      ...made,
      converting: Boolean(job),
      waiting_for_kaggle: made.needs_convert && !kaggle,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
