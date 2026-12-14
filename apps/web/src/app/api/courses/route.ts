import { existsSync } from "node:fs";
import { copyFile, mkdir, readdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

import { COURSES_DIR } from "@/lib/library";
import { pyJson, startCourse } from "@/lib/pipeline";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** A folder name the server will create. No separators, no traversal. */
const SAFE = /^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,80}$/;

interface Part {
  pdf: string;
  part: number;
  title?: string;
}
interface Lecture {
  n: number;
  title?: string;
  label?: string;
  parts: Part[];
}

/**
 * A course: lecture PDFs in the order they were given.
 *
 * Two acts, because the order is the thing being decided and a person has
 * to see it before it is committed. `propose` reads a folder and says what
 * the filenames imply *and how much of that was actually read* — a folder
 * of `scan_001.pdf` carries no order, and the desk shows that case as a
 * list to put right rather than as a result. `create` takes the order back
 * and records it; from then on nothing re-reads the filenames, so a person
 * who overruled them is not quietly undone.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    act?: string;
    folder?: string;
    title?: string;
    name?: string;
    pdfs?: string[];
    lectures?: Lecture[];
  };

  if (body.act === "propose") {
    // Either a folder already on this machine, or the files just dropped.
    // A dropped batch keeps the order it arrived in -- someone dropping
    // decks one at a time is stating the sequence by doing it -- while a
    // folder is sorted, because a directory has no order of its own.
    let args: string[];
    if (body.pdfs?.length) {
      const missing = body.pdfs.filter((f) => !existsSync(f));
      if (missing.length) {
        return NextResponse.json(
          { error: `These uploads are not where the browser said:\n${missing.join("\n")}` },
          { status: 400 },
        );
      }
      args = ["--propose", "--json", "--files", ...body.pdfs];
    } else {
      const folder = (body.folder ?? "").trim();
      if (!folder) return NextResponse.json({ error: "drop some PDFs, or give a folder" }, { status: 400 });
      if (!existsSync(folder)) {
        return NextResponse.json({ error: `No such folder: ${folder}` }, { status: 400 });
      }
      const pdfs = (await readdir(folder)).filter((n) => n.toLowerCase().endsWith(".pdf"));
      if (!pdfs.length) {
        return NextResponse.json({ error: "No PDFs in that folder." }, { status: 400 });
      }
      args = [folder, "--propose", "--json"];
    }
    try {
      return NextResponse.json(await pyJson("course.py", args, 120_000));
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
    }
  }

  if (body.act !== "create") {
    return NextResponse.json({ error: "act must be propose or create" }, { status: 400 });
  }

  const title = (body.title ?? "").trim();
  const lectures = body.lectures ?? [];
  if (!title) return NextResponse.json({ error: "title required" }, { status: 400 });
  if (!lectures.length) {
    return NextResponse.json({ error: "no lectures in the order" }, { status: 400 });
  }

  // The folder name, which becomes the slug and the state directory. Taken
  // from the title unless given, and checked rather than sanitised: a name
  // quietly rewritten is a name the person cannot predict.
  const name = (body.name ?? title).trim();
  if (!SAFE.test(name)) {
    return NextResponse.json(
      { error: `"${name}" will not do as a folder name. Letters, digits, spaces, ` +
               `dots, dashes, underscores and brackets, starting with a letter or digit.` },
      { status: 400 },
    );
  }

  const dir = path.join(COURSES_DIR, name);
  if (existsSync(path.join(dir, "course.json"))) {
    return NextResponse.json(
      { error: `A course already exists at ${name}. Delete it or pick another name.` },
      { status: 409 },
    );
  }

  const missing = lectures.flatMap((l) =>
    (l.parts ?? []).filter((p) => !existsSync(p.pdf)).map((p) => p.pdf));
  if (missing.length) {
    return NextResponse.json(
      { error: `These PDFs are not where the order says they are:\n${missing.join("\n")}` },
      { status: 400 },
    );
  }

  try {
    await mkdir(dir, { recursive: true });
    // A staged PDF moves into the course that now owns it. The
    // registration stores absolute paths, and leaving them under
    // `_staged/<batch>` would make the course depend on a scratch folder
    // nobody would think twice about deleting.
    const pdfs = path.join(dir, "pdfs");
    await mkdir(pdfs, { recursive: true });
    for (const lec of lectures) {
      for (const part of lec.parts ?? []) {
        if (!part.pdf.includes(`${path.sep}_staged${path.sep}`)) continue;
        const to = path.join(pdfs, path.basename(part.pdf));
        try {
          await rename(part.pdf, to);
        } catch {
          // A different volume refuses a rename; a copy is the fallback.
          await copyFile(part.pdf, to);
        }
        part.pdf = to;
      }
    }
    // Written here rather than by the Python, because the order came from
    // the browser and this is the only place that has it. `course.load`
    // reads exactly this shape.
    const rec = {
      kind: "course",
      title,
      origin: "",
      lectures: lectures.map((l, i) => ({
        n: i + 1,
        label: (l.label ?? l.title ?? `Lecture ${l.n}`).trim() || `Lecture ${i + 1}`,
        parts: (l.parts ?? []).map((p, j) => ({
          pdf: p.pdf,
          part: j + 1,
          title: (p.title ?? "").trim(),
        })),
      })),
      files: lectures.reduce((n, l) => n + (l.parts ?? []).length, 0),
    };
    await writeFile(path.join(dir, "course.json"),
                    JSON.stringify(rec, null, 2), "utf8");

    const job = await startCourse(dir);
    return NextResponse.json({
      slug: encodeURIComponent(name),
      dir,
      title,
      lectures: rec.lectures.length,
      files: rec.files,
      job,
      started: true,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
