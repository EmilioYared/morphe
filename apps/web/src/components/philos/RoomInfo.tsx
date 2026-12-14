"use client";

import { useEffect } from "react";

import { ROOM, type RoomInfo as Info } from "./bus";

/** Tells the console what this source's room holds; renders nothing. */
export function RoomInfo(info: Info) {
  const key = JSON.stringify(info);
  useEffect(() => {
    window.__phRoom = info;
    window.dispatchEvent(new CustomEvent(ROOM, { detail: info }));
    return () => {
      window.__phRoom = null;
      window.dispatchEvent(new CustomEvent(ROOM, { detail: null }));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
}
