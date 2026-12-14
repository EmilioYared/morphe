/**
 * Reading a document from the learner's machine, in the browser: one Markdown or text file, or a folder of
 * them (a guide written as chapters). A folder's `.md`/`.txt` files are joined in the order of their names,
 * numbers read as numbers, and the images they show are brought along: each link that points inside the
 * folder becomes `<FIGS>/<name>`, which the server turns into the source's own `figs/` folder.
 * Used by adding to a document (components/n/DocumentAdd.tsx); a new source of Markdown is a hybrid one (HybridIntake.tsx).
 */

const TEXT = /\.(md|markdown|txt)$/i;
const IMAGE = /\.(png|jpe?g|gif|webp|svg)$/i;

export interface ReadDocument {
  text: string;
  /** The first heading, else the file's or folder's name. */
  title: string;
  /** The file's or folder's name. */
  name: string;
  figures: { name: string; data: string }[];
  /** A folder's files in the order joined; one file's name alone. */
  chapters: string[];
  /** Image links that point outside the folder or at a file not in it; left as written. */
  missing: string[];
}

/** A path inside the chosen folder, `..` and `.` resolved; null when it leaves the folder. */
function within(dir: string, rel: string): string | null {
  const out = dir ? dir.split("/") : [];
  for (const part of rel.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (!out.length) return null;
      out.pop();
    } else out.push(part);
  }
  return out.join("/");
}

const base64 = (f: File) =>
  new Promise<string>((done, fail) => {
    const r = new FileReader();
    r.onload = () => done(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => fail(r.error);
    r.readAsDataURL(f);
  });

const headingOf = (t: string) => /^#\s+(.+)$/m.exec(t)?.[1]?.trim();

export async function readFile(f: File): Promise<ReadDocument> {
  const text = (await f.text()).replace(/\r\n/g, "\n");
  const name = f.name;
  return { text, title: headingOf(text) ?? name.replace(TEXT, ""), name, figures: [], chapters: [name], missing: [] };
}

/** A folder chosen with `webkitdirectory`; throws when it holds no text. */
export async function readFolder(list: FileList): Promise<ReadDocument> {
  const all = [...list].map((f) => ({ f, rel: (f.webkitRelativePath || f.name).replace(/\\/g, "/").split("/").slice(1).join("/") }));
  const chapters = all.filter((x) => TEXT.test(x.rel)).sort((a, b) => a.rel.localeCompare(b.rel, undefined, { numeric: true }));
  if (!chapters.length) throw new Error("That folder has no .md or .txt files.");
  const images = new Map(all.filter((x) => IMAGE.test(x.rel)).map((x) => [x.rel, x.f]));
  const used = new Map<string, string>();
  const missing: string[] = [];
  const parts: string[] = [];
  for (const ch of chapters) {
    const dir = ch.rel.split("/").slice(0, -1).join("/");
    const t = (await ch.f.text()).replace(/\r\n/g, "\n");
    parts.push(
      t
        .replace(/!\[([^\]]*)\]\(<?([^)>\s]+)>?\)/g, (m, alt: string, src: string) => {
          if (/^(https?:|data:)/.test(src)) return m;
          let rel = src;
          try {
            rel = decodeURI(src);
          } catch {
            /* A literal % in the name: as written. */
          }
          const at = within(dir, rel);
          if (!at || !images.has(at)) {
            missing.push(`${ch.rel}: ${src}`);
            return m;
          }
          const name = used.get(at) ?? at.replace(/[^\w.-]+/g, "_").slice(-120);
          used.set(at, name);
          return `![${alt}](<<FIGS>/${name}>)`;
        })
        .trim(),
    );
  }
  const figures: { name: string; data: string }[] = [];
  for (const [at, name] of used) figures.push({ name, data: await base64(images.get(at)!) });
  const text = parts.join("\n\n") + "\n";
  const name = (list[0].webkitRelativePath || "").split("/")[0] || "folder";
  return { text, title: headingOf(text) ?? name, name, figures, chapters: chapters.map((c) => c.rel), missing };
}

/** The props that make a file input choose a folder. */
export const FOLDER_INPUT = { webkitdirectory: "", directory: "" } as Record<string, string>;
