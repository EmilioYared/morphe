/**
 * The intake page's half of the roadmap link, in the browser: when a source was started from a roadmap
 * resource, say which source it became. A failure here costs only the link, never the intake.
 */
export async function linkRoadmap(roadmap: string | undefined, slug: string | undefined): Promise<void> {
  if (!roadmap || !slug) return;
  await fetch("/api/roadmap", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ link: { id: roadmap, slug } }),
  }).catch(() => undefined);
}
