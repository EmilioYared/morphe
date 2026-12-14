/**
 * The study assistant, as the desk needs it.
 *
 * `assistant.py` chooses where to look, finds the excerpts, asks the model and checks its quotes. This
 * calls it and renders the answers on the way out, through the same sanitizer as
 * every other piece of text the desk did not write.
 */
import { pyJson, pyRead, tutorWatch } from "./pipeline.ts";
import { renderTurn } from "./render.ts";

export interface AskSource {
  n: number;
  title: string;
  url: string;
  /** Where it came from. Answers saved before there was a choice have none. */
  site?: "wikipedia" | "python";
}

export interface AskQuote {
  source: number;
  quote: string;
  /** Whether this exact text was found in the article it names. */
  found: boolean;
}

export interface AskEntry {
  at: string;
  /** The unit it was asked in. Questions saved before chats may lack it. */
  unit?: string;
  question: string;
  selection: string | null;
  searches: string[];
  /** Lookups asked for after the first excerpts fell short. */
  more?: string[];
  answer: string;
  /** The answer as sanitized HTML. */
  html: string;
  sources: AskSource[];
  quotes: AskQuote[];
  cited: number[];
  bad_citations: number[];
  /** At least one quote was found in its article. */
  grounded: boolean;
  /** No article matched, so nothing was written. */
  unanswered: boolean;
  cost_usd: number | null;
}

export const MAX_QUESTION = 2000;
/**
 * Several model calls and lookups. Claude takes a minute or two; the model on
 * this machine can take several, with each round of lookups a call of its own.
 */
const ASK_MS = 900_000;

async function rendered(raw: Omit<AskEntry, "html">, assets: string): Promise<AskEntry> {
  const { html } = await renderTurn(raw.answer ?? "", assets);
  return { ...raw, html };
}

/** A chat in a source's history, without its answers. */
export interface ChatSummary {
  id: string;
  title: string;
  started: string | null;
  updated: string | null;
  count: number;
  units: string[];
}

export { isChatId } from "./selection.ts";

export async function listChats(bookMd: string): Promise<ChatSummary[]> {
  return pyRead<ChatSummary[]>("assistant.py", [bookMd, "--chats"], 30_000, await tutorWatch(bookMd, "chats", "asks"));
}

export async function readChat(
  bookMd: string,
  id: string,
  assets: string,
): Promise<{ id: string; title: string; asks: AskEntry[] }> {
  const raw = await pyRead<{ id: string; title: string; entries: Omit<AskEntry, "html">[] }>(
    "assistant.py",
    [bookMd, "--chat", id],
    30_000,
    await tutorWatch(bookMd, "chats", "asks"),
  );
  return {
    id: raw.id,
    title: raw.title,
    asks: await Promise.all(raw.entries.map((e) => rendered(e, assets))),
  };
}

export async function deleteChat(bookMd: string, id: string): Promise<boolean> {
  const d = await pyJson<{ deleted: boolean }>("assistant.py", [bookMd, "--delete-chat", id], 30_000);
  return d.deleted;
}

/** Ask in a chat, or start one when `chat` is null. Returns the chat it went into. */
export async function askQuestion(
  bookMd: string,
  unit: string,
  question: string,
  selection: string | null,
  chat: string | null,
  assets: string,
  model?: string,
): Promise<{ chat: string; ask: AskEntry }> {
  const args = [bookMd, "--unit", unit, "--ask", question];
  if (model) args.push("--model", model);
  if (selection) args.push("--selection", selection);
  if (chat) args.push("--chat", chat);
  const raw = await pyJson<Omit<AskEntry, "html"> & { chat: string }>("assistant.py", args, ASK_MS);
  return { chat: raw.chat, ask: await rendered(raw, assets) };
}
