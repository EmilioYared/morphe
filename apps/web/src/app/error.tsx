"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { Dialog, Win } from "@/components/c/Win";

/** Something broke while drawing a page: say what, and offer to try again. */
export default function Failed({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  return (
    <div className="c-modal">
      <Win id="apperror" title="Application Error" maximised={false} size={{ w: 520, h: 240 }} dialog={() => router.push("/")}>
        <Dialog
          icon="!"
          buttons={
            <>
              <button type="button" className="c-btn c-default" onClick={reset}>
                Ignore
              </button>
              <Link href="/" className="c-btn">
                Close
              </Link>
            </>
          }
        >
          <p>A page stopped responding while it was being dreamt.</p>
          <p className="c-mono">{error.message || "Unknown error"}</p>
          <p className="c-hint">Ignore tries again. Close goes back to Program Manager.</p>
        </Dialog>
      </Win>
    </div>
  );
}
