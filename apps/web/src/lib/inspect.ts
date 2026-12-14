/**
 * What Inspect needs from the server: where each component of the app is declared.
 *
 * The browser knows a component by its name (React keeps it on the element it drew, under the dev
 * server); this finds the file and line that declares that name, by reading the app's own source
 * (`apps/web/src` of the checkout the app runs from). A name declared in more than one file lists
 * them all.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { CODE_ROOT } from "./repo-view.ts";

export interface Declared {
  /** From the repository root, with forward slashes. */
  file: string;
  line: number;
}

const SRC = path.join(CODE_ROOT, "apps", "web", "src");
const DECL = [
  /^export\s+(?:default\s+)?(?:async\s+)?function\s+([A-Z]\w*)/,
  /^(?:async\s+)?function\s+([A-Z]\w*)\s*[(<]/,
  /^(?:export\s+)?const\s+([A-Z]\w*)\s*(?::[^=]+)?=\s*(?:\(|async\s*\(|memo\(|forwardRef|React\.memo|React\.forwardRef|function)/,
];

async function walk(dir: string, out: string[]): Promise<void> {
  for (const d of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) await walk(p, out);
    else if (/\.tsx$/.test(d.name)) out.push(p);
  }
}

/** Every component name in the app's source, with where it is declared. */
export async function componentIndex(): Promise<Record<string, Declared[]>> {
  const files: string[] = [];
  await walk(SRC, files);
  const index: Record<string, Declared[]> = {};
  await Promise.all(
    files.map(async (f) => {
      const rel = path.relative(CODE_ROOT, f).split(path.sep).join("/");
      const lines = (await readFile(f, "utf8")).split(/\r?\n/);
      lines.forEach((l, i) => {
        for (const re of DECL) {
          const m = re.exec(l);
          if (m) {
            (index[m[1]] ??= []).push({ file: rel, line: i + 1 });
            break;
          }
        }
      });
    }),
  );
  for (const k of Object.keys(index)) index[k].sort((a, b) => a.file.localeCompare(b.file));
  return index;
}
