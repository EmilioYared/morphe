"use client";

/** A scene's picture on a fixed stage, every step shown, for the sandbox to photograph. */
import { Maths } from "@/components/b/Maths";
import { Picture } from "@/components/b/Story";
import type { Scene } from "@/lib/storytypes";

export function FrameStage({ scene }: { scene: Scene }) {
  return (
    <div id="frame" className="fb-frame">
      <h3 className="fb-st-title"><Maths text={scene.title} /></h3>
      <div className="fb-st-picture">
        <Picture slug="" scene={scene} said={Math.max(0, scene.narration.length - 1)} />
      </div>
    </div>
  );
}
