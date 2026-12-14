import { NextResponse } from "next/server";

import { change, history, readDay, unfinishedBefore, type Change } from "@/lib/today";
import { DATE } from "@/lib/todaygame";

export const dynamic = "force-dynamic";

/**
 * A day of the list, with the history the streak is counted from.
 *
 * The date comes from the browser, because "today" is the person's day and
 * not the server's clock.
 */
export async function GET(req: Request) {
  const date = new URL(req.url).searchParams.get("date") ?? "";
  if (!DATE.test(date)) return NextResponse.json({ error: "date must be YYYY-MM-DD" }, { status: 400 });
  const [tasks, days, earlier] = await Promise.all([readDay(date), history(), unfinishedBefore(date)]);
  return NextResponse.json({
    date,
    tasks,
    days,
    leftover: earlier ? { date: earlier.date, count: earlier.tasks.length } : null,
  });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { date?: string } & Partial<Change>;
  if (!body.date || !DATE.test(body.date)) {
    return NextResponse.json({ error: "date must be YYYY-MM-DD" }, { status: 400 });
  }
  try {
    const tasks = await change(body.date, body as Change);
    const [days, earlier] = await Promise.all([history(), unfinishedBefore(body.date)]);
    return NextResponse.json({
      date: body.date,
      tasks,
      days,
      leftover: earlier ? { date: earlier.date, count: earlier.tasks.length } : null,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
