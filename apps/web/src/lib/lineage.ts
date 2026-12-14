/**
 * The lineage: how each part the machine can change has grown, version by version. Pure, for the
 * browser and the server alike; the git history it is joined to is read by `lineage-git.ts`.
 *
 * - A workflow's versions are those git saw registered (`@register("tutor", "v6", ...)` added in a
 *   commit, which dates it) and those the Sandbox lists; a version exists from its commit, run or not.
 * - A version's parent is the earlier version its own description names first ("v3 with the term
 *   first" grew from v3), else the one registered before it.
 * - Its score is the task's headline measure in its latest run on the task's comparison set: the
 *   set that the most versions were run on, so every score on one line is comparable.
 * - The version in use is the one the app runs (`inUse`, e.g. the tutor's `tutor.crux`), else the
 *   one `workflows/active.json` names. The kept line is the path from the first version to it.
 * - A run made by probing a change (its id ends `-<change>` or `-<change>-a|b`) is not a run of the
 *   version it ran on: it is a candidate's version, grown from that one, never in use.
 * - The agent's harness is a line too: each commit that touched its files is a version.
 * - A change in flight grows a bud from the version in use on every line its files touch, one a
 *   candidate when it was asked for two.
 */
import type { Listing, RunHead } from "./sandboxtypes";

/** A commit: where a version was born, or a harness version itself. */
export interface Born {
  hash: string;
  date: string;
  subject: string;
}

export type LKind = "version" | "candidate" | "bud";

export interface LNode {
  version: string;
  about: string;
  parent: string | null;
  /** On the comparison set; null when this version was never run there. */
  score: number | null;
  /** Every run of this version, on any set, newest first. */
  runs: RunHead[];
  inUse: boolean;
  /** On the path from the first version to the one in use. */
  kept: boolean;
  /** The commit that added it; null when git has not seen it (not committed yet). */
  born: Born | null;
  kind: LKind;
  /** A candidate's or a bud's change, and which candidate (null: the change itself). */
  change?: { id: string; candidate: "a" | "b" | null; state?: string; prompt?: string };
  /** A candidate's score on a set other than the comparison set, shown but not placed. */
  offSet?: { set: string; score: number | null };
  /** A harness version: the files it touched, as components, and the changes made under it. */
  files?: string[];
  components?: string[];
  under?: { id: string; state: string; prompt: string }[];
}

export interface LTask {
  task: string;
  label: string;
  kind: "workflow" | "harness";
  metric: { key: string; label: string };
  /** The comparison set, or null when no version was run. */
  set: string | null;
  inUse: string;
  nodes: LNode[];
}

/** What the lineage needs of a change in flight (a `ChangeRecord`'s fields). */
export interface ChangeLite {
  id: string;
  state: string;
  prompt: string;
  aim: string[];
  files: { path: string }[];
  probe: { task?: string; run?: string } | null;
  candidates?: { name: "a" | "b"; files: { path: string }[]; probe: { task?: string; run?: string } | null }[];
}

export interface Joins {
  /** task → version → the commit that registered it, and the start of its description. */
  born?: Record<string, Record<string, Born & { about: string }>>;
  /** The open change, if any. */
  change?: ChangeLite | null;
}

const num = (v: string) => Number(/\d+/.exec(v)?.[0] ?? NaN);
const when = (d: string) => Date.parse(d) || 0;

/** A run made by probing a change or one of its candidates: its change id and candidate. */
export const CANDIDATE_RUN = /-(\d{12}-[a-z0-9]{4})(?:-([ab]))?$/;
export function candidateOf(runId: string): { id: string; candidate: "a" | "b" | null } | null {
  const m = CANDIDATE_RUN.exec(runId);
  return m ? { id: m[1], candidate: (m[2] as "a" | "b" | undefined) ?? null } : null;
}

/** The parent a version's description names: the first earlier version it mentions. */
export function namedParent(version: string, about: string, versions: string[]): string | null {
  const own = num(version);
  for (const m of about.matchAll(/\bv(\d+)\b/g)) {
    const v = `v${m[1]}`;
    if (Number(m[1]) < own && versions.includes(v)) return v;
  }
  const i = versions.indexOf(version);
  return i > 0 ? versions[i - 1] : null;
}

/** The line a file of the repository is on: a task's (its workflow or its prompts), the harness's, or none. */
export function lineOf(file: string, harnessFiles: string[] = []): string | null {
  const f = file.replace(/\\/g, "/").replace(/^\.\//, "");
  if (harnessFiles.includes(f) || /^\.agent\/(library|skills)\//.test(f) || /^\.agent\/[^/]+\.(md|json)$/.test(f)) return "harness";
  const wf = /^services\/ingest\/pipeline\/workflows\/([a-z_]+)\.py$/.exec(f);
  if (wf && wf[1] !== "__init__") return wf[1];
  const prompt = /^packages\/tutor\/config\/harness\/([a-z_]+)\//.exec(f);
  if (prompt) return prompt[1];
  return null;
}

export interface Bud {
  line: string;
  candidate: "a" | "b" | null;
  /** The run its probe made, once it has one. */
  probed: string | null;
}

/** The buds a change grows: one per line it touches, per candidate when it has two. */
export function budsOf(c: ChangeLite, harnessFiles: string[] = []): Bud[] {
  const lines = (files: string[], probeTask?: string) => {
    const s = new Set(files.map((f) => lineOf(f, harnessFiles)).filter((x): x is string => !!x));
    if (probeTask) s.add(probeTask);
    return [...s];
  };
  const out: Bud[] = [];
  // Two candidates and nothing composed yet: a bud for each.
  if (c.candidates?.length && !c.files.length) {
    for (const k of c.candidates) {
      // While a candidate has changed nothing yet, the files the learner pointed at say where it will.
      const files = k.files.length ? k.files.map((f) => f.path) : c.aim;
      for (const line of lines(files, k.probe?.task)) out.push({ line, candidate: k.name, probed: k.probe?.run ?? null });
    }
    return out;
  }
  const files = c.files.length ? c.files.map((f) => f.path) : c.aim;
  for (const line of lines(files, c.probe?.task)) out.push({ line, candidate: null, probed: c.probe?.run ?? null });
  return out;
}

const budName = (id: string, candidate: "a" | "b" | null) => (candidate ? `${id}-${candidate}` : id);

/** Buds for one line, grown from its version in use; a bud whose probe already ran is its candidate node instead. */
function growBuds(t: LTask, c: ChangeLite | null | undefined, harnessFiles: string[]): void {
  if (!c) return;
  for (const b of budsOf(c, harnessFiles)) {
    if (b.line !== t.task) continue;
    const name = budName(c.id, b.candidate);
    const ran = t.nodes.find((n) => n.kind === "candidate" && n.version === name);
    if (ran) {
      ran.change = { id: c.id, candidate: b.candidate, state: c.state, prompt: c.prompt };
      continue;
    }
    if (t.nodes.some((n) => n.version === name)) continue;
    t.nodes.push({
      version: name,
      about: c.prompt,
      parent: t.inUse || null,
      score: null,
      runs: [],
      inUse: false,
      kept: false,
      born: null,
      kind: "bud",
      change: { id: c.id, candidate: b.candidate, state: c.state, prompt: c.prompt },
    });
  }
}

export function lineage(listing: Listing, inUse: Record<string, string> = {}, joins: Joins = {}, harness: LTask | null = null): LTask[] {
  const out: LTask[] = [];
  for (const task of Object.keys(listing.workflows ?? {})) {
    const wf = listing.workflows[task];
    const born = joins.born?.[task] ?? {};
    // Versions git saw registered and versions the Sandbox lists; the Sandbox's words win.
    const about = new Map<string, string>(Object.entries(born).map(([v, b]) => [v, b.about]));
    for (const v of wf.versions) about.set(v.version, v.about);
    const versions = [...about.keys()].sort((a, b) => num(a) - num(b));
    if (!versions.length) continue;
    const info = listing.tasks?.[task as keyof Listing["tasks"]];
    const metric = info?.metrics?.[0] ?? { key: "overall", label: "overall" };
    const all = listing.runs.filter((r) => r.task === task && r.workflow?.startsWith(`${task}@`));
    const runs = all.filter((r) => !candidateOf(r.id));
    const versionOf = (r: RunHead) => r.workflow!.slice(task.length + 1);

    // The set the most versions were run on; ties go to the one run most recently.
    const bySet = new Map<string, { versions: Set<string>; last: string }>();
    for (const r of runs) {
      const s = bySet.get(r.set) ?? { versions: new Set(), last: "" };
      s.versions.add(versionOf(r));
      if (r.started > s.last) s.last = r.started;
      bySet.set(r.set, s);
    }
    const set = [...bySet.entries()].sort((a, b) => b[1].versions.size - a[1].versions.size || b[1].last.localeCompare(a[1].last))[0]?.[0] ?? null;
    const scoreOf = (r: RunHead | undefined) => {
      const s = r?.summary?.[metric.key];
      return typeof s === "number" ? s : null;
    };

    const using = inUse[task] && versions.includes(inUse[task]) ? inUse[task] : wf.active;
    const nodes: LNode[] = versions.map((v) => {
      const a = about.get(v) ?? "";
      const mine = runs.filter((r) => versionOf(r) === v).sort((x, y) => y.started.localeCompare(x.started));
      const b = born[v];
      return {
        version: v,
        about: a,
        parent: namedParent(v, a, versions),
        score: scoreOf(mine.find((r) => r.set === set)),
        runs: mine,
        inUse: v === using,
        kept: false,
        born: b ? { hash: b.hash, date: b.date, subject: b.subject } : null,
        kind: "version",
      };
    });
    // The kept line: from the version in use back to the first.
    const at = new Map(nodes.map((n) => [n.version, n]));
    for (let n = at.get(using); n; n = n.parent ? at.get(n.parent) : undefined) {
      if (n.kept) break;
      n.kept = true;
    }
    // Candidates: each probe's run, grown from the version it ran on, in the order they ran.
    for (const r of all.filter((x) => candidateOf(x.id)).sort((x, y) => x.started.localeCompare(y.started))) {
      const c = candidateOf(r.id)!;
      const from = versionOf(r);
      const s = scoreOf(r);
      const placed = set === null || r.set === set;
      nodes.push({
        version: budName(c.id, c.candidate),
        about: `${c.candidate ? `Candidate ${c.candidate.toUpperCase()}` : "The candidate"} of change ${c.id}, probed on ${r.set} over ${task}@${from}.`,
        parent: at.has(from) ? from : using || null,
        score: placed ? s : null,
        offSet: placed ? undefined : { set: r.set, score: s },
        runs: [r],
        inUse: false,
        kept: false,
        born: null,
        kind: "candidate",
        change: { id: c.id, candidate: c.candidate },
      });
    }
    const t: LTask = { task, label: info?.label ?? task, kind: "workflow", metric: { key: metric.key, label: metric.label }, set, inUse: using, nodes };
    growBuds(t, joins.change, []);
    out.push(t);
  }
  // The tasks most worked on first; the harness beside them, at the top.
  out.sort((a, b) => b.nodes.reduce((k, n) => k + n.runs.length, 0) - a.nodes.reduce((k, n) => k + n.runs.length, 0));
  return harness ? [harness, ...out] : out;
}

/** A harness commit, as `lineage-git.ts` reads it: the files of the harness it touched. */
export interface HarnessCommit extends Born {
  files: string[];
}

/**
 * The harness's line: every commit that touched its files, oldest first, the newest in use.
 * `components` maps a file (`.agent/...`) to the harness component it is part of.
 */
export function harnessLine(
  commits: HarnessCommit[],
  components: Record<string, string>,
  changes: { id: string; state: string; prompt: string; started: string }[] = [],
  open: ChangeLite | null = null,
  harnessFiles: string[] = [],
): LTask {
  const oldest = [...commits].sort((a, b) => when(a.date) - when(b.date));
  const part = (f: string) =>
    components[f] ?? (f.startsWith(".agent/library/") ? "memory" : f.startsWith(".agent/skills/") ? "skills" : f === ".agent/harness.json" ? "the map" : f.replace(/^\.agent\//, ""));
  const nodes: LNode[] = oldest.map((c, i) => {
    const from = when(c.date);
    const to = i + 1 < oldest.length ? when(oldest[i + 1].date) : Infinity;
    return {
      version: `h${i + 1}`,
      about: c.subject,
      parent: i > 0 ? `h${i}` : null,
      score: null,
      runs: [],
      inUse: i === oldest.length - 1,
      kept: true,
      born: { hash: c.hash, date: c.date, subject: c.subject },
      kind: "version",
      files: c.files,
      components: [...new Set(c.files.map(part))],
      under: changes.filter((x) => when(x.started) >= from && when(x.started) < to).map(({ id, state, prompt }) => ({ id, state, prompt })),
    };
  });
  const t: LTask = {
    task: "harness",
    label: "The agent's harness",
    kind: "harness",
    metric: { key: "", label: "" },
    set: null,
    inUse: nodes.at(-1)?.version ?? "",
    nodes,
  };
  growBuds(t, open, harnessFiles);
  return t;
}
