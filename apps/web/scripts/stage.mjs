// A stage: one HTML page that stays on screen while its state changes step by step
// (`window.STAGE = { steps, show(i) }`, written by `services/ingest/pipeline/stagelab.py`).
//
//   node scripts/stage.mjs shots  <page.html> <outdir>
//       shows each step, waits for its transitions, and saves <outdir>/step-NN.png. Prints one JSON
//       line: { steps, shots: [...], errors: [...] } (script errors and failed calls, by step).
//   node scripts/stage.mjs record <page.html> <outdir> <seconds,seconds,...>
//       records the page as it plays, each step held for its seconds, as JPEG frames in
//       <outdir>/frames/ with the time each arrived. Prints { frames: [{file, t}], starts: [...], end }.
//
// 1280x720, device scale 1. Headless Chrome or Edge, as scripts/frames.mjs finds it.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [mode, page, out, secs] = process.argv.slice(2);
const chrome = [
  process.env.KE_CHROME,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].find((p) => p && existsSync(p));
if (!chrome) {
  console.log(JSON.stringify({ error: "no Chrome or Edge found" }));
  process.exit(0);
}
const W = 1280, H = 720;
const port = 9800 + Math.floor(Math.random() * 150);
const proc = spawn(chrome, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(path.join(tmpdir(), "stage-"))}`,
  `--window-size=${W},${H}`, "--force-device-scale-factor=1", "--hide-scrollbars", "--allow-file-access-from-files", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
for (let i = 0; i < 60 && !ws; i++) {
  try { const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === "page"); if (t) ws = new WebSocket(t.webSocketDebuggerUrl); } catch {}
  if (!ws) await sleep(200);
}
await new Promise((r) => ws.addEventListener("open", r));
let id = 0;
const pending = new Map();
const errors = [];
let step = -1;
const handlers = [];
ws.addEventListener("message", (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  if (d.method === "Runtime.exceptionThrown") errors.push({ step, error: (d.params.exceptionDetails?.exception?.description ?? d.params.exceptionDetails?.text ?? "").split("\n")[0] });
  for (const h of handlers) h(d);
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evalJs = async (e) => {
  const r = await send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) errors.push({ step, error: (r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text ?? "").split("\n")[0] });
  return r.result?.result?.value;
};
await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });
await send("Page.navigate", { url: pathToFileURL(path.resolve(page)).href });
await sleep(1200);
const steps = await evalJs("(window.STAGE && Number(window.STAGE.steps)) || 0");
mkdirSync(out, { recursive: true });

if (!steps) {
  console.log(JSON.stringify({ steps: 0, shots: [], errors: errors.length ? errors : [{ step: -1, error: "window.STAGE.steps is missing or 0" }] }));
} else if (mode === "shots") {
  const shots = [];
  for (step = 0; step < steps; step++) {
    await evalJs(`window.STAGE.show(${step})`);
    await sleep(1100); // the step's transitions finish
    const s = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: W, height: H, scale: 1 } });
    const f = path.join(out, `step-${String(step).padStart(2, "0")}.png`);
    writeFileSync(f, Buffer.from(s.result.data, "base64"));
    shots.push(f);
  }
  console.log(JSON.stringify({ steps, shots, errors }));
} else {
  const hold = String(secs || "").split(",").map(Number);
  const dir = path.join(out, "frames");
  mkdirSync(dir, { recursive: true });
  const frames = [];
  handlers.push((d) => {
    if (d.method !== "Page.screencastFrame") return;
    const f = path.join(dir, `${String(frames.length).padStart(5, "0")}.jpg`);
    writeFileSync(f, Buffer.from(d.params.data, "base64"));
    frames.push({ file: f, t: d.params.metadata.timestamp });
    send("Page.screencastFrameAck", { sessionId: d.params.sessionId });
  });
  await evalJs("window.STAGE.show(0)");
  await sleep(300);
  await send("Page.startScreencast", { format: "jpeg", quality: 88, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  await sleep(300);
  const starts = [];
  for (step = 0; step < steps; step++) {
    starts.push(Date.now() / 1000);
    await evalJs(`window.STAGE.show(${step})`);
    await sleep(Math.max(1, hold[step] || 3) * 1000);
  }
  const end = Date.now() / 1000;
  await send("Page.stopScreencast");
  await sleep(200);
  console.log(JSON.stringify({ steps, frames, starts, end, errors }));
}
ws.close();
proc.kill();
