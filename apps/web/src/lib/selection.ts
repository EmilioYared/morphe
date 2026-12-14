/** Highlighted text kept, at most. The server takes up to this many characters. */
export const MAX_SELECTION = 2000;

/**
 * What was highlighted, with its lines and indentation kept.
 *
 * Code means nothing on one line, so only the indentation every line shares is
 * taken off, and runs of blank lines are shortened.
 */
export function cleanSelection(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n");
  const indents = lines.filter((l) => l.trim()).map((l) => l.match(/^ */)![0].length);
  const cut = indents.length ? Math.min(...indents) : 0;
  return lines
    .map((l) => l.slice(Math.min(cut, l.match(/^ */)![0].length)).trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_SELECTION);
}

/** A chat id and nothing else, since it becomes a subprocess argument. */
export function isChatId(id: string): boolean {
  return /^(?:\d{8}-\d{6}-[0-9a-f]{4}|unit-\d{3}-\d{2})$/.test(id);
}
