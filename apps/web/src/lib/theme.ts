/**
 * The stationery's theme: light, dark, or the browser's. Kept in `localStorage` as `n.theme`
 * ("light" or "dark"; absent means the browser's), set on <html> as `data-theme`, and announced by
 * the THEME event so the rail's button and Settings stay in step. The root layout sets it before the
 * page paints, from the same key.
 */
export type ThemeChoice = "light" | "dark" | "browser";

export const THEME = "n:theme";
const KEY = "n.theme";

export function readTheme(): ThemeChoice {
  try {
    const t = localStorage.getItem(KEY);
    return t === "light" || t === "dark" ? t : "browser";
  } catch {
    return "browser";
  }
}

export function setTheme(choice: ThemeChoice): void {
  try {
    if (choice === "browser") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    /* For this visit. */
  }
  const dark = choice === "dark" || (choice === "browser" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  window.dispatchEvent(new Event(THEME));
}
