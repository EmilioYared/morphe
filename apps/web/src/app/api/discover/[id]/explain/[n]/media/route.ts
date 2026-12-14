import path from "node:path";

import { DISCOVERIES, validId } from "@/lib/discover";
import { sendFile } from "@/lib/sendfile";

export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = { ".png": "image/png", ".mp4": "video/mp4", ".wav": "audio/wav" };

/** A file of a finding told in Manim (a beat's video, frame or voice), from `<id>.explain-<n>-media/`. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string; n: string }> }) {
  const { id, n } = await params;
  if (!validId(id) || !/^\d{1,2}$/.test(n)) return new Response("no such claim", { status: 404 });
  const f = new URL(req.url).searchParams.get("f") ?? "";
  const home = path.join(DISCOVERIES, `${id}.explain-${n}-media`);
  const full = path.resolve(home, f);
  const type = TYPES[path.extname(full).toLowerCase()];
  if (!type || f.includes("..") || !full.startsWith(home + path.sep)) return new Response("no such file", { status: 404 });
  try {
    return await sendFile(full, type, req);
  } catch {
    return new Response("no such file", { status: 404 });
  }
}
