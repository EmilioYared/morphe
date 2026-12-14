"use client";

import { Viz } from "@/components/Viz";
import { FIGURES } from "@/lib/viz/gallery";

/**
 * Every explorable figure a lesson can hold, each as the JSON a tutor writes in a ```viz block, so
 * they can be tried by hand. The first four follow wigglystuff's TangleLatex demo (MIT, Vincent D.
 * Warmerdam); the rest show the other kinds on material from the roadmap.
 */
export function FigureGallery() {
  return (
    <div className="fig-gallery">
      {FIGURES.map((f) => (
        <section key={f.title} className="fig-gallery-item">
          <h2>{f.title}</h2>
          <p className="fb-soft">{f.why}</p>
          <Viz code={JSON.stringify(f.spec)} />
          <details>
            <summary>the JSON a tutor writes for it</summary>
            <pre>{JSON.stringify(f.spec, null, 1)}</pre>
          </details>
        </section>
      ))}
    </div>
  );
}

