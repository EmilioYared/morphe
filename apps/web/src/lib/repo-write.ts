/**
 * The one way the machine writes a file of the repository: by hand, from its editor, when the learner
 * saves. Nothing here commits.
 *
 * A write is refused outside the checkout, anywhere under a `library/` folder (source material
 * survives everything), in git's own folder, dependencies and build output, and to anything that is
 * not text. It replaces only a file that exists, and only if the file is still what the editor was
 * given (its hash), so a save never overwrites what someone else wrote meanwhile. It is atomic: the
 * text goes to a file beside it, which is then renamed over it.
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { CODE_ROOT, inside } from "./repo-view.ts";

const run = promisify(execFile);

/** Larger than this is not written from the editor (it is not shown in it either). */
const MAX_BYTES = 600_000;
const BINARY = /\.(png|jpe?g|gif|webp|ico|bmp|pdf|zip|gz|tgz|7z|tar|woff2?|ttf|otf|eot|mp[34]|wav|ogg|webm|mov|exe|dll|so|dylib|bin|pyc|olean|ilean|wasm|sqlite|db)$/i;

/** The hash the editor is given with a file's text, and gives back when it saves. */
export function hashText(text: string): string {
  return createHash("sha1").update(text).digest("hex");
}

/**
 * Where `rel` may be written, or why not. Code alone decides; it does not look at the disk (the
 * save does, for whether the file exists and is text).
 */
export function writeGuard(rel: string): { abs: string; rel: string } | { refused: string } {
  const clean = rel.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!clean) return { refused: "no path" };
  // A colon would name a Windows stream, or a drive.
  if (/[:\0*?"<>|]/.test(clean)) return { refused: `not a plain path: ${clean}` };
  const parts = clean.split("/").map((p) => p.toLowerCase());
  if (parts.includes("library")) return { refused: "library/ is source material: it is never written" };
  if (parts.some((p) => p === ".git" || p === "node_modules" || p.startsWith(".next"))) return { refused: `${clean} is git's, a dependency or build output` };
  if (BINARY.test(clean)) return { refused: `${clean} is not text` };
  const abs = inside(clean);
  if (!abs) return { refused: `${clean} is outside what the machine shows` };
  return { abs, rel: clean };
}

export class WriteRefused extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/**
 * Save `text` (with `\n` line ends, as the editor has it) to `rel`, if the file on disk still hashes
 * to `base`. Its own line ends are kept: a file written with `\r\n` is written back with them.
 */
export async function saveRepoFile(rel: string, text: string, base: string): Promise<{ path: string; bytes: number; hash: string }> {
  const g = writeGuard(rel);
  if ("refused" in g) throw new WriteRefused(g.refused, 403);
  if (text.includes("\0")) throw new WriteRefused("not text: it holds a NUL", 403);
  const st = await lstat(g.abs).catch(() => null);
  if (!st) throw new WriteRefused(`${g.rel} does not exist: the editor changes files, it does not make them`, 404);
  if (!st.isFile()) throw new WriteRefused(`${g.rel} is not a plain file`, 403);
  if (st.size > MAX_BYTES) throw new WriteRefused(`${g.rel} is too large to write from the editor`, 403);
  const disk = await readFile(g.abs);
  if (disk.subarray(0, 8000).includes(0)) throw new WriteRefused(`${g.rel} is not text`, 403);
  const was = disk.toString("utf8");
  if (hashText(was.replace(/\r\n/g, "\n")) !== base) throw new WriteRefused(`${g.rel} changed on disk since it was opened: reopen it`, 409);
  const out = Buffer.from(was.includes("\r\n") ? text.replace(/\r?\n/g, "\r\n") : text, "utf8");
  if (out.length > MAX_BYTES) throw new WriteRefused("too large to write from the editor", 413);
  const tmp = path.join(path.dirname(g.abs), `.${path.basename(g.abs)}.${process.pid}.${Date.now()}.save`);
  try {
    await writeFile(tmp, out, { mode: st.mode });
    await rename(tmp, g.abs);
  } catch (e) {
    await unlink(tmp).catch(() => {});
    throw e;
  }
  return { path: g.rel, bytes: out.length, hash: hashText(text) };
}

/** Whether `rel` differs from git's HEAD in the checkout (changed, added or untracked). */
export async function changedSinceCommit(rel: string): Promise<boolean> {
  try {
    const { stdout } = await run("git", ["status", "--porcelain", "--", rel], { cwd: CODE_ROOT, windowsHide: true });
    return stdout.trim().length > 0;
  } catch {
    return false;
  }
}

/**
 * Whether the open change touched `rel`, by its record's files or by its diff: a renamed file's
 * record joins both names with a tab.
 */
export function touchedBy(files: { path: string }[], diff: { path: string }[], rel: string): boolean {
  return files.some((f) => f.path.split("\t").includes(rel)) || diff.some((d) => d.path === rel);
}

/** Make a new text file at `rel`: refused where a save would be, and when anything is there already. */
export async function createRepoFile(rel: string, text = ""): Promise<{ path: string; bytes: number; hash: string }> {
  const g = writeGuard(rel);
  if ("refused" in g) throw new WriteRefused(g.refused, 403);
  if (text.includes("\0")) throw new WriteRefused("not text: it holds a NUL", 403);
  if (await lstat(g.abs).catch(() => null)) throw new WriteRefused(`${g.rel} already exists: open it instead`, 409);
  // Every folder on the way must itself be a place a file may be written.
  const dir = path.dirname(g.rel);
  if (dir !== "." && "refused" in writeGuard(`${dir}/x.txt`)) throw new WriteRefused(`${dir} is not a folder the editor writes in`, 403);
  await mkdir(path.dirname(g.abs), { recursive: true });
  const out = Buffer.from(text, "utf8");
  await writeFile(g.abs, out, { flag: "wx" });
  return { path: g.rel, bytes: out.length, hash: hashText(text) };
}
