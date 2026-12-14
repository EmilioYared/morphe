import Link from "next/link";

import type { Stage, StageId } from "@/lib/stages";

/**
 * The four stages, as a sequence rather than a set of links.
 *
 * It sits in every book page's bar, so wherever you are you can see what
 * has run, what you are looking at, and what it feeds. A stage whose own
 * input does not exist is not a link — offering one that can only show
 * "not cut yet" is a worse answer than saying so here.
 */
export function Steps({ stages, at }: { stages: Stage[]; at: StageId }) {
  return (
    <nav className="steps" aria-label="pipeline">
      {stages.map((s) => {
        const state = s.id === at ? "here" : s.done ? "done" : s.ready ? "next" : "locked";
        const body = (
          <>
            <span className="sn">{s.done && s.id !== at ? "✓" : s.n}</span>
            <span className="snm">{s.name}</span>
          </>
        );
        return s.ready && s.id !== at ? (
          <Link key={s.id} href={s.href} className={`step ${state}`} title={s.detail}>
            {body}
          </Link>
        ) : (
          <span key={s.id} className={`step ${state}`} title={s.detail}>
            {body}
          </span>
        );
      })}
    </nav>
  );
}
