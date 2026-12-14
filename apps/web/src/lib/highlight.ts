/**
 * Python, split into the pieces a reader picks out by colour.
 *
 * A small scanner rather than a library: it only has to colour code that is
 * being read, never parse it, and it must never lose a character. Joined in
 * order, the tokens are the code exactly, even when it is cut mid-string at a
 * function boundary.
 */

export type Kind = "kw" | "const" | "str" | "com" | "num" | "fn" | "cls" | "dec" | "bi" | "self";

export interface Token {
  text: string;
  kind: Kind | null;
}

const KEYWORDS = new Set([
  "and", "as", "assert", "async", "await", "break", "class", "continue", "def", "del",
  "elif", "else", "except", "finally", "for", "from", "global", "if", "import", "in", "is",
  "lambda", "nonlocal", "not", "or", "pass", "raise", "return", "try", "while", "with",
  "yield", "match", "case",
]);
const CONSTANTS = new Set(["True", "False", "None"]);
const BUILTINS = new Set([
  "abs", "all", "any", "bool", "bytes", "callable", "chr", "dict", "dir", "divmod",
  "enumerate", "filter", "float", "format", "frozenset", "getattr", "hasattr", "hash", "id",
  "input", "int", "isinstance", "issubclass", "iter", "len", "list", "map", "max", "min",
  "next", "object", "open", "ord", "pow", "print", "property", "range", "repr", "reversed",
  "round", "set", "setattr", "slice", "sorted", "staticmethod", "classmethod", "str", "sum",
  "super", "tuple", "type", "vars", "zip", "Exception", "ValueError", "TypeError",
  "KeyError", "IndexError", "RuntimeError", "NotImplementedError", "StopIteration",
  "AttributeError", "ImportError", "OSError", "FileNotFoundError",
]);

/** In order of precedence. Every alternative consumes at least one character. */
const SCAN = new RegExp(
  [
    String.raw`(?<com>#[^\n]*)`,
    // A string that is not closed runs to the end, so a cut docstring stays one.
    String.raw`(?<str>[rRbBuUfF]{0,2}(?:"""[\s\S]*?(?:"""|$(?![\s\S]))|'''[\s\S]*?(?:'''|$(?![\s\S]))|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?))`,
    String.raw`(?<dec>(?<=^[ \t]*)@[A-Za-z_][\w.]*)`,
    String.raw`(?<num>\b(?:0[xXoObB][\da-fA-F_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?j?)\b|\.\d[\d_]*\b)`,
    String.raw`(?<id>[A-Za-z_]\w*)`,
    String.raw`(?<other>\s+|[\s\S])`,
  ].join("|"),
  "gm",
);

export function python(code: string): Token[] {
  const out: Token[] = [];
  let after: string | null = null;
  for (const m of code.matchAll(SCAN)) {
    const g = m.groups!;
    const text = m[0];
    let kind: Kind | null = null;
    if (g.com !== undefined) kind = "com";
    else if (g.str !== undefined) kind = "str";
    else if (g.dec !== undefined) kind = "dec";
    else if (g.num !== undefined) kind = "num";
    else if (g.id !== undefined) {
      kind =
        after === "def" ? "fn"
        : after === "class" ? "cls"
        : KEYWORDS.has(text) ? "kw"
        : CONSTANTS.has(text) ? "const"
        : text === "self" || text === "cls" ? "self"
        : BUILTINS.has(text) ? "bi"
        : null;
    }
    if (!/^\s+$/.test(text)) after = g.id !== undefined ? text : null;
    const last = out.at(-1);
    if (last && last.kind === kind && kind === null) last.text += text;
    else out.push({ text, kind });
  }
  return out;
}

/** The fence languages this colours. */
export const PYTHON = new Set(["python", "py", "python3"]);
