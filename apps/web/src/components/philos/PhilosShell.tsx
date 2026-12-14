"use client";

/**
 * Philos's frame: the whole window, never scrolled. The page fills it; the console is the one line
 * at its foot, and the only navigation (`Console.tsx`). The page's own work scrolls inside itself.
 */
import { usePathname } from "next/navigation";
import { Suspense, useEffect, type ReactNode } from "react";

import { Singularity } from "@/components/b/Singularity";

import { STAGE_COLOUR } from "./colours";
import { Console } from "./Console";

export { STAGE_COLOUR };

export function PhilosShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  const area = pathname.startsWith("/control") ? "control" : pathname.startsWith("/sandbox") ? "sandbox" : "sources";
  useEffect(() => {
    for (const el of document.querySelectorAll<HTMLElement>(".fn")) el.dataset.area = area;
  }, [area]);

  if (pathname.startsWith("/sandbox/frame")) return <div className="fb-frame-only">{children}</div>;

  return (
    <div className="ph-frame">
      <div className="fb-screen fn-sheet ph-pane">{children}</div>
      <Suspense fallback={<div className="ph-console" />}>
        <Console />
      </Suspense>
      <Singularity />
    </div>
  );
}
