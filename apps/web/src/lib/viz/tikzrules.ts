/** What a lesson's TikZ figure may not hold (shared by spec.ts and the compiler, lib/tikz.ts). */

/** Commands a lesson's figure may not use: they read or write files, load code, or reach the engine. */
export const TIKZ_REFUSED =
  /\\(input|include|InputIfFileExists|openin|openout|read|readline|write|immediate|special|directlua|latelua|luaexec|usepackage|RequirePackage|documentclass|catcode|csname|endinput|pdfshellescape|ShellEscape|newwrite|newread|includegraphics|pgfplotstableread|addplot\s*table|addplot\s*\+?\s*gnuplot|lstinputlisting|verbatiminput)\b/;

/** Why the code cannot be compiled, or null. */
export function tikzRefusal(code: string): string | null {
  if (!code.trim()) return "a TikZ figure needs its code";
  if (code.length > 8000) return "a TikZ figure longer than 8000 characters is too big for a lesson";
  if (!/\\begin\{(tikzpicture|tikzcd)\}/.test(code)) return "a TikZ figure is a tikzpicture or a tikzcd environment";
  const bad = TIKZ_REFUSED.exec(code);
  if (bad) return `${bad[0]} is not allowed in a lesson's figure`;
  return null;
}

