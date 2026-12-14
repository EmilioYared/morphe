"use client";

/**
 * File Manager: every source, the way 3.1 showed a disk.
 *
 * The tree on the left is the drive and a folder for each kind of source; the
 * list on the right is what is in the folder, with its size, how far through
 * the stages it is, and how many sittings it has. Click selects, double-click
 * or Enter opens, and the name is a link too. There is one file nobody put
 * there.
 *
 * Each source is also a pasture, held in common by the person you were and the
 * person you will be. Tended, it stays short and green; left alone, it grows
 * wild, a day at a time, as unattended commons do.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { useDream } from "@/components/c/Dream";
import { Icon } from "@/components/c/Icon";
import { MenuBar } from "@/components/c/MenuBar";
import { Win } from "@/components/c/Win";
import type { ShelfSource } from "@/lib/shelf";

type Sort = "name" | "progress" | "size";

/** How wild a pasture has grown: 0 tended, 4 gone back to the wild. */
function wildness(days: number | null): number {
  if (days === null) return 4;
  if (days <= 2) return 0;
  if (days <= 7) return 1;
  if (days <= 14) return 2;
  if (days <= 30) return 3;
  return 4;
}

const PASTURE = ["tended", "growing", "overgrown", "wild", "gone back to the wild"];

function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 ** 2).toFixed(1)} MB`;
}

export function FileMan({
  sources,
  kinds,
  tended,
}: {
  sources: ShelfSource[];
  kinds: { kind: string; label: string; count: number }[];
  tended: Record<string, number | null>;
}) {
  const router = useRouter();
  const dream = useDream();
  const [folder, setFolder] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("name");
  const [picked, setPicked] = useState<string | null>(null);

  const shown = useMemo(() => {
    const k = q.trim().toLowerCase();
    const list = sources.filter(
      (s) => (!folder || s.kind === folder) && (!k || `${s.title} ${s.slug} ${s.kind}`.toLowerCase().includes(k)),
    );
    const by: Record<Sort, (a: ShelfSource, b: ShelfSource) => number> = {
      name: (a, b) => a.title.localeCompare(b.title),
      progress: (a, b) => b.done / Math.max(b.stations.length, 1) - a.done / Math.max(a.stations.length, 1),
      size: (a, b) => b.bytes - a.bytes,
    };
    return list.sort(by[sort]);
  }, [sources, folder, q, sort]);

  const sel = sources.find((s) => s.slug === picked) ?? null;
  const total = shown.reduce((n, s) => n + s.bytes, 0);
  const properties = (s: ShelfSource) =>
    dream.alert({
      title: `${s.title} Properties`,
      icon: "i",
      lines: [
        `Kind: ${s.kind}`,
        `Size: ${s.size.toLocaleString()} ${s.part}, ${bytes(s.bytes)}`,
        `Stages: ${s.stations.map((st) => `${st.name}${st.done ? " ✓" : st.ready ? "" : " (not yet)"}`).join(", ")}`,
        `Sittings: ${s.sittings}`,
        `Path: packages\\tutor\\state\\${s.slug}`,
      ],
    });
  const forbidden = () =>
    dream.alert({
      title: "DONT_OPEN.TXT",
      icon: "!",
      lines: ["You opened it.", "There was nothing inside. There never is. But now it knows your name."],
      buttons: ["Close it", "Read it again"],
    });

  return (
    <Win
      id="files"
      title={`File Manager - C:\\DREAMS${folder ? `\\${folder.toUpperCase()}` : ""}`}
      menu={
        <MenuBar
          menus={[
            {
              label: "File",
              items: [
                { label: "Open", disabled: !sel, onPick: () => sel && router.push(`/books/${sel.slug}`) },
                { label: "Properties…", disabled: !sel, onPick: () => sel && properties(sel) },
                { sep: true, label: "" },
                { label: "New source…", href: "/new" },
              ],
            },
            {
              label: "View",
              items: [
                { label: `${sort === "name" ? "✓ " : "    "}By name`, onPick: () => setSort("name") },
                { label: `${sort === "progress" ? "✓ " : "    "}By progress`, onPick: () => setSort("progress") },
                { label: `${sort === "size" ? "✓ " : "    "}By size`, onPick: () => setSort("size") },
              ],
            },
          ]}
        />
      }
      status={
        <>
          <span>
            {sel ? `Selected ${sel.title}` : `${shown.length} file(s)`}
          </span>
          <span>
            {bytes(total)} total · {sources.filter((s) => wildness(tended[s.slug] ?? null) >= 3).length} pastures gone wild
          </span>
        </>
      }
    >
      <div className="fm">
        <div className="fm-bar">
          <span className="fm-drive">
            <Icon name="codebase" size={18} /> C: [DREAMS]
          </span>
          <label className="fm-find">
            Search:
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="a title or a kind" />
          </label>
        </div>
        <div className="fm-panes">
          <nav className="fm-tree" aria-label="Folders">
            <button type="button" className="fm-node" aria-current={folder === null} onClick={() => setFolder(null)}>
              <Icon name="course" size={18} /> C:\DREAMS
            </button>
            {kinds
              .filter((k) => k.count > 0)
              .map((k) => (
                <button
                  key={k.kind}
                  type="button"
                  className="fm-node fm-child"
                  aria-current={folder === k.kind}
                  onClick={() => setFolder(k.kind)}
                >
                  <Icon name="course" size={18} /> {k.label.toUpperCase()} ({k.count})
                </button>
              ))}
          </nav>
          <div className="fm-list" role="grid" aria-label="Sources">
            <div className="fm-row fm-head" role="row">
              <span role="columnheader">Name</span>
              <span role="columnheader">Kind</span>
              <span role="columnheader">Size</span>
              <span role="columnheader">Stages</span>
              <span role="columnheader">Sittings</span>
              <span role="columnheader">Pasture</span>
            </div>
            {shown.map((s) => (
              <div
                key={s.slug}
                role="row"
                tabIndex={0}
                aria-selected={picked === s.slug}
                className="fm-row"
                onClick={() => setPicked(s.slug)}
                onDoubleClick={() => router.push(`/books/${s.slug}`)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") router.push(`/books/${s.slug}`);
                  if (e.key === " ") {
                    e.preventDefault();
                    setPicked(s.slug);
                  }
                }}
              >
                <span role="gridcell" className="fm-name">
                  <Icon name={s.kind} size={18} />
                  <Link href={`/books/${s.slug}`} tabIndex={-1}>
                    {s.title}
                  </Link>
                </span>
                <span role="gridcell">{s.kind}</span>
                <span role="gridcell">{bytes(s.bytes)}</span>
                <span role="gridcell" className="fm-stages" title={s.stations.map((st) => st.name).join(" → ")}>
                  {s.stations.map((st) => (
                    <i key={st.id} className={st.done ? "on" : st.ready ? "half" : ""} />
                  ))}
                </span>
                <span role="gridcell">{s.sittings}</span>
                <span
                  role="gridcell"
                  className={`fm-pasture w${wildness(tended[s.slug] ?? null)}`}
                  title={
                    tended[s.slug] === null || tended[s.slug] === undefined
                      ? "Never tended."
                      : `Last tended ${tended[s.slug]} days ago: ${PASTURE[wildness(tended[s.slug] ?? null)]}.`
                  }
                >
                  {Array.from({ length: 5 }, (_, i) => (
                    <i key={i} />
                  ))}
                </span>
              </div>
            ))}
            {!folder && !q && (
              <div role="row" tabIndex={0} className="fm-row fm-hidden" onDoubleClick={forbidden} onKeyDown={(e) => e.key === "Enter" && forbidden()}>
                <span role="gridcell" className="fm-name">
                  <Icon name="new" size={18} /> DONT_OPEN.TXT
                </span>
                <span role="gridcell">?</span>
                <span role="gridcell">0 B</span>
                <span role="gridcell">—</span>
                <span role="gridcell">—</span>
                <span role="gridcell">—</span>
              </div>
            )}
            {shown.length === 0 && <p className="pm-empty">No files match. Maybe they were never here.</p>}
          </div>
        </div>
      </div>
    </Win>
  );
}
