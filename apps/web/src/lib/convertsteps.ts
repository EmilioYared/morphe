/**
 * Where a conversion is, read from its log: the steps a book goes through on its way to
 * markdown, each ticked by a line the pipeline actually writes (services/ingest/pipeline/
 * kaggle_api.py and run.py). Pure, so the tests can feed it a log.
 */

export type StepState = "done" | "now" | "todo";

export interface ConvertStep {
  id: "outline" | "send" | "read" | "back" | "stitch";
  name: string;
  state: StepState;
}

export interface ConvertProgress {
  steps: ConvertStep[];
  /** Pages in the book, once the run has counted them. */
  pages: number | null;
  /** Kaggle has the run but has not started it. */
  queued: boolean;
  /** Which way the pages are travelling: up to be read, or down as text. */
  phase: "up" | "down" | "idle";
}

const STEPS: { id: ConvertStep["id"]; name: string; starts: RegExp; ends: RegExp }[] = [
  { id: "outline", name: "Read the printed outline", starts: /kaggle user:|preflight/, ends: /preflight(:| skipped)/ },
  { id: "send", name: "Send the pages", starts: /uploading .* MB/, ends: /dataset ready:/ },
  {
    id: "read",
    name: "Read them on Kaggle's GPUs",
    starts: /pushing |has status "KernelWorkerStatus\.(QUEUED|RUNNING)"/,
    ends: /session closed after|finished processing after/,
  },
  { id: "back", name: "Bring the text back", starts: /downloading output/, ends: /converted .* parts in/ },
  { id: "stitch", name: "Stitch the book together", starts: /kaggle session closed \(status|raw output in/, ends: /book\.md\s+\S|book\.md rebuilt/ },
];

export function convertProgress(log: string, finished = false): ConvertProgress {
  const steps: ConvertStep[] = [];
  let reached = -1;
  STEPS.forEach((s, i) => {
    const ended = finished || s.ends.test(log);
    const began = ended || s.starts.test(log);
    if (began) reached = i;
    steps.push({ id: s.id, name: s.name, state: ended ? "done" : began ? "now" : "todo" });
  });
  // A later step having begun means every earlier one is behind us, whatever its own line said.
  steps.forEach((s, i) => {
    if (i < reached && s.state !== "done") s.state = "done";
  });
  const status = [...log.matchAll(/has status "KernelWorkerStatus\.([A-Z_]+)"/g)].pop()?.[1];
  const pages = /(\d+) pages, timeout/.exec(log);
  const now = steps.find((s) => s.state === "now")?.id;
  return {
    steps,
    pages: pages ? Number(pages[1]) : null,
    queued: status === "QUEUED" && now === "read",
    phase: finished ? "idle" : now === "back" || now === "stitch" ? "down" : now ? "up" : "idle",
  };
}
