/**
 * The console's two channels. A command (`ph-cmd`) is heard by whichever view it is for (the tutor,
 * the sitting, the original); the room (`ph-room`) tells the console what this page holds, so it can
 * offer its stages, steps, units and commands.
 */
export const CMD = "ph-cmd";
export const ROOM = "ph-room";

export interface Cmd {
  name: string;
  arg?: string;
}

export function runCmd(name: string, arg?: string) {
  window.dispatchEvent(new CustomEvent<Cmd>(CMD, { detail: { name, arg } }));
}

/** Listen for console commands; returns the remover. */
export function onCmd(fn: (c: Cmd) => void) {
  const h = (e: Event) => fn((e as CustomEvent<Cmd>).detail);
  window.addEventListener(CMD, h);
  return () => window.removeEventListener(CMD, h);
}

export interface RoomStep {
  id: string;
  name: string;
  stage: string;
  href: string;
  ready: boolean;
}
export interface RoomUnit {
  id: string;
  title: string;
}
export interface RoomInfo {
  slug: string;
  title: string;
  /** The stage and step on screen, or null on the overview. */
  stage: string | null;
  step: string | null;
  steps: RoomStep[];
  units: RoomUnit[];
}

declare global {
  interface Window {
    __phRoom?: RoomInfo | null;
  }
}
