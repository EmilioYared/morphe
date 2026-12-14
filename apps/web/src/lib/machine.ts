/**
 * This machine's own choices, written by Setup (`/setup`): the Qwen it pulled, whether a step asking
 * for Claude runs on it when the `claude` CLI is missing, and whether Setup was finished.
 *
 * One file at the repository's root, `morphe.local.json`, git-ignored, read by the pipeline too
 * (`local_llm.machine_settings`), so the app and every stage agree on what `local` means.
 */
import { existsSync, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";

import { REPO } from "./library.ts";

export const SETTINGS_FILE = path.join(REPO, "morphe.local.json");

export interface MachineSettings {
  /** The Ollama tag `local` stands for, such as `qwen3.5:4b`. */
  localModel?: string;
  /** False keeps Claude steps on Claude even with no `claude` CLI; they then fail and say why. */
  claudeFallback?: boolean;
  /** Set when the learner finishes or skips Setup, so the shelf stops sending them there. */
  setupDone?: boolean;
}

/** Where Ollama answers. Kept in step with `local_llm.py`. */
const OLLAMA_RAW = (process.env.OLLAMA_HOST ?? "http://127.0.0.1:11434").replace(/\/$/, "");
export const OLLAMA = OLLAMA_RAW.startsWith("http") ? OLLAMA_RAW : `http://${OLLAMA_RAW}`;

/** The tag `local` stood for before Setup existed; kept so a machine without the file is unchanged. */
export const FALLBACK_MODEL = "qwen3.5:4b-q4_K_M";

export function readMachine(): MachineSettings {
  try {
    const d = JSON.parse(readFileSync(SETTINGS_FILE, "utf8"));
    return d && typeof d === "object" ? (d as MachineSettings) : {};
  } catch {
    return {};
  }
}

export async function writeMachine(change: MachineSettings): Promise<MachineSettings> {
  const next = { ...readMachine(), ...change };
  await writeFile(SETTINGS_FILE, JSON.stringify(next, null, 2) + "\n", "utf8");
  return next;
}

export function hasMachineFile(): boolean {
  return existsSync(SETTINGS_FILE);
}

/** The Ollama tag `local` means: `KE_LOCAL_MODEL`, else Setup's choice, else the old default. */
export function localModel(): string {
  return process.env.KE_LOCAL_MODEL || readMachine().localModel || FALLBACK_MODEL;
}

/** Whether a Claude step runs on the local model when the `claude` CLI is missing. */
export function claudeFallback(): boolean {
  return readMachine().claudeFallback !== false;
}
