import path from "node:path";

import { findBook } from "@/lib/library";
import { STATE } from "@/lib/pipeline";
import { bookSlug } from "@/lib/state";
import { sendFile } from "@/lib/sendfile";

export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = {
  ".png": "image/png", ".mp4": "video/mp4", ".wav": "audio/wav", ".ogg": "audio/ogg", ".html": "text/html; charset=utf-8",
};

/** A file of a unit's story (a scene's video, frame, voice or page), from `story/media/<unit>/`. */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string; unit: string }> }) {
  const { slug, unit } = await params;
  if (!/^\d{3}-\d{2}$/.test(unit)) return new Response("no such unit", { status: 404 });
  const book = await findBook(slug);
  if (!book?.bookMd) return new Response("no such source", { status: 404 });
  const f = new URL(req.url).searchParams.get("f") ?? "";
  const home = path.join(STATE, await bookSlug(book.bookMd), "story", "media", unit);
  const full = path.resolve(home, f);
  const type = TYPES[path.extname(full).toLowerCase()];
  if (!type || f.includes("..") || !full.startsWith(home + path.sep)) return new Response("no such file", { status: 404 });
  try {
    return await sendFile(full, type, req);
  } catch {
    return new Response("no such file", { status: 404 });
  }
}
