import { NextResponse } from "next/server";

import { compileTikz } from "@/lib/tikz";

export const dynamic = "force-dynamic";

/** Compile a lesson's TikZ figure to SVG: `{code}` in, `{svg}` or `{error}` out (lib/tikz.ts). */
export async function POST(req: Request) {
  let body: { code?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "not JSON" }, { status: 400 });
  }
  if (typeof body.code !== "string") return NextResponse.json({ error: "code is needed" }, { status: 400 });
  const r = await compileTikz(body.code);
  return NextResponse.json(r, { status: "error" in r ? 422 : 200 });
}
