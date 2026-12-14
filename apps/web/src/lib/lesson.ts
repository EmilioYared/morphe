/**
 * A lesson, cut into the parts that render differently.
 *
 * Prose goes through `renderTurn` — sanitised, with KaTeX — and comes back
 * as HTML. A ```viz fence cannot: it is an interactive figure with sliders
 * on it, so it has to be a React component, and a component cannot be
 * spliced into a string of HTML after the fact.
 *
 * So the lesson is split first and each part rendered the way it needs to
 * be. Splitting before rendering rather than hunting for the fence in the
 * output also means the figure's JSON never passes through the markdown
 * pipeline at all, which would otherwise smart-quote it into something that
 * no longer parses.
 */

export type Part =
  | { kind: "prose"; markdown: string }
  | { kind: "viz"; spec: string };

/**
 * Split on fenced ```viz blocks.
 *
 * Only a fence that opens at the start of a line counts, and the language
 * must be exactly `viz`. A lesson explaining this feature will contain the
 * word in prose and inside other fences, and neither should become a
 * figure.
 */
export function cut(markdown: string): Part[] {
  const out: Part[] = [];
  // ```viz on its own line, then everything up to the next closing fence.
  const re = /^```viz[ \t]*\r?\n([\s\S]*?)^```[ \t]*$/gm;
  let at = 0;
  let m: RegExpExecArray | null;

  while ((m = re.exec(markdown)) !== null) {
    const before = markdown.slice(at, m.index);
    if (before.trim()) out.push({ kind: "prose", markdown: before });
    out.push({ kind: "viz", spec: m[1] });
    at = m.index + m[0].length;
  }
  const rest = markdown.slice(at);
  if (rest.trim()) out.push({ kind: "prose", markdown: rest });
  // A lesson with no figures is one prose part, and a lesson that is
  // nothing but a figure has no prose part at all. Both are ordinary.
  return out;
}
