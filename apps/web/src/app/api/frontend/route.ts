import { NextResponse } from "next/server";

import { FRONTEND_COOKIE, isFrontend } from "@/lib/frontends";

/** Switch this browser's frontend: `{frontend: "stationery" | "philos"}`, kept a year in a cookie. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { frontend?: unknown };
  if (!isFrontend(body.frontend)) return NextResponse.json({ error: "No such frontend." }, { status: 400 });
  const res = NextResponse.json({ frontend: body.frontend });
  res.cookies.set(FRONTEND_COOKIE, body.frontend, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  return res;
}
