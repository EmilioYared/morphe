import { createWriteStream, existsSync } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline as pump } from "node:stream/promises";
import { NextResponse } from "next/server";

import { SHELF, createBookSource } from "@/lib/library";
import { kaggleReady, outline, startConvert } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

/**
 * Put a PDF in and let it run.
 *
 * Takes either an uploaded file or a path to one already on this machine --
 * a path for the 600-page books, where pushing 60 MB through localhost to
 * reach a server on the same disk is work for nothing.
 *
 * The outline runs first, because local assembly needs it and it costs
 * three seconds. It no longer decides whether to convert. The kernel cuts
 * flat page batches and knows nothing about chapters, so a contents list
 * that does not parse costs nothing: every page converts either way, and
 * the outline is applied afterwards and can be fixed and re-applied for
 * free. Blocking on it would only refuse readable books.
 */
export async function POST(req: Request) {
  try {
    const { pdf, title, kind } = await intake(req);
    if (!existsSync(pdf)) {
      return NextResponse.json({ error: `No such PDF: ${pdf}` }, { status: 400 });
    }

    const source = await createBookSource(pdf, title, kind);
    const probe = await outline(pdf, source.dir, kind);
    const chapters = Number.parseInt(/(\d+)\s+chapters?/.exec(probe.output)?.[1] ?? "", 10) || 0;

    if (!kaggleReady()) {
      return NextResponse.json({
        ...source,
        pdf,
        chapters,
        started: false,
        outline: probe.output.slice(-4000),
        error: "No Kaggle credentials found at ~/.kaggle/credentials.json.",
      });
    }

    const job = await startConvert(pdf, source.dir, kind);
    return NextResponse.json({
      ...source,
      pdf,
      chapters,
      started: true,
      job,
      outline: probe.output.slice(-4000),
      // Worth saying, not worth refusing over: the pages convert regardless,
      // and the outline is re-appliable locally once corrected.
      warning:
        kind === "book" && (!probe.ok || chapters < 2)
          ? "The printed contents did not parse into chapters. The pages are converting anyway; the chapter split can be fixed and re-applied locally afterwards."
          : undefined,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}

/** Either a path to a PDF already here, or one uploaded and saved to the
 *  shelf beside the other source PDFs. */
type Kind = "book" | "paper";

/** Only the two intakes exist; anything else is a typo, not a new kind. */
const asKind = (v: unknown): Kind => (v === "paper" ? "paper" : "book");

async function intake(req: Request): Promise<{ pdf: string; title?: string; kind: Kind }> {
  const ctype = req.headers.get("content-type") ?? "";

  if (ctype.includes("application/json")) {
    const { path: given, kind } = (await req.json()) as { path?: string; kind?: string };
    if (!given?.trim()) throw new Error("Give a path to a PDF.");
    const pdf = path.resolve(given.trim().replace(/^"|"$/g, ""));
    if (!/\.pdf$/i.test(pdf)) throw new Error("That is not a PDF.");
    return { pdf, kind: asKind(kind) };
  }

  const form = await req.formData();
  const file = form.get("file");
  const kind = asKind(form.get("kind"));
  if (!(file instanceof File)) throw new Error("No file in the upload.");
  if (!/\.pdf$/i.test(file.name)) throw new Error("That is not a PDF.");

  await mkdir(SHELF, { recursive: true });
  const dest = path.join(SHELF, path.basename(file.name));
  if (existsSync(dest) && (await stat(dest)).size === file.size) {
    // Same name, same size: already on the shelf, so keep the copy there.
    return { pdf: dest, title: file.name, kind };
  }
  await pump(Readable.fromWeb(file.stream() as never), createWriteStream(dest));
  return { pdf: dest, title: file.name, kind };
}
