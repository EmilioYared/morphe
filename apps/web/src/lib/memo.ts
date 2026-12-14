/**
 * A value worked out from files, remembered until one of them changes.
 *
 * The fingerprint is each file's time and size, a `stat` apiece: far cheaper than what it
 * guards, such as reading a whole book's text to see whether its partition is current, which
 * every page did for every source. A file that is missing is part of the fingerprint too, so its
 * appearing is a change.
 */
import { stat } from "node:fs/promises";

const MEMO = new Map<string, { sig: string; value: unknown }>();

async function sigOf(files: string[]): Promise<string> {
  const parts = await Promise.all(
    files.map((f) =>
      stat(f).then(
        (s) => `${s.mtimeMs}:${s.size}`,
        () => "-",
      ),
    ),
  );
  return parts.join("|");
}

/** `make()`, or what it gave last time if none of `files` has changed since. A copy either way. */
export async function fromFiles<T>(key: string, files: string[], make: () => Promise<T>): Promise<T> {
  const sig = await sigOf(files);
  const hit = MEMO.get(key);
  if (hit && hit.sig === sig) return structuredClone(hit.value) as T;
  const value = await make();
  MEMO.delete(key);
  MEMO.set(key, { sig, value });
  if (MEMO.size > 500) MEMO.delete(MEMO.keys().next().value as string);
  return structuredClone(value);
}
