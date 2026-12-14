import { NHead } from "@/components/n/NHead";
import type { Metadata } from "next";
import Link from "next/link";

import { Settings } from "@/components/b/Settings";
import { FrontendSwitch } from "@/components/FrontendSwitch";
import { frontend } from "@/lib/frontend";

import "./frontend.css";

export const metadata: Metadata = { title: "Control" };

/** Control: the frontend, the screen, a face for each job; what MORPHE reads, on one page. */
export default async function ControlPage() {
  const line =
    (await frontend()) === "philos"
      ? "How Philos reads: a face for each job, shown at once. Philos is always dark. Which models answer is in the machine (its Models tab)."
      : "How MORPHE looks to read: light or dark, and a face for each job. Every change shows at once. Which models answer is in the machine (its Models tab).";
  return (
    <main className="fb-page fb-chan">
      <NHead title="Settings" line={line}>
        <Link href="/setup" className="fn-btn">
          Setup: local model, Kaggle
        </Link>
      </NHead>
      <FrontendSwitch />
      <Settings />
    </main>
  );
}
