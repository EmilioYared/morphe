/**
 * Put the PDF worker and its decoders where the browser can fetch it.
 *
 * pdf.js parses and rasterises off the main thread, and it loads that
 * worker by URL rather than through the bundler. Copying it out of
 * `node_modules` on every dev and build run keeps the served file and the
 * installed library the same version -- a mismatch between the two is a
 * blank pane with one cryptic console line, and nothing else.
 *
 * The `wasm/` directory matters as much as the worker. pdf.js decodes
 * JPEG 2000, JBIG2 and ICC colour through WebAssembly it fetches at runtime
 * from `wasmUrl`, and when that is unset the decode fails *silently*: text
 * and vector art render, images do not, and the console says nothing useful.
 * O'Reilly books are almost entirely JPX -- 210 of 224 images in the AI
 * Engineering PDF -- so without these files the viewer shows a page of type
 * with every figure missing, which reads as a broken conversion rather than
 * a missing decoder.
 *
 * Copied rather than fetched from a CDN because the whole desk has to work
 * with no network: the books are on this disk and so is everything that
 * reads them.
 */
import { copyFile, mkdir, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");

const pkg = path.dirname(require.resolve("pdfjs-dist/package.json"));

const src = path.join(pkg, "build", "pdf.worker.min.mjs");
const dest = path.join(root, "public", "pdf.worker.min.mjs");

await mkdir(path.dirname(dest), { recursive: true });
await copyFile(src, dest);
console.log(`pdf worker -> ${path.relative(root, dest)}`);

const wasmDir = path.join(root, "public", "wasm");
await mkdir(wasmDir, { recursive: true });
const wasm = (await readdir(path.join(pkg, "wasm"))).filter((f) =>
  f.endsWith(".wasm"),
);
if (!wasm.length) throw new Error("pdfjs-dist shipped no wasm decoders");
for (const f of wasm) {
  await copyFile(path.join(pkg, "wasm", f), path.join(wasmDir, f));
}
console.log(`pdf decoders -> ${path.relative(root, wasmDir)} (${wasm.join(", ")})`);
