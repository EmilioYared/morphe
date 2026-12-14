/**
 * Where a stretch of a stitched playlist was said: which videos its lines were transcribed from, and
 * the second each begins and ends at, read from the stitcher's own markers (`ke:video` opens a
 * video, its file `NN-<id>.md`; `ke:t` stamps when a minute's words begin). Pure, so it is tested.
 */

const secs = (t: string) => t.split(":").reduce((n, x) => n * 60 + Number(x), 0);

/** Which videos the lines `from`..`to` (1-based, inclusive) were transcribed from, and when. Read
 *  from the stitcher's own markers: `ke:video` opens a video (its file `NN-<id>.md`), `ke:t` stamps
 *  the time a minute's words begin. */
export function videosOf(lines: string[], from: number, to: number): { id: string; start: number; end: number | null }[] {
  const VIDEO = /<!--\s*ke:video\s+(\{.*\})\s*-->/;
  const STAMP = /<!--\s*ke:t\s+(\d{1,2}:\d{2}:\d{2})\s*-->/;
  const idOf = (json: string) => {
    try {
      return /^\d+-(.+)\.md$/.exec(String((JSON.parse(json) as { file?: string }).file ?? ""))?.[1] ?? null;
    } catch {
      return null;
    }
  };
  // Where the unit begins: the video open there and the last stamp before it.
  let id: string | null = null;
  let t = 0;
  for (let i = 0; i < from - 1 && i < lines.length; i++) {
    const v = VIDEO.exec(lines[i]);
    if (v) {
      id = idOf(v[1]);
      t = 0;
    } else {
      const m = STAMP.exec(lines[i]);
      if (m) t = secs(m[1]);
    }
  }
  const out: { id: string; start: number; end: number | null }[] = [];
  if (id) out.push({ id, start: t, end: null });
  // A video opened inside the unit starts from its beginning; a run before it with nothing said (only
  // headings and markers, which the stitcher wrote) is dropped.
  let said = false;
  for (let i = from - 1; i < to && i < lines.length; i++) {
    const v = VIDEO.exec(lines[i]);
    if (v) {
      const next = idOf(v[1]);
      if (!said && out.length) out.pop();
      if (next) out.push({ id: next, start: 0, end: null });
      said = false;
    } else if (lines[i].trim() && !STAMP.test(lines[i]) && !/^(<!--|#)/.test(lines[i].trim())) said = true;
  }
  // The last video ends at the first stamp after the unit, if one comes before the next video.
  for (let i = to; i < lines.length && out.length; i++) {
    if (VIDEO.test(lines[i])) break;
    const m = STAMP.exec(lines[i]);
    if (m) {
      out[out.length - 1].end = secs(m[1]);
      break;
    }
  }
  return out;
}
