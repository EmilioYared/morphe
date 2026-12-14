/**
 * A unit's original, so whatever teaches it can be checked against what the source itself says:
 * the unit's own text as the source has it (the lines Partition cut, rendered as the reader renders
 * them), the PDF pages it was converted from, and for a playlist the videos it was transcribed from,
 * each with the second the unit starts and ends at. Nothing here is written by a model.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

import type { BookSource } from "@/lib/library";
import { readPartition, taughtText } from "@/lib/partition";
import { renderMarkdown, stripMeta } from "@/lib/render";
import { videosOf } from "@/lib/videomarks";

export interface OriginalVideo {
  id: string;
  title: string;
  /** Where the unit's words begin and end in this video, in seconds. */
  start: number;
  end: number | null;
  url: string;
}

export interface Original {
  unit: { id: string; title: string; chapter: string };
  /** The unit's own text, rendered: what the source says, word for word. */
  html: string;
  words: number;
  /** The PDF and the pages the unit was converted from, when there is one. */
  pdf: { href: string; pages: [number, number] | null; printed: [string, string] | null } | null;
  /** A playlist's videos the unit comes from, in order. */
  videos: OriginalVideo[];
  /** Where the whole source lives, when it came from an address. */
  origin: string | null;
}

export async function originalOf(book: BookSource, slug: string, unitId: string): Promise<Original | null> {
  if (!book.bookMd) return null;
  const cut = await readPartition(book.bookMd);
  const unit = cut?.units.find((u) => u.id === unitId);
  if (!unit) return null;
  const lines = (await taughtText(book.bookMd)).split("\n");
  const text = stripMeta(lines.slice(unit.startLine - 1, unit.endLine).join("\n"));
  const assets = `/api/books/${encodeURIComponent(slug)}/asset`;
  const { html } = await renderMarkdown(text, assets);

  let videos: OriginalVideo[] = [];
  let origin: string | null = null;
  if (book.kind === "playlist") {
    const reg = (await readFile(path.join(path.dirname(book.bookMd), "playlist.json"), "utf8")
      .then((t) => JSON.parse(t) as { origin?: string; list?: { id: string; title: string }[] })
      .catch(() => null)) ?? {};
    origin = reg.origin ?? null;
    const named = new Map((reg.list ?? []).map((v) => [v.id, v.title]));
    videos = videosOf(lines, unit.startLine, unit.endLine).map((v) => ({
      ...v,
      title: named.get(v.id) ?? v.id,
      url: `https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}&t=${Math.floor(v.start)}s`,
    }));
  }

  return {
    unit: { id: unit.id, title: unit.title, chapter: unit.chapterTitle },
    html,
    words: unit.words,
    pdf: book.pdf ? { href: `/api/books/${encodeURIComponent(slug)}/pdf`, pages: unit.pages, printed: unit.printed } : null,
    videos,
    origin,
  };
}
