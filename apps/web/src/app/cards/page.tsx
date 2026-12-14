import { NHead } from "@/components/n/NHead";
import type { Metadata } from "next";


import { BCards } from "@/components/b/BAccessories";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Cards" };

/** Channel 01: cards. */
export default async function BCardsPage() {
  return (
    <main className="fb-page fb-chan fb-cards">
      <NHead title="Cards" line={"What you were taught, asked again when you are about to forget it."} />
      <div className="fb-c">
        <BCards />
      </div>
    </main>
  );
}
