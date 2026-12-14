"use client";

/**
 * Cardfile: the desk accessory that brings back what you studied, as 3.1's own Cardfile kept
 * index cards. A card's index line says where it is from and never its answer; you answer in
 * your own words; Check turns the card over to what the sources say, quoted, and a model's
 * suggestion of how well you knew it; you grade it, and FSRS decides when it comes back
 * (`lib/cards.ts`). The grade you give is the one that counts.
 */
import { useCallback, useEffect, useMemo, useState } from "react";

import { MenuBar } from "@/components/c/MenuBar";
import { Accessory } from "@/components/c/Modal";
import { MODEL_LABELS, MODELS } from "@/lib/models";

type Grade = "again" | "hard" | "good" | "easy";
const GRADES: Grade[] = ["again", "hard", "good", "easy"];

interface Card {
  id: string;
  why: string;
  index: string;
  front: string;
  back: { quote: string; where: string }[];
  math: string | null;
  plain: string | null;
  due: string;
  state: string;
  reps: number;
  lapses: number;
  isDue: boolean;
  next: Record<Grade, string> | null;
}

interface Verdict {
  grade: Grade | null;
  right?: string;
  missing?: string;
  error?: string;
  model?: string | null;
}

function until(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms < 60_000) return "now";
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} h`;
  const d = Math.round(h / 24);
  return d < 60 ? `${d} days` : `${Math.round(d / 30)} months`;
}

/** Where a card's node is drawn: its source's own Diagram stage. */
function diagramOf(id: string): string {
  return `/books/${encodeURIComponent(id.split("/")[0])}?ch=diagram`;
}

/**
 * On the stationery sheet (`bare`) Cardfile is no window: one full-width card, the question large,
 * the answer box under it, and after Check what the sources say beside what you wrote, then the
 * four grades as one row. Inside C's desk (no `bare`) it is still the 3.1 accessory.
 */
export function Cardfile({ onClose, bare = false }: { onClose: () => void; bare?: boolean }) {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [empty, setEmpty] = useState<string | null>(null);
  const [mode, setMode] = useState<"review" | "list">("review");
  const [answer, setAnswer] = useState("");
  const [turned, setTurned] = useState(false);
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [checking, setChecking] = useState(false);
  const [grader, setGrader] = useState<string>("local");

  const load = useCallback(async () => {
    const r = await fetch("/api/cards", { cache: "no-store" });
    const d = (await r.json()) as { cards: Card[]; empty?: string };
    setCards(d.cards);
    setEmpty(d.empty ?? null);
  }, []);
  useEffect(() => {
    void load();
    try {
      const g = localStorage.getItem("c.cardfile.grader");
      if (g) setGrader(g);
    } catch {
      /* haiku */
    }
  }, [load]);

  const due = useMemo(() => (cards ?? []).filter((c) => c.isDue), [cards]);
  const card = due[0] ?? null;
  const behind = due.slice(1, 4);

  const check = async () => {
    if (!card) return;
    setTurned(true);
    if (grader === "self") return;
    setChecking(true);
    setVerdict(null);
    try {
      const r = await fetch("/api/cards", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "grade", id: card.id, answer, model: grader }),
      });
      setVerdict((await r.json()) as Verdict);
    } catch (e) {
      setVerdict({ grade: null, error: e instanceof Error ? e.message : String(e) });
    } finally {
      setChecking(false);
    }
  };

  const grade = async (g: Grade) => {
    if (!card) return;
    await fetch("/api/cards", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "review", id: card.id, grade: g, answer, suggested: verdict?.grade ?? null }),
    });
    setAnswer("");
    setTurned(false);
    setVerdict(null);
    await load();
  };

  const chooseGrader = (g: string) => {
    setGrader(g);
    try {
      localStorage.setItem("c.cardfile.grader", g);
    } catch {
      /* for this visit */
    }
  };

  if (bare) {
    return (
      <section className="kc" aria-label="Cards">
        <div className="kc-bar">
          <div className="kc-toggle" role="group" aria-label="Show">
            <button type="button" aria-pressed={mode === "review"} onClick={() => setMode("review")}>
              The next card
            </button>
            <button type="button" aria-pressed={mode === "list"} onClick={() => setMode("list")}>
              Every card
            </button>
          </div>
          <label className="kc-grader">
            <span>Checked by</span>
            <select value={grader} onChange={(e) => chooseGrader(e.target.value)}>
              {MODELS.map((m) => (
                <option key={m} value={m}>
                  {MODEL_LABELS[m]}
                </option>
              ))}
              <option value="self">myself, with no model</option>
            </select>
          </label>
          <p className="kc-count" aria-live="polite">
            {cards ? (
              <>
                <b>{due.length}</b> due <span>of {cards.length} cards</span>
              </>
            ) : (
              "Reading the deck..."
            )}
          </p>
        </div>

        {!cards ? null : empty ? (
          <p className="kc-note">{empty}</p>
        ) : mode === "list" ? (
          cards.length ? (
            <table className="kc-table">
              <thead>
                <tr>
                  <th scope="col">Card</th>
                  <th scope="col">From</th>
                  <th scope="col">Reviews</th>
                  <th scope="col">Comes back</th>
                </tr>
              </thead>
              <tbody>
                {cards.map((c) => (
                  <tr key={c.id} className={c.isDue ? "due" : undefined}>
                    <td>{c.front.split(":")[0]}</td>
                    <td>
                      <a href={diagramOf(c.id)}>{c.index.replace(/^From /, "")}</a>, {c.why}
                    </td>
                    <td className="kc-num">
                      {c.reps}
                      {c.lapses ? ` (${c.lapses} forgotten)` : ""}
                    </td>
                    <td className="kc-num">{c.isDue ? <b>due now</b> : `in ${until(c.due)}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="kc-note">No cards yet. At the end of a sitting, press Keep what was taught.</p>
          )
        ) : !card ? (
          <div className="kc-card kc-rest">
            <p className="kc-q">{cards.length ? "Nothing is due. Every card is resting." : "No cards yet."}</p>
            <p className="kc-note">
              {cards.length
                ? `The next comes back in ${until(cards[0].due)}.`
                : "Cards come from your sittings: at the end of one, press Keep what was taught."}
            </p>
          </div>
        ) : (
          <article className={`kc-card${turned ? " turned" : ""}`}>
            <header className="kc-meta">
              <span className="kc-badge">{card.index}</span>
              <span>{card.why}</span>
              {due.length > 1 && <span className="kc-more">{due.length - 1} more due after this</span>}
            </header>
            <h2 className="kc-q">{card.front}</h2>

            {!turned ? (
              <div className="kc-answer">
                <label htmlFor="kc-a">Your answer, in your own words</label>
                <textarea
                  id="kc-a"
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      void check();
                    }
                  }}
                  rows={5}
                />
                <div className="kc-row">
                  <button type="button" className="fn-btn fn-btn-main" onClick={check}>
                    Check
                  </button>
                  <span className="kc-hint">
                    or <kbd>Ctrl</kbd> <kbd>Enter</kbd>
                  </span>
                </div>
              </div>
            ) : (
              <>
                <div className="kc-sides">
                  <section className="kc-side">
                    <h3>You said</h3>
                    {answer.trim() ? <p className="kc-yours">{answer}</p> : <p className="kc-note">Nothing written.</p>}
                  </section>
                  <section className="kc-side">
                    <h3>What the sources say</h3>
                    {card.back.length ? (
                      card.back.map((b, i) => (
                        <blockquote key={i} className="kc-quote">
                          <p>&ldquo;{b.quote}&rdquo;</p>
                          <cite>{b.where}</cite>
                        </blockquote>
                      ))
                    ) : (
                      <p className="kc-note">The sources quoted nothing for this card.</p>
                    )}
                    {card.plain && <p className="kc-plain">{card.plain}</p>}
                    <a className="kc-link" href={diagramOf(card.id)}>
                      Open where it came from, in Diagrams
                    </a>
                  </section>
                </div>
                {grader !== "self" && (
                  <p className="kc-verdict" aria-live="polite">
                    {checking
                      ? "Reading your answer against the sources..."
                      : verdict?.error
                        ? `The check could not be made: ${verdict.error}`
                        : verdict
                          ? [verdict.grade ? `Suggested: ${verdict.grade}.` : "No suggestion.", verdict.right, verdict.missing].filter(Boolean).join(" ")
                          : ""}
                  </p>
                )}
                <div className="kc-grades" role="group" aria-label="How well did you know it?">
                  {GRADES.map((g) => (
                    <button
                      key={g}
                      type="button"
                      className={`fn-btn${verdict?.grade === g ? " fn-btn-main" : ""}`}
                      onClick={() => grade(g)}
                    >
                      <b>{g[0].toUpperCase() + g.slice(1)}</b>
                      <small>{card.next ? (until(card.next[g]) === "now" ? "back now" : `back in ${until(card.next[g])}`) : ""}</small>
                    </button>
                  ))}
                </div>
              </>
            )}
          </article>
        )}
      </section>
    );
  }

  return (
    <Accessory
      title="Cardfile - STUDIED.CRD"
      onClose={onClose}
      width={620}
      height={560}
      menu={
        <MenuBar
          menus={[
            {
              label: "View",
              items: [
                { label: `${mode === "review" ? "✓ " : ""}Card`, onPick: () => setMode("review") },
                { label: `${mode === "list" ? "✓ " : ""}List`, onPick: () => setMode("list") },
              ],
            },
            {
              label: "Grade",
              items: [
                { label: "Checked by:", disabled: true },
                ...MODELS.map((m) => ({ label: `${grader === m ? "✓ " : "   "}${MODEL_LABELS[m]}`, onPick: () => chooseGrader(m) })),
                { label: `${grader === "self" ? "✓ " : "   "}myself, with no model`, onPick: () => chooseGrader("self") },
              ],
            },
          ]}
        />
      }
      status={
        <>
          <span>{cards ? `${due.length} due` : "Reading the deck..."}</span>
          <span>{cards ? `${cards.length} cards` : ""}</span>
        </>
      }
    >
      <div className="ix">
        {!cards ? null : empty ? (
          <p className="ix-empty">{empty}</p>
        ) : mode === "list" ? (
          <ul className="ix-list">
            {cards.map((c) => (
              <li key={c.id} className={c.isDue ? "due" : ""}>
                <span className="ix-list-index">{c.front.split(":")[0]}</span>
                <span className="ix-list-when">{c.isDue ? "due" : `in ${until(c.due)}`}</span>
              </li>
            ))}
            {!cards.length && <li className="ix-empty">No cards yet. At the end of a sitting, press Keep what was taught.</li>}
          </ul>
        ) : !card ? (
          <div className="ix-done">
            <p>{cards.length ? "Nothing is due. Every card is resting." : "No cards yet."}</p>
            <p className="ix-hint">
              {cards.length
                ? `The next comes back in ${until(cards[0].due)}.`
                : "Cards come from your sittings: at the end of one, press Keep what was taught."}
            </p>
          </div>
        ) : (
          <>
            <div className="ix-stack" aria-hidden="true">
              {behind
                .slice()
                .reverse()
                .map((b, i) => (
                  <div key={b.id} className="ix-edge" style={{ transform: `translate(${(behind.length - i) * 10}px, ${-(behind.length - i) * 22}px)` }}>
                    <span>{b.index}</span>
                  </div>
                ))}
              <article className={`ix-card${turned ? " turned" : ""}`}>
                <header className="ix-index">
                  <span>{card.index}</span>
                  <small>{card.why}</small>
                </header>
                <div className="ix-ruled">
                  <p className="ix-front">{card.front}</p>
                  {turned && (
                    <div className="ix-back">
                      {card.back.length ? (
                        card.back.map((b, i) => (
                          <blockquote key={i}>
                            &ldquo;{b.quote}&rdquo;
                            <cite>{b.where}</cite>
                          </blockquote>
                        ))
                      ) : (
                        <p className="ix-hint">The sources quoted nothing for this card.</p>
                      )}
                      {card.plain && <p className="ix-around">{card.plain}</p>}
                    </div>
                  )}
                </div>
              </article>
            </div>

            {!turned ? (
              <div className="ix-answer">
                <label htmlFor="ix-a">Your answer, in your own words</label>
                <textarea id="ix-a" value={answer} onChange={(e) => setAnswer(e.target.value)} rows={3} />
                <div className="ix-row">
                  <button type="button" className="c-btn c-default" onClick={check}>
                    Check
                  </button>
                </div>
              </div>
            ) : (
              <div className="ix-answer">
                {grader !== "self" && (
                  <p className="ix-verdict">
                    {checking
                      ? "Reading your answer against the sources..."
                      : verdict?.error
                        ? `The check could not be made: ${verdict.error}`
                        : verdict
                          ? [verdict.grade ? `Suggested: ${verdict.grade}.` : "No suggestion.", verdict.right, verdict.missing].filter(Boolean).join(" ")
                          : ""}
                  </p>
                )}
                <div className="ix-grades" role="group" aria-label="How well did you know it?">
                  {GRADES.map((g) => (
                    <button key={g} type="button" className={`c-btn${verdict?.grade === g ? " c-default" : ""}`} onClick={() => grade(g)}>
                      <b>{g[0].toUpperCase() + g.slice(1)}</b>
                      <small>{card.next ? until(card.next[g]) : ""}</small>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Accessory>
  );
}
