import path from "node:path";

import { INGEST } from "@/lib/pipeline";
import { sendFile } from "@/lib/sendfile";

export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = {
  ".png": "image/png", ".jpg": "image/jpeg", ".mp4": "video/mp4", ".webm": "video/webm", ".wav": "audio/wav", ".ogg": "audio/ogg",
  ".html": "text/html; charset=utf-8",
};
const MEDIA = path.join(INGEST, "sandbox", "runs", "media");

/** A frame or a video a sandbox run made, by its path under `sandbox/runs/media/`. */
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams.get("p") ?? "";
  const full = path.resolve(MEDIA, p);
  const type = TYPES[path.extname(full).toLowerCase()];
  if (!type || !full.startsWith(MEDIA + path.sep) || p.includes("..")) return new Response("no such file", { status: 404 });
  try {
    const extra: Record<string, string> = {};
    if (type.startsWith("text/html")) extra["content-security-policy"] = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:";
    return await sendFile(full, type, req, extra);
  } catch {
    return new Response("no such file", { status: 404 });
  }
}
