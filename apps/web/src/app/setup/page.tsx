import type { Metadata } from "next";

import { NHead } from "@/components/n/NHead";
import { Setup } from "@/components/n/Setup";
import { QWEN } from "@/lib/setup";

import "./setup.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Setup" };

/** Setup: a local model, Kaggle, and Claude Code if there is one; shown first on a new machine. */
export default function SetupPage() {
  return (
    <main className="fn-page su-page">
      <NHead title="Setup" line="Two things before the first source: a model on this machine, and Kaggle for conversion. Both can be changed here later." />
      <Setup sizes={QWEN.map((q) => ({ ...q }))} />
    </main>
  );
}
