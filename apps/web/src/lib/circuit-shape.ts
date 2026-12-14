/**
 * The shape of MORPHE's circuit and the reading of one file's neighbourhood in it: pure, for the
 * browser and the server alike. The circuit itself is read by `circuit.ts` (`selfgraph.py`).
 */
export interface CFile {
  path: string;
  lines: number;
  precision: "parsed" | "pattern" | "files";
  symbols: number;
  kind: "code" | "prompt";
}

export interface CEdge {
  from: string;
  to: string;
  kind: "import" | "runs" | "reads";
  names: string[];
}

export interface Circuit {
  files: CFile[];
  edges: CEdge[];
  cycles: string[][];
  summary: { files: number; prompts: number; edges: number; by_kind: Record<string, number> };
}

/** A page or layout of the app: what is on screen, where a chain of dependents ends. */
export const onScreen = (p: string) => /^apps\/web\/src\/app\/.*\/?(page|layout)\.tsx$/.test(p);

export interface Neighbourhood {
  focus: string;
  /** Columns left of the focus, nearest first: what it depends on, then what those depend on. */
  uses: string[][];
  /** Columns right of the focus, nearest first: what depends on it, up to the pages on screen. */
  usedBy: string[][];
  /** How many more each column had than it shows. */
  moreUses: number[];
  moreUsedBy: number[];
  edges: CEdge[];
}

/**
 * The circuit around one file: `depth` columns of what it uses, and columns of what uses it until
 * every chain has reached a page (at most `reach`). A file is shown once, in the column nearest
 * the focus; a column shows at most `cap` files, the most connected first.
 */
export function around(c: Circuit, focus: string, depth = 2, reach = 5, cap = 12): Neighbourhood {
  const out = new Map<string, CEdge[]>();
  const into = new Map<string, CEdge[]>();
  for (const e of c.edges) {
    (out.get(e.from) ?? out.set(e.from, []).get(e.from)!).push(e);
    (into.get(e.to) ?? into.set(e.to, []).get(e.to)!).push(e);
  }
  const degree = (p: string) => (out.get(p)?.length ?? 0) + (into.get(p)?.length ?? 0);
  const seen = new Set([focus]);

  const grow = (next: (p: string) => string[], levels: number, stopAt?: (p: string) => boolean) => {
    const cols: string[][] = [];
    const more: number[] = [];
    let frontier = [focus];
    for (let i = 0; i < levels && frontier.length; i++) {
      const found = new Set<string>();
      for (const p of frontier) {
        if (i > 0 && stopAt?.(p)) continue;
        for (const q of next(p)) if (!seen.has(q)) found.add(q);
      }
      const all = [...found].sort((a, b) => Number(onScreen(b)) - Number(onScreen(a)) || degree(b) - degree(a) || a.localeCompare(b));
      const shown = all.slice(0, cap);
      shown.forEach((p) => seen.add(p));
      if (!shown.length) break;
      cols.push(shown);
      more.push(all.length - shown.length);
      frontier = shown;
    }
    return { cols, more };
  };

  const uses = grow((p) => (out.get(p) ?? []).map((e) => e.to), depth);
  const usedBy = grow((p) => (into.get(p) ?? []).map((e) => e.from), reach, onScreen);
  const shown = new Set([focus, ...uses.cols.flat(), ...usedBy.cols.flat()]);
  const edges = c.edges.filter((e) => shown.has(e.from) && shown.has(e.to));
  return { focus, uses: uses.cols, usedBy: usedBy.cols, moreUses: uses.more, moreUsedBy: usedBy.more, edges };
}
