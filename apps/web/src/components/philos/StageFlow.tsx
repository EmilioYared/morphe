"use client";

/**
 * A source's four stages as one strip: each box is a stage, its steps are links inside it. It
 * replaces the dial, Prepare's step switch and the Tutor's teach-with bar. Keys 1–4 tune a stage.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { STAGE_COLOUR } from "./colours";

export interface FlowStep {
  id: string;
  name: string;
  href: string;
  done: boolean;
  ready: boolean;
  detail: string;
}
export interface FlowStage {
  id: string;
  name: string;
  done: boolean;
  ready: boolean;
  href: string;
  steps: FlowStep[];
}

export function StageFlow({ stages, at, step, overview }: { stages: FlowStage[]; at: string | null; step: string | null; overview: string }) {
  const router = useRouter();
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if ((e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable='true']")) return;
      if (e.key === "0") {
        e.preventDefault();
        if (at !== null) router.push(overview);
        return;
      }
      const n = Number(e.key);
      const st = Number.isInteger(n) && n >= 1 ? stages[n - 1] : undefined;
      if (st?.ready && st.id !== at) router.push(st.href);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [stages, at, overview, router]);

  return (
    <nav className="ph-flow fb-dial" aria-label="The four stages of this source">
      {stages.map((st, i) => (
        <div
          key={st.id}
          className={`ph-seg${st.id === at ? " on" : ""}${st.ready ? "" : " off"}${st.done ? " done" : ""}`}
          style={{ "--c": STAGE_COLOUR[i] } as React.CSSProperties}
        >
          {st.ready ? (
            <Link href={st.href} className="ph-seg-name fb-dial-ch" aria-current={st.id === at ? "page" : undefined} title={`${st.name} (key ${i + 1})`}>
              <span className="ph-seg-n">{101 + i}</span>
              <span className="fb-dial-name">{st.name}</span>
            </Link>
          ) : (
            <span className="ph-seg-name" title="not yet">
              <span className="ph-seg-n">{101 + i}</span>
              {st.name}
            </span>
          )}
          {/* A stage with one step is that step: only a stage with a choice shows its steps. */}
          {st.steps.length > 1 &&
            st.steps.map((x) =>
              x.ready ? (
                <Link key={x.id} href={x.href} className={`ph-seg-step${x.done ? " done" : ""}`} aria-current={x.id === step ? "page" : undefined} title={x.detail}>
                  {x.name}
                </Link>
              ) : (
                <span key={x.id} className="ph-seg-step off" title={`${x.detail} · not yet`}>{x.name}</span>
              ),
            )}
        </div>
      ))}
    </nav>
  );
}
