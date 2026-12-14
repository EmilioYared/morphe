/**
 * Taste rounds (drafts/hybrid/PLAN.md, step 2): two runs of one tutoring set, each piece's opening
 * shown blind as 1 and 2, drawn exactly as a sitting draws a turn. The learner says which got the idea
 * into them faster and explained it better, or that they were even, with a line on why. Which run is
 * 1 is fixed per piece by a hash of the piece and the two runs, so a reload keeps the sides and the
 * learner cannot learn that A is always left. Votes are kept in `sandbox/runs/votes/`, beside the
 * runs and as ignored by git as they are.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { cut } from "@/lib/lesson";
import { findBook } from "@/lib/library";
import { INGEST } from "@/lib/pipeline";
import { renderTurn } from "@/lib/render";
import { readRun } from "@/lib/sandbox";

const RUNS = path.join(INGEST, "sandbox", "runs");
const VOTES = path.join(RUNS, "votes");

export type Part = { kind: "prose"; html: string } | { kind: "viz"; spec: string };
export type Choice = "a" | "b" | "even";

export interface TasteSide {
  run: string;
  label: string;
  parts: Part[];
  words: number;
  failed: string | null;
}

export interface TastePiece {
  id: string;
  title: string;
  /** Left is shown as 1, right as 2. */
  left: TasteSide;
  right: TasteSide;
  vote: Vote | null;
}

export interface Vote {
  piece: string;
  /** The run chosen, by which of the two it was: `a` the first named, `b` the second. */
  choice: Choice;
  note: string;
  /** Which run was on the left when the vote was cast, so a vote can be read without the hash. */
  left: string;
  at: string;
}

export interface TasteRound {
  a: string;
  b: string;
  set: string;
  pieces: TastePiece[];
}

export interface TasteRun {
  id: string;
  set: string;
  workflow: string | null;
  model: string;
  started: string;
  items: number;
}

const safe = (id: string) => /^[\w.-]+$/.test(id);

/** The tutoring runs a round can be made of, newest first. */
export async function tasteRuns(): Promise<TasteRun[]> {
  let names: string[] = [];
  try {
    names = await readdir(RUNS);
  } catch {
    return [];
  }
  const out: TasteRun[] = [];
  for (const n of names.filter((n) => n.endsWith(".json") && !n.startsWith("probe-")).sort().reverse()) {
    try {
      const d = JSON.parse(await readFile(path.join(RUNS, n), "utf8"));
      if (d.task !== "tutor" || !Array.isArray(d.items)) continue;
      out.push({ id: d.id, set: d.set, workflow: d.workflow ?? null, model: d.model, started: d.started, items: d.items.length });
    } catch {
      /* not a run */
    }
  }
  return out;
}

/** The folder a piece's figures are served from: the book or the state folder its lesson came from. */
async function assetsOf(pieceId: string): Promise<string> {
  const book = pieceId.replace(/^state:/, "").split("/")[0];
  // A library book's slug is its folder name, encoded ("UnderstandingDeepLearning 02 09 26 C"); a
  // registered source's (a playlist's, `state:<slug>`) is already a lowercase slug.
  const b = (await findBook(encodeURIComponent(book))) ?? (await findBook(book.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")));
  // As the sitting route builds it, so an embedded figure loads the same way.
  return b ? `/api/books/${encodeURIComponent(decodeURIComponent(b.slug))}/asset` : "";
}

async function partsOf(text: string, assets: string): Promise<Part[]> {
  const parts: Part[] = [];
  for (const piece of cut(text)) {
    if (piece.kind === "viz") parts.push({ kind: "viz", spec: piece.spec });
    else parts.push({ kind: "prose", html: (await renderTurn(piece.markdown, assets)).html });
  }
  return parts;
}

const voteFile = (a: string, b: string) => path.join(VOTES, `${a}__${b}.json`);

export async function readVotes(a: string, b: string): Promise<Vote[]> {
  if (!safe(a) || !safe(b)) return [];
  try {
    return JSON.parse(await readFile(voteFile(a, b), "utf8")).votes ?? [];
  } catch {
    return [];
  }
}

/** Keep a vote, replacing any earlier one on the same piece. */
export async function keepVote(a: string, b: string, v: Omit<Vote, "at">): Promise<Vote[]> {
  if (!safe(a) || !safe(b)) throw new Error("bad run id");
  if (!["a", "b", "even"].includes(v.choice)) throw new Error("bad choice");
  const votes = (await readVotes(a, b)).filter((x) => x.piece !== v.piece);
  votes.push({ ...v, note: String(v.note ?? "").slice(0, 2000), at: new Date().toISOString() });
  await mkdir(VOTES, { recursive: true });
  await writeFile(voteFile(a, b), JSON.stringify({ a, b, votes }, null, 1), "utf8");
  return votes;
}

/** A round: every piece the two runs share, sides fixed by hash, with any vote already cast. */
export async function readRound(a: string, b: string): Promise<TasteRound | null> {
  if (!safe(a) || !safe(b)) return null;
  const [ra, rb] = await Promise.all([readRun(a), readRun(b)]);
  if (!ra || !rb) return null;
  const votes = new Map((await readVotes(a, b)).map((v) => [v.piece, v]));
  type Item = { id: string; title: string; answer: unknown; problems?: string[] };
  const inB = new Map(((rb as unknown as { items: Item[] }).items ?? []).map((i) => [i.id, i]));
  const pieces: TastePiece[] = [];
  for (const ia of (ra as unknown as { items: Item[] }).items ?? []) {
    const ib = inB.get(ia.id);
    if (!ib) continue;
    const assets = await assetsOf(ia.id);
    const side = async (run: string, it: Item, label: string): Promise<TasteSide> => {
      const text = typeof it.answer === "string" ? it.answer : "";
      return {
        run,
        label,
        parts: text ? await partsOf(text, assets) : [],
        words: text.replace(/```viz[\s\S]*?```/g, " ").split(/\s+/).filter(Boolean).length,
        failed: text ? null : (it.problems ?? []).join("; ") || "no answer",
      };
    };
    const sa = await side(a, ia, (ra as unknown as { workflow?: string }).workflow ?? a);
    const sb = await side(b, ib, (rb as unknown as { workflow?: string }).workflow ?? b);
    const flip = createHash("sha256").update(`${ia.id}\u0000${a}\u0000${b}`).digest()[0] % 2 === 1;
    pieces.push({ id: ia.id, title: ia.title, left: flip ? sb : sa, right: flip ? sa : sb, vote: votes.get(ia.id) ?? null });
  }
  return { a, b, set: (ra as unknown as { set: string }).set, pieces };
}
