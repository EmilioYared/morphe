import { NHead } from "@/components/n/NHead";
import type { Metadata } from "next";
import Link from "next/link";

import { Settings } from "@/components/b/Settings";

export const metadata: Metadata = { title: "Control" };

/** Control: the screen, a face for each job, and the Librarian; what MORPHE reads, on one page. */
export default function ControlPage() {
  return (
    <main className="fb-page fb-chan">
      <NHead title="Settings" line={"How MORPHE looks to read: light or dark, and a face for each job. Every change shows at once. Which models answer is in the machine (its Models tab)."}>
        <Link href="/setup" className="fn-btn">
          Setup: local model, Kaggle
        </Link>
      </NHead>
      <Settings />
    </main>
  );
}
