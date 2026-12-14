"use client";

/**
 * What every program in Dreamware can reach: the Control Panel's settings, a
 * way to raise a message box, the desk accessories, and the way out.
 *
 * Settings are kept per browser. The colour scheme can follow the system, and
 * the scheme in force is resolved here so nothing else has to ask.
 */
import { createContext, useContext, type ReactNode } from "react";

import type { FontPicks } from "@/lib/fonts";
import type { ModelName } from "@/lib/models";

/** Mary's room is Daydream with the colour taken out, until she steps outside. */
export type Scheme = "day" | "night" | "auto" | "mary";
export type Pattern = "clouds" | "static" | "hallway";
export type Accessory = "notepad" | "clock" | "run" | "librarian" | "babel" | "cardfile" | null;

/** How bright MORPHE's tube is: its secondary text, its scanlines and the dark of its glass. */
export type Brightness = "as-made" | "bright" | "brighter" | "brightest";

export interface Settings {
  scheme: Scheme;
  brightness?: Brightness;
  pattern: Pattern;
  /** Words written low in the sky. */
  captions: boolean;
  trails: boolean;
  /** Minutes idle before the screen saver; 0 is never. */
  saver: number;
  /** The Librarian stands on the desktop. */
  librarian: boolean;
  /** The model the Librarian answers with. */
  librarianModel: ModelName;
  /** Its replies arrive in other scripts and settle into yours. */
  tongues: boolean;
  /** A face for each job that is not Dreamware's own (`lib/fonts.ts`). */
  fonts: FontPicks;
}

export const DEFAULTS: Settings = {
  scheme: "auto",
  brightness: "bright",
  pattern: "clouds",
  captions: true,
  trails: false,
  saver: 5,
  librarian: true,
  librarianModel: "local",
  tongues: true,
  fonts: {},
};

export interface Alert {
  title: string;
  icon?: "i" | "!" | "?";
  lines: ReactNode[];
  /** Button labels; the first is the default. Each closes the box. */
  buttons?: string[];
  onButton?: (label: string) => void;
}

export interface DreamApi {
  settings: Settings;
  set: (patch: Partial<Settings>) => void;
  /** The scheme actually drawn, with "auto" resolved. */
  night: boolean;
  alert: (a: Alert) => void;
  open: (a: Accessory) => void;
  exit: () => void;
  /** Shows the screen saver now, as Control Panel's Test button does. */
  saverNow: () => void;
}

export const DreamContext = createContext<DreamApi | null>(null);

export function useDream(): DreamApi {
  const d = useContext(DreamContext);
  if (!d) throw new Error("useDream outside the shell");
  return d;
}
