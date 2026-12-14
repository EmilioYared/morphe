/**
 * The book's headings as a tree, with the units the partition made laid over it.
 *
 * Partition reads only the top two levels: a `#` is a chapter and a `##` the place it may cut.
 * What a book really nests is often written in its numbering rather than its marks. Rijke's
 * converted book puts its three parts at `#` and every chapter, section and rule at `##`, so by
 * marks alone it is three parts with three hundred children. So depth is the mark first and,
 * in a book that numbers its sections, the number next: inside one level "4.2" is drawn
 * inside "4", and an unnumbered heading inside the numbered one before it. Numbering counts
 * only when the book really numbers its sections (a run of "4.2"-style headings), so a list
 * that happens to be written as headings ("1. Passive phishing") does not reshape a book that
 * never numbers anything.
 *
 * Words are counted as `pageassemble.prose_words` counts them, so a node's number agrees with
 * the partition's.
 */

export interface HeadingNode {
  /** 1-based line of the heading in the text Partition cut. */
  line: number;
  /** The heading's `#` count. */
  level: number;
  title: string;
  /** Words from this heading to the next one of any depth. */
  own: number;
  /** Its own words and all of its descendants'. */
  words: number;
  /** The unit this heading's text belongs to. */
  unit: string | null;
  /** The ids of units that begin at this heading. */
  starts: string[];
  /** A unit edge falls strictly inside this subtree (not at its own heading). */
  cutsInside: number;
  role: "front" | "body" | "back" | null;
  children: HeadingNode[];
}

export interface UnitSpan {
  id: string;
  startLine: number;
  endLine: number;
}

export interface ChapterSpan {
  startLine: number;
  role: "front" | "body" | "back";
}

const HEADING = /^(#{1,6})\s+(.*)$/;
const NUMBER = /^(?:chapter|part|section|appendix)?\s*(\d+(?:\.\d+)*)\.?\s+\S/i;
const DOTTED = /^\d+\.\d+/;
/** How many "4.2"-style headings make a book one that numbers its sections. */
export const NUMBERED_BOOK = 10;

/** The same count as `pageassemble.prose_words`, for one line. */
export function proseWords(line: string): number {
  const t = line.trim();
  if (!t || t.startsWith("#") || t.startsWith("|") || t.startsWith("![") || t.startsWith("<!--") || t.startsWith("<table")) {
    return 0;
  }
  return t.split(/\s+/).length;
}

/** Every heading outside a code fence, as `partition.headings` finds them. */
export function headings(lines: string[]): { index: number; level: number; title: string }[] {
  const out: { index: number; level: number; title: string }[] = [];
  let fence: string | null = null;
  lines.forEach((line, i) => {
    const t = line.trim();
    const mark = t.startsWith("```") ? "```" : t.startsWith("~~~") ? "~~~" : null;
    if (fence === null) {
      if (mark) {
        fence = mark;
        return;
      }
    } else {
      if (mark === fence && new Set(t).size <= 1) fence = null;
      return;
    }
    const m = HEADING.exec(line);
    if (m) out.push({ index: i, level: m[1].length, title: m[2].trim() });
  });
  return out;
}

export function headingTree(text: string, units: UnitSpan[], chapters: ChapterSpan[] = []): HeadingNode[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const found = headings(lines);
  const numbered = found.filter((h) => DOTTED.test(h.title)).length >= NUMBERED_BOOK;

  // Words before each line, so a run's count is one subtraction.
  const before = new Array<number>(lines.length + 1).fill(0);
  for (let i = 0; i < lines.length; i++) before[i + 1] = before[i] + proseWords(lines[i]);

  const sorted = [...units].sort((a, b) => a.startLine - b.startLine);
  const unitAt = (line: number) => sorted.find((u) => u.startLine <= line && line <= u.endLine)?.id ?? null;
  const roleAt = new Map(chapters.map((c) => [c.startLine, c.role]));

  // Depth: the mark, then the number inside it. `last` is the numbering depth of the latest
  // numbered heading at each mark, forgotten when a shallower mark opens.
  const last = new Map<number, number>();
  type Ranked = HeadingNode & { rank: [number, number] };
  const nodes: Ranked[] = found.map((h, k) => {
    for (const lv of [...last.keys()]) if (lv > h.level) last.delete(lv);
    let sub = 0;
    const m = numbered ? NUMBER.exec(h.title) : null;
    if (m) {
      sub = m[1].split(".").length;
      last.set(h.level, sub);
    } else if (last.has(h.level)) {
      sub = (last.get(h.level) ?? 0) + 1;
    }
    const end = k + 1 < found.length ? found[k + 1].index : lines.length;
    const own = before[end] - before[h.index];
    return {
      line: h.index + 1,
      level: h.level,
      title: h.title,
      own,
      words: own,
      unit: unitAt(h.index + 1),
      starts: sorted.filter((u) => u.startLine === h.index + 1).map((u) => u.id),
      cutsInside: 0,
      role: roleAt.get(h.index + 1) ?? null,
      children: [],
      rank: [h.level, sub],
    };
  });

  const deeper = (a: [number, number], b: [number, number]) => a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);
  const roots: Ranked[] = [];
  const stack: Ranked[] = [];
  for (const n of nodes) {
    while (stack.length && !deeper(n.rank, stack[stack.length - 1].rank)) stack.pop();
    if (stack.length) stack[stack.length - 1].children.push(n);
    else roots.push(n);
    stack.push(n);
  }

  // Totals and how many unit edges each subtree holds, from the leaves up.
  const finish = (n: HeadingNode) => {
    for (const c of n.children) {
      finish(c);
      n.words += c.words;
      n.cutsInside += c.cutsInside + c.starts.length;
    }
    delete (n as Partial<Ranked>).rank;
  };
  roots.forEach(finish);
  return roots;
}

/** Every node, depth first, with its depth. */
export function walk(roots: HeadingNode[], depth = 0, out: { node: HeadingNode; depth: number }[] = []) {
  for (const n of roots) {
    out.push({ node: n, depth });
    walk(n.children, depth + 1, out);
  }
  return out;
}
