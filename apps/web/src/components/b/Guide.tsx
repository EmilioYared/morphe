"use client";

/**
 * The programme guide: every source as a channel, with how far along it is.
 *
 * A row is a channel number, the title, what kind of thing it is, and its
 * stations as a strip of pixels lit as far as the work has gone. Typing filters;
 * Enter tunes to the first match.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { Icon } from "@/components/c/Icon";

/** A source's kind, as the pixel icon that stands for it. */
const ICON: Record<string, string> = {
  book: "book",
  paper: "notepad",
  course: "course",
  playlist: "playlist",
  codebase: "codebase",
  site: "files",
  custom: "group",
};

/** Asks the guide's find box for the focus: the "f" key sends it, from any page. */
export const FOCUS_FIND = "b:find";

import { AddSource } from "@/components/b/AddSource";
import type { KindChoice } from "@/components/c/NewSource";
import type { ShelfSource } from "@/lib/shelf";
import { Plant } from "@/components/b/Plant";
import { Enhanceable } from "@/components/b/enhance/Enhanceable";
import { plantTubes } from "@/lib/enhance";
import { plant } from "@/lib/generative";

/** Sources a page. */
const PAGE = 10;

export function Guide({
  sources,
  kinds,
}: {
  sources: ShelfSource[];
  kinds?: KindChoice[];
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const find = useRef<HTMLInputElement>(null);

  // The "f" key, here or from another page (/?find): into the box, ready to type.
  useEffect(() => {
    const go = () => {
      find.current?.scrollIntoView({ block: "center" });
      find.current?.focus();
      find.current?.select();
    };
    window.addEventListener(FOCUS_FIND, go);
    if (new URLSearchParams(window.location.search).has("find")) go();
    return () => window.removeEventListener(FOCUS_FIND, go);
  }, []);
  const found = useMemo(() => {
    const k = q.trim().toLowerCase();
    if (!k) return sources;
    return sources.filter((s) =>
      `${s.title} ${s.slug} ${s.kind}`.toLowerCase().includes(k),
    );
  }, [q, sources]);
  // A page at a time, so the guide never grows past a screen: the search still looks through every
  // source, and the page is remembered for the visit, so coming back from a source returns to it.
  const [page, setPage] = useState(0);
  useEffect(() => {
    try {
      setPage(Number(sessionStorage.getItem("fb.guide.page")) || 0);
    } catch {
      /* The first page, then. */
    }
  }, []);
  const turn = (p: number) => {
    setPage(p);
    try {
      sessionStorage.setItem("fb.guide.page", String(p));
    } catch {
      /* For this view only. */
    }
  };
  useEffect(() => {
    if (q) setPage(0);
  }, [q]);
  const pages = Math.max(1, Math.ceil(found.length / PAGE));
  const at = Math.min(page, pages - 1);
  const shown = found.slice(at * PAGE, at * PAGE + PAGE);

  return (
    <section className="fb-guide" aria-label="Your sources">
      <div className="fb-guide-head">
        <h2 className="fb-h">programme guide</h2>
        <label className="fb-search">
          <span className="fb-dim">find</span>
          <input
            type="search"
            value={q}
            placeholder="a title, a kind…  (f)"
            ref={find}
            aria-label="Find a source by its title or kind (press f)"
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && shown[0])
                router.push(`/books/${shown[0].slug}`);
            }}
          />
        </label>
        {kinds && <AddSource kinds={kinds} />}
      </div>

      {found.length === 0 ? (
        <p className="fb-soft">
          {sources.length === 0
            ? "nothing is on yet. it's okay. add something below and it will be waiting."
            : "nothing by that name. maybe you dreamed it."}
        </p>
      ) : (
        <ol className="fb-rows">
          {shown.map((s) => {
            const i = sources.indexOf(s) + 1;
            return (
              <li key={s.slug}>
                <Link href={`/books/${s.slug}`} className="fb-row">
                  <span className="fb-row-n">{String(i).padStart(2, "0")}</span>
                  <Enhanceable id="plant" label={`${s.title}, as a plant`} shape={() => {
                    const p = plant(s.growth);
                    return plantTubes(p.strokes, p.leaves, p.box);
                  }}>
                    <Plant growth={s.growth} />
                  </Enhanceable>
                  <span className={`fb-row-i k-${s.kind}`} title={s.kind}>
                    <Icon name={ICON[s.kind] ?? "group"} size={26} />
                  </span>
                  <span className="fb-row-t">{s.title}</span>
                  <span className="fb-row-k">{s.kind}</span>
                  <span
                    className="fb-row-p"
                    title={`${s.done} of ${s.stations.length} stations`}
                  >
                    {s.stations.map((st) => (
                      <i
                        key={st.id}
                        className={st.done ? "on" : st.ready ? "half" : ""}
                        title={st.name}
                      />
                    ))}
                  </span>
                  <span className="fb-row-m">
                    {s.size.toLocaleString()} {s.part}
                    {s.sittings ? ` · ${s.sittings} sat` : ""}
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      )}
      {pages > 1 && (
        <nav className="fb-pager" aria-label="Pages of sources">
          <button type="button" onClick={() => turn(at - 1)} disabled={at === 0}>
            ‹ previous
          </button>
          <span>
            {at * PAGE + 1}–{Math.min(found.length, at * PAGE + PAGE)} of {found.length}
          </span>
          <button type="button" onClick={() => turn(at + 1)} disabled={at >= pages - 1}>
            next ›
          </button>
        </nav>
      )}
    </section>
  );
}
