/**
 * The cut, as the tree it actually is.
 *
 * A partition is a decomposition: the book becomes chapters, and a chapter
 * over the threshold becomes units cut on its own sub-chapters. The bars on
 * the partition page show how *wide* each chapter is; they cannot show which
 * ones branched, because a bar has no branches.
 *
 * Drawn top-down, with units along the bottom. The first version ran left to
 * right with the leaves right-aligned, which is the natural reading of a
 * decomposition and the wrong shape for this data: three levels and sixty
 * leaves, laid out that way, is a comb. Twenty-nine chapters in a hundred
 * and fifty pixels gave five pixels a chapter and the whole thing read as
 * hatching. Turned ninety degrees the leaves have the long axis to spread
 * along and the levels only need three rows.
 *
 * Leaves are units, not sub-chapters: 651 sub-chapters is under a pixel
 * each. They survive as the tick density along a chapter's own bar, which is
 * the one thing the bars below already said well.
 *
 * A unit's stem reaches down in proportion to its words, so the bottom edge
 * is ragged exactly as the units are uneven, and the silhouette carries size
 * while the branching carries structure.
 */

export interface Limb {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** 0 the trunk, 1 a chapter's bar or riser, 2 a unit's stem. */
  depth: 0 | 1 | 2;
  /** Where in a 0..1 reveal this limb arrives, so the tree grows downward. */
  at: number;
  words: number;
  sections: number;
  /** A chapter that had to be cut -- the one thing worth accenting. */
  split: boolean;
  /** Front and back matter, which is recorded whole and never taught from. */
  aside: boolean;
}

export interface Tree {
  limbs: Limb[];
  leaves: number;
}

interface Chapter {
  title: string;
  words: number;
  role: "front" | "body" | "back";
  units: string[];
  sections: { title: string | null }[];
}

/** The three rows, as fractions of the height. */
const TRUNK = 0.1;
const BAR = 0.34;
const FLOOR = 0.96;

/**
 * Lay a partition's chapters out as a tree inside `w` by `h`.
 *
 * Pure, and takes only what it reads. The component that draws this is a
 * canvas, where a layout mistake is invisible until somebody looks at it,
 * so everything decidable without a pixel is decided here.
 */
export function dendrogram(chapters: Chapter[], w: number, h: number, pad = 10): Tree {
  const limbs: Limb[] = [];
  const live = chapters.filter((c) => c.units.length > 0);
  if (live.length === 0 || w <= 0 || h <= 0) return { limbs, leaves: 0 };

  const left = pad;
  const span = Math.max(1, w - pad * 2);
  const yTrunk = h * TRUNK;
  const yBar = h * BAR;
  const yFloor = h * FLOOR;
  const reach = Math.max(1, yFloor - yBar);

  const leaves = live.reduce((a, c) => a + c.units.length, 0);
  const step = span / leaves;
  // Stems are scaled against the largest unit rather than the threshold: a
  // partition whose chapters all came in well under the limit would
  // otherwise draw every stem short and say nothing about their spread.
  //
  // Body only. A bibliography is one unit of 29,000 words -- eight times the
  // largest chapter anybody will ever be taught from -- and letting it set
  // the scale squashed every real chapter into a stub while the back matter
  // reached the floor alone. It is drawn, because the index should account
  // for the whole book, but it does not get to decide what big means.
  const biggest = Math.max(
    1,
    ...live
      .filter((c) => c.role === "body")
      .map((c) => c.words / Math.max(1, c.units.length)),
  );

  let leaf = 0;
  const bars = live.map((c) => {
    const n = c.units.length;
    const x0 = left + leaf * step;
    const x1 = x0 + n * step;
    leaf += n;
    return { c, x0, x1, mid: (x0 + x1) / 2, n };
  });

  // The trunk spans the chapters it actually carries, not the full width: a
  // trunk wider than its outermost branch reads as a tree missing a limb.
  limbs.push({
    x0: bars[0].mid,
    y0: yTrunk,
    x1: bars[bars.length - 1].mid,
    y1: yTrunk,
    depth: 0,
    at: 0,
    words: live.reduce((a, c) => a + c.words, 0),
    sections: 0,
    split: false,
    aside: false,
  });

  bars.forEach((bar, i) => {
    const { c, x0, x1, mid, n } = bar;
    // Chapters arrive left to right across the first two thirds of the
    // reveal, so the tree grows along as well as down.
    const arrive = bars.length === 1 ? 0 : (i / (bars.length - 1)) * 0.6;
    const split = n > 1;
    const aside = c.role !== "body";

    // The riser from the trunk down to this chapter's bar.
    limbs.push({
      x0: mid,
      y0: yTrunk,
      x1: mid,
      y1: yBar,
      depth: 1,
      at: arrive,
      words: c.words,
      sections: c.sections.length,
      split,
      aside,
    });

    // The bar itself, which exists only for a chapter that branched. One
    // unit needs no bar: a span between a single pair of points is a dot,
    // and drawing it anyway made every chapter look cut.
    if (split) {
      limbs.push({
        x0: x0 + step / 2,
        y0: yBar,
        x1: x1 - step / 2,
        y1: yBar,
        depth: 1,
        at: arrive + 0.08,
        words: c.words,
        sections: c.sections.length,
        split: true,
        aside,
      });
    }

    for (let u = 0; u < n; u++) {
      const x = x0 + step * (u + 0.5);
      const words = c.words / n;
      // Clamped to the floor: an aside past the body's own scale stops at
      // the bottom rather than running off it.
      const stem = Math.max(2, Math.min(reach, (words / biggest) * reach));
      limbs.push({
        x0: x,
        y0: yBar,
        x1: x,
        y1: yBar + stem,
        depth: 2,
        at: arrive + 0.14 + (n === 1 ? 0 : (u / n) * 0.1),
        words,
        sections: Math.round(c.sections.length / n),
        split,
        aside,
      });
    }
  });

  return { limbs, leaves };
}
