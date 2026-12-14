/** The frontends the app can be drawn in, for server and browser alike (`lib/frontend.ts` reads the cookie). */
export const FRONTENDS = [
  {
    id: "stationery",
    name: "Stationery",
    line: "MORPHE's own: a sheet on a desk, binder tabs down the left, black ink on paper. Light or dark.",
  },
  {
    id: "philos",
    name: "Philos",
    line: "The whole window, dark: thin white lines, yellow capitals, numbered labels, a console at the foot.",
  },
] as const;

export type Frontend = (typeof FRONTENDS)[number]["id"];

export const FRONTEND_COOKIE = "morphe.frontend";

export function isFrontend(v: unknown): v is Frontend {
  return typeof v === "string" && FRONTENDS.some((f) => f.id === v);
}

/** Switch this browser to another frontend and redraw the whole app in it. */
export async function switchFrontend(to: Frontend): Promise<void> {
  const r = await fetch("/api/frontend", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ frontend: to }),
  });
  if (!r.ok) throw new Error(`Switching answered ${r.status}`);
  // The shell, the stylesheet's scope and the theme all change, so the page is drawn afresh.
  window.location.reload();
}
