"use client";

/**
 * "tune it in": adding a source without leaving the first channel. The form is C's New Source, in
 * a window over the page, loaded only when it is asked for; Esc or a click outside closes it.
 */
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import type { KindChoice } from "@/components/c/NewSource";

const NewSource = dynamic(
  () => import("@/components/c/NewSource").then((m) => m.NewSource),
  {
    ssr: false,
    loading: () => <p className="fb-soft">tuning…</p>,
  },
);

export function AddSource({ kinds }: { kinds: KindChoice[] }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open]);

  return (
    <>
      <button
        type="button"
        className="fb-key fb-tune"
        onClick={() => setOpen(true)}
      >
        + tune it in
      </button>
      {open && (
        <div
          className="fb-over"
          onClick={(e) => e.target === e.currentTarget && setOpen(false)}
        >
          <div
            className="fb-c fb-over-box"
            role="dialog"
            aria-label="Add a source"
          >
            <NewSource kinds={kinds} />
          </div>
        </div>
      )}
    </>
  );
}
