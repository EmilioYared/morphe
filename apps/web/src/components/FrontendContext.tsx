"use client";

/** The frontend this page is drawn in, for a component the two draw differently (`lib/frontend.ts`). */
import { createContext, useContext, type ReactNode } from "react";

import type { Frontend } from "@/lib/frontends";

const Ctx = createContext<Frontend>("stationery");

export function FrontendProvider({ value, children }: { value: Frontend; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useFrontend(): Frontend {
  return useContext(Ctx);
}
