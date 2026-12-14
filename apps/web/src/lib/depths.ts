/** Longest path from a root, which is the column a node belongs in. A cycle reads as zero
 *  rather than hanging, since a hand-written graph could carry one. */
export function depths(nodes: { id: string }[], edges: { from: string; to: string }[]) {
  const out = new Map<string, number>();
  const into = new Map<string, string[]>();
  for (const n of nodes) into.set(n.id, []);
  for (const e of edges) if (into.has(e.to) && into.has(e.from)) into.get(e.to)!.push(e.from);

  const open = new Set<string>();
  const walk = (id: string): number => {
    const had = out.get(id);
    if (had !== undefined) return had;
    if (open.has(id)) return 0;
    open.add(id);
    const d = (into.get(id) ?? []).reduce((m, p) => Math.max(m, walk(p) + 1), 0);
    open.delete(id);
    out.set(id, d);
    return d;
  };
  for (const n of nodes) walk(n.id);
  return out;
}
