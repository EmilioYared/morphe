"use client";

import Link from "next/link";

import { AsciiArt } from "@/components/b/AsciiArt";
import { LOST } from "@/components/b/pieces";

/** An address that leads nowhere: nothing is broadcast on this channel. */
export default function NotFound() {
  return (
    <main className="fb-page fb-lost">
      <AsciiArt
        piece={LOST}
        size={11}
        label="Static on a television with nothing on the channel"
      />
      <p className="fb-soft">nothing is broadcast on this channel.</p>
      <p>
        <Link href="/" className="fb-key">
          back to the guide
        </Link>
      </p>
    </main>
  );
}
