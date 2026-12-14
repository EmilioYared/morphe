/**
 * Monaco, bundled from the `monaco-editor` package and never fetched from a CDN: the editor's core,
 * the contributions an editor of files needs, the languages the repository holds (Monarch grammars,
 * which colour on the main thread), and one worker, the editor's own, which the diff editor computes
 * its diffs in. The language services (TypeScript's, JSON's) are left out: inside the machine they
 * cannot see the project, and would mark every import as missing.
 *
 * Imported only from the browser (`MonacoPane`, loaded with `ssr: false`).
 */
import * as monaco from "monaco-editor/editor/editor.api";

import "monaco-editor/features/codicon/register.js";
import "monaco-editor/editor/browser/coreCommands.js";
import "monaco-editor/editor/browser/widget/codeEditor/codeEditorWidget.js";
import "monaco-editor/editor/browser/widget/diffEditor/diffEditor.contribution.js";
import "monaco-editor/editor/contrib/bracketMatching/browser/bracketMatching.js";
import "monaco-editor/editor/contrib/clipboard/browser/clipboard.js";
import "monaco-editor/editor/contrib/comment/browser/comment.js";
import "monaco-editor/editor/contrib/contextmenu/browser/contextmenu.js";
import "monaco-editor/editor/contrib/cursorUndo/browser/cursorUndo.js";
import "monaco-editor/editor/contrib/find/browser/findController.js";
import "monaco-editor/editor/contrib/folding/browser/folding.js";
import "monaco-editor/editor/contrib/indentation/browser/indentation.js";
import "monaco-editor/editor/contrib/linesOperations/browser/linesOperations.js";
import "monaco-editor/editor/contrib/multicursor/browser/multicursor.js";
import "monaco-editor/editor/contrib/wordHighlighter/browser/wordHighlighter.js";
import "monaco-editor/editor/contrib/wordOperations/browser/wordOperations.js";
import "monaco-editor/editor/contrib/stickyScroll/browser/stickyScrollContribution.js";
import "monaco-editor/editor/contrib/hover/browser/hoverContribution.js";
import "monaco-editor/editor/standalone/browser/quickAccess/standaloneGotoLineQuickAccess.js";
import "monaco-editor/features/find/register.js";
import "monaco-editor/languages/definitions/typescript/register.js";
import "monaco-editor/languages/definitions/javascript/register.js";
import "monaco-editor/languages/definitions/python/register.js";
import "monaco-editor/languages/definitions/css/register.js";
import "monaco-editor/languages/definitions/markdown/register.js";
import "monaco-editor/languages/definitions/html/register.js";
import "monaco-editor/languages/definitions/yaml/register.js";
import "monaco-editor/languages/definitions/shell/register.js";
import "monaco-editor/languages/definitions/powershell/register.js";
import "monaco-editor/languages/definitions/rust/register.js";
import "monaco-editor/languages/definitions/ini/register.js";
import "monaco-editor/languages/definitions/xml/register.js";
import "monaco-editor/languages/definitions/sql/register.js";
import "monaco-editor/languages/definitions/wgsl/register.js";

declare global {
  interface Window {
    MonacoEnvironment?: { getWorker(id: string, label: string): Worker };
  }
}

window.MonacoEnvironment = {
  getWorker: () => new Worker(new URL("monaco-editor/editor/editor.worker.js", import.meta.url), { type: "module" }),
};

/** The machine's dark board, its pipes as the token colours: yellow code, green strings, blue numbers. */
monaco.editor.defineTheme("machine", {
  base: "vs-dark",
  inherit: true,
  rules: [
    { token: "", foreground: "cfcfd4" },
    { token: "comment", foreground: "74747c", fontStyle: "italic" },
    { token: "keyword", foreground: "facc00" },
    { token: "string", foreground: "05e17a" },
    { token: "string.escape", foreground: "8ff5c0" },
    { token: "number", foreground: "5294ff" },
    { token: "type", foreground: "ffb86b" },
    { token: "type.identifier", foreground: "ffb86b" },
    { token: "identifier", foreground: "e6e6e6" },
    { token: "delimiter", foreground: "a7a7ae" },
    { token: "operator", foreground: "a7a7ae" },
    { token: "regexp", foreground: "ff8fa3" },
    { token: "tag", foreground: "facc00" },
    { token: "attribute.name", foreground: "5294ff" },
    { token: "attribute.value", foreground: "05e17a" },
    { token: "key", foreground: "5294ff" },
    { token: "keyword.md", foreground: "facc00", fontStyle: "bold" },
  ],
  colors: {
    "editor.background": "#1d1d21",
    "editor.foreground": "#cfcfd4",
    "editorLineNumber.foreground": "#74747c",
    "editorLineNumber.activeForeground": "#facc00",
    "editor.lineHighlightBackground": "#26262b",
    "editor.lineHighlightBorder": "#00000000",
    "editor.selectionBackground": "#5294ff55",
    "editor.inactiveSelectionBackground": "#5294ff2a",
    "editorCursor.foreground": "#facc00",
    "editorIndentGuide.background1": "#2e2e34",
    "editorIndentGuide.activeBackground1": "#46464f",
    "editorGutter.background": "#1d1d21",
    "editorWidget.background": "#26262b",
    "editorWidget.border": "#000000",
    "editorStickyScroll.background": "#1d1d21",
    "editorStickyScrollHover.background": "#26262b",
    "scrollbarSlider.background": "#74747c55",
    "scrollbarSlider.hoverBackground": "#74747c88",
    "diffEditor.insertedTextBackground": "#05e17a2a",
    "diffEditor.removedTextBackground": "#ff4d502e",
    "diffEditor.insertedLineBackground": "#05e17a14",
    "diffEditor.removedLineBackground": "#ff4d5016",
    "diffEditor.border": "#000000",
  },
});

const LANGUAGE: Record<string, string> = {
  ts: "typescript", tsx: "typescript", mts: "typescript", cts: "typescript",
  js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript", json: "javascript", jsonl: "javascript",
  py: "python", css: "css", md: "markdown", html: "html", yaml: "yaml", yml: "yaml",
  sh: "shell", ps1: "powershell", rs: "rust", toml: "ini", ini: "ini", cfg: "ini", xml: "xml", svg: "xml",
  sql: "sql", wgsl: "wgsl",
};

/** Monaco's language for a path, by its extension; plain text when it has none it knows. */
export function languageOf(path: string): string {
  return LANGUAGE[path.split(".").pop()?.toLowerCase() ?? ""] ?? "plaintext";
}

export { monaco };
