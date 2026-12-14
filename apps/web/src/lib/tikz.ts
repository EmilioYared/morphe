/**
 * TikZ figures, compiled on this machine: a picture's code (a `tikzpicture`, or a `tikzcd`
 * commutative diagram) inside a fixed preamble, through the local TinyTeX's `latex` and `dvisvgm`,
 * to an SVG cached by its content. TeX runs with shell escape off and may read and write only in
 * its own working folder (`openin_any=p`, `openout_any=p`); code that reads, writes, loads packages
 * or reaches the engine is refused before it is compiled; a compile has 30 seconds and two run at once.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { tikzRefusal } from "@/lib/viz/tikzrules";

const TEX = process.env.KE_TEX_BIN || "D:\\dev\\TinyTeX\\bin\\windows";
const CACHE = path.join(process.cwd(), ".tikz-cache");
const MS = 30_000;

export const TIKZ_PREAMBLE = String.raw`\documentclass[border=6pt]{standalone}
\usepackage{amsmath,amssymb}
\usepackage{tikz-cd}
\usepackage{pgfplots}
\pgfplotsset{compat=1.18}
\usetikzlibrary{arrows.meta,calc,positioning,shapes,decorations.pathreplacing,patterns,3d,matrix,fit,backgrounds}
`;

let running = 0;
const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= 2) await new Promise<void>((r) => waiting.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

function run(exe: string, args: string[], cwd: string): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    const child = spawn(path.join(TEX, exe), args, {
      cwd,
      env: { ...process.env, openin_any: "p", openout_any: "p", shell_escape: "f" },
      windowsHide: true,
    });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    const timer = setTimeout(() => child.kill(), MS);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, out });
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: -1, out: String(e) });
    });
  });
}

/** The first error TeX reports, in a line or two, from its log. */
function texError(log: string): string {
  const lines = log.split(/\r?\n/);
  const i = lines.findIndex((l) => l.startsWith("!"));
  if (i < 0) return "TeX stopped without saying why";
  const at = lines.slice(i + 1, i + 6).find((l) => /^l\.\d+/.test(l));
  return `${lines[i].slice(2).trim()}${at ? ` (${at.trim()})` : ""}`;
}

export type TikzResult = { svg: string } | { error: string };

/** Compile a TikZ figure to SVG, or say why it could not be. Cached by the code's hash. */
export async function compileTikz(code: string): Promise<TikzResult> {
  const why = tikzRefusal(code);
  if (why) return { error: why };
  const doc = `${TIKZ_PREAMBLE}\\begin{document}\n${code}\n\\end{document}\n`;
  const key = createHash("sha256").update(doc).digest("hex").slice(0, 32);
  const cached = path.join(CACHE, `${key}.svg`);
  if (existsSync(cached)) return { svg: await readFile(cached, "utf8") };
  if (!existsSync(path.join(TEX, "latex.exe")) && !existsSync(path.join(TEX, "latex"))) {
    return { error: `TeX is not installed where this app looks (${TEX}); set KE_TEX_BIN` };
  }
  return slot(async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "ke-tikz-"));
    try {
      await writeFile(path.join(dir, "fig.tex"), doc, "utf8");
      const tex = await run("latex", ["-no-shell-escape", "-interaction=nonstopmode", "-halt-on-error", "fig.tex"], dir);
      if (tex.code !== 0 || !existsSync(path.join(dir, "fig.dvi"))) {
        const log = existsSync(path.join(dir, "fig.log")) ? await readFile(path.join(dir, "fig.log"), "utf8") : tex.out;
        return { error: texError(log) };
      }
      const svg = await run("dvisvgm", ["--no-fonts", "--exact-bbox", "fig.dvi", "-o", "fig.svg"], dir);
      if (svg.code !== 0 || !existsSync(path.join(dir, "fig.svg"))) return { error: `the SVG could not be made: ${svg.out.slice(-200)}` };
      const out = await readFile(path.join(dir, "fig.svg"), "utf8");
      await mkdir(CACHE, { recursive: true });
      await writeFile(cached, out, "utf8");
      return { svg: out };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}
