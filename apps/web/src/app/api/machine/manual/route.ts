import { readFile } from "node:fs/promises";
import path from "node:path";

import { NextResponse } from "next/server";

import { fromFiles } from "@/lib/memo";
import { renderMarkdown } from "@/lib/render";

/** The manual is the app's own (built beside its code by `npm run manual`): read from the checkout the app runs from. */
const MANUAL = path.resolve(process.cwd(), "..", "..", "docs", "MORPHE.md");

export interface ManualChapter {
  title: string;
  /** Its `##` sections, in order; each heading in `html` carries the id given here. */
  sections: { title: string; id: string }[];
  html: string;
}

const plain = (s: string) => s.replace(/[`*_]/g, "").trim();

/** The manual cut at its `#` headings (never inside a code block), each chapter rendered as the reader renders a book. */
async function chapters(): Promise<ManualChapter[]> {
  const text = (await readFile(MANUAL, "utf8")).replace(/\r\n/g, "\n").replace(/^<!--[\s\S]*?-->\n*/, "");
  const parts: { title: string; lines: string[] }[] = [];
  let fence = false;
  for (const line of text.split("\n")) {
    if (/^(```|~~~)/.test(line)) fence = !fence;
    const h = !fence && /^# (.+)$/.exec(line);
    if (h) parts.push({ title: plain(h[1]), lines: [] });
    if (parts.length) parts[parts.length - 1].lines.push(line);
  }
  // The title page is a heading and two lines: it opens the first chapter rather than being one.
  if (parts.length > 1 && !parts[0].lines.some((l) => l.startsWith("## "))) {
    const [title, next] = parts.splice(0, 2);
    parts.unshift({ title: next.title, lines: [...title.lines, ...next.lines] });
  }
  return Promise.all(
    parts.map(async (p, ci) => {
      const sections: { title: string; id: string }[] = [];
      let inCode = false;
      for (const line of p.lines) {
        if (/^(```|~~~)/.test(line)) inCode = !inCode;
        const h = !inCode && /^## (.+)$/.exec(line);
        if (h) sections.push({ title: plain(h[1]), id: `m${ci}-s${sections.length}` });
      }
      const { html } = await renderMarkdown(p.lines.join("\n"), "");
      let k = 0;
      // The sanitizer drops ids, so they are given after: the n-th <h2> is the n-th section.
      const withIds = html.replace(/<h2(\s[^>]*)?>/g, (m) => (k < sections.length ? `<h2 id="${sections[k++].id}">` : m));
      return { title: p.title, sections, html: withIds };
    }),
  );
}

/** The manual, chapter by chapter, for How it works to show in the machine. */
export async function GET() {
  try {
    return NextResponse.json({ chapters: await fromFiles("machine.manual", [MANUAL], chapters) });
  } catch {
    return NextResponse.json({ error: "docs/MORPHE.md is missing: run `npm run manual` in apps/web" }, { status: 404 });
  }
}
