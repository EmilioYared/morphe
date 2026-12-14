/**
 * Types for the pieces of ascii-magic-art (MIT, see LICENSE and NOTICE here), which are plain
 * JavaScript: each exports `meta` and a `create()` that returns `draw(t)`, a function from
 * seconds to a frame, plain text or text with a colour layer of the same shape.
 */
declare module "@/vendor/ascii-magic-art/pieces/*" {
  export const meta: {
    slug: string;
    name: string;
    note: string;
    cols: number;
    rows: number;
    fps: number;
    /** Colour keys (as in a frame's colour layer) to hex colours. */
    palette?: Record<string, string>;
  };
  export default function create(): (
    t: number,
  ) => string | { text: string; color: string };
}
