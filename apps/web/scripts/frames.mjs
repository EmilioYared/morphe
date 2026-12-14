// Photograph sandbox frames as the app draws them: for each name, open /sandbox/frame?f=<name> in a
// headless Chrome and save #frame as <outdir>/<name>.png. Prints one JSON line: {ok: [...], failed: {...}}.
// Usage: node scripts/frames.mjs <base url> <outdir> <name>...
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const [base, out, ...names] = process.argv.slice(2);
const chrome = [
  process.env.KE_CHROME,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].find((p) => p && existsSync(p));
if (!chrome) {
  console.log(JSON.stringify({ ok: [], failed: Object.fromEntries(names.map((n) => [n, "no Chrome or Edge found"])) }));
  process.exit(0);
}
const port = 9400 + Math.floor(Math.random() * 400);
const proc = spawn(chrome, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(path.join(tmpdir(), "frames-"))}`,
  "--window-size=1100,900", "--force-device-scale-factor=1", "--hide-scrollbars", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
for (let i = 0; i < 60 && !ws; i++) {
  try { const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page"); if (page) ws = new WebSocket(page.webSocketDebuggerUrl); } catch {}
  if (!ws) await sleep(200);
}
await new Promise((r) => ws.addEventListener("open", r));
let id = 0;
const pending = new Map();
ws.addEventListener("message", (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evalJs = async (e) => (await send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true })).result?.result?.value;
await send("Page.enable");
const ok = [];
const failed = {};
for (const n of names) {
  await send("Page.navigate", { url: `${base}/sandbox/frame?f=${encodeURIComponent(n)}` });
  let box = null;
  for (let k = 0; k < 40 && !box; k++) {
    await sleep(250);
    box = await evalJs(`(() => { const r = document.querySelector("#frame")?.getBoundingClientRect(); return r && r.width > 0 ? { x: r.x, y: r.y, width: r.width, height: r.height } : null; })()`);
  }
  if (!box) { failed[n] = "the frame did not draw"; continue; }
  await sleep(1200); // fonts, KaTeX and live figures settle
  box = await evalJs(`(() => { const r = document.querySelector("#frame").getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`);
  const s = await send("Page.captureScreenshot", { format: "png", clip: { ...box, scale: 1 } });
  writeFileSync(path.join(out, `${n}.png`), Buffer.from(s.result.data, "base64"));
  ok.push(n);
}
ws.close();
proc.kill();
console.log(JSON.stringify({ ok, failed }));
