/**
 * The pieces of ascii-magic-art that MORPHE uses, each where something waits or is empty.
 */
import createCat, {
  meta as catMeta,
} from "@/vendor/ascii-magic-art/pieces/sleeping-cat.js";
import createLost, {
  meta as lostMeta,
} from "@/vendor/ascii-magic-art/pieces/tv-static.js";
import createType, {
  meta as typeMeta,
} from "@/vendor/ascii-magic-art/pieces/typewriter.js";

import type { Piece } from "@/components/b/AsciiArt";

/** While the tutor reads the lesson, before its first words. */
export const TYPEWRITER: Piece = { meta: typeMeta, create: createType };
/** Today, with nothing on the list yet. */
export const SLEEPING_CAT: Piece = { meta: catMeta, create: createCat };
/** An address that leads nowhere: static on a channel with nothing on it. */
export const LOST: Piece = { meta: lostMeta, create: createLost };
