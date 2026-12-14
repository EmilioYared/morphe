/**
 * Placing a dependency graph in columns.
 *
 * What a thing depends on sits to its left, so the foundations are on the left
 * and what pulls everything together is on the right. Pure and free of `node:`
 * imports, because the page runs in the browser and `scripts/test.ts` runs this.
 */

export interface LayoutEdge {
  from: string;
  to: string;
}

export interface Placed {
  id: string;
  /** Column, counted from the foundations at 0. */
  column: number;
  /** Position in the column, counted from the top. */
  row: number;
}

/**
 * Each node's column: one past the deepest thing it depends on.
 *
 * Edges that close a cycle are ignored for this purpose, because a cycle has no
 * order to find. They are still drawn.
 */
export function columns(ids: string[], edges: LayoutEdge[]): Map<string, number> {
  const known = new Set(ids);
  const deps = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const e of edges) {
    if (known.has(e.from) && known.has(e.to) && e.from !== e.to) deps.get(e.from)!.push(e.to);
  }

  const out = new Map<string, number>();
  const visiting = new Set<string>();
  for (const start of ids) {
    if (out.has(start)) continue;
    // Without recursion, so a long chain in a large repository cannot overflow.
    const work: { id: string; next: number }[] = [{ id: start, next: 0 }];
    visiting.add(start);
    while (work.length) {
      const top = work[work.length - 1];
      const list = deps.get(top.id)!;
      if (top.next < list.length) {
        const d = list[top.next++];
        if (!out.has(d) && !visiting.has(d)) {
          visiting.add(d);
          work.push({ id: d, next: 0 });
        }
      } else {
        let col = 0;
        for (const d of list) if (out.has(d)) col = Math.max(col, out.get(d)! + 1);
        out.set(top.id, col);
        visiting.delete(top.id);
        work.pop();
      }
    }
  }
  return out;
}

/**
 * Columns, then an order inside each that keeps connected nodes level.
 *
 * Each pass moves a node toward the average position of its neighbours, the
 * standard way to reduce crossings. Ties keep the sorted order, so the same
 * graph always draws the same way and paths in a folder stay together.
 */
export function layout(ids: string[], edges: LayoutEdge[], passes = 6): Placed[] {
  const col = columns(ids, edges);
  const byColumn = new Map<number, string[]>();
  for (const id of [...ids].sort()) {
    const c = col.get(id)!;
    byColumn.set(c, [...(byColumn.get(c) ?? []), id]);
  }

  const neighbours = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const e of edges) {
    if (neighbours.has(e.from) && neighbours.has(e.to)) {
      neighbours.get(e.from)!.push(e.to);
      neighbours.get(e.to)!.push(e.from);
    }
  }

  const order = [...byColumn.keys()].sort((a, b) => a - b);
  const row = new Map<string, number>();
  const stamp = (list: string[]) => list.forEach((id, i) => row.set(id, i));
  for (const c of order) stamp(byColumn.get(c)!);

  for (let p = 0; p < passes; p++) {
    for (const c of p % 2 ? [...order].reverse() : order) {
      const list = byColumn.get(c)!;
      const score = new Map(
        list.map((id, i) => {
          const near = neighbours.get(id)!.filter((n) => col.get(n) !== c);
          const mean = near.length
            ? near.reduce((sum, n) => sum + row.get(n)!, 0) / near.length
            : i;
          return [id, mean] as const;
        }),
      );
      list.sort((a, b) => score.get(a)! - score.get(b)! || (a < b ? -1 : 1));
      stamp(list);
    }
  }

  return ids.map((id) => ({ id, column: col.get(id)!, row: row.get(id)! }));
}

/**
 * What a function reaches, and what reaches it, as far as `depth` steps.
 *
 * The code path through one function. The cap keeps a heavily used helper from
 * pulling in the whole repository; `cut` says when it did.
 */
export function pathThrough(
  start: string,
  edges: LayoutEdge[],
  depth = 4,
  cap = 60,
): { ids: string[]; edges: LayoutEdge[]; cut: boolean } {
  const out = new Map<string, string[]>();
  const into = new Map<string, string[]>();
  for (const e of edges) {
    out.set(e.from, [...(out.get(e.from) ?? []), e.to]);
    into.set(e.to, [...(into.get(e.to) ?? []), e.from]);
  }

  const seen = new Set([start]);
  let cut = false;
  const spread = (next: Map<string, string[]>) => {
    let wave = [start];
    for (let d = 0; d < depth && wave.length; d++) {
      const coming: string[] = [];
      for (const id of wave) {
        for (const n of next.get(id) ?? []) {
          if (seen.has(n)) continue;
          if (seen.size >= cap) {
            cut = true;
            continue;
          }
          seen.add(n);
          coming.push(n);
        }
      }
      wave = coming;
    }
  };
  spread(out);
  spread(into);
  return {
    ids: [...seen],
    edges: edges.filter((e) => seen.has(e.from) && seen.has(e.to)),
    cut,
  };
}
