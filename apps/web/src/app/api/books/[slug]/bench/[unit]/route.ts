import { NextResponse } from "next/server";

import { findBook } from "@/lib/library";
import { readBench, resetBench, runBench } from "@/lib/sitting";
import { isUnitId } from "@/lib/teach";

export const dynamic = "force-dynamic";
/** Several model calls, run concurrently. See the sitting route. */
export const maxDuration = 1300;

/** At most this many arms in one request, counting repeats. */
const CAP = 12;

async function book(slug: string, unit: string) {
  if (!isUnitId(unit)) return { error: "not a unit id", status: 404 } as const;
  const b = await findBook(slug);
  if (!b?.bookMd) return { error: "no such book", status: 404 } as const;
  // An arm is a tutor turn, so it embeds the book's figures too.
  const assets = `/api/books/${encodeURIComponent(slug)}/asset`;
  return { bookMd: b.bookMd, assets } as const;
}

/** The last bench, so opening the page does not start one. */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ slug: string; unit: string }> },
) {
  const { slug, unit } = await params;
  const b = await book(slug, unit);
  if ("error" in b) return NextResponse.json({ error: b.error }, { status: b.status });
  try {
    return NextResponse.json({ bench: await readBench(b.bookMd, unit, b.assets) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

/**
 * Run the same opening turn under several settings.
 *
 * Capped, because every arm is a model call and the page can ask for the
 * cross product of two knobs without noticing what that costs. The arms
 * themselves are validated in the Python against `Knobs.md`.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ slug: string; unit: string }> },
) {
  const { slug, unit } = await params;
  const b = await book(slug, unit);
  if ("error" in b) return NextResponse.json({ error: b.error }, { status: b.status });

  let body: { arms?: string[]; repeat?: number } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "a bench needs arms" }, { status: 400 });
  }

  const arms = (body.arms ?? []).map((a) => String(a).trim()).filter(Boolean);
  const repeat = Math.max(1, Math.min(5, Number(body.repeat) || 1));
  if (!arms.length) {
    return NextResponse.json({ error: "a bench needs at least one setting" }, { status: 400 });
  }
  if (arms.length * repeat > CAP) {
    return NextResponse.json(
      {
        error:
          `${arms.length} settings x ${repeat} runs is ${arms.length * repeat} model ` +
          `calls; the cap is ${CAP}. Drop a setting or a repeat.`,
      },
      { status: 400 },
    );
  }

  try {
    return NextResponse.json({
      bench: await runBench(b.bookMd, unit, arms, b.assets, repeat),
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ slug: string; unit: string }> },
) {
  const { slug, unit } = await params;
  const b = await book(slug, unit);
  if ("error" in b) return NextResponse.json({ error: b.error }, { status: b.status });
  try {
    return NextResponse.json(await resetBench(b.bookMd, unit));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
