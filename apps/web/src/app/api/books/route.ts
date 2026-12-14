import { NextResponse } from "next/server";

import { listBooks } from "@/lib/library";

export const dynamic = "force-dynamic";

export async function GET() {
  const books = await listBooks();
  // The absolute paths stay on the server; the client needs the slug.
  return NextResponse.json(
    books.map(({ slug, title, documents, bytes, bookMd, pdf }) => ({
      slug,
      title,
      documents,
      bytes,
      hasBook: Boolean(bookMd),
      hasPdf: Boolean(pdf),
    })),
  );
}
