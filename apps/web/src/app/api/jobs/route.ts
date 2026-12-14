import { NextResponse } from "next/server";

import { claudeReady, findPython, kaggleReady, listJobs } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    jobs: await listJobs(),
    python: findPython(),
    kaggle: kaggleReady(),
    claude: claudeReady(),
  });
}
