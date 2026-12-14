import { NextResponse } from "next/server";

import { writeMachine } from "@/lib/machine";
import { isQwenTag, setupStatus, startKaggleLogin, startPull } from "@/lib/setup";
import { readShelf } from "@/lib/shelf";

export const dynamic = "force-dynamic";

async function status() {
  const shelf = await readShelf().catch(() => ({ sources: [] as unknown[] }));
  return setupStatus(shelf.sources.length > 0);
}

/** What this machine has: Python, Ollama and its models, Kaggle, Claude Code. */
export async function GET() {
  return NextResponse.json(await status());
}

/**
 * One step of Setup:
 * `{do: "pull", tag}` pulls a Qwen through Ollama; `{do: "choose", tag}` makes a pulled model what
 * `local` means; `{do: "kaggle"}` starts the browser sign-in; `{do: "fallback", on}` says whether
 * Claude steps run locally without Claude Code; `{do: "done"}` finishes Setup.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { do?: string; tag?: string; on?: boolean };
  const now = await status();
  switch (body.do) {
    case "pull":
      if (!isQwenTag(body.tag)) return NextResponse.json({ error: "Not one of the Qwen3.5 sizes Setup offers." }, { status: 400 });
      if (!now.ollama.running) return NextResponse.json({ error: `Ollama is not running at ${now.ollama.host}.` }, { status: 409 });
      startPull(body.tag);
      break;
    case "choose": {
      const tag = body.tag ?? "";
      if (!now.ollama.installed.some((m) => m.tag === tag))
        return NextResponse.json({ error: `${tag || "That model"} is not pulled yet.` }, { status: 409 });
      await writeMachine({ localModel: tag });
      break;
    }
    case "kaggle":
      if (!now.python.ok) return NextResponse.json({ error: "Install the pipeline's Python environment first (the setup script)." }, { status: 409 });
      startKaggleLogin();
      break;
    case "fallback":
      await writeMachine({ claudeFallback: body.on !== false });
      break;
    case "done":
      await writeMachine({ setupDone: true });
      break;
    default:
      return NextResponse.json({ error: "Unknown step." }, { status: 400 });
  }
  return NextResponse.json(await status());
}
