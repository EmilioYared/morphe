"use client";

/**
 * Today's list, and the field it grows.
 *
 * Finishing a task plants a pattern in the field below the list, sized by the
 * task: a still block, a blinker or a glider. The field runs Conway from there,
 * so a full day is a busy, colourful one. Days in a row with something finished
 * make the streak, and the last twelve weeks are drawn as pixels.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AsciiArt } from "@/components/b/AsciiArt";
import { SLEEPING_CAT } from "@/components/b/pieces";
import { HomeLink } from "@/components/HomeLink";
import { Pager, pageKey, useRowsThatFit, useUrlPage } from "@/components/n/NShelf";
import { hue, INK } from "@/lib/field";
import { place } from "@/lib/spectrum";
import {
  bestStreak,
  grow,
  plant,
  points,
  SIZE_NAMES,
  streak,
  type Day,
  type Size,
  type Task,
} from "@/lib/todaygame";

const FIELD_W = 64;
const FIELD_H = 18;
const STEP_MS = 420;
const WEEKS = 12;
/** A task's row is at most two lines, this tall (stage-home.css), so a page's rows can be counted. */
const ROW_PX = 48;
/** Room kept under the list for the pager. */
const PAGER_ROOM = 64;

interface State {
  date: string;
  tasks: Task[];
  days: Day[];
  leftover: { date: string; count: number } | null;
}

/** The person's own date, not the server's. */
export function localDate(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function Garden({ tasks }: { tasks: Task[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const seed = useMemo(() => plant(tasks, FIELD_W, FIELD_H), [tasks]);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    el.width = FIELD_W;
    el.height = FIELD_H;
    let cells = seed;
    const draw = () => {
      const img = ctx.createImageData(FIELD_W, FIELD_H);
      for (let y = 0; y < FIELD_H; y++) {
        for (let x = 0; x < FIELD_W; x++) {
          const o = (y * FIELD_W + x) * 4;
          // A dead cell is left clear, so the field lies on the sheet's own paper in either mode.
          if (!cells[y * FIELD_W + x]) continue;
          const c = hue(INK, x / FIELD_W + y / (FIELD_H * 3));
          img.data[o] = c[0];
          img.data[o + 1] = c[1];
          img.data[o + 2] = c[2];
          img.data[o + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
    };
    draw();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => {
      if (document.hidden) return;
      cells = grow(cells, FIELD_W, FIELD_H, 1);
      draw();
    }, STEP_MS);
    return () => clearInterval(t);
  }, [seed]);

  const done = tasks.filter((t) => t.done).length;
  return (
    <canvas
      ref={canvas}
      className="td-garden"
      role="img"
      aria-label={
        done
          ? `Today's field, grown from ${done} finished task${done === 1 ? "" : "s"}.`
          : "Today's field, empty until a task is finished."
      }
    />
  );
}

function Weeks({ days, today }: { days: Map<string, Day>; today: string }) {
  const cells: { date: string; day?: Day }[] = [];
  const end = new Date(`${today}T12:00:00Z`);
  const start = new Date(end);
  start.setUTCDate(
    start.getUTCDate() -
      (WEEKS * 7 - 1) -
      ((end.getUTCDay() + 6) % 7 === 6 ? 0 : 0),
  );
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const date = d.toISOString().slice(0, 10);
    cells.push({ date, day: days.get(date) });
  }
  const best = Math.max(1, ...cells.map((c) => c.day?.points ?? 0));
  return (
    <div
      className="td-weeks"
      role="img"
      aria-label={`The last ${WEEKS} weeks, one pixel a day.`}
    >
      {cells.map(({ date, day }) => (
        <i
          key={date}
          title={
            day
              ? `${date}: ${day.done} of ${day.total} done, ${day.points} points`
              : date
          }
          className={date === today ? "now" : undefined}
          style={
            day?.points
              ? { background: place(Math.min(day.points, best) - 1, best) }
              : undefined
          }
        />
      ))}
    </div>
  );
}

/** A task that is only an address reads as where it points: the host and the end of the path. */
function linkLabel(text: string): { href: string; label: string } | null {
  if (!/^https?:\/\/\S+$/.test(text.trim())) return null;
  try {
    const u = new URL(text.trim());
    const tail = u.pathname.split("/").filter(Boolean).slice(-2).join("/");
    return { href: u.href, label: `${u.host.replace(/^www\./, "")}${tail ? ` / ${decodeURIComponent(tail)}` : ""}` };
  } catch {
    return null;
  }
}

/** The day's list. `titled` is false where the page above already says "Today": the panel then
 *  starts at the date. The list comes a page at a time (?tp=), unfinished tasks first: as many rows
 *  as the sheet shows below the box, never fewer than five beside the shelf (where the list starts
 *  low) or three on /today. */
export function Today({ titled = true }: { titled?: boolean } = {}) {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [size, setSize] = useState<Size>(1);
  const [burst, setBurst] = useState<string | null>(null);
  const today = useMemo(() => localDate(), []);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const landing = useRef<Set<string> | null>(null);
  const [page, setPage] = useUrlPage("tp");

  // Unfinished first, then the done ones, each in the order they were added; `i` keeps a task's
  // place in the day for its colour.
  const ordered = useMemo(() => {
    const all = (state?.tasks ?? []).map((t, i) => ({ t, i }));
    return [...all.filter((x) => !x.t.done), ...all.filter((x) => x.t.done)];
  }, [state]);
  const [hasPager, setHasPager] = useState(false);
  const fit = useRowsThatFit(list, {
    below: PAGER_ROOM,
    min: titled ? 5 : 3,
    rowPx: ROW_PX,
    on: `${ordered.length > 0} ${hasPager}`,
  });
  const per = fit?.rows ?? 5;
  const pages = Math.max(1, Math.ceil(ordered.length / per));
  useEffect(() => setHasPager(pages > 1), [pages]);
  const cur = Math.min(Math.max(1, page), pages);

  // A task just added: show the page it landed on.
  useEffect(() => {
    const before = landing.current;
    if (!before || !state) return;
    const at = ordered.findIndex((x) => !before.has(x.t.id));
    if (at < 0) return;
    landing.current = null;
    setPage(Math.floor(at / per) + 1);
  }, [ordered, per, state, setPage]);

  // A page past the end (a task finished or removed, or a stale address) is the last one.
  useEffect(() => {
    if (state && fit && page !== cur) setPage(cur);
  }, [state, fit, page, cur, setPage]);

  // , and . turn the page while the focus is in the list's panel (Page Up and Down too), and from
  // anywhere not typing on /today, where the list is the page.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target;
      const inside = t instanceof Node && !!root.current?.contains(t);
      const loose =
        !titled &&
        (t === document.body ||
          t === document.documentElement ||
          (t instanceof HTMLElement && t.classList.contains("fn-sheet")));
      if (!inside && !loose) return;
      const d = pageKey(e, inside);
      if (!d) return;
      const n = Math.min(Math.max(1, cur + d), pages);
      e.preventDefault();
      setPage(n);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [titled, cur, pages, setPage]);

  useEffect(() => {
    void (async () => {
      try {
        const r = await fetch(`/api/today?date=${today}`);
        const d = (await r.json()) as State & { error?: string };
        if (d.error) setError(d.error);
        else setState(d);
      } catch (e) {
        setError(String(e));
      }
    })();
  }, [today]);

  const send = useCallback(
    async (body: Record<string, unknown>) => {
      setError(null);
      try {
        const r = await fetch("/api/today", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ date: today, ...body }),
        });
        const d = (await r.json()) as State & { error?: string };
        if (d.error) setError(d.error);
        else setState(d);
        return !d.error;
      } catch (e) {
        setError(String(e));
        return false;
      }
    },
    [today],
  );

  if (!state) {
    return (
      <div className="td">
        <p className="td-dim">{error ?? "Reading today…"}</p>
      </div>
    );
  }

  const byDate = new Map(state.days.map((d) => [d.date, d]));
  const done = state.tasks.filter((t) => t.done).length;
  const total = state.tasks.length;
  const pts = points(state.tasks);
  const run = streak(byDate, today);
  const best = bestStreak(state.days);
  const cleared = total > 0 && done === total;

  const add = async () => {
    if (!text.trim()) {
      document.querySelector<HTMLInputElement>(".td-input")?.focus();
      return;
    }
    landing.current = new Set(state.tasks.map((t) => t.id));
    if (await send({ action: "add", text, size })) setText("");
    else landing.current = null;
  };

  return (
    <div className={`td td-paged${cleared ? " cleared" : ""}`} ref={root}>
      <header className="td-head">
        <div>
          {titled && <h1>Today</h1>}
          <p className={titled ? "td-dim" : "td-date"}>
            {new Date(`${today}T12:00:00`).toLocaleDateString(undefined, {
              weekday: "long",
              day: "numeric",
              month: "long",
            })}
          </p>
        </div>
        <dl className="td-score">
          <div>
            <dt>Done</dt>
            <dd>
              {done}
              <span>/{total}</span>
            </dd>
          </div>
          <div>
            <dt>Points</dt>
            <dd>{pts}</dd>
          </div>
          <div>
            <dt>Streak</dt>
            <dd>
              {run}
              <span> day{run === 1 ? "" : "s"}</span>
            </dd>
          </div>
          <div>
            <dt>Best</dt>
            <dd>{best}</dd>
          </div>
        </dl>
      </header>

      {state.leftover && (
        <p className="td-carry">
          {state.leftover.count} unfinished from {state.leftover.date}.{" "}
          <button
            className="tap"
            onClick={() => void send({ action: "carry" })}
          >
            Bring them to today
          </button>
        </p>
      )}

      <form
        className="td-add"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <input
          className="td-input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="What do you want to get done today?"
          aria-label="New task"
          maxLength={200}
        />
        <div className="td-sizes" role="radiogroup" aria-label="How big is it">
          {([1, 2, 3] as Size[]).map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={size === s}
              className={`td-size s${s}`}
              onClick={() => setSize(s)}
              title={`${SIZE_NAMES[s]}, ${s} point${s === 1 ? "" : "s"}`}
            >
              <span className="td-pips" aria-hidden="true">
                {Array.from({ length: s }, (_, i) => (
                  <i key={i} />
                ))}
              </span>
              {SIZE_NAMES[s]}
            </button>
          ))}
        </div>
        <button className="fn-btn fn-btn-main td-go" type="submit">
          Add
        </button>
      </form>

      {error && (
        <p className="cg-warn" role="alert">
          {error}
        </p>
      )}

      {total === 0 ? (
        <div className="td-empty td-empty-art">
          <AsciiArt
            piece={SLEEPING_CAT}
            size={8}
            colour
            label="A cat asleep on a cushion"
          />
          <p>Nothing on today&apos;s list yet. Add the first thing above.</p>
        </div>
      ) : (
        <>
          <ol className="td-list" ref={list}>
            {ordered.slice((cur - 1) * per, cur * per).map(({ t, i }) => (
              <li
                key={t.id}
                className={`${t.done ? "done" : ""}${burst === t.id ? " burst" : ""}`}
                style={
                  { "--c": place(i, Math.max(total, 1)) } as React.CSSProperties
                }
              >
                <button
                  className="td-check"
                  role="checkbox"
                  aria-checked={t.done}
                  aria-label={
                    t.done ? `Mark "${t.text}" not done` : `Mark "${t.text}" done`
                  }
                  onClick={() => {
                    if (!t.done) {
                      setBurst(t.id);
                      setTimeout(() => setBurst(null), 700);
                    }
                    void send({ action: "toggle", id: t.id });
                  }}
                />
                {(() => {
                  const link = linkLabel(t.text);
                  return link ? (
                    <a className="td-text td-link" href={link.href} target="_blank" rel="noreferrer" title={link.href}>
                      {link.label}
                    </a>
                  ) : (
                    <span className="td-text" title={t.text}>
                      {t.text}
                    </span>
                  );
                })()}
                {t.from && !t.from.startsWith("moved:") && (
                  <span
                    className="td-from mono"
                    title={`Brought over from ${t.from}`}
                  >
                    from {t.from.slice(5)}
                  </span>
                )}
                <span
                  className="td-pips"
                  title={`${SIZE_NAMES[t.size]}, ${t.size} point${t.size === 1 ? "" : "s"}`}
                >
                  {Array.from({ length: t.size }, (_, k) => (
                    <i key={k} />
                  ))}
                </span>
                <button
                  className="td-x"
                  aria-label={`Remove "${t.text}"`}
                  title="Remove"
                  onClick={() => void send({ action: "remove", id: t.id })}
                >
                  ×
                </button>
              </li>
            ))}
          </ol>
          <Pager
            page={cur}
            pages={pages}
            first={(cur - 1) * per + 1}
            last={Math.min(cur * per, total)}
            total={total}
            what={total === 1 ? "task" : "tasks"}
            go={(n) => setPage(Math.min(Math.max(1, n), pages))}
          />
        </>
      )}

      <details className="td-field" open>
        <summary>The garden</summary>
        <Garden tasks={state.tasks} />
        <p className="td-dim td-legend">
          Finishing a task plants a pattern: a small one a block that stays, a
          medium one a blinker, a big one a glider that travels.{" "}
          {cleared ? "Everything is done for today." : ""}
        </p>
      </details>

      <section className="td-history">
        <h2>The last {WEEKS} weeks</h2>
        <Weeks days={byDate} today={today} />
        <p className="td-dim">
          One pixel a day, coloured by how many points it earned.
        </p>
      </section>
    </div>
  );
}

/** Today in one line, for the home page. */
export function TodayCard() {
  const [state, setState] = useState<State | null>(null);
  useEffect(() => {
    void (async () => {
      try {
        const r = await fetch(`/api/today?date=${localDate()}`);
        const d = (await r.json()) as State & { error?: string };
        if (!d.error) setState(d);
      } catch {
        /* The card simply says nothing. */
      }
    })();
  }, []);

  const date = localDate();
  const done = state?.tasks.filter((t) => t.done).length ?? 0;
  const total = state?.tasks.length ?? 0;
  const run = state
    ? streak(new Map(state.days.map((d) => [d.date, d])), date)
    : 0;

  return (
    <Link href="/today" className="td-card">
      <span className="td-card-cells" aria-hidden="true">
        {state?.tasks.slice(0, 12).map((t, i) => (
          <i
            key={t.id}
            style={
              t.done ? { background: place(i, Math.max(total, 1)) } : undefined
            }
          />
        ))}
      </span>
      <span className="td-card-t">Today</span>
      <span className="td-card-m">
        {!state
          ? ""
          : total
            ? `${done} of ${total} done`
            : "Nothing planned yet"}
        {run > 0 ? `, ${run}-day streak` : ""}
      </span>
    </Link>
  );
}

/** The page's bar, with the way home. */
export function TodayBar() {
  return (
    <div className="bar">
      <HomeLink />
    </div>
  );
}
