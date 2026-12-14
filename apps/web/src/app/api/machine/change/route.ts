import { NextResponse } from "next/server";

import { acceptChange, candidateResults, changeDiff, checkChange, composeChange, discardLesson, probeCandidate, refineChange, takeCandidate, useVersion, startPreview, stopPreview, previewState, type PreviewOf, keepLesson, listChanges, openChange, probeChange, probeResult, revertChange, startChange } from "@/lib/change";

export const dynamic = "force-dynamic";

/** The open change (with its diff and probe), and the ones before it. */
export async function GET(req: Request) {
  try {
    // One candidate's diff, for the diff tab: `?cand=a`.
    const cand = new URL(req.url).searchParams.get("cand");
    if (cand === "a" || cand === "b") {
      const o = await openChange();
      const c = o?.candidates?.find((x) => x.name === cand);
      return NextResponse.json({ diff: c ? await changeDiff(c.dir) : [] });
    }
    const all = await listChanges();
    let open = await openChange();
    if (open?.probe) open = await probeResult(open);
    if (open?.candidates) open = await candidateResults(open);
    if (open?.previews) open = await previewState(open);
    // The diff is a convenience of the reply: a failure to read it never fails the panel.
    const diff = open && open.state === "ready" ? await changeDiff().catch(() => []) : [];
    // The last decision's lesson, while it is drafting or waiting to be kept.
    // Every decision's lesson still drafting or waiting to be kept, newest first.
    const lessons = all.filter((c) => c.lesson && ["reflecting", "drafted", "failed"].includes(c.lesson.state));
    return NextResponse.json({ open, diff, lessons, past: all.filter((c) => c.id !== open?.id).slice(0, 12) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

/**
 * The learner's actions on a change, each only when they press it:
 * `{action: "start", prompt, aim, model}`, `{action: "probe", id, set, workflow}`,
 * `{action: "accept", id, why?}`, `{action: "revert", id, why?}`, `{action: "keep-lesson", id, title?, text?}`,
 * `{action: "discard-lesson", id}`, `{action: "check", id}` (the machine runs the checks on its copy),
 * `{action: "refine", id, text}` (the same agent changes it further).
 */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as {
    action?: string; id?: string; prompt?: string; aim?: string[]; model?: string; set?: string; workflow?: string;
    why?: string; title?: string; text?: string; two?: boolean; name?: string; key?: string; version?: string; of?: string; fresh?: boolean;
  };
  try {
    switch (b.action) {
      case "start":
        return NextResponse.json({ change: await startChange(b.prompt ?? "", Array.isArray(b.aim) ? b.aim.slice(0, 20).map(String) : [], b.model ?? "sonnet", b.two === true) });
      case "probe-candidate":
        return NextResponse.json({ change: await probeCandidate(b.id ?? "", b.name ?? "", b.set ?? "", b.fresh !== false) });
      case "compose":
        return NextResponse.json({ change: await composeChange(b.id ?? "") });
      case "take":
        return NextResponse.json({ change: await takeCandidate(b.id ?? "", b.name ?? "") });
      case "probe":
        return NextResponse.json({ change: await probeChange(b.id ?? "", b.set ?? "hybrid-roadmap", b.workflow ?? "v6", b.fresh !== false) });
      case "accept":
        return NextResponse.json({ change: await acceptChange(b.id ?? "", b.why ?? "") });
      case "revert":
        return NextResponse.json({ change: await revertChange(b.id ?? "", b.why ?? "") });
      case "preview":
        return NextResponse.json({ change: await startPreview(b.id ?? "", (b.of ?? "change") as PreviewOf) });
      case "stop-preview":
        return NextResponse.json({ change: await stopPreview(b.id ?? "", (b.of ?? "change") as PreviewOf) });
      case "use-version":
        return NextResponse.json({ used: await useVersion(b.key ?? "", b.version ?? "", b.id) });
      case "refine":
        return NextResponse.json({ change: await refineChange(b.id ?? "", b.text ?? "") });
      case "check":
        return NextResponse.json({ change: await checkChange(b.id ?? "") });
      case "keep-lesson":
        return NextResponse.json({ change: await keepLesson(b.id ?? "", b.title, b.text) });
      case "discard-lesson":
        return NextResponse.json({ change: await discardLesson(b.id ?? "") });
      default:
        return NextResponse.json({ error: "unknown action" }, { status: 400 });
    }
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
