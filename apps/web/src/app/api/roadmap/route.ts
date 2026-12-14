import { NextResponse } from "next/server";

import { linkResource, readProgress, tickMilestone } from "@/lib/roadmap";

export const dynamic = "force-dynamic";

/** The roadmap tracker's state: which source each resource became, and the milestones ticked. */
export async function GET() {
  return NextResponse.json(await readProgress());
}

/** `{ link: { id, slug } }` from the intake page, or `{ milestone: { id, done, evidence? } }` from the roadmap. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    link?: { id?: string; slug?: string };
    milestone?: { id?: string; done?: boolean; evidence?: string };
  };
  try {
    if (body.link?.id && body.link.slug) await linkResource(body.link.id, body.link.slug);
    else if (body.milestone?.id) await tickMilestone(body.milestone.id, Boolean(body.milestone.done), body.milestone.evidence);
    else return NextResponse.json({ error: "nothing to record" }, { status: 400 });
    return NextResponse.json(await readProgress());
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
