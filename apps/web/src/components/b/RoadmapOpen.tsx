"use client";

/**
 * The phases on the roadmap fold. A link into one (from the journey, or an address with `#rm-...`)
 * opens the phase that holds its target before it scrolls there; two buttons open or close them all.
 */
import { useEffect } from "react";

function reveal(hash: string) {
  if (!hash.startsWith("#rm-")) return;
  const el = document.getElementById(decodeURIComponent(hash.slice(1)));
  if (!el) return;
  const box = el.closest("details");
  if (box && !box.open) box.open = true;
  el.scrollIntoView({ block: "start" });
}

export function RoadmapOpen({ scope }: { scope: string }) {
  useEffect(() => {
    reveal(location.hash);
    const onHash = () => reveal(location.hash);
    // A second click on the same link changes no hash; open its phase all the same.
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href^="#rm-"]');
      if (a) requestAnimationFrame(() => reveal(a.getAttribute("href") ?? ""));
    };
    window.addEventListener("hashchange", onHash);
    document.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("hashchange", onHash);
      document.removeEventListener("click", onClick);
    };
  }, []);

  const all = (open: boolean) =>
    document.querySelectorAll<HTMLDetailsElement>(`#${scope} details`).forEach((d) => {
      d.open = open;
    });

  return (
    <span className="rm-openall">
      <button type="button" className="fb-key" onClick={() => all(true)}>
        Open all
      </button>
      <button type="button" className="fb-key" onClick={() => all(false)}>
        Close all
      </button>
    </span>
  );
}
