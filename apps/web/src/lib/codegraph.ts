/**
 * The code graph, as `codegraph.py` wrote it.
 *
 * Types and a reader only. The page builds nothing itself, so what it draws is
 * what was read from the repository.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

export interface CodeSymbol {
  name: string;
  kind: "function" | "class" | "method";
  line: number;
  end_line: number;
}

export interface CodeFile {
  path: string;
  lines: number;
  /** `parsed` by a real parser, found by `pattern`, or `files`: imports only. */
  precision: "parsed" | "pattern" | "files";
  symbols: CodeSymbol[];
  error?: string;
}

export interface CodeGraph {
  files: CodeFile[];
  file_edges: { from: string; to: string; names: string[] }[];
  symbol_edges: { from: string; to: string }[];
  cycles: string[][];
  external: { name: string; used_by: number }[];
  made: string;
  commit: string | null;
  summary: {
    files: number;
    tests_excluded: number;
    file_edges: number;
    symbols: number;
    symbol_edges: number;
    unconnected: number;
    by_precision: { parsed: number; pattern: number; files: number };
  };
}

export async function readCodeGraph(dir: string): Promise<CodeGraph | null> {
  try {
    return JSON.parse(await readFile(path.join(dir, "codegraph.json"), "utf8")) as CodeGraph;
  } catch {
    return null;
  }
}
