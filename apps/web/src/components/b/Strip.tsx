"use client";

import { Bands } from "@/components/b/Bands";
import { useDream } from "@/components/c/Dream";

/** A thin strip of the signal's bands, under a channel's header, so every channel carries it. It
 *  moves only on the tube as made; on a clear screen it is drawn once and held. */
export function Strip() {
  const { settings } = useDream();
  return (
    <div className="fb-strip fb-strip-thin" aria-hidden="true">
      <Bands lens={false} gap={9} frozen={(settings.brightness ?? "bright") !== "as-made"} />
    </div>
  );
}
