/** `/api/render` takes this many parts in one request. */
const RENDER_BATCH = 64;

/** Markdown to HTML through the app's renderer, in order. */
export async function renderParts(slug: string, parts: string[]): Promise<string[]> {
  const out: string[] = [];
  for (let i = 0; i < parts.length; i += RENDER_BATCH) {
    const r = await fetch("/api/render", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ slug, parts: parts.slice(i, i + RENDER_BATCH) }),
    });
    const body = (await r.json()) as { html?: string[]; error?: string };
    if (!body.html) throw new Error(body.error ?? "The text could not be rendered.");
    out.push(...body.html);
  }
  return out;
}
