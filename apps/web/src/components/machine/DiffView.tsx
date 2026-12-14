"use client";

/** The open change as a diff, file by file: what it adds in green, what it removes in red. */
import { useEffect, useState } from "react";

export function DiffView({ cand }: { cand?: "a" | "b" | null } = {}) {
  const [diff, setDiff] = useState<{ path: string; patch: string }[] | null>(null);
  useEffect(() => {
    void fetch(`/api/machine/change${cand ? `?cand=${cand}` : ""}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { diff?: { path: string; patch: string }[] }) => setDiff(d.diff ?? []))
      .catch(() => setDiff([]));
  }, [cand]);
  if (!diff) return <p className="mc-note mc-diff-note">reading the change…</p>;
  if (!diff.length) return <p className="mc-note mc-diff-note">No change is waiting: start one in the panel on the right.</p>;
  return (
    <div className="mc-diff">
      {diff.map((f) => (
        <section key={f.path}>
          <h3>{f.path}</h3>
          <pre>
            {f.patch
              .split("\n")
              .filter((l) => !/^(diff --git|index |--- |\+\+\+ |new file mode|similarity)/.test(l))
              .map((l, i) => (
                <span key={i} className={l.startsWith("@@") ? "hunk" : l.startsWith("+") ? "add" : l.startsWith("-") ? "rem" : undefined}>
                  {l || " "}
                </span>
              ))}
          </pre>
        </section>
      ))}
    </div>
  );
}
