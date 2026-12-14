import type { Metadata, Viewport } from "next";

// KaTeX ships Computer Modern, and maths is left in it rather than forced into
// the body face.
import "katex/dist/katex.min.css";
/*
 * The fonts, one to a job, used the same way everywhere:
 * - reading text: Schibsted Grotesk (`--font-sans`);
 * - anything the machine says, code, paths, ids, figures and Lean: JetBrains Mono
 *   (`--font-mono`), with Greek, because Lean's statements are Greek letters, logic and
 *   arrows (`Θ`, `∀`, `ℝ`, `⊢`);
 * - Dreamware's window chrome: Pixelify Sans (`--font-chrome`);
 * - a book's own text, in the reader: Source Serif 4 (`--font-serif`).
 *
 * They are packaged with the app (@fontsource) and served by it, never fetched from Google: a
 * build asked Google for them, and when that request failed or hung, every page failed with it
 * until the server restarted. Each declares its subsets by unicode-range, so a browser downloads
 * only the ones a page uses. `c.css` names each one as a `--face-*` and points each job's
 * variable at one, so Control Panel > Fonts can re-point a job (`lib/fonts.ts`).
 */
import "@fontsource/schibsted-grotesk/400.css";
import "@fontsource/schibsted-grotesk/500.css";
import "@fontsource/schibsted-grotesk/600.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/source-serif-4/400.css";
import "@fontsource/source-serif-4/600.css";
import "@fontsource/source-serif-4/400-italic.css";
import "@fontsource/source-serif-4/600-italic.css";
// N's display face, for headings and the binder's tabs (`--font-display`, `n.css`).
import "@fontsource/bricolage-grotesque/600.css";
import "@fontsource/bricolage-grotesque/800.css";
import "@fontsource/pixelify-sans/400.css";
import "@fontsource/pixelify-sans/600.css";
// Faces offered in Control Panel > Fonts. Declared only: a browser fetches one when it is chosen.
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/vt323/400.css";
import "./globals.css";
// C's stylesheet first, for the views of C's that B mounts; B's palette and tube over it.
import "./c.css";
import "./b.css";
// N, the stationery: B's views on paper, re-pointed and outlined (`n.css`), in N's own shell.
import "./n.css";
// The machine around the room: the code, what is running, later the agent (`machine.css`).
import "./machine.css";
// Stages reworked after the audit, each its own sheet, after the stationery.
import "./stage-convert.css";
import "./stage-partition.css";
import "./stage-tutor.css";
import "./stage-clean.css";
import "./stage-new.css";
import "./stage-sandbox.css";
import "./stage-diagrams.css";
import "./stage-cards.css";
import "./stage-segments.css";
import "./stage-home.css";
import "./stage-roadmap.css";
import "./stage-notes.css";
// Philos, the other frontend: every rule scoped to `.fn.philos`, so it draws only when chosen.
import "./philos.css";
import "./philos-overview.css";

import { FrontendProvider } from "@/components/FrontendContext";
import { NDream } from "@/components/n/NDream";
import { NShell } from "@/components/n/NShell";
import { Machine } from "@/components/machine/Machine";
import { PhilosShell } from "@/components/philos/PhilosShell";
import { frontend } from "@/lib/frontend";

export const metadata: Metadata = {
  title: { default: "MORPHE", template: "%s · MORPHE" },
  description: "Read a source with a tutor, and keep what it taught.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The stationery or Philos, as this browser chose (Settings > Frontend).
  const look = await frontend();
  const philos = look === "philos";
  return (
    <html lang="en" data-frontend={look} data-theme={philos ? "dark" : undefined} suppressHydrationWarning>
      <body>
        {/* The theme, before the page paints. Philos is dark only; the stationery takes the rail's choice, else the browser's. */}
        <script
          dangerouslySetInnerHTML={{
            __html: philos
              ? `document.documentElement.dataset.theme="dark"`
              : `try{var t=localStorage.getItem("n.theme");if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){}`,
          }}
        />
        <div className={philos ? "fb fn philos" : "fb fn"}>
          <FrontendProvider value={look}>
            <NDream>
              <Machine>{philos ? <PhilosShell>{children}</PhilosShell> : <NShell>{children}</NShell>}</Machine>
            </NDream>
          </FrontendProvider>
        </div>
      </body>
    </html>
  );
}
