"use client";

/**
 * C's Cardfile and Librarian are desk accessories, opened over the desk. Here the Cardfile is a
 * channel of its own, and the Librarian is Morphe, on the first channel beside the sources.
 */
import { useRouter } from "next/navigation";

import { Cardfile } from "@/components/c/Cardfile";
import { LibrarianChat } from "@/components/c/Librarian";

export function BCards() {
  const router = useRouter();
  return <Cardfile bare onClose={() => router.push("/")} />;
}

export function BSingularity() {
  return (
    <LibrarianChat
      name="Morphe"
      greeting="I'm Morphe. Everything here becomes a form in the end. Ask what you left unfinished, what today holds, or how any of this works."
      onClose={() => {}}
    />
  );
}
