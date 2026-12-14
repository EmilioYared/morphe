/**
 * The flow a source runs (`flow.py describe --source`), as the source's room needs it: which blocks the
 * flow is made of, which implementation fills each, and what that implementation cannot run without.
 *
 * The room follows it (2026-12-05): a stage whose blocks the flow leaves out is not shown, and the Tutor
 * opens when what the flow's tutor takes is there (the one-shot tutor the partition, the ideas tutor the
 * plan of ideas, the segment tutors the segments). Each source may run its own flow; one not given one
 * runs the app's default. Read again only when a flow, the blocks or the source's choice changes.
 */
import path from "node:path";

import { REPO } from "./library.ts";
import { pyJson, pyRead } from "./pipeline.ts";
import { stateDir } from "./state.ts";

const PIPE = path.join(REPO, "services", "ingest", "pipeline");

export interface ChosenImpl {
  id: string;
  about: string;
  takes: string[];
  uses: string[];
  /** The flow's settings for it besides the implementation (a model, a tutor's questions). */
  settings: Record<string, unknown>;
}

export interface SourceFlow {
  /** The flow this source runs. */
  flow: string;
  /** Whether the source was given it, rather than running the app's default. */
  own: boolean;
  /** The app's default flow. */
  default: string;
  about: string;
  /** Each block of the flow, with the implementation that fills it. */
  blocks: Record<string, ChosenImpl>;
  /** Every flow there is, to switch to. */
  flows: { id: string; about: string; ok: boolean; blocks: string[] }[];
}

interface Described {
  active: string;
  source?: { slug: string; flow: string; own: boolean };
  blocks: { name: string; impls: { id: string; about: string; takes: string[]; uses: string[] }[] }[];
  flows: { id: string; about: string; ok: boolean; blocks: Record<string, { impl: string; [k: string]: unknown }> }[];
}

export async function sourceFlow(slug: string): Promise<SourceFlow> {
  const watch = [path.join(PIPE, "flows"), path.join(PIPE, "blocks.py"), path.join(stateDir(slug), "flow.json")];
  const d = await pyRead<Described>("flow.py", ["describe", "--source", slug], 60_000, watch);
  const id = d.source?.flow ?? d.active;
  const mine = d.flows.find((f) => f.id === id);
  const blocks: Record<string, ChosenImpl> = {};
  for (const [name, s] of Object.entries(mine?.blocks ?? {})) {
    const im = d.blocks.find((b) => b.name === name)?.impls.find((i) => i.id === s.impl);
    const { impl: _impl, ...settings } = s;
    if (im) blocks[name] = { id: im.id, about: im.about, takes: im.takes, uses: im.uses, settings };
  }
  return {
    flow: id,
    own: Boolean(d.source?.own),
    default: d.active,
    about: mine?.about ?? "",
    blocks,
    flows: d.flows.map((f) => ({ id: f.id, about: f.about, ok: f.ok, blocks: Object.keys(f.blocks) })),
  };
}

/** Give a source its own flow (the learner's press in the source's room). */
export async function setSourceFlow(slug: string, flow: string): Promise<void> {
  await pyJson("flow.py", ["use", flow, "--source", slug], 60_000);
}

/** How `sitting.py` opens the tutor a flow chose: `--way` and the knobs it brings, laid over the page's
 *  (none for the plain tutor). The one-shot and ideas tutors are read straight through; the crux tutor
 *  asks questions only when its flow says so. */
export function tutorWay(t: ChosenImpl | undefined): { way?: "whole" | "ideas" | "crux" | "classroom"; knobs: Record<string, string>; model?: string } {
  if (!t) return { knobs: {} };
  // The classroom (unit@v5) runs on the model its flow names, Sonnet unless it names another: the local
  // model could not make one on this laptop (2026-12-06), so the page's model menu does not apply.
  if (t.id === "classroom") return { way: "classroom", knobs: { questions: "off" }, model: typeof t.settings.model === "string" ? t.settings.model : "sonnet" };
  if (t.id === "one-shot") return { way: "whole", knobs: { questions: "off" } };
  if (t.id === "ideas") return { way: "ideas", knobs: { questions: "off" } };
  if (t.id === "crux") return { way: "crux", knobs: { questions: typeof t.settings.questions === "string" ? t.settings.questions : "off" } };
  return { knobs: {} };
}