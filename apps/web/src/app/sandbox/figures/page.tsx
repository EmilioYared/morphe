import type { Metadata } from "next";
import Link from "next/link";

import { FigureGallery } from "@/components/b/FigureGallery";

export const metadata: Metadata = { title: "Figures" };

/** Every explorable figure a lesson can hold, to try by hand. */
export default function FiguresPage() {
  return (
    <main className="fb-page fb-chan fb-sbx">
      <header className="fb-hero fb-hero-small">
        <div>
          <p className="fb-kicker">
            <Link href="/sandbox">sandbox</Link> · figures
          </p>
          <h1 className="fb-title">figures</h1>
          <p className="fb-soft">
            the pictures a lesson can hold that you change by hand: numbers dragged inside a formula or a sentence, a distribution, a
            derivation, a network of formulas. Built after wigglystuff by Vincent Warmerdam (MIT).
          </p>
        </div>
      </header>
      <div className="fb-c">
        <FigureGallery />
      </div>
    </main>
  );
}
