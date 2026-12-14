/**
 * The models a stage can run on: Claude's, through the `claude` CLI, and those on this machine
 * through Ollama: `local` (the Qwen3.5 chosen in Setup, or KE_LOCAL_MODEL), and
 * `local:<tag>` for any other Ollama model added to the list. The local model is the default
 * everywhere (the learner's choice, 2026-11-22); a Claude model is one more choice in each menu.
 */
// Another Ollama model joins the menus as `local:<tag>` (Qwen3.5 9B was tried and set aside for now).
export const MODELS = ["haiku", "sonnet", "opus", "local"] as const;
export type ModelName = (typeof MODELS)[number];

/** What every menu, route and stage starts on. */
export const DEFAULT_MODEL: ModelName = "local";

export const MODEL_LABELS: Record<ModelName, string> = {
  haiku: "haiku",
  sonnet: "sonnet",
  opus: "opus",
  local: "local, Qwen3.5",
};

/** A model that runs on this machine: `local`, the default one, or `local:<ollama tag>`. */
export function isLocal(m: string | null | undefined): boolean {
  return m === "local" || (typeof m === "string" && m.startsWith("local:"));
}

export function isModel(m: unknown): m is ModelName {
  return typeof m === "string" && (MODELS as readonly string[]).includes(m);
}
