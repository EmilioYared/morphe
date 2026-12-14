"use client";

/**
 * Diagrams: what the sittings taught, kept as nodes. Each node is one piece of mathematics a
 * sitting taught, read four ways: in the tutor's words beside the book's sentence, as mathematics,
 * in homotopy type theory in the shape it was taught, and checked in Lean or Agda.
 *
 * One head, then the list and the picked node on the sheet itself: no window around them, and how
 * to read a node is the guide behind "How to read this", not a pane beside it.
 *
 * The Lean library from before the nodes (whole files formalized by hand, drawn as categories) is
 * no longer shown here: each node's own Lean or Agda is in its check, and the library stays in
 * `services/formal` and in How it works.
 */
import { AskGraph } from "@/components/n/AskGraph";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

import { DiagramsGuide } from "@/components/c/Atlas";
import { TaughtStage } from "@/components/c/Taught";
import { GraphView } from "@/components/n/GraphView";

// three.js only when the 3D view is opened.
const Graph3D = dynamic(() => import("@/components/n/Graph3D").then((m) => m.Graph3D), { ssr: false });
import { NHead } from "@/components/n/NHead";

export function Diagrams() {
  // The guide opens by itself once, the first time Diagrams is opened in this browser.
  const [guide, setGuide] = useState(false);
  // Which view: the nodes one at a time, or the graph they make. Remembered in this browser.
  const [view, setView] = useState<"nodes" | "graph" | "3d">("nodes");
  useEffect(() => {
    try {
      const v = localStorage.getItem("n.diagrams.view");
      if (v === "graph" || v === "3d") setView(v);
    } catch {
      /* The nodes, then. */
    }
  }, []);
  const choose = (v: "nodes" | "graph" | "3d") => {
    setView(v);
    try {
      localStorage.setItem("n.diagrams.view", v);
    } catch {
      /* For this visit. */
    }
  };
  useEffect(() => {
    try {
      if (!localStorage.getItem("c.diagrams.guided.5")) setGuide(true);
    } catch {
      /* No storage: the guide stays behind its button. */
    }
  }, []);
  const closeGuide = () => {
    setGuide(false);
    try {
      localStorage.setItem("c.diagrams.guided.5", "1");
    } catch {
      /* Nothing to remember it in. */
    }
  };

  return (
    <>
      <NHead title="Diagrams" line={"What each sitting taught, kept: in the tutor's words, as mathematics, in its shape, and checked."}>
        <button type="button" className="fn-btn" onClick={() => setGuide(true)}>
          How to read this
        </button>
      </NHead>
      <AskGraph />
      <div className="dg-views" role="tablist" aria-label="View">
        <button type="button" role="tab" aria-selected={view === "nodes"} className={view === "nodes" ? "on" : ""} onClick={() => choose("nodes")}>
          The nodes
        </button>
        <button type="button" role="tab" aria-selected={view === "graph"} className={view === "graph" ? "on" : ""} onClick={() => choose("graph")}>
          The graph they make
        </button>
        <button type="button" role="tab" aria-selected={view === "3d"} className={view === "3d" ? "on" : ""} onClick={() => choose("3d")}>
          In 3D
        </button>
      </div>
      {view === "nodes" ? (
        <div className="dg">
          <TaughtStage />
        </div>
      ) : view === "graph" ? (
        <GraphView />
      ) : (
        <Graph3D />
      )}
      {guide && <DiagramsGuide onClose={closeGuide} />}
    </>
  );
}
