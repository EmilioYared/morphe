/**
 * Check ```viz specs the way the app does before drawing one, for the sandbox.
 *
 * Reads a JSON array of spec sources on stdin and prints, for each, whether the app would draw
 * it and, if not, the reason it gives. The same `check` the tutor page runs, so a figure the
 * sandbox calls drawable is one the learner would see.
 */
import { check } from "../src/lib/viz/spec.ts";

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => (raw += c));
process.stdin.on("end", () => {
  const specs = JSON.parse(raw || "[]") as string[];
  const out = specs.map((s) => {
    try {
      const c = check(s);
      return { ok: true, kind: c.spec.kind, warnings: (c as { warnings?: string[] }).warnings ?? [] };
    } catch (e) {
      return { ok: false, reason: e instanceof Error ? e.message : String(e) };
    }
  });
  process.stdout.write(JSON.stringify(out));
});
