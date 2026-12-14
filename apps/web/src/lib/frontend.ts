/**
 * Which frontend draws the app: the stationery (MORPHE's neo-brutalist sheet on a desk, light or
 * dark) or Philos (the whole window, dark, driven from a console). Both read the same data and run
 * the same stages; they differ in shell, look and the views of a source.
 *
 * The choice is a cookie, so the server draws the right one from the first byte and each browser
 * keeps its own. Settings switches it (`/api/frontend`), and so does Philos's console.
 */
import { cookies } from "next/headers";

import { FRONTEND_COOKIE, isFrontend, type Frontend } from "./frontends.ts";

export async function frontend(): Promise<Frontend> {
  const v = (await cookies()).get(FRONTEND_COOKIE)?.value;
  return isFrontend(v) ? v : "stationery";
}
