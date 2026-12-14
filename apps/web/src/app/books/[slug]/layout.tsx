import type { Metadata } from "next";
import type { ReactNode } from "react";

import { findBook } from "@/lib/library";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const book = await findBook((await params).slug);
  return { title: book?.title };
}

/** A source is one window here; the window draws its own frame. */
export default function SourceLayout({ children }: { children: ReactNode }) {
  return children;
}
