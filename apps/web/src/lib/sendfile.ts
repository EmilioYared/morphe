import { open, stat } from "node:fs/promises";

/**
 * A file as a response, whole or the part a `Range` header asks for. A browser asks a video for
 * ranges: to read its length and first frame, and to jump to a point in it. Served whole, every
 * video on a page was downloaded entire before it could show anything, and a jump could fetch it
 * again.
 */
export async function sendFile(full: string, type: string, req: Request, extra: Record<string, string> = {}): Promise<Response> {
  const size = (await stat(full)).size;
  const headers: Record<string, string> = { "content-type": type, "accept-ranges": "bytes", "cache-control": "max-age=3600", ...extra };
  const want = parseRange(req.headers.get("range"), size);
  if (want === "bad") return new Response(null, { status: 416, headers: { ...headers, "content-range": `bytes */${size}` } });
  const [start, end] = want ?? [0, size - 1];
  const length = size === 0 ? 0 : end - start + 1;
  const body = new Uint8Array(length);
  if (length) {
    const fh = await open(full, "r");
    try {
      await fh.read(body, 0, length, start);
    } finally {
      await fh.close();
    }
  }
  if (!want) return new Response(body, { status: 200, headers: { ...headers, "content-length": String(length) } });
  return new Response(body, { status: 206, headers: { ...headers, "content-length": String(length), "content-range": `bytes ${start}-${end}/${size}` } });
}

/** One byte range out of a `Range` header: [start, end], inclusive; null for the whole file;
 *  "bad" when it cannot be met. Only the first of several ranges is served. */
export function parseRange(header: string | null, size: number): [number, number] | null | "bad" {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  let start: number;
  let end: number;
  if (m[1] === "") {
    // The last n bytes.
    const n = Number(m[2]);
    if (n === 0) return "bad";
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) return "bad";
  return [start, end];
}
