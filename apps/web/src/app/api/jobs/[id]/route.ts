import { NextResponse } from "next/server";

import { loadJob, readLog } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

/** One run, with the tail of its log. A conversion prints steadily for
 *  hours, so only the end of the file is ever wanted. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const job = await loadJob(id);
  if (!job) return NextResponse.json({ error: "no such job" }, { status: 404 });
  return NextResponse.json({ job, log: await readLog(job.logPath) });
}
