import { NHead } from "@/components/n/NHead";
import type { Metadata } from "next";


import { Today } from "@/components/Today";

export const metadata: Metadata = { title: "Today" };

/** Channel 01: the day's list, the same list frontend A keeps. */
export default function BToday() {
  return (
    <main className="fb-page fb-chan fb-today">
      <NHead title="Today" line={"The day's list: what you mean to get done, and what you did."} />
      <div className="fb-today-body">
        <Today titled={false} />
      </div>
    </main>
  );
}
