/**
 * Whether a line is inside a fenced code block.
 *
 * One definition, because there were two walks over a book looking for `#`
 * headings and only one of them tracked fences. The renderer counted 29
 * chapters in Prince's book and the chunker's grouping counted 37 -- the
 * eight extra being PyTorch comments like `# He initialization of weights`,
 * each one slicing a real chapter in half. Any new walk uses this rather
 * than growing a third copy of the rule.
 *
 * `chunk.ts` keeps its own, deliberately: it is pinned line for line
 * against the Rust implementation and is not changed to share code.
 */

/**
 * A scanner, fed the book's lines in order.
 *
 * Returns true when the line is a fence delimiter or sits inside one --
 * that is, when a walk looking for prose or headings should skip it.
 */
export function fenceScanner(): (line: string) => boolean {
  let fence: string | null = null;

  return (line: string): boolean => {
    const t = line.trimStart();
    const mark = t.startsWith("```") ? "```" : t.startsWith("~~~") ? "~~~" : null;

    if (fence === null) {
      if (!mark) return false;
      fence = mark;
      return true;
    }

    // Closed only by a line of nothing but the character that opened it:
    // GEB writes a horizontal rule as `~~~~P`, which is not a close.
    if (mark === fence && new Set(t.trimEnd()).size <= 1) fence = null;
    return true;
  };
}
