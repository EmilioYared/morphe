import type { VideoManifest } from "@/components/b/VideoPlayer";
/**
 * A unit told as a story (`services/ingest/pipeline/story.py`), as the browser reads it. A story is
 * scenes, each a few spoken sentences and one visual that changes with them, in an arc made for
 * understanding: hook, attempt, insight, mechanism, payoff, recap.
 */
export type Beat = "hook" | "attempt" | "insight" | "mechanism" | "payoff" | "recap";

export type Visual =
  | { kind: "equation"; steps: { tex: string; note: string }[] }
  | { kind: "diagram"; nodes: { id: string; label: string; group: string }[]; edges: { from: string; to: string; label: string }[]; direction: "right" | "down" }
  /** `illustration`: values worked by hand for an explanation, which Lean did not check. */
  | { kind: "numbers"; columns: string[]; rows: string[][]; illustration?: boolean }
  | { kind: "figure"; label: string; path: string; caption: string }
  | { kind: "statement"; text: string }
  | { kind: "plot" | "grid" | "net"; [key: string]: unknown };

/** A diagram's columns (or rows, going down): each box one past the furthest box that points at it,
 *  counting only arrows that go forward in the order the boxes are listed. An arrow back to an
 *  earlier box closes a loop; it is drawn as an arc and decides nothing, or levels around a loop
 *  would grow without end. Also which arrows go back. */
export function diagramLevels(v: { nodes: { id: string }[]; edges: { from: string; to: string }[] }): { level: Map<string, number>; back: Set<number> } {
  const order = new Map(v.nodes.map((n, i) => [n.id, i]));
  const level = new Map<string, number>(v.nodes.map((n) => [n.id, 0]));
  const back = new Set<number>();
  v.edges.forEach((e, i) => {
    if ((order.get(e.to) ?? 0) <= (order.get(e.from) ?? 0)) back.add(i);
  });
  // Forward arrows only: one pass in the listed order settles them, since each points later.
  for (const n of v.nodes)
    v.edges.forEach((e, i) => {
      if (back.has(i) || e.from !== n.id) return;
      level.set(e.to, Math.max(level.get(e.to) ?? 0, (level.get(e.from) ?? 0) + 1));
    });
  return { level, back };
}

export interface Scene {
  id: string;
  beat: Beat;
  title: string;
  narration: string[];
  visual: Visual;
  predict: { question: string; answer: string } | null;
  ideas: string[];
  /** It brings in what the unit does not say: what a newcomer already knows, or an analogy. */
  background: boolean;
  /** It rests on an idea none of whose sentences were found in the unit. */
  ungrounded: boolean;
  /** Written by code from a record, not by the model: an explanation's verdict. */
  by_code?: boolean;
}

export interface Idea {
  id: string;
  idea: string;
  answers: string;
  confusion: string;
  needs: string[];
  quotes: { text: string; at: [number, number] }[];
  grounded: boolean;
}

/** A beat of a story told in Manim (`story.py --mode manim`): its video, with its narration
 *  spoken in it, the frame it ends on, and when each sentence is said. Paths are under the story's
 *  `media` folder. A beat with no video would not render; it keeps its words and its voice. */
export interface ManimScene {
  title: string;
  beat: string;
  narration: string[];
  video: string | null;
  frame: string | null;
  audio: { file: string; seconds: number; sentences: { sentence: number; start: number; end: number }[] } | null;
  sync: { video: number; voice: number; drift: number } | null;
}

export interface Story {
  /** `video`: story first, then voiced Manim scenes and a narrated map (the visual mode now);
   *  `manim`: the earlier beats in Manim; absent: the earlier JSON scenes. */
  kind?: "video" | "manim";
  /** How a `manim` story was told: `crux`, the whole unit crux first from its plan of ideas. */
  telling?: "crux";
  /** A `video` story's sections and scenes, as `VideoPlayer` plays them. */
  video?: VideoManifest;
  media?: string;
  unit: string;
  unit_title: string;
  title: string;
  question: string;
  /** What earlier lessons taught, which this one recalls rather than teaches: from an earlier unit
   *  of this source (`from` its unit id) or a source linked by citation (`<source>/<unit>`). Older
   *  stories hold plain strings. */
  assumes?: (string | { from: string; idea: string })[];
  /** The earlier units of this source whose stories it was told after. */
  after?: string[];
  /** The sources linked to this one by citation whose watched lessons it was told after. */
  after_sources?: { source: string; title: string; how: "cites" | "cited by"; units: string[] }[];
  ideas: Idea[];
  scenes: Scene[];
  problems: string[];
  made: string;
  model: string;
  cost_usd: number;
}

/** A finding explained (`services/ingest/pipeline/explain.py`): one claim of a discovery run told as
 *  scenes, from its record alone, ending on what Lean decided, written by code. */
export interface Explanation extends Omit<Story, "unit" | "unit_title" | "after" | "after_sources" | "kind" | "media"> {
  /** `manim`: told in Manim, voiced (`explain.py --mode manim`, the default); its beats are
   *  `ManimScene`s, its files under `media` beside the record, and what Lean decided is `verdict`,
   *  written by code, with the statement `shown`. Absent: scenes the app draws. */
  medium?: "manim";
  media?: string;
  verdict?: string[];
  shown?: string;
  run: string;
  /** The claim's place in the record's own list of hypotheses. */
  claim: number;
  claim_title: string;
  kind: string;
  status: string;
}

export const BEAT_WORDS: Record<Beat, string> = {
  hook: "The puzzle",
  attempt: "The obvious try",
  insight: "The idea",
  mechanism: "How it works",
  payoff: "What it buys",
  recap: "The whole picture",
};

/** Where a reader is in a story: a scene, and how many of its sentences have been said
 *  (-1 while its prediction is being asked). */
export interface Place {
  scene: number;
  said: number;
}

/** The next place: the next sentence, else the next scene's start (its question first, if any). */
export function forward(story: Pick<Story, "scenes">, p: Place): Place {
  const s = story.scenes[p.scene];
  if (!s) return p;
  if (p.said < s.narration.length - 1) return { scene: p.scene, said: p.said + 1 };
  if (p.scene < story.scenes.length - 1) return start(story, p.scene + 1);
  return p;
}

/** The place before: the sentence before, else the end of the scene before. */
export function back(story: Pick<Story, "scenes">, p: Place): Place {
  const s = story.scenes[p.scene];
  if (!s) return p;
  if (p.said > 0 || (p.said === 0 && s.predict)) return { scene: p.scene, said: p.said - 1 };
  if (p.scene > 0) return { scene: p.scene - 1, said: story.scenes[p.scene - 1].narration.length - 1 };
  return p;
}

/** A scene's start: its question, when it asks one, else its first sentence. */
export function start(story: Pick<Story, "scenes">, i: number): Place {
  return { scene: i, said: story.scenes[i]?.predict ? -1 : 0 };
}

/** How far a visual has got: its i-th step goes with the i-th sentence, the last step staying. */
export function stepOf(said: number, steps: number): number {
  return Math.max(0, Math.min(steps - 1, said));
}
