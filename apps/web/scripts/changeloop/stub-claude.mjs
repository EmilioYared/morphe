// A stand-in for the claude CLI: reads the task on stdin, edits one prompt in its working folder,
// and reports in claude's stream-json shape.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

let task = "";
process.stdin.on("data", (d) => (task += d));
process.stdin.on("end", () => {
  if (process.argv.includes("json")) {
    // The reflection: one JSON answer, a title line and the lesson.
    process.stdout.write(JSON.stringify({ type: "result", is_error: false, total_cost_usd: 0.002, result: "Short crux sentences hold\nThe twenty-word limit kept the crux in one breath. Next time, check the local twin too." }));
    return;
  }
  const f = path.join(process.cwd(), "packages", "tutor", "config", "harness", "tutor", "open-gloss.md");
  const say = (o) => process.stdout.write(JSON.stringify(o) + "\n");
  const resume = process.argv.indexOf("--resume");
  if (resume > -1) {
    // A refinement: the same session, a second edit.
    say({ type: "system", subtype: "init", session_id: process.argv[resume + 1] });
    const t = readFileSync(f, "utf8");
    writeFileSync(f, t.replace("in under 20 words.", "in under 15 words."), "utf8");
    say({ type: "assistant", message: { content: [{ type: "tool_use", name: "Edit", input: { file_path: f } }] } });
    say({ type: "result", subtype: "success", is_error: false, result: "Kept the crux under 15 words now.", total_cost_usd: 0.005, session_id: process.argv[resume + 1] });
    return;
  }
  if (task.includes("Add a tutor version")) {
    // A change that adds a workflow version.
    const w = path.join(process.cwd(), "services", "ingest", "pipeline", "workflows", "tutor.py");
    say({ type: "system", subtype: "init", session_id: "stub-session-2" });
    writeFileSync(w, readFileSync(w, "utf8") + "\ndef v2(inp, model, t):\n    return {}\n", "utf8");
    say({ type: "assistant", message: { content: [{ type: "tool_use", name: "Edit", input: { file_path: w } }] } });
    say({ type: "result", subtype: "success", is_error: false, result: "Added tutor v2.", total_cost_usd: 0.01 });
    return;
  }
  say({ type: "system", subtype: "init", session_id: "stub-session-1" });
  say({ type: "assistant", message: { content: [{ type: "tool_use", name: "Read", input: { file_path: f } }] } });
  const text = readFileSync(f, "utf8");
  const target = "Your first sentence states the crux plainly.";
  // Once an earlier change has taken that sentence, a line of its own carries the same rule.
  writeFileSync(f, text.includes(target) ? text.replace(target, "Your first sentence states the crux plainly, in under 20 words.") : text + "\n- Say the crux in under 20 words.\n", "utf8");
  say({ type: "assistant", message: { content: [{ type: "text", text: `Asked: ${task.split("\n")[0]}` }, { type: "tool_use", name: "Edit", input: { file_path: f } }] } });
  say({ type: "result", subtype: "success", is_error: false, result: "Kept the crux under 20 words.", total_cost_usd: 0.01 });
});
