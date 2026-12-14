/**
 * What the sandbox page shows, as `pipeline/sandbox.py` writes it. Types only, so the page's
 * client code can share them with the server.
 *
 * Every task (segmentation, partition, tutoring, the knowledge base) has the same run shape; what
 * differs is the answer each piece holds and the measures its task names (`TaskInfo`).
 */

export type TaskName = "segment" | "partition" | "tutor" | "unit" | "frontier" | "form" | "codestudy" | "explain";

export interface Measure {
  key: string;
  label: string;
  unit?: string;
}

export interface TaskInfo {
  label: string;
  /** From 0 to 1, drawn as bars; the first is the headline. */
  metrics: Measure[];
  /** Other numbers a run reports. */
  facts: Measure[];
  /** Named variants a run on Claude may choose (`--workflow`), the first the default; none for most. */
  variants?: string[];
}

export interface SandboxSet {
  name: string;
  task: TaskName;
  items: number;
  keyed: number;
  titles: string[];
}

export interface FlowNode {
  id: string;
  kind: "model" | "code" | "end";
  label: string;
  /** Column and row in the chart. */
  at: [number, number];
  /** Trace step names that are this node; a trailing " *" matches any ending. */
  match?: string[];
}

export interface Flow {
  nodes: FlowNode[];
  /** From, to, label. */
  edges: [string, string, string][];
}

export interface WorkflowVersion {
  version: string;
  about: string;
  flow: Flow | null;
}

/** A run's totals: `items`, `usable`, `seconds`, `cost_usd`, each measure's mean, and the
 *  task's own numbers. */
export type Summary = { items: number; usable: number; seconds: number; cost_usd: number } & Record<
  string,
  number | null | undefined
>;

export interface RunHead {
  id: string;
  set: string;
  task: TaskName;
  model: string;
  workflow: string | null;
  started: string;
  summary: Summary;
}

export interface Step {
  step: string;
  kind: "model" | "code";
  ok: boolean;
  ms?: number;
  reply?: string;
  error?: string;
  problems?: string[];
  kept?: string;
  input_tokens?: number;
  output_tokens?: number;
}

export interface Verdict {
  ok: boolean;
  why: string;
}

/** A piece's score. `usable` and the task's measures always; the rest as the task reports it. */
export interface ItemScore {
  usable: boolean;
  [key: string]: unknown;
}

export interface RunItem {
  id: string;
  title: string;
  /** The task's answer: cuts, kept headings, a turn's text. Older runs lack it. */
  answer?: unknown;
  problems: string[];
  ms: number;
  cost_usd: number;
  score: ItemScore;
  trace: { workflow: string; model: string; ms: number; calls: number; steps: Step[] } | null;
  /** Segmentation: the cuts, over this many sentences. */
  cuts?: number[] | null;
  sentences?: number;
  /** Partition: the headings named, those the guard refused, and how many there were. */
  named?: string[];
  refused?: { at: number; title?: string; why: string }[];
  headings?: number;
}

/** A piece's key, as its task writes it. */
export interface Key {
  /** Segmentation. */
  must?: number[];
  may?: number[];
  /** Partition. */
  divisions?: number[];
  titles?: string[];
  /** Tutoring. */
  figure?: "expected" | "optional" | "none";
  /** A node's form: the sentences its laws must rest on (groups, any one of each), may rest on,
   *  which of them the book defines, the shapes it was taught in, and where it is checked. */
  laws?: { must: string[][]; may: string[] };
  defines?: string[];
  shape?: string[];
  checker?: "lean" | "agda";
  /** What the key's writer noted about the piece. */
  notes?: string;
}

export interface Run extends RunHead {
  tolerance?: number;
  items: RunItem[];
  /** The set's key for each piece, by piece id, added by the server. */
  keys: Record<string, Key | null>;
  /** A codestudy piece's file paths, by piece id, from the set: its answers name files by index. */
  paths?: Record<string, string[]>;
}

export interface Listing {
  sets: SandboxSet[];
  tasks: Record<TaskName, TaskInfo>;
  workflows: Record<string, { active: string; versions: WorkflowVersion[] }>;
  /** What `workflows/active.json` names as in use, modes included (`tutor.crux`). */
  inUse?: Record<string, string>;
  runs: RunHead[];
  /** A sandbox run in progress, if any: one local model answers one question at a time. */
  running: { id: string; progress: string | null; started: string } | null;
}
