import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { NextResponse } from "next/server";

import { REPO } from "@/lib/library";

export const dynamic = "force-dynamic";

const STATE = path.join(REPO, "packages", "tutor", "state");
/** The manual is the app's own (built beside its code by `npm run manual`), not the data's: read from the
 *  checkout the app runs from, whatever KE_ROOT points the data at. */
const MANUAL = path.resolve(process.cwd(), "..", "..", "docs", "MORPHE.md");
const MAX = 4_000_000;
/** A folder's figures: image files by a plain name, at most 40 MB together. */
const FIG = /^[\w.-]{1,120}\.(png|jpe?g|gif|webp|svg)$/i;
const MAX_FIGS = 40_000_000;

/** A source's name from its title: lower case, words joined by hyphens. */
export function slugOf(title: string): string {
  return title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}

/** The manual's source as How it works shows it: whether it is on the shelf, whether it holds the
 *  manual as it is now, and whether it is cut into units. */
export async function GET() {
  const slug = slugOf("MORPHE, the manual");
  const dir = path.join(STATE, slug);
  const [book, manual, part] = await Promise.all([
    readFile(path.join(dir, "book.md"), "utf8").catch(() => null),
    readFile(MANUAL, "utf8").catch(() => null),
    readFile(path.join(dir, "partition.json"), "utf8").then((t) => JSON.parse(t) as { units?: { id: string; start_line: number; end_line: number; role?: string }[] }).catch(() => null),
  ]);
  if (book === null) return NextResponse.json({ slug, exists: false });
  const body = book.replace(/\r\n/g, "\n").replace(/^---\n[\s\S]*?\n---\n\n?/, "");
  const current = manual !== null && body.trim() === manual.replace(/\r\n/g, "\n").trim();
  return NextResponse.json({ slug, exists: true, current, partitioned: Boolean(part?.units?.length) });
}

/**
 * Put a document in: `{title, text}`, or `{manual: true}` for this system's own manual. The text is
 * kept as it is under a header naming the source (`book.md`), and `document.json` registers it so
 * the shelf lists it; a document of the same name is refreshed, any other kind's is refused.
 */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as {
    title?: string;
    text?: string;
    manual?: boolean;
    /** A folder added to a document (components/n/DocumentAdd.tsx): the images its chapters show, base64, each linked
     *  in the text as `<FIGS>/<name>`, which becomes this source's own `figs/` folder. */
    figures?: { name?: string; data?: string }[];
  } | null;
  let title = String(b?.title ?? "").trim();
  let text = String(b?.text ?? "");
  if (b?.manual) {
    title = "MORPHE, the manual";
    text = await readFile(MANUAL, "utf8").catch(() => "");
    if (!text) return NextResponse.json({ error: "docs/MORPHE.md is missing: run npm run manual in apps/web" }, { status: 404 });
  }
  const slug = slugOf(title);
  if (!slug) return NextResponse.json({ error: "a document needs a title" }, { status: 400 });
  if (!text.trim()) return NextResponse.json({ error: "the document is empty" }, { status: 400 });
  if (text.length > MAX) return NextResponse.json({ error: "that is more text than a document takes (4 MB)" }, { status: 413 });
  const dir = path.join(STATE, slug);
  for (const other of ["playlist.json", "codebase.json", "lesson.json"]) {
    const held = await readFile(path.join(dir, other)).then(() => true).catch(() => false);
    if (held) return NextResponse.json({ error: `"${slug}" is already another kind of source` }, { status: 409 });
  }
  const figures = Array.isArray(b?.figures) ? b.figures : [];
  let figBytes = 0;
  for (const f of figures) {
    if (!FIG.test(String(f?.name ?? "")) || typeof f?.data !== "string") {
      return NextResponse.json({ error: `not a figure: ${String(f?.name)}` }, { status: 400 });
    }
    figBytes += Math.floor((f.data.length * 3) / 4);
  }
  if (figBytes > MAX_FIGS) return NextResponse.json({ error: "more figures than a document takes (40 MB)" }, { status: 413 });
  // A folder's figures are linked as `<FIGS>/<name>` and kept in the source's own `figs/`; they are served
  // by a path from the state directory (`figureInSource`), as a book's images are from its shelf.
  const body = text.replace(/\r\n/g, "\n").replace(/^---\n[\s\S]*?\n---\n/, "").replaceAll("<FIGS>/", `${slug}/figs/`);
  const head = `---\nbook: "${slug}"\ntitle: ${JSON.stringify(title)}\nkind: "document"\n---\n\n`;
  await mkdir(dir, { recursive: true });
  const before = await readFile(path.join(dir, "book.md"), "utf8").catch(() => null);
  await writeFile(path.join(dir, "book.md"), head + body, "utf8");
  if (figures.length) {
    await mkdir(path.join(dir, "figs"), { recursive: true });
    for (const f of figures) await writeFile(path.join(dir, "figs", String(f.name)), Buffer.from(String(f.data), "base64"));
  }
  await writeFile(path.join(dir, "document.json"), JSON.stringify({ title, kind: "document", bytes: Buffer.byteLength(body), put: new Date().toISOString(), manual: Boolean(b?.manual) }, null, 1), "utf8");
  return NextResponse.json({ slug, title, refreshed: before !== null, changed: before !== head + body });
}
