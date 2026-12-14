/**
 * Which face does which job, as Control Panel's Fonts applet lets you choose.
 *
 * Dreamware sets one face to a job (`app/layout.tsx`): chrome, reading, code and Lean, a book's
 * own text, and two kept apart from those, maths and the large pixel lettering that decorates
 * (the boot screen, the screen saver, titles drawn big). Each job is a CSS variable, and a
 * choice here re-points that variable at the desk, so every rule that names the variable follows
 * and none names a face.
 *
 * Three kinds of face are offered: the ones Dreamware ships (`--face-*`, packaged with @fontsource),
 * ones packaged with it and fetched only when chosen (IBM Plex Mono, VT323, and, served from
 * `public/fonts/`, STIX Two Math and IBM VGA 8x16), and Windows' own (Tahoma, MS Sans Serif,
 * Cambria Math...), which only a machine that has them can show. Every stack ends in a fallback,
 * so a face that is missing falls back to the face Dreamware ships before the browser's.
 */

export type FontRole = "chrome" | "reading" | "code" | "math" | "pixel" | "book";

export interface FontChoice {
  id: string;
  label: string;
  /** The CSS font-family it sets, or null for Dreamware's own (nothing is overridden). */
  stack: string | null;
  /** What to know before choosing it. */
  note?: string;
}

export interface Role {
  id: FontRole;
  label: string;
  /** Where it is used, in a line. */
  line: string;
  /** The variable it re-points. */
  variable: string;
  /** A line set in the face, to judge it by. */
  sample: string;
  choices: FontChoice[];
}

const WINDOWS = "Comes with Windows; elsewhere the fallback shows.";

export const ROLES: Role[] = [
  {
    id: "chrome",
    label: "Window chrome, menus",
    line: "Title bars, menus, buttons and the labels under icons.",
    variable: "--font-chrome",
    sample: "File  Edit  Window  Help",
    choices: [
      { id: "bricolage", label: "Bricolage Grotesque", stack: null },
      { id: "pixelify", label: "Pixelify Sans", stack: '"Pixelify Sans", var(--face-chrome), sans-serif' },
      { id: "ms-sans", label: "MS Sans Serif", stack: '"Microsoft Sans Serif", "MS Sans Serif", Tahoma, var(--face-chrome), sans-serif', note: WINDOWS },
      { id: "tahoma", label: "Tahoma", stack: "Tahoma, Verdana, var(--face-chrome), sans-serif", note: WINDOWS },
      { id: "segoe", label: "Segoe UI", stack: '"Segoe UI", Tahoma, var(--face-chrome), sans-serif', note: WINDOWS },
      { id: "vga", label: "IBM VGA 8x16", stack: '"IBM VGA 8x16", var(--face-chrome), monospace', note: "A bitmap face: crispest at 16px." },
      { id: "vt323", label: "VT323", stack: '"VT323", var(--face-chrome), monospace' },
    ],
  },
  {
    id: "reading",
    label: "Main reading",
    line: "What the interface says, the tutor's turns and every page of prose.",
    variable: "--font-sans",
    sample: "The tutor reads the unit with you, one segment at a time.",
    choices: [
      { id: "schibsted", label: "Schibsted Grotesk", stack: null },
      { id: "tahoma", label: "Tahoma", stack: "Tahoma, Verdana, var(--face-sans), sans-serif", note: WINDOWS },
      { id: "verdana", label: "Verdana", stack: "Verdana, Tahoma, var(--face-sans), sans-serif", note: WINDOWS },
      { id: "segoe", label: "Segoe UI", stack: '"Segoe UI", Tahoma, var(--face-sans), sans-serif', note: WINDOWS },
      { id: "ms-sans", label: "MS Sans Serif", stack: '"Microsoft Sans Serif", "MS Sans Serif", Tahoma, var(--face-sans), sans-serif', note: WINDOWS },
      { id: "georgia", label: "Georgia", stack: 'Georgia, "Times New Roman", var(--face-serif), serif', note: WINDOWS },
      { id: "vga", label: "IBM VGA 8x16", stack: '"IBM VGA 8x16", var(--face-sans), monospace', note: "A bitmap face: crispest at 16px." },
      { id: "vt323", label: "VT323", stack: '"VT323", var(--face-sans), monospace', note: "A terminal's pixels; small for its size." },
      { id: "pixelify", label: "Pixelify Sans", stack: '"Pixelify Sans", var(--face-sans), sans-serif' },
    ],
  },
  {
    id: "code",
    label: "Programming / Lean",
    line: "Code, Lean statements, ids, paths and figures.",
    variable: "--font-mono",
    sample: "theorem add_zero (n : ℕ) : n + 0 = n := rfl  -- ∀ ⊢ λ",
    choices: [
      { id: "jetbrains", label: "JetBrains Mono", stack: null },
      { id: "plex-mono", label: "IBM Plex Mono", stack: '"IBM Plex Mono", var(--face-mono), monospace', note: "Has no Greek; Greek and logic come from JetBrains Mono." },
      { id: "consolas", label: "Consolas", stack: 'Consolas, "Courier New", var(--face-mono), monospace', note: WINDOWS },
      { id: "courier", label: "Courier New", stack: '"Courier New", Courier, var(--face-mono), monospace', note: WINDOWS },
      { id: "vga", label: "IBM VGA 8x16", stack: '"IBM VGA 8x16", var(--face-mono), monospace', note: "A bitmap face: crispest at 16px." },
      { id: "vt323", label: "VT323", stack: '"VT323", var(--face-mono), monospace', note: "No Greek or logic of its own; those come from JetBrains Mono." },
    ],
  },
  {
    id: "math",
    label: "Mathematics",
    line: "Formulas the reader and the tutor typeset with KaTeX.",
    variable: "--font-math",
    sample: "\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2},\\quad \\prod_{(x:A)} B(x)",
    choices: [
      { id: "katex", label: "KaTeX's own (Computer Modern)", stack: null },
      { id: "stix-math", label: "STIX Two Math", stack: '"STIX Two Math", "Cambria Math", serif', note: "Letters and symbols change; KaTeX keeps its own large operators and delimiters." },
      { id: "cambria-math", label: "Cambria Math", stack: '"Cambria Math", "STIX Two Math", serif', note: WINDOWS },
    ],
  },
  {
    id: "pixel",
    label: "Pixel decorations",
    line: "Large lettering: the boot screen, the screen saver, the static's words, titles drawn big.",
    variable: "--font-pixel",
    sample: "DREAMWARE 3.1",
    choices: [
      { id: "bricolage", label: "Bricolage Grotesque", stack: null },
      { id: "pixelify", label: "Pixelify Sans", stack: '"Pixelify Sans", var(--face-chrome), sans-serif' },
      { id: "vga", label: "IBM VGA 8x16", stack: '"IBM VGA 8x16", var(--face-chrome), monospace' },
      { id: "vt323", label: "VT323", stack: '"VT323", var(--face-chrome), monospace' },
      { id: "ms-sans", label: "MS Sans Serif", stack: '"Microsoft Sans Serif", "MS Sans Serif", Tahoma, var(--face-chrome), sans-serif', note: WINDOWS },
    ],
  },
  {
    id: "book",
    label: "A book's own text",
    line: "The converted book, beside its scan in the reader.",
    variable: "--font-serif",
    sample: "The set of natural numbers is the most important object in mathematics.",
    choices: [
      { id: "source-serif", label: "Source Serif 4", stack: null },
      { id: "georgia", label: "Georgia", stack: 'Georgia, "Times New Roman", var(--face-serif), serif', note: WINDOWS },
      { id: "times", label: "Times New Roman", stack: '"Times New Roman", Times, var(--face-serif), serif', note: WINDOWS },
      { id: "tahoma", label: "Tahoma", stack: "Tahoma, Verdana, var(--face-sans), sans-serif", note: WINDOWS },
      { id: "vga", label: "IBM VGA 8x16", stack: '"IBM VGA 8x16", var(--face-serif), monospace', note: "A bitmap face: crispest at 16px." },
    ],
  },
];

/** Every job that has words in a pixel face, at one press. Maths keeps KaTeX's own: a bitmap face
 *  has no large operators. IBM VGA 8x16 is the pixel face that stays readable over a page. */
export const PIXEL_PICKS: FontPicks = { chrome: "vga", reading: "vga", code: "vga", book: "vga", pixel: "vt323" };

export type FontPicks = Partial<Record<FontRole, string>>;

/** The variables the picks re-point, for the desk's style. A pick that names Dreamware's own
 *  face, or that no longer exists, sets nothing. */
export function fontVars(picks: FontPicks | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const role of ROLES) {
    const stack = role.choices.find((c) => c.id === picks?.[role.id])?.stack;
    if (stack) out[role.variable] = stack;
  }
  return out;
}
