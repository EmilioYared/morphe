import { NextResponse } from "next/server";

import { componentIndex } from "@/lib/inspect";

export const dynamic = "force-dynamic";

/** Every component name in the app's source and where it is declared, for the machine's Inspect. */
export async function GET() {
  return NextResponse.json({ components: await componentIndex() });
}
