/**
 * The architecture, as the Librarian reads it.
 *
 * Everything Help draws, from the same data, so what the Librarian says about how the
 * system works cannot drift from what Help says. Every pipeline and part goes in as one
 * line a stage, so it always knows the whole map; the few stages a question is most
 * about go in whole, steps, rules, reasons and files, so it can answer in detail
 * without the brief growing with the system.
 *
 * Pure, so the tests can check what a question pulls in.
 */
import { FLOWS, PARTS, WHERE, type AnyFlow, type AnyStage } from "./architecture.ts";

/** Stages given in full, at most. */
export const IN_FULL = 3;

const STOP = new Set(
  "about after also and are because been being between both but can could does doing each from have having here how into its just like more most much must need only other over should some such than that the their them then there these they this those through under very want what when where which while who whom why will with would your work works working system thing things".split(
    " ",
  ),
);

/** The words of a text worth matching on: lower case, four letters or more, no stop words. */
export function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-z][a-z0-9-]{3,}/g) ?? []).filter((w) => !STOP.has(w));
}

const plain = (t: string) => t.replace(/\*\*|`/g, "");

function haystack(s: AnyStage, f: AnyFlow): string {
  return [f.title, s.name, s.line, s.reads, s.writes, s.cost, ...s.steps, ...s.rules, ...s.detail, ...s.files].join(" ");
}

/**
 * The stages a question is most about: by how many of its words each stage holds,
 * with its name and its flow's title counting three times over.
 */
export function relevant(question: string, flows: AnyFlow[] = [...FLOWS, ...PARTS], n = IN_FULL): AnyStage[] {
  const asked = new Set(words(question));
  if (!asked.size) return [];
  const scored = flows.flatMap((f) =>
    f.stages.map((s) => {
      const body = new Set(words(haystack(s, f)));
      const head = new Set(words(`${s.name} ${f.title}`));
      let score = 0;
      for (const w of asked) {
        if (head.has(w)) score += 3;
        else if (body.has(w)) score += 1;
        // A stem: "formalize" should find "formalized", "drafting" should find "draft".
        else if ([...body].some((b) => b.length > 5 && w.length > 5 && b.slice(0, 6) === w.slice(0, 6))) score += 0.5;
      }
      return { s, score };
    }),
  );
  return scored
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, n)
    .map((x) => x.s);
}

/** The whole map, one line a stage, and the stages the question is about in full. */
export function architectureBrief(question: string): string {
  const flows: AnyFlow[] = [...FLOWS, ...PARTS];
  const lines: string[] = [
    "Help draws this at /how. A pipeline opens at /how?topic=flow:<kind>, a stage at /how?topic=stage:<id>.",
    "",
  ];
  for (const f of flows) {
    lines.push(`${f.title} [flow:${f.kind}]: from ${f.from} to ${f.to}. ${plain(f.line)}`);
    for (const s of f.stages) {
      lines.push(`  ${s.n}. ${s.name} [stage:${s.id}], ${WHERE[s.where]}: ${plain(s.line)}`);
    }
  }
  const full = relevant(question, flows);
  if (full.length) {
    lines.push("", "IN FULL, the stages this question is most about:");
    for (const s of full) {
      const f = flows.find((x) => x.kind === s.kind)!;
      lines.push(
        "",
        `${s.name} [stage:${s.id}], in ${f.title}`,
        `Reads: ${plain(s.reads)}. Writes: ${plain(s.writes)}. Runs ${WHERE[s.where]}. Cost: ${plain(s.cost)}`,
        "Steps:",
        ...s.steps.map((x) => `- ${plain(x)}`),
        "Rules:",
        ...s.rules.map((x) => `- ${plain(x)}`),
        ...(s.detail.length ? ["Why:", ...s.detail.map((x) => `- ${plain(x)}`)] : []),
        `Files: ${s.files.join(", ") || "none"}`,
      );
    }
  }
  return lines.join("\n");
}
