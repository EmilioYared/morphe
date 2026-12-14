"use client";

/**
 * The learner's North Star (`packages/roadmap/north-star.md`), behind a star on the roadmap: pressed, it
 * opens over the journey; Esc, the close button or a click outside closes it.
 */
import { useEffect, useRef } from "react";

export function NorthStar({ html }: { html: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    const outside = (e: MouseEvent) => {
      if (e.target === d) d.close();
    };
    d.addEventListener("click", outside);
    return () => d.removeEventListener("click", outside);
  }, []);
  return (
    <>
      <button type="button" className="fn-star" onClick={() => dialog.current?.showModal()} title="My North Star" aria-label="Open my North Star">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6L2.5 9.4l6.6-.8z" />
        </svg>
        <span>North Star</span>
      </button>
      <dialog ref={dialog} className="fn-star-dialog" aria-label="My North Star">
        <div className="fn-star-sheet">
          <button type="button" className="fn-star-close" onClick={() => dialog.current?.close()} aria-label="Close">
            ✕
          </button>
          <div className="fn-star-text" dangerouslySetInnerHTML={{ __html: html }} />
        </div>
      </dialog>
    </>
  );
}
