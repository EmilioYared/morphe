import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";
import { pyJson } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

const FIG = /^[\w.-]{1,120}\.(png|jpe?g|gif|webp|svg)$/i;
const MAX = 4_000_000;
const MAX_FIGS = 40_000_000;

/**
 * Add to a document already cut into units: `{text, title?, figures?}`, read as the intake reads it
 * (`lib/docread.ts`). The text becomes new units after the last (`partition.py --add`, `extend`): every
 * unit already there keeps its lines, its id and what was made from it. A figure whose name is taken by
 * a different image is kept under a new name, and its links follow.
 */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const book = await findBook(slug);
  if (!book?.bookMd) return NextResponse.json({ error: "no such source" }, { status: 404 });
  if (book.kind !== "custom") return NextResponse.json({ error: "only a document can be added to" }, { status: 400 });
  const b = (await req.json().catch(() => null)) as { text?: string; title?: string; figures?: { name?: string; data?: string }[] } | null;
  let text = String(b?.text ?? "");
  if (!text.trim()) return NextResponse.json({ error: "there is nothing to add" }, { status: 400 });
  if (text.length > MAX) return NextResponse.json({ error: "that is more text than can be added at once (4 MB)" }, { status: 413 });
  const figures = Array.isArray(b?.figures) ? b.figures : [];
  let bytes = 0;
  for (const f of figures) {
    if (!FIG.test(String(f?.name ?? "")) || typeof f?.data !== "string") return NextResponse.json({ error: `not a figure: ${String(f?.name)}` }, { status: 400 });
    bytes += Math.floor((f.data.length * 3) / 4);
  }
  if (bytes > MAX_FIGS) return NextResponse.json({ error: "more figures than can be added at once (40 MB)" }, { status: 413 });

  const dir = book.dir;
  const folder = path.basename(dir);
  const figs = path.join(dir, "figs");
  if (figures.length) await mkdir(figs, { recursive: true });
  for (const f of figures) {
    const want = String(f.name);
    const data = Buffer.from(String(f.data), "base64");
    let name = want;
    for (let k = 2; ; k++) {
      const held = await readFile(path.join(figs, name)).catch(() => null);
      if (!held || held.equals(data)) break;
      name = want.replace(/(\.[^.]+)$/, `-${k}$1`);
    }
    await writeFile(path.join(figs, name), data);
    if (name !== want) text = text.split(`<FIGS>/${want}>`).join(`<FIGS>/${name}>`);
  }
  text = text.replaceAll("<FIGS>/", `${folder}/figs/`);

  const tmp = path.join(os.tmpdir(), `ke-add-${Date.now().toString(36)}.md`);
  await writeFile(tmp, text, "utf8");
  try {
    const args = [book.bookMd, "--add", tmp, ...(b?.title?.trim() ? ["--title", b.title.trim()] : [])];
    const r = await pyJson<{ added: string[]; chapters: number[]; units: number }>("partition.py", args, 120_000);
    return NextResponse.json(r);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: msg.split("\n").filter(Boolean).pop() ?? msg }, { status: 400 });
  } finally {
    await rm(tmp, { force: true });
  }
}
