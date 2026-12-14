import type { Metadata } from "next";

import { Diagrams } from "@/components/c/Diagrams";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Diagrams" };

/** Channel 02: diagrams. The head is drawn by Diagrams, which holds its "How to read this". */
export default function NDiagrams() {
  return (
    <main className="fb-page fb-chan">
      <Diagrams />
    </main>
  );
}
