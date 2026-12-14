"use client";

/**
 * A source's last stage: what its sittings taught, kept as nodes, beside the tutor. The same
 * view Diagrams opens on, holding this source's nodes alone, on the unit the tutor is on.
 */
import { TaughtStage } from "@/components/c/Taught";
import type { FormalGraph } from "@/lib/formal";

export interface DiagramUnit {
  id: string;
  title: string;
  chapterTitle: string;
}

export function SourceDiagram({
  source,
  start,
}: {
  graph: FormalGraph | null;
  /** The pipeline's name for this source, as its records are filed. */
  source: string;
  /** The app's name for it, as its address has it. */
  slug: string;
  units: DiagramUnit[];
  start: string;
  at?: string;
}) {
  return (
    <div className="sdg">
      <TaughtStage source={source} unit={start} />
    </div>
  );
}
