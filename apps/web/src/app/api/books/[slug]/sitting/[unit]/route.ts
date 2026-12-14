import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";
import {
  aheadSitting,
  endSitting,
  takeSitting,
  continueSitting,
  readSitting,
  resetSitting,
  resetUnit,
  saySitting,
  startSitting, readDraft } from "@/lib/sitting";
import { cleanKnobs, isUnitId, KNOBS } from "@/lib/teach";
import { isModel } from "@/lib/models";
import { modelReady } from "@/lib/pipeline";
import { sourceFlow, tutorWay } from "@/lib/sourceflow";
import { classroomMaking, startClassroomSitting } from "@/lib/classroom";
import { bookSlug } from "@/lib/state";

export const dynamic = "force-dynamic";
/**
 * A sitting turn is a model call. Thirteen to thirty-five seconds on
 * haiku, and the Python waits fifteen minutes before giving up, so this
 * has to be allowed to wait at least as long or the browser would be told
 * the turn failed while it was still being written.
 */
export const maxDuration = 1000;

async function book(slug: string, unit: string) {
  // A unit id and nothing else: this becomes a subprocess argument.
  if (!isUnitId(unit)) return { error: "not a unit id", status: 404 } as const;
  const b = await findBook(slug);
  if (!b?.bookMd) return { error: "no such book", status: 404 } as const;
  // Where the turn's figures are served from. The tutor embeds the
  // book's own images by their library-relative path, and the renderer
  // has to turn that into a URL this app answers.
  const assets = `/api/books/${encodeURIComponent(slug)}/asset`;
  return { bookMd: b.bookMd, assets } as const;
}

/**
 * The sitting so far, or `null` — never a 404, because none is an answer.
 *
 * `?seq=N` reads one of a unit's sittings rather than the latest, which is
 * how an earlier one stays readable after it has been continued. A value
 * that is not a sitting number is refused in the library rather than
 * passed to a subprocess.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ slug: string; unit: string }> },
) {
  const { slug, unit } = await params;
  const b = await book(slug, unit);
  if ("error" in b) return NextResponse.json({ error: b.error }, { status: b.status });
  if (new URL(req.url).searchParams.has("draft")) {
    return NextResponse.json({ draft: await readDraft(b.bookMd, unit) });
  }
  const asked = new URL(req.url).searchParams.get("seq");
  let seq: number | undefined;
  if (asked !== null) {
    seq = Number(asked);
    // A bad sitting number is the caller's mistake and says so. Folded
    // into the catch below it would have come back as a 500, which reads
    // as the pipeline having broken.
    if (!Number.isInteger(seq) || seq < 1) {
      return NextResponse.json({ error: `not a sitting number: ${asked}` }, { status: 400 });
    }
  }
  try {
    const sitting = await readSitting(b.bookMd, unit, b.assets, seq);
    // No sitting yet: whether its classroom is being made in the background (lib/classroom.ts).
    return NextResponse.json(sitting ? { sitting } : { sitting, making: await classroomMaking(b.bookMd, unit) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

/**
 * Open the sitting, or answer it.
 *
 * A body carrying `say` is a reply and runs under the settings the sitting
 * opened with; a body without one opens a new sitting under the knobs in
 * the request. The two are one route because they are one thing from the
 * page's side — send something, get the next turn.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ slug: string; unit: string }> },
) {
  const { slug, unit } = await params;
  const b = await book(slug, unit);
  if ("error" in b) return NextResponse.json({ error: b.error }, { status: b.status });

  let body: {
    say?: string;
    /** With `say`: make that turn ahead, kept beside the record until it is taken. */
    ahead?: boolean;
    /** Put the turn made ahead into the record. */
    take?: boolean;
    /** End the unit at its latest sitting (no more replies), or reopen it. */
    end?: boolean;
    reopen?: boolean;
    again?: boolean;
    knobs?: Record<string, string>;
    model?: string;
    /** Open crux first through this tutor workflow (`v6`). */
    teach?: string;
  } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    /* An empty body opens a sitting at the defaults, which is a valid ask. */
  }

  try {
    if (body.end || body.reopen) {
      return NextResponse.json({ sitting: await endSitting(b.bookMd, unit, b.assets, Boolean(body.reopen)) });
    }
    if (body.take) {
      return NextResponse.json({ sitting: await takeSitting(b.bookMd, unit, b.assets) });
    }
    if (body.ahead && body.say?.trim()) {
      return NextResponse.json(await aheadSitting(b.bookMd, unit));
    }
    if (body.say?.trim()) {
      return NextResponse.json({
        sitting: await saySitting(b.bookMd, unit, body.say, b.assets),
      });
    }
    // Before the knob handling, because a continuation takes none: it runs
    // under the configuration of the sitting it follows.
    if (body.again) {
      return NextResponse.json({
        sitting: await continueSitting(b.bookMd, unit, b.assets),
      });
    }
    const asked: Record<string, string | undefined> = {};
    for (const k of Object.keys(KNOBS)) asked[k] = body.knobs?.[k];
    const { knobs, refused } = cleanKnobs(asked);
    if (body.model !== undefined && !isModel(body.model)) {
      return NextResponse.json({ error: `unknown model: ${String(body.model)}` }, { status: 400 });
    }
    // Which tutor teaches is the source's flow's choice (lib/sourceflow.ts); the page's knobs are laid over it.
    // A tutor whose flow names its model (the classroom, on Sonnet) runs on that, not the page's menu, so
    // that is the model that has to be ready.
    const chosen = tutorWay((await sourceFlow(await bookSlug(b.bookMd))).blocks.tutor);
    const runs = chosen.model ?? body.model;
    if (runs) {
      const unready = await modelReady(runs);
      if (unready) return NextResponse.json({ error: unready }, { status: 400 });
    }
    if (body.teach !== undefined && !/^(v\d+|crux)$/.test(body.teach)) {
      return NextResponse.json({ error: `not a tutor workflow: ${String(body.teach)}` }, { status: 400 });
    }
    if (chosen.way === "classroom") {
      // Made in the background, so any number of units can be made at once; the page follows it.
      return NextResponse.json({ sitting: null, making: await startClassroomSitting(b.bookMd, unit, runs ?? "sonnet") });
    }
    const sitting = await startSitting(b.bookMd, unit, b.assets, { ...knobs, ...chosen.knobs }, runs,
                                       chosen.way ? undefined : body.teach, chosen.way);
    // A knob that was asked for and dropped is reported, not swallowed:
    // otherwise the transcript is read as the one that was requested.
    return NextResponse.json(refused.length ? { sitting, refused } : { sitting });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

/**
 * Throw one sitting away — the latest, or the one `?seq=N` names.
 *
 * Only the transcript. The unit's map is the expensive artefact and is not
 * touched, so resetting to try another `explanation_mode` costs one model
 * call rather than a re-extraction.
 *
 * One sitting and not the unit's whole history: a unit that has been
 * continued keeps its first sitting when its second is reset, which is
 * what makes continuing safe to try.
 */
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ slug: string; unit: string }> },
) {
  const { slug, unit } = await params;
  const b = await book(slug, unit);
  if ("error" in b) return NextResponse.json({ error: b.error }, { status: b.status });
  // `?all=1`: start the unit over, every sitting set aside (kept in sittings/_reset).
  if (new URL(req.url).searchParams.get("all") === "1") {
    try {
      return NextResponse.json(await resetUnit(b.bookMd, unit));
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 500 });
    }
  }
  const asked = new URL(req.url).searchParams.get("seq");
  let seq: number | undefined;
  if (asked !== null) {
    seq = Number(asked);
    if (!Number.isInteger(seq) || seq < 1) {
      return NextResponse.json({ error: `not a sitting number: ${asked}` }, { status: 400 });
    }
  }
  try {
    return NextResponse.json(await resetSitting(b.bookMd, unit, seq));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
