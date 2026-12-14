/**
 * Cardfile: what you were taught, brought back before you forget it.
 *
 * A card is one node a sitting kept (`lib/taught.ts`): one piece of mathematics the tutor taught.
 * Its front names it and asks for it in your own words; its back is the tutor's words and the
 * book's sentence, quoted, with the mathematics. Both are built from the record each time a card
 * is shown, so keeping a sitting again refreshes its cards. What is stored is only each card's
 * schedule and its history (`packages/tutor/state/cards.json`).
 *
 * Every node is a card: every node comes from a sitting, so it was studied. The schedule is FSRS
 * (`ts-fsrs`): each answer is graded again, hard, good or easy, and the next review falls where the
 * chance of still remembering it has dropped to nine in ten.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { createEmptyCard, fsrs, generatorParameters, Rating, type Card as FsrsCard, type Grade } from "ts-fsrs";

import { STATE } from "./pipeline.ts";
import { allNodes, type TaughtRecord } from "./taughttypes.ts";

const DECK = path.join(STATE, "cards.json");
const scheduler = fsrs(generatorParameters({ enable_fuzz: true, request_retention: 0.9 }));

export const GRADES = ["again", "hard", "good", "easy"] as const;
export type GradeName = (typeof GRADES)[number];
const RATING: Record<GradeName, Grade> = { again: Rating.Again, hard: Rating.Hard, good: Rating.Good, easy: Rating.Easy };

export interface Stored {
  /** The node's key: `<source>/<unit>/<node id>`. */
  id: string;
  added: string;
  fsrs: FsrsCard;
  log: { at: string; grade: GradeName; answer: string; suggested?: GradeName | null }[];
}

export interface CardView {
  id: string;
  /** Where the card is from, without giving its answer away. */
  index: string;
  why: string;
  front: string;
  back: { quote: string; where: string }[];
  /** The mathematics, shown with the answer. */
  math: string | null;
  plain: string | null;
  due: string;
  state: "new" | "learning" | "review" | "relearning";
  reps: number;
  lapses: number;
}

const STATES = ["new", "learning", "review", "relearning"] as const;

function hydrate(c: Stored): Stored {
  const f = c.fsrs as unknown as Record<string, unknown>;
  return { ...c, fsrs: { ...c.fsrs, due: new Date(f.due as string), last_review: f.last_review ? new Date(f.last_review as string) : undefined } };
}

export async function readDeck(): Promise<Stored[]> {
  try {
    const raw = JSON.parse(await readFile(DECK, "utf8")) as { cards: Stored[] };
    return raw.cards.map(hydrate);
  } catch {
    return [];
  }
}

async function writeDeck(cards: Stored[]): Promise<void> {
  await writeFile(DECK, JSON.stringify({ cards }, null, 1), "utf8");
}

/** Every node not yet in the deck becomes a card. Returns the deck with them added (and written). */
export async function syncDeck(records: TaughtRecord[]): Promise<Stored[]> {
  const deck = await readDeck();
  const have = new Set(deck.map((c) => c.id));
  const now = new Date();
  const added = allNodes(records)
    .filter((n) => !have.has(n.key))
    .map((n) => ({ id: n.key, added: now.toISOString(), fsrs: createEmptyCard(now), log: [] }));
  if (added.length) await writeDeck([...deck, ...added]);
  return [...deck, ...added];
}

/** The nodes by their key, built once for a whole deck: a card looks its node up here rather than
 *  rebuilding every node to find it, which made a deck's view grow with cards times nodes. */
export function nodeIndex(records: TaughtRecord[]): Map<string, ReturnType<typeof allNodes>[number]> {
  return new Map(allNodes(records).map((n) => [n.key, n]));
}

/** What a card shows, from the records as they are now. Null when its node is gone. */
export function view(card: Stored, records: TaughtRecord[] | ReturnType<typeof nodeIndex>): CardView | null {
  const n = (records instanceof Map ? records : nodeIndex(records)).get(card.id);
  if (!n) return null;
  const where = `${n.unitTitle ?? n.unit}, ${n.source}`;
  const f = card.fsrs;
  return {
    id: card.id,
    index: `From ${n.unitTitle ?? n.unit}`,
    // Sittings count from 1; 0 is the whole unit kept at once, and 100 up are the unit's checks.
    why: n.seq === 0 ? "kept from the whole unit" : n.seq >= 100 ? `check ${n.seq - 99}` : `sitting ${n.seq}`,
    front:
      n.kind === "structure"
        ? `${n.title}: what does it say, and when does it hold? Say it in your own words.`
        : `${n.title}: what is it, and how does it work? Say it in your own words.`,
    // A structure only the tutor states has no sentence of the book's.
    back: [
      { quote: n.taught, where: `the tutor, ${where}` },
      ...(n.book_quote ? [{ quote: n.book_quote, where: `the book, ${where}` }] : []),
    ],
    math: n.math?.statement ?? null,
    plain: n.math?.plain ?? null,
    due: new Date(f.due).toISOString(),
    state: STATES[f.state] ?? "new",
    reps: f.reps,
    lapses: f.lapses,
  };
}

/** Record a review: the grade the learner gave, with their answer and the model's suggestion. */
export async function review(id: string, grade: GradeName, answer: string, suggested: GradeName | null): Promise<Stored | null> {
  const deck = await readDeck();
  const i = deck.findIndex((c) => c.id === id);
  if (i < 0) return null;
  const now = new Date();
  const next = scheduler.next(deck[i].fsrs, now, RATING[grade]);
  deck[i] = { ...deck[i], fsrs: next.card, log: [...deck[i].log, { at: now.toISOString(), grade, answer: answer.slice(0, 2000), suggested }] };
  await writeDeck(deck);
  return deck[i];
}

/** When each grade would bring a card back, to show beside the buttons. */
export function previews(card: Stored, now = new Date()): Record<GradeName, string> {
  const out = {} as Record<GradeName, string>;
  for (const g of GRADES) out[g] = scheduler.next(card.fsrs, now, RATING[g]).card.due.toISOString();
  return out;
}
